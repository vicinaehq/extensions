// Decode 16-bit QMK keycodes (the layout Vial protocol 6 uses) into legends for drawing.
// Single codes are named from src/keycodes.json (QMK's specification: names and values only, see
// tools/gen-keycodes.mjs); parametrised ranges (mods, mod-tap, layer keys, tap dance, macros) are
// decoded from QMK's documented range layout; legends come from src/legends.ts.

import table from "./keycodes.json";
import { LEGENDS, SHIFTED } from "./legends";

type Entry = { key: string; short?: string };
const CODES = table.codes as Record<string, Entry>;

const hex = (n: number) => `0x${n.toString(16).toUpperCase().padStart(4, "0")}`;
const lookup = (n: number): Entry | undefined => CODES[hex(n)];

export type KeyKind = "none" | "trns" | "basic" | "mod" | "layer" | "modtap" | "special";

export type DecodedKey = {
	code: number;
	/** QMK name, e.g. KC_A, LCTL_T(KC_A), MO(1) */
	id: string;
	/** Main legend; may hold "\n" for a two-line legend (shifted over base). */
	main: string;
	/** Small secondary legend: what the key does when held, or the wrapping modifier ("LSft+"). */
	hold?: string;
	kind: KeyKind;
};

/** Names a keyboard's definition gives its own keycodes (Vial `customKeycodes`), from QK_KB_0 up. */
let customNames: string[] = [];
export function setCustomKeycodes(list: { name?: string; shortName?: string; title?: string }[] | undefined) {
	customNames = (list ?? []).map((c) => c.shortName ?? c.name ?? c.title ?? "");
}

/** The 5-bit modifier field of mod, mod-tap, layer-mod and one-shot-mod codes. */
function mods5(m: number): string {
	const side = m & 0x10 ? "R" : "L";
	const bits = m & 0x0f;
	if (bits === 0x0f) return `${side === "R" ? "R" : ""}Hyper`;
	if (bits === 0x07) return `${side === "R" ? "R" : ""}Meh`;
	return ["Ctl", "Sft", "Alt", "Gui"].filter((_, i) => bits & (1 << i)).map((n) => side + n).join("+");
}

function legendOf(e: Entry): string {
	return LEGENDS[e.key] ?? (/^KC_[A-Z]$/.test(e.key) ? e.key.slice(3) : /^KC_F\d+$/.test(e.key) ? e.key.slice(3) : (e.short ?? e.key).replace(/^(KC|QK)_/, ""));
}

function basic(code: number): { id: string; legend: string } {
	const e = lookup(code & 0xff);
	return e ? { id: e.key, legend: legendOf(e) } : { id: hex(code & 0xff), legend: hex(code & 0xff) };
}

const LAYER_RANGES: [number, string][] = [
	[0x5200, "TO"],
	[0x5220, "MO"],
	[0x5240, "DF"],
	[0x5260, "TG"],
	[0x5280, "OSL"],
	[0x52c0, "TT"],
	[0x52e0, "PDF"],
];

