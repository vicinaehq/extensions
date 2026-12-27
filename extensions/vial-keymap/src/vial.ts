import { XzReadableStream } from "xz-decompress";
import { RawHid, findRawHidDevices } from "./hid";
import { boardKeys } from "./kle";

// VIA commands
const VIA_GET_PROTOCOL_VERSION = 0x01;
const VIA_GET_KEYBOARD_VALUE = 0x02;
const VIA_LAYOUT_OPTIONS = 0x02;
const VIA_GET_LAYER_COUNT = 0x11;
const VIA_GET_KEYMAP_BUFFER = 0x12;
// Vial commands, all behind the 0xFE prefix
const VIAL = 0xfe;
const VIAL_GET_KEYBOARD_ID = 0x00;
const VIAL_GET_SIZE = 0x01;
const VIAL_GET_DEFINITION = 0x02;
const VIAL_GET_ENCODER = 0x03;
// Dynamic entries (Vial protocol >= 4): tap dance, combos, key overrides. Only the GET ops are used.
const VIAL_DYNAMIC_ENTRY_OP = 0x0d;
const DYNAMIC_GET_NUMBER_OF_ENTRIES = 0x00;
const DYNAMIC_TAP_DANCE_GET = 0x01;
const DYNAMIC_COMBO_GET = 0x03;
const DYNAMIC_KEY_OVERRIDE_GET = 0x05;
const VIAL_PROTOCOL_DYNAMIC = 4;
const VIAL_PROTOCOL_KEY_OVERRIDE = 5;

export type TapDance = { index: number; onTap: number; onHold: number; onDoubleTap: number; onTapHold: number; tappingTerm: number };
export type Combo = { index: number; keys: number[]; output: number };
export type KeyOverride = {
	index: number;
	trigger: number;
	replacement: number;
	/** bit n set = active on layer n */
	layers: number;
	/** 8-bit QMK mod masks: bit 0-3 LCtrl LShift LAlt LGui, bit 4-7 the right-hand ones */
	triggerMods: number;
	negativeMods: number;
	suppressedMods: number;
	enabled: boolean;
};

/** Vial keyboard definition (the decompressed vial.json). */
export type Definition = {
	name?: string;
	matrix: { rows: number; cols: number };
	layouts: { labels?: (string | string[])[]; keymap: unknown[] };
	/** Names for the keyboard's own keycodes (QK_KB_0 up), if the definition gives them. */
	customKeycodes?: { name?: string; shortName?: string; title?: string }[];
};

export type Keyboard = {
	device: string;
	name: string;
	viaProtocol: number;
	vialProtocol: number;
	definition: Definition;
	layoutOptions: number;
	/** keymap[layer][row][col] */
	keymap: number[][][];
	/** encoders[layer][index] = [counter-clockwise, clockwise] keycodes */
	encoders: [number, number][][];
	tapDances: TapDance[];
	combos: Combo[];
	keyOverrides: KeyOverride[];
	/** Optional parts that could not be read ("tap dances: <reason>"); the rest is still valid. */
	warnings: string[];
	/** Replies that belonged to another program and were skipped. */
	foreignReplies: number;
};

async function decompressXz(data: Uint8Array): Promise<string> {
	const input = new ReadableStream<Uint8Array>({
		start(c) {
			c.enqueue(data);
			c.close();
		},
	});
	return await new Response(new XzReadableStream(input)).text();
}

/** Vial firmware puts this in every keyboard's USB serial number, so one rule covers them all. */
const UDEV_RULE = 'KERNEL=="hidraw*", SUBSYSTEM=="hidraw", ATTRS{serial}=="*vial:f64c2b3c*", TAG+="uaccess"';

const NO_ACCESS = (devPath: string, name: string) =>
	`Found ${name}, but you have no permission to open ${devPath}.\n\n` +
	"Let the logged-in user open Vial keyboards with a udev rule, e.g. in `/etc/udev/rules.d/70-vial.rules`:\n\n" +
	"```\n" + UDEV_RULE + "\n```\n\n" +
	"Then reload the rules (or replug the keyboard) and read again:\n\n" +
	"```\nsudo udevadm control --reload && sudo udevadm trigger\n```";

