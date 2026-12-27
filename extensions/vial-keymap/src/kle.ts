// Keyboard-layout-editor (KLE) layout parsing, reduced to geometry and labels.
//
// deserialize() is adapted from kle-serial (https://github.com/ijprest/kle-serial, index.ts):
//
//   MIT License
//   Copyright (c) 2013-2019 Ian Prest
//
//   Permission is hereby granted, free of charge, to any person obtaining a copy of this software
//   and associated documentation files (the "Software"), to deal in the Software without
//   restriction, including without limitation the rights to use, copy, modify, merge, publish,
//   distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the
//   Software is furnished to do so, subject to the following conditions:
//
//   The above copyright notice and this permission notice shall be included in all copies or
//   substantial portions of the Software.
//
//   THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING
//   BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
//   NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
//   DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
//   OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
//
// Changes from kle-serial: only the fields drawing needs are kept, and setting a rotation origin
// (rx / ry) also moves the cursor to that origin, so keys in a rotated cluster are placed relative
// to it as keyboard-layout-editor renders them (kle-serial places them relative to the previous row).

export type KleKey = {
	x: number;
	y: number;
	w: number;
	h: number;
	r: number;
	rx: number;
	ry: number;
	decal: boolean;
	/** The 12 label slots, in normalised order (see LABEL_MAP). */
	labels: (string | null)[];
};

// Serialised label position -> normalised position, by alignment flag (kle-serial's labelMap).
// prettier-ignore
const LABEL_MAP = [
	//0  1  2  3  4  5  6  7  8  9 10 11   // align flags
	[ 0, 6, 2, 8, 9,11, 3, 5, 1, 4, 7,10], // 0 = no centering
	[ 1, 7,-1,-1, 9,11, 4,-1,-1,-1,-1,10], // 1 = center x
	[ 3,-1, 5,-1, 9,11,-1,-1, 4,-1,-1,10], // 2 = center y
	[ 4,-1,-1,-1, 9,11,-1,-1,-1,-1,-1,10], // 3 = center x & y
	[ 0, 6, 2, 8,10,-1, 3, 5, 1, 4, 7,-1], // 4 = center front (default)
	[ 1, 7,-1,-1,10,-1, 4,-1,-1,-1,-1,-1], // 5 = center front & x
	[ 3,-1, 5,-1,10,-1,-1,-1, 4,-1,-1,-1], // 6 = center front & y
	[ 4,-1,-1,-1,10,-1,-1,-1,-1,-1,-1,-1], // 7 = center front & x & y
];

function reorderLabels(labels: string[], align: number): (string | null)[] {
	const out: (string | null)[] = new Array(12).fill(null);
	labels.forEach((label, i) => {
		const j = LABEL_MAP[align]?.[i] ?? -1;
		if (label && j >= 0) out[j] = label;
	});
	return out;
}

export function deserialize(rows: unknown[]): KleKey[] {
	const keys: KleKey[] = [];
	const cur = { x: 0, y: 0, w: 1, h: 1, r: 0, rx: 0, ry: 0, decal: false };
	let align = 4;
	for (const row of rows) {
		if (!Array.isArray(row)) continue; // keyboard metadata object
		for (const item of row) {
			if (typeof item === "string") {
				keys.push({ ...cur, labels: reorderLabels(item.split("\n"), align) });
				cur.x += cur.w;
				cur.w = cur.h = 1;
				cur.decal = false;
				continue;
			}
			const p = item as Record<string, number | boolean | undefined>;
			if (p.r != null) cur.r = p.r as number;
			if (p.rx != null) {
				cur.rx = p.rx as number;
				cur.x = cur.rx;
				cur.y = cur.ry;
			}
			if (p.ry != null) {
				cur.ry = p.ry as number;
				cur.x = cur.rx;
				cur.y = cur.ry;
			}
			if (p.a != null) align = p.a as number;
			if (p.x) cur.x += p.x as number;
			if (p.y) cur.y += p.y as number;
			if (p.w) cur.w = p.w as number;
			if (p.h) cur.h = p.h as number;
			if (p.d) cur.decal = Boolean(p.d);
		}
		cur.y += 1;
		cur.x = cur.rx;
	}
	return keys;
}

