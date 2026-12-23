import fs from "node:fs";
import path from "node:path";

/** A VIA/Vial raw-HID interface found under /sys/class/hidraw. */
export type RawHidDevice = { path: string; name: string; uniq: string };

const REPORT = 32;

function readUevent(sysDir: string): Record<string, string> {
	try {
		const out: Record<string, string> = {};
		for (const line of fs.readFileSync(path.join(sysDir, "device", "uevent"), "utf8").split("\n")) {
			const i = line.indexOf("=");
			if (i > 0) out[line.slice(0, i)] = line.slice(i + 1);
		}
		return out;
	} catch {
		return {};
	}
}

/** Raw-HID interfaces whose report descriptor declares usage page 0xFF60 (VIA's raw HID). */
export function findRawHidDevices(): RawHidDevice[] {
	const root = "/sys/class/hidraw";
	let entries: string[] = [];
	try {
		entries = fs.readdirSync(root).sort();
	} catch {
		return [];
	}
	const found: RawHidDevice[] = [];
	for (const name of entries) {
		const sys = path.join(root, name);
		let rd: Buffer;
		try {
			rd = fs.readFileSync(path.join(sys, "device", "report_descriptor"));
		} catch {
			continue;
		}
		if (rd[0] !== 0x06 || rd[1] !== 0x60 || rd[2] !== 0xff) continue;
		const ev = readUevent(sys);
		found.push({ path: `/dev/${name}`, name: ev.HID_NAME ?? name, uniq: ev.HID_UNIQ ?? "" });
	}
	// Vial keyboards first (their serial starts with "vial:").
	return found.sort((a, b) => Number(b.uniq.startsWith("vial:")) - Number(a.uniq.startsWith("vial:")));
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Request/response over a hidraw node: 32-byte reports, written with a leading report-id 0. */
export class RawHid {
	private fd: number;

	constructor(devPath: string) {
		this.fd = fs.openSync(devPath, fs.constants.O_RDWR | fs.constants.O_NONBLOCK);
		this.drain();
	}

	close() {
		fs.closeSync(this.fd);
	}

	private tryRead(): Buffer | null {
		const buf = Buffer.alloc(REPORT);
		try {
			const n = fs.readSync(this.fd, buf, 0, REPORT, null);
			return n > 0 ? buf.subarray(0, n) : null;
		} catch (e) {
			if ((e as NodeJS.ErrnoException).code === "EAGAIN") return null;
			throw e;
		}
	}

	/** Drop any reports left over from an earlier, interrupted exchange. */
	private drain() {
		while (this.tryRead()) {}
	}

	/** Replies dropped because they answered someone else's request (Vial Web, vial-gui). */
	foreign = 0;

	private write(bytes: number[]) {
		const out = Buffer.alloc(REPORT + 1);
		Buffer.from(bytes).copy(out, 1);
		fs.writeSync(this.fd, out);
	}

	private async next(deadline: number, what: number[]): Promise<Buffer> {
		for (;;) {
			const r = this.tryRead();
			if (r) return r;
			if (Date.now() > deadline) throw new Error(`keyboard did not answer command 0x${what[0]?.toString(16)}`);
			await sleep(1);
		}
	}

	/**
	 * Send a VIA request and return its reply. `echo` is how many leading request bytes the reply
	 * repeats: VIA answers by echoing the request, so a reply that doesn't match belongs to another
	 * program using the keyboard at the same time and is skipped.
	 */
	async send(bytes: number[], { echo = 1, timeoutMs = 1000 } = {}): Promise<Buffer> {
		this.drain();
		this.write(bytes);
		const deadline = Date.now() + timeoutMs;
		for (;;) {
			const r = await this.next(deadline, bytes);
			if (bytes.slice(0, echo).every((b, i) => r[i] === b)) return r;
			this.foreign++;
		}
	}

	/**
	 * Send a Vial (0xFE) request. Its reply doesn't echo the request, so fence it: follow it with a
	 * VIA protocol-version request, whose reply does echo. Exactly one report must arrive before that
	 * echo; any more means another program's replies were mixed in, so wait a little and ask again.
	 */
	async sendVial(bytes: number[], { tries = 8, timeoutMs = 1000 } = {}): Promise<Buffer> {
		const ping = [0x01];
		for (let attempt = 0; attempt < tries; attempt++) {
			if (attempt) await sleep(20 * attempt);
			this.drain();
			const deadline = Date.now() + timeoutMs;
			this.write(bytes);
			const reply = await this.next(deadline, bytes);
			this.write(ping);
			let extra = 0;
			for (;;) {
				const r = await this.next(deadline, ping);
				if (r[0] === ping[0]) break;
				extra++;
			}
			if (extra === 0) return reply;
			this.foreign += extra;
		}
		throw new Error("another program (Vial Web, vial-gui?) kept talking to the keyboard; close it and read again");
	}
}