export function decode(code: number): DecodedKey {
	if (code === 0x0000) return { code, id: "KC_NO", main: "", kind: "none" };
	if (code === 0x0001) return { code, id: "KC_TRNS", main: "▽", kind: "trns" };

	// QK_MODS 0x0100-0x1FFF: modifiers held around a basic key.
	if (code >= 0x0100 && code <= 0x1fff) {
		const b = basic(code);
		const m = (code >> 8) & 0x1f;
		const shiftOnly = m === 0x02 || m === 0x12;
		if (shiftOnly && SHIFTED[b.id]) return { code, id: `S(${b.id})`, main: SHIFTED[b.id]!, kind: "basic" };
		return { code, id: `${mods5(m)}(${b.id})`, main: b.id === "KC_NO" ? "" : b.legend, hold: `${mods5(m)}+`, kind: "basic" };
	}
	// QK_MOD_TAP 0x2000-0x3FFF: basic key on tap, modifiers while held.
	if (code >= 0x2000 && code <= 0x3fff) {
		const b = basic(code);
		const m = (code >> 8) & 0x1f;
		return { code, id: `MT(${mods5(m)}, ${b.id})`, main: b.id === "KC_NO" ? "" : b.legend, hold: mods5(m), kind: "modtap" };
	}
	// QK_LAYER_TAP 0x4000-0x4FFF: basic key on tap, layer while held.
	if (code >= 0x4000 && code <= 0x4fff) {
		const b = basic(code);
		const layer = (code >> 8) & 0x0f;
		return { code, id: `LT(${layer}, ${b.id})`, main: b.id === "KC_NO" ? "" : b.legend, hold: `L${layer}`, kind: "layer" };
	}
	// QK_LAYER_MOD 0x5000-0x51FF: layer on with modifiers.
	if (code >= 0x5000 && code <= 0x51ff) {
		const layer = (code >> 5) & 0x0f;
		const m = code & 0x1f;
		return { code, id: `LM(${layer}, ${mods5(m)})`, main: `LM ${layer}`, hold: mods5(m), kind: "layer" };
	}
	// QK_ONE_SHOT_MOD 0x52A0-0x52BF.
	if (code >= 0x52a0 && code <= 0x52bf) return { code, id: `OSM(${mods5(code & 0x1f)})`, main: "One-shot", hold: mods5(code & 0x1f), kind: "mod" };
	for (const [base, name] of LAYER_RANGES) {
		if (code >= base && code <= base + 0x1f) return { code, id: `${name}(${code - base})`, main: `${name} ${code - base}`, kind: "layer" };
	}
	// QK_TAP_DANCE 0x5700-0x57FF and QK_MACRO 0x7700-0x777F.
	if (code >= 0x5700 && code <= 0x57ff) return { code, id: `TD(${code & 0xff})`, main: `TD ${code & 0xff}`, kind: "special" };
	if (code >= 0x7700 && code <= 0x777f) return { code, id: `M${code & 0x7f}`, main: `M${code & 0x7f}`, kind: "special" };
	// QK_KB 0x7E00-0x7E3F: the keyboard's own keycodes (Vial calls them USER00...).
	if (code >= 0x7e00 && code <= 0x7e3f) {
		const i = code - 0x7e00;
		return { code, id: `QK_KB_${i}`, main: customNames[i] || `User ${i}`, kind: "special" };
	}

	const e = lookup(code);
	if (e) {
		const layer = e.key.startsWith("QK_TRI_LAYER") || e.key === "QK_LAYER_LOCK";
		const kind: KeyKind = code >= 0x00e0 && code <= 0x00e7 ? "mod" : layer ? "layer" : code <= 0x00ff ? "basic" : "special";
		return { code, id: e.key, main: legendOf(e), kind };
	}
	return { code, id: hex(code), main: hex(code), kind: "special" };
}

/** One-line plain-text name for lists: "A", "LCtrl", "A / hold LCtl", "Caps Lock". */
export function describe(code: number): string {
	const d = decode(code);
	if (d.kind === "none") return "nothing";
	if (d.kind === "trns") return "transparent";
	const lines = d.main.split("\n");
	// "!\n1" (shifted over base) -> "1"; "Caps\nLock" -> "Caps Lock"
	const main = lines.length === 2 && lines.every((l) => [...l].length === 1) ? lines[1]! : lines.join(" ");
	if (!d.hold) return main;
	// "LSft+" wraps the key ("LSft+Insert"); anything else is a hold action ("A / hold LCtl").
	return d.hold.endsWith("+") ? `${d.hold}${main}` : `${main} / hold ${d.hold}`;
}

const MOD_NAMES = ["LCtrl", "LShift", "LAlt", "LGui", "RCtrl", "RShift", "RAlt", "RGui"];

/** An 8-bit QMK modifier mask (key overrides) as "LCtrl+LShift". */
export function modsText(mask: number): string {
	return MOD_NAMES.filter((_, i) => mask & (1 << i)).join("+");
}

/** Index of a TD(n) keycode, or -1. */
export function tapDanceIndex(code: number): number {
	return (code & 0xff00) === 0x5700 ? code & 0xff : -1;
}
