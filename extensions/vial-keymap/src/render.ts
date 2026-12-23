import type { BoardKey } from "./kle";
import { decode, tapDanceIndex, type DecodedKey, type KeyKind } from "./keycodes";
import type { TapDance } from "./vial";

/** Pixels per key unit in the SVG's own coordinates. */
const U = 64;
const GAP = 3;

type Palette = { text: string; dim: string; fill: Record<KeyKind, string>; stroke: string; hold: string };

const DARK: Palette = {
	text: "#ebdbb2",
	dim: "#7c6f64",
	stroke: "#504945",
	hold: "#d79921",
	fill: {
		none: "#282828",
		trns: "#282828",
		basic: "#3c3836",
		mod: "#2e3b3b",
		layer: "#3b2f4a",
		modtap: "#3c3836",
		special: "#4a3226",
	},
};

// Neutral, to sit on Vicinae's grey-white light themes.
const LIGHT: Palette = {
	text: "#262626",
	dim: "#9a9a9a",
	stroke: "#c9c9c9",
	hold: "#a65f00",
	fill: {
		none: "#eeeeee",
		trns: "#eeeeee",
		basic: "#fcfcfc",
		mod: "#e6f1ec",
		layer: "#eee6f8",
		modtap: "#fcfcfc",
		special: "#f9e9df",
	},
};

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Font size that fits `text` across `width` px (rough average glyph width 0.6em). */
function fit(text: string, width: number, max: number) {
	const longest = Math.max(1, ...text.split("\n").map((l) => [...l].length));
	return Math.max(7, Math.min(max, width / (longest * 0.6)));
}

function keyLabel(d: DecodedKey, cx: number, cy: number, w: number, h: number, p: Palette): string {
	if (d.kind === "none") return "";
	if (d.kind === "trns") {
		return `<text x="${cx}" y="${cy + 5}" font-size="14" fill="${p.dim}" text-anchor="middle">▽</text>`;
	}
	const out: string[] = [];
	const inner = w - 8;
	const lines = d.main.split("\n");
	const mainSize = fit(d.main, inner, lines.length > 1 ? 15 : 19);
	const hasHold = Boolean(d.hold);
	const centre = hasHold ? cy - 6 : cy;
	const lh = mainSize * 1.15;
	const top = centre - ((lines.length - 1) * lh) / 2 + mainSize * 0.35;
	lines.forEach((line, i) => {
		// For a two-line legend the top line is the shifted symbol: draw it dimmer and smaller.
		const shifted = lines.length > 1 && i === 0 && d.kind === "basic" && [...line].length === 1;
		out.push(
			`<text x="${cx}" y="${(top + i * lh).toFixed(1)}" font-size="${(shifted ? mainSize * 0.8 : mainSize).toFixed(1)}" ` +
				`fill="${shifted ? p.dim : p.text}" text-anchor="middle">${esc(line)}</text>`,
		);
	});
	if (hasHold) {
		const s = fit(d.hold!, inner, 11);
		out.push(
			`<text x="${cx}" y="${(cy + h / 2 - 7).toFixed(1)}" font-size="${s.toFixed(1)}" fill="${p.hold}" text-anchor="middle">${esc(d.hold!)}</text>`,
		);
	}
	return out.join("");
}

export type LayerData = { keymap: number[][]; encoders: [number, number][]; tapDances?: TapDance[] };

/** A TD(n) key drawn like a mod-tap: its tap action, with the hold action as the small line. */
function decodeKey(code: number, tapDances: TapDance[] | undefined): DecodedKey {
	const d = decode(code);
	const td = tapDances?.find((t) => t.index === tapDanceIndex(code));
	if (!td) return d;
	const tap = decode(td.onTap);
	const hold = td.onHold ? decode(td.onHold).main.split("\n").join(" ") : undefined;
	return { ...d, main: tap.kind === "none" ? d.main : tap.main, hold, kind: "modtap" };
}

export function codeAt(k: BoardKey, layer: LayerData): number {
	return k.kind === "key" ? (layer.keymap[k.row]?.[k.col] ?? 0) : (layer.encoders[k.index]?.[k.dir] ?? 0);
}

/** Draw one layer of the board as a standalone SVG document. */
export function renderLayer(keys: BoardKey[], layer: LayerData, appearance: "light" | "dark"): string {
	const p = appearance === "light" ? LIGHT : DARK;
	let minX = Infinity,
		minY = Infinity,
		maxX = -Infinity,
		maxY = -Infinity;
	const body: string[] = [];
	for (const k of keys) {
		const x = k.x * U + GAP,
			y = k.y * U + GAP,
			w = k.w * U - 2 * GAP,
			h = k.h * U - 2 * GAP;
		const rad = (k.r * Math.PI) / 180;
		const ox = k.rx * U,
			oy = k.ry * U;
		for (const [px, py] of [
			[x, y],
			[x + w, y],
			[x, y + h],
			[x + w, y + h],
		] as const) {
			const dx = px - ox,
				dy = py - oy;
			const rx = ox + dx * Math.cos(rad) - dy * Math.sin(rad);
			const ry = oy + dx * Math.sin(rad) + dy * Math.cos(rad);
			minX = Math.min(minX, rx);
			minY = Math.min(minY, ry);
			maxX = Math.max(maxX, rx);
			maxY = Math.max(maxY, ry);
		}
		const d = decodeKey(codeAt(k, layer), layer.tapDances);
		const transform = k.r ? ` transform="rotate(${k.r} ${ox} ${oy})"` : "";
		const encoder = k.kind === "encoder";
		const shape = encoder
			? `<ellipse cx="${x + w / 2}" cy="${y + h / 2}" rx="${w / 2}" ry="${h / 2}" fill="${p.fill[d.kind]}" stroke="${p.stroke}" stroke-width="1.5"/>`
			: `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="${p.fill[d.kind]}" stroke="${p.stroke}" stroke-width="1.5"/>`;
		body.push(`<g${transform}>${shape}${keyLabel(d, x + w / 2, y + h / 2, w, h, p)}</g>`);
	}
	const pad = 4;
	const vbX = minX - pad,
		vbY = minY - pad,
		vbW = maxX - minX + 2 * pad,
		vbH = maxY - minY + 2 * pad;
	return (
		`<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(vbW * 2)}" height="${Math.round(vbH * 2)}" ` +
		`viewBox="${vbX.toFixed(1)} ${vbY.toFixed(1)} ${vbW.toFixed(1)} ${vbH.toFixed(1)}" ` +
		`font-family="sans-serif">${body.join("")}</svg>`
	);
}

/** Whether a layer binds anything (all KC_TRNS/KC_NO layers are unused). */
export function layerUsed(keys: BoardKey[], layer: LayerData): boolean {
	return keys.some((k) => codeAt(k, layer) > 0x0001);
}