// ---- Vial's use of KLE labels -------------------------------------------------------------
// In a Vial definition, label 0 of a key is "row,col" in the switch matrix, label 8 is
// "option,choice" for keys that only exist under one layout option, and label 4 "e" marks an
// encoder position, whose label 0 is then "encoder,direction".

/** A physical position on the board, tied to the matrix or to an encoder. */
export type BoardKey = KleKey &
	({ kind: "key"; row: number; col: number } | { kind: "encoder"; index: number; dir: number });

/**
 * Split the keyboard's packed layout-options value into one choice per option. The options are
 * packed most significant first, so the last option sits in the lowest bits; a checkbox option
 * takes 1 bit and a select with n choices takes ceil(log2(n)) bits.
 */
export function layoutChoices(labels: (string | string[])[] | undefined, value: number): number[] {
	const bitLength = (n: number) => (n === 0 ? 0 : n.toString(2).length);
	const width = (l: string | string[]) => {
		if (typeof l === "string") return 1; // a checkbox: just its name
		const choices = l.length - 1; // a select: [name, choice 0, choice 1, ...]
		// Choices are numbered 0 to choices - 1, so the field must hold choices - 1:
		// bitLength(choices - 1) = ceil(log2(choices)), e.g. 2 choices -> 1 bit, 3 or 4 -> 2 bits.
		return bitLength(choices - 1);
	};
	const widths = (labels ?? []).map(width);
	const choices = new Array(widths.length).fill(0);
	let v = value >>> 0;
	for (let i = widths.length - 1; i >= 0; i--) {
		const w = widths[i]!;
		choices[i] = v & ((1 << w) - 1);
		v >>>= w;
	}
	return choices;
}

/** Top-left corner of the box around `keys`, with their rotation applied. */
function topLeft(keys: KleKey[]): { x: number; y: number } {
	let x = Infinity;
	let y = Infinity;
	for (const k of keys) {
		const a = (k.r * Math.PI) / 180;
		for (const dx of [k.x - k.rx, k.x + k.w - k.rx]) {
			for (const dy of [k.y - k.ry, k.y + k.h - k.ry]) {
				x = Math.min(x, k.rx + dx * Math.cos(a) - dy * Math.sin(a));
				y = Math.min(y, k.ry + dx * Math.sin(a) + dy * Math.cos(a));
			}
		}
	}
	return { x, y };
}

/**
 * The keys visible with the keyboard's current layout options, and what each is bound to.
 *
 * A definition draws an option's alternatives beside each other so they don't overlap; on the
 * board they share one place. The chosen alternative is therefore moved so that its top-left
 * corner lands on that of choice 0, the default.
 */
export function boardKeys(kle: unknown[], optionLabels: (string | string[])[] | undefined, optionsValue: number): BoardKey[] {
	const choices = layoutChoices(optionLabels, optionsValue);
	const all = deserialize(kle).filter((k) => !k.decal && k.labels[0]);
	const groups = new Map<string, KleKey[]>(); // "option,choice" -> its keys
	for (const k of all) {
		const opt = k.labels[8];
		if (opt) groups.set(opt, [...(groups.get(opt) ?? []), k]);
	}
	const out: BoardKey[] = [];
	for (let k of all) {
		const opt = k.labels[8];
		if (opt) {
			const [o, c] = opt.split(",").map(Number);
			if (choices[o!] !== c) continue;
			const base = groups.get(`${o},0`);
			if (c !== 0 && base) {
				const to = topLeft(base);
				const from = topLeft(groups.get(opt)!);
				const dx = to.x - from.x;
				const dy = to.y - from.y;
				k = { ...k, x: k.x + dx, y: k.y + dy, rx: k.rx + dx, ry: k.ry + dy };
			}
		}
		const [a, b] = k.labels[0]!.split(",").map(Number);
		if (k.labels[4] === "e") out.push({ ...k, kind: "encoder", index: a!, dir: b! });
		else out.push({ ...k, kind: "key", row: a!, col: b! });
	}
	return out;
}