export async function readKeyboard(): Promise<Keyboard> {
	const devices = findRawHidDevices();
	const dev = devices[0];
	if (!dev) throw new Error("No VIA/Vial keyboard found (no hidraw interface with usage page 0xFF60).");
	let hid: RawHid;
	try {
		hid = new RawHid(dev.path);
	} catch (e) {
		const code = (e as NodeJS.ErrnoException).code;
		if (code === "EACCES") throw new Error(NO_ACCESS(dev.path, dev.name));
		throw e;
	}
	const warnings: string[] = [];
	/** Run an optional part; on failure note why and fall back, so the keymap still shows. */
	async function optional<T>(what: string, fallback: T, fn: () => Promise<T>): Promise<T> {
		try {
			return await fn();
		} catch (e) {
			warnings.push(`${what}: ${e instanceof Error ? e.message : String(e)}`);
			return fallback;
		}
	}
	const dynamicGet = async (op: number, i: number) => {
		const r = await hid.sendVial([VIAL, VIAL_DYNAMIC_ENTRY_OP, op, i]);
		if (r[0] !== 0) throw new Error(`keyboard refused entry ${i}`);
		return r.subarray(1);
	};

	try {
		const v = await hid.send([VIA_GET_PROTOCOL_VERSION], { echo: 1 });
		const viaProtocol = (v[1]! << 8) | v[2]!;

		const id = await hid.sendVial([VIAL, VIAL_GET_KEYBOARD_ID]);
		const vialProtocol = id.readUInt32LE(0);
		if (!dev.uniq.startsWith("vial:") && vialProtocol === 0)
			throw new Error(`${dev.name} speaks VIA but not Vial: it cannot report its layout.`);

		const size = (await hid.sendVial([VIAL, VIAL_GET_SIZE])).readUInt32LE(0);
		const blob = Buffer.alloc(Math.ceil(size / 32) * 32);
		for (let page = 0; page * 32 < size; page++) {
			const p = Buffer.alloc(4);
			p.writeUInt32LE(page);
			(await hid.sendVial([VIAL, VIAL_GET_DEFINITION, ...p])).copy(blob, page * 32);
		}
		const definition = JSON.parse(await decompressXz(blob.subarray(0, size))) as Definition;

		const layoutOptions = await optional("layout options", 0, async () =>
			(await hid.send([VIA_GET_KEYBOARD_VALUE, VIA_LAYOUT_OPTIONS], { echo: 2 })).readUInt32BE(2),
		);

		const layers = (await hid.send([VIA_GET_LAYER_COUNT], { echo: 1 }))[1]!;
		const { rows, cols } = definition.matrix;
		const total = layers * rows * cols * 2;
		const buf = Buffer.alloc(total);
		for (let off = 0; off < total; off += 28) {
			const n = Math.min(28, total - off);
			const r = await hid.send([VIA_GET_KEYMAP_BUFFER, off >> 8, off & 0xff, n], { echo: 4 });
			r.copy(buf, off, 4, 4 + n);
		}
		const keymap: number[][][] = [];
		for (let l = 0; l < layers; l++) {
			const layer: number[][] = [];
			for (let r = 0; r < rows; r++) {
				const row: number[] = [];
				for (let c = 0; c < cols; c++) row.push(buf.readUInt16BE(((l * rows + r) * cols + c) * 2));
				layer.push(row);
			}
			keymap.push(layer);
		}

		// Only ask for encoders the current layout options actually show: firmware
		// built without encoder support need not answer the command.
		const keys = boardKeys(definition.layouts.keymap, definition.layouts.labels, layoutOptions);
		const nEnc = Math.max(0, ...keys.map((k) => (k.kind === "encoder" ? k.index + 1 : 0)));
		const encoders = await optional("encoders", [] as [number, number][][], async () => {
			const out: [number, number][][] = [];
			for (let l = 0; l < layers; l++) {
				const row: [number, number][] = [];
				for (let i = 0; i < nEnc; i++) {
					const r = await hid.sendVial([VIAL, VIAL_GET_ENCODER, l, i]);
					row.push([r.readUInt16BE(0), r.readUInt16BE(2)]);
				}
				out.push(row);
			}
			return out;
		});

		const counts =
			vialProtocol >= VIAL_PROTOCOL_DYNAMIC
				? await optional("tap dances, combos and key overrides", null as Buffer | null, () =>
						hid.sendVial([VIAL, VIAL_DYNAMIC_ENTRY_OP, DYNAMIC_GET_NUMBER_OF_ENTRIES]),
					)
				: null;

		const tapDances = await optional("tap dances", [] as TapDance[], async () => {
			const out: TapDance[] = [];
			for (let i = 0; i < (counts?.[0] ?? 0); i++) {
				const d = await dynamicGet(DYNAMIC_TAP_DANCE_GET, i);
				const td = { index: i, onTap: d.readUInt16LE(0), onHold: d.readUInt16LE(2), onDoubleTap: d.readUInt16LE(4), onTapHold: d.readUInt16LE(6), tappingTerm: d.readUInt16LE(8) };
				if (td.onTap || td.onHold || td.onDoubleTap || td.onTapHold) out.push(td);
			}
			return out;
		});

		const combos = await optional("combos", [] as Combo[], async () => {
			const out: Combo[] = [];
			for (let i = 0; i < (counts?.[1] ?? 0); i++) {
				const d = await dynamicGet(DYNAMIC_COMBO_GET, i);
				const keys = [0, 2, 4, 6].map((o) => d.readUInt16LE(o)).filter((k) => k !== 0);
				const output = d.readUInt16LE(8);
				if (keys.length && output) out.push({ index: i, keys, output });
			}
			return out;
		});

		const keyOverrides = await optional("key overrides", [] as KeyOverride[], async () => {
			const out: KeyOverride[] = [];
			if (vialProtocol < VIAL_PROTOCOL_KEY_OVERRIDE) return out;
			for (let i = 0; i < (counts?.[2] ?? 0); i++) {
				const d = await dynamicGet(DYNAMIC_KEY_OVERRIDE_GET, i);
				const ko = {
					index: i,
					trigger: d.readUInt16LE(0),
					replacement: d.readUInt16LE(2),
					layers: d.readUInt16LE(4),
					triggerMods: d[6]!,
					negativeMods: d[7]!,
					suppressedMods: d[8]!,
					enabled: Boolean(d[9]! & 0x80),
				};
				if (ko.trigger || ko.replacement) out.push(ko);
			}
			return out;
		});

		return {
			device: dev.path,
			name: definition.name ?? dev.name,
			viaProtocol,
			vialProtocol,
			definition,
			layoutOptions,
			keymap,
			encoders,
			tapDances,
			combos,
			keyOverrides,
			warnings,
			foreignReplies: hid.foreign,
		};
	} finally {
		hid.close();
	}
}
