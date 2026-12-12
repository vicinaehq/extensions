/**
 * SVG document builder. Produces a self-contained SVG (no external references)
 * from a CodeLayout. The same document is rasterised for PNG output and
 * converted to outlined paths for SVG export.
 */
import type { FaceStyle } from "./fonts/catalog";
import type { EmojiFont } from "./fonts/emoji";
import { type FaceInfo, graphemes } from "./fonts/font-manager";
import type { CodeLayout, PositionedPiece, TextStyle } from "./layout";
import type { Backdrop } from "./themes";

export interface SvgStyle {
	themeType: "dark" | "light";
	windowBackground: string;
	foreground: string;
	lineNumberColor?: string;
	/** Undefined renders a transparent background. */
	backdrop?: Backdrop;
	shadow: boolean;
	font: { family: string; faces: Record<FaceStyle, FaceInfo> };
	ligatures: boolean;
	windowButtons: "colored" | "graphite";
}

const TRAFFIC_LIGHTS = ["#ff5f57", "#febc2e", "#28c840"];
const GRAPHITE = { dark: "#5b5b63", light: "#c4c4ca" };
const PRINTABLE_ASCII = /^[\x20-\x7e]*$/;
/** Horizontal shear (≈ tan 11°) used when a font has no italic face. */
const SYNTHETIC_SLANT = 0.2;
/** Outline thickening, relative to the font size, used when a font has no bold face. */
const SYNTHETIC_BOLD = 0.04;

/** Compact number formatting for SVG attributes. */
export function num(n: number): string {
	if (Number.isInteger(n)) return String(n);
	const s = n.toFixed(2);
	return s.replace(/0+$/, "").replace(/\.$/, "");
}

export function escapeXml(text: string): string {
	return text.replace(/[&<>"]/g, (c) => (c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : "&quot;"));
}

/** Split "#rrggbbaa" / "#rgba" into an opaque colour + opacity (wider renderer support). */
export function splitColor(color: string): { hex: string; alpha: number } {
	const c = color.trim();
	const m = /^#([0-9a-f]{3,8})$/i.exec(c);
	if (!m) return { hex: c, alpha: 1 };
	let h = (m[1] as string).toLowerCase();
	if (h.length === 3 || h.length === 4) h = [...h].map((x) => x + x).join("");
	if (h.length === 8) return { hex: `#${h.slice(0, 6)}`, alpha: Number.parseInt(h.slice(6), 16) / 255 };
	return { hex: `#${h.slice(0, 6)}`, alpha: 1 };
}

function fillAttrs(color: string, attr = "fill"): string {
	const { hex, alpha } = splitColor(color);
	return alpha < 0.999 ? `${attr}="${hex}" ${attr}-opacity="${num(alpha)}"` : `${attr}="${hex}"`;
}

/** Abramowitz–Stegun 7.1.26 (|error| < 1.5e-7). */
export function erf(x: number): number {
	const sign = x < 0 ? -1 : 1;
	const t = 1 / (1 + 0.3275911 * Math.abs(x));
	const y =
		1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
	return sign * y;
}

/** Gaussian CDF Φ(t). */
function phi(t: number): number {
	return 0.5 * (1 + erf(t / Math.SQRT2));
}

const SHADOW_STEPS = 12;

/**
 * Shared, size-independent gradients for the 9-patch shadow (objectBoundingBox
 * units). Edges carry the exact blurred-edge profile Φ; corners use a radial
 * profile that matches the edges along the seams.
 */
function shadowGradients(): string {
	const edgeStops = Array.from({ length: SHADOW_STEPS + 1 }, (_, i) => {
		const o = i / SHADOW_STEPS;
		return `<stop offset="${num(o)}" stop-opacity="${phi(6 * o - 3).toFixed(4)}"/>`;
	}).join("");
	const cornerStops = Array.from({ length: SHADOW_STEPS + 1 }, (_, i) => {
		const o = i / SHADOW_STEPS;
		return `<stop offset="${num(o)}" stop-opacity="${phi(3 - 6 * o).toFixed(4)}"/>`;
	}).join("");
	const lin = (id: string, x1: number, y1: number, x2: number, y2: number) =>
		`<linearGradient id="${id}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${edgeStops}</linearGradient>`;
	const rad = (id: string, cx: number, cy: number) =>
		`<radialGradient id="${id}" cx="${cx}" cy="${cy}" r="1">${cornerStops}</radialGradient>`;
	return (
		lin("shl", 0, 0, 1, 0) +
		lin("shr", 1, 0, 0, 0) +
		lin("sht", 0, 0, 0, 1) +
		lin("shb", 0, 1, 0, 0) +
		rad("shtl", 1, 1) +
		rad("shtr", 0, 1) +
		rad("shbl", 1, 0) +
		rad("shbr", 0, 0)
	);
}

/**
 * Soft drop shadow without SVG filters or masks (both are very slow in resvg
 * on large canvases). The blurred rectangle is drawn as a 9-patch: four edge
 * strips with the exact Gaussian edge profile, four radial corners and a solid
 * centre. Every piece only covers its own area, so cost stays tiny at 4×, and
 * the result is plain vector SVG that renders identically in browsers.
 */
function shadowLayer(
	rect: { x: number; y: number; width: number; height: number },
	sigmaWanted: number,
	dy: number,
	opacity: number,
	drawCentre: boolean,
): string {
	// Corners must not overlap: 6σ may not exceed the window's smaller side.
	const sigma = Math.max(0.5, Math.min(sigmaWanted, rect.width / 6, rect.height / 6));
	const e = 3 * sigma;
	const x0 = rect.x;
	const y0 = rect.y + dy;
	const x1 = rect.x + rect.width;
	const y1 = y0 + rect.height;
	const r = (x: number, y: number, w: number, h: number, fill: string) =>
		w > 0 && h > 0 ? `<rect x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}" fill="${fill}"/>` : "";
	const innerW = x1 - x0 - 2 * e;
	const innerH = y1 - y0 - 2 * e;
	return (
		`<g fill-opacity="${num(opacity)}" shape-rendering="crispEdges">` +
		r(x0 - e, y0 - e, 2 * e, 2 * e, "url(#shtl)") +
		r(x1 - e, y0 - e, 2 * e, 2 * e, "url(#shtr)") +
		r(x0 - e, y1 - e, 2 * e, 2 * e, "url(#shbl)") +
		r(x1 - e, y1 - e, 2 * e, 2 * e, "url(#shbr)") +
		r(x0 + e, y0 - e, innerW, 2 * e, "url(#sht)") +
		r(x0 + e, y1 - e, innerW, 2 * e, "url(#shb)") +
		r(x0 - e, y0 + e, 2 * e, innerH, "url(#shl)") +
		r(x1 - e, y0 + e, 2 * e, innerH, "url(#shr)") +
		(drawCentre ? r(x0 + e, y0 + e, innerW, innerH, "#000") : "") +
		"</g>"
	);
}

function backdropDefs(b: Backdrop, w: number, h: number, light: boolean): { defs: string; body: string } {
	const rad = (b.angle * Math.PI) / 180;
	const cos = Math.cos(rad);
	const sin = Math.sin(rad);
	const half = (Math.abs(w * cos) + Math.abs(h * sin)) / 2;
	const cx = w / 2;
	const cy = h / 2;
	const stops = b.stops
		.map((c, i) => {
			const { hex, alpha } = splitColor(c);
			const offset = num(b.stops.length === 1 ? 0 : i / (b.stops.length - 1));
			return `<stop offset="${offset}" stop-color="${hex}"${alpha < 0.999 ? ` stop-opacity="${num(alpha)}"` : ""}/>`;
		})
		.join("");
	const r = Math.max(w, h) * 0.95;
	const glowOpacity = light ? 0.55 : 0.32;
	const defs =
		`<linearGradient id="bg" gradientUnits="userSpaceOnUse" x1="${num(cx - cos * half)}" y1="${num(cy - sin * half)}" x2="${num(cx + cos * half)}" y2="${num(cy + sin * half)}">${stops}</linearGradient>` +
		`<radialGradient id="glow" gradientUnits="userSpaceOnUse" cx="${num(w * 0.18)}" cy="${num(-h * 0.05)}" r="${num(r)}">` +
		`<stop offset="0" stop-color="${b.glow}" stop-opacity="${glowOpacity}"/><stop offset="1" stop-color="${b.glow}" stop-opacity="0"/></radialGradient>`;
	const body = `<rect width="${num(w)}" height="${num(h)}" fill="url(#bg)"/><rect width="${num(w)}" height="${num(h)}" fill="url(#glow)"/>`;
	return { defs, body };
}

function quoteFamily(family: string): string {
	return `'${escapeXml(family.replace(/'/g, ""))}'`;
}

function faceOf(s: TextStyle): FaceStyle {
	if (s.bold) return s.italic ? "boldItalic" : "bold";
	return s.italic ? "italic" : "regular";
}

interface TextOptions {
	family: string;
	faces: Record<FaceStyle, FaceInfo>;
	ligatures: boolean;
	fontSize: number;
}

function needsSlant(piece: PositionedPiece, opts: TextOptions): boolean {
	return piece.font === "main" && piece.style.italic && opts.faces[faceOf(piece.style)].syntheticItalic;
}

function pieceTspan(
	piece: PositionedPiece,
	originX: number,
	defaultColor: string,
	opts: TextOptions,
	withStyle: boolean,
): string {
	const x0 = originX + piece.x;
	let x = num(x0);
	let content = escapeXml(piece.text);
	// resvg ignores font-feature-settings. Giving every character its own position
	// keeps the shaper from joining sequences such as => into ligatures.
	if (!opts.ligatures && piece.font === "main" && piece.text.length > 1) {
		if (PRINTABLE_ASCII.test(piece.text)) {
			const step = piece.width / piece.text.length;
			x = Array.from(piece.text, (_, i) => num(x0 + i * step)).join(" ");
		} else {
			content = unligatedRuns(piece, x0);
		}
	}
	let attrs = ` x="${x}"`;
	if (withStyle) {
		const s = piece.style;
		if (s.color.toLowerCase() !== defaultColor.toLowerCase()) attrs += ` ${fillAttrs(s.color)}`;
		if (s.bold) attrs += ` font-weight="bold"`;
		if (s.italic) attrs += ` font-style="italic"`;
		const decorations = [s.underline ? "underline" : "", s.strike ? "line-through" : ""].filter(Boolean);
		if (decorations.length > 0) attrs += ` text-decoration="${decorations.join(" ")}"`;
		if (piece.font === "main") {
			const face = opts.faces[faceOf(s)];
			// Some fonts name their italic faces differently (e.g. Commit Mono).
			if (face.family !== opts.family) attrs += ` font-family="${quoteFamily(face.family)}"`;
			if (face.syntheticBold) {
				attrs += ` ${fillAttrs(s.color, "stroke")} stroke-width="${num(opts.fontSize * SYNTHETIC_BOLD)}" stroke-linejoin="round"`;
			}
		}
	}
	if (typeof piece.font === "object") attrs += ` font-family="${quoteFamily(piece.font.family)}"`;
	return `<tspan${attrs}>${content}</tspan>`;
}

/**
 * Mixed ASCII / non-ASCII text without ligatures: every ASCII character gets its
 * own position (so => or != cannot join), while each run of other grapheme
 * clusters is placed once and shaped naturally (combining marks stay attached).
 * Positions come from the per-cluster advances measured during layout.
 */
function unligatedRuns(piece: PositionedPiece, x0: number): string {
	const clusters = graphemes(piece.text);
	const advances = piece.advances;
	const fallbackStep = piece.width / Math.max(1, clusters.length);
	const runs: string[] = [];
	let x = x0;
	let other = "";
	let otherX = x0;
	const flushOther = () => {
		if (other) runs.push(`<tspan x="${num(otherX)}">${escapeXml(other)}</tspan>`);
		other = "";
	};
	let asciiText = "";
	let asciiX: string[] = [];
	const flushAscii = () => {
		if (asciiText) runs.push(`<tspan x="${asciiX.join(" ")}">${escapeXml(asciiText)}</tspan>`);
		asciiText = "";
		asciiX = [];
	};
	clusters.forEach((cluster, i) => {
		const advance = advances?.[i] ?? fallbackStep;
		if (cluster.length === 1 && PRINTABLE_ASCII.test(cluster)) {
			flushOther();
			asciiText += cluster;
			asciiX.push(num(x));
		} else {
			flushAscii();
			if (!other) otherX = x;
			other += cluster;
		}
		x += advance;
	});
	flushAscii();
	flushOther();
	return runs.join("");
}

/** Colour-emoji bitmaps: one `<image>` per glyph and size in `<defs>`, drawn with `<use>`. */
class EmojiSprites {
	readonly defs: string[] = [];
	private readonly ids = new Map<string, string>();

	constructor(private readonly font: EmojiFont) {}

	/** `<use>` elements for the glyphs of one cluster, laid out from `x` on `baseline`. */
	place(gids: number[], x: number, baseline: number, fontSize: number): string {
		let out = "";
		for (const gid of gids) {
			const g = this.font.glyph(gid);
			if (!g) continue;
			const key = `${gid}@${num(fontSize)}`;
			let id = this.ids.get(key);
			if (!id) {
				id = `e${gid}-${this.ids.size}`;
				this.ids.set(key, id);
				const data = Buffer.from(g.png.buffer, g.png.byteOffset, g.png.byteLength).toString("base64");
				this.defs.push(
					`<image id="${id}" width="${num(g.width * fontSize)}" height="${num(g.height * fontSize)}" preserveAspectRatio="none" xlink:href="data:image/png;base64,${data}"/>`,
				);
			}
			out += `<use xlink:href="#${id}" x="${num(x + g.bearingX * fontSize)}" y="${num(baseline - g.bearingY * fontSize)}"/>`;
			x += g.advance * fontSize;
		}
		return out;
	}
}

export function buildSvg(layout: CodeLayout, style: SvgStyle, emojiFont: EmojiFont | undefined): string {
	const { width: W, height: H, window: win } = layout;
	const light = style.themeType === "light";
	const textOpts: TextOptions = {
		family: style.font.family,
		faces: style.font.faces,
		ligatures: style.ligatures,
		fontSize: layout.fontSize,
	};
	const defs: string[] = [];
	const body: string[] = [];
	const sprites = emojiFont ? new EmojiSprites(emojiFont) : undefined;

	if (style.backdrop) {
		const b = backdropDefs(style.backdrop, W, H, light);
		defs.push(b.defs);
		body.push(b.body);
	}

	if (style.shadow) {
		const room = Math.min(win.x, win.y);
		const sigma = Math.max(3, Math.min(32, room * 0.38));
		// The centre is hidden behind an opaque window; only draw it when it can show through.
		const centre = splitColor(style.windowBackground).alpha < 0.999;
		defs.push(shadowGradients());
		body.push(
			shadowLayer(win, sigma, sigma * 0.55, light ? 0.22 : 0.45, centre),
			shadowLayer(win, Math.max(1.5, sigma * 0.22), sigma * 0.12, light ? 0.12 : 0.25, centre),
		);
	}

	// Window
	const winBox = `x="${num(win.x)}" y="${num(win.y)}" width="${num(win.width)}" height="${num(win.height)}" rx="${num(win.radius)}"`;
	body.push(`<rect ${winBox} ${fillAttrs(style.windowBackground)}/>`);

	// Title bar
	if (layout.titleBar) {
		for (const [i, c] of layout.titleBar.controls.entries()) {
			const fill = style.windowButtons === "graphite" ? (light ? GRAPHITE.light : GRAPHITE.dark) : TRAFFIC_LIGHTS[i];
			body.push(
				`<circle cx="${num(c.cx)}" cy="${num(c.cy)}" r="${num(c.r)}" fill="${fill}" stroke="#000" stroke-opacity="0.14" stroke-width="0.75"/>`,
			);
		}
		const t = layout.titleBar.title;
		if (t) {
			const opacity = light ? 0.62 : 0.55;
			const spans = t.pieces
				.filter((p) => !p.emoji && p.text.trim() !== "")
				.map((p) => pieceTspan(p, t.x, style.foreground, { ...textOpts, ligatures: true }, false));
			if (spans.length > 0) {
				body.push(
					`<text y="${num(t.baseline)}" font-family="${quoteFamily(style.font.family)}" font-size="${num(t.fontSize)}" ${fillAttrs(style.foreground)} opacity="${opacity}" xml:space="preserve">${spans.join("")}</text>`,
				);
			}
			// Emoji are dimmed like the rest of the title.
			const emoji = t.pieces.map((p) => (p.emoji && sprites ? sprites.place(p.emoji, t.x + p.x, t.baseline, t.fontSize) : "")).join("");
			if (emoji) body.push(`<g opacity="${opacity}">${emoji}</g>`);
		}
	}

	// Line numbers and code share the font group.
	const lh = layout.lineHeight;
	const textGroup: string[] = [];
	if (layout.gutterRight !== undefined) {
		const color = style.lineNumberColor ?? style.foreground;
		const { hex, alpha } = splitColor(color);
		const opacity = style.lineNumberColor ? alpha : alpha * 0.4;
		const numbers: string[] = [];
		layout.lines.forEach((line, i) => {
			if (line.lineNumber === undefined) return;
			const label = String(line.lineNumber);
			const x = layout.gutterRight as number;
			const y = layout.content.y + i * lh + layout.baselineOffset;
			numbers.push(`<text x="${num(x)}" y="${num(y)}" text-anchor="end">${label}</text>`);
		});
		textGroup.push(`<g fill="${hex}" fill-opacity="${num(opacity)}">${numbers.join("")}</g>`);
	}

	// Code
	const fg = splitColor(style.foreground);
	const codeLines: string[] = [];
	const emojiUses: string[] = [];
	layout.lines.forEach((line, i) => {
		const baseline = layout.content.y + i * lh + layout.baselineOffset;
		const spans: string[] = [];
		const slanted: string[] = [];
		for (const piece of line.pieces) {
			if (piece.emoji) {
				if (sprites) emojiUses.push(sprites.place(piece.emoji, layout.content.x + piece.x, baseline, layout.fontSize));
				continue;
			}
			if (piece.text.trim() === "") continue;
			const span = pieceTspan(piece, layout.content.x, style.foreground, textOpts, true);
			(needsSlant(piece, textOpts) ? slanted : spans).push(span);
		}
		if (spans.length > 0) codeLines.push(`<text y="${num(baseline)}" xml:space="preserve">${spans.join("")}</text>`);
		if (slanted.length > 0) {
			// Shear around the baseline: x' = x - k·(y - baseline).
			const shear = `matrix(1 0 ${-SYNTHETIC_SLANT} 1 ${num(SYNTHETIC_SLANT * baseline)} 0)`;
			codeLines.push(`<text y="${num(baseline)}" transform="${shear}" xml:space="preserve">${slanted.join("")}</text>`);
		}
	});
	textGroup.push(
		`<g fill="${fg.hex}"${fg.alpha < 0.999 ? ` fill-opacity="${num(fg.alpha)}"` : ""}>${codeLines.join("")}</g>`,
	);
	body.push(`<g font-family="${quoteFamily(style.font.family)}" font-size="${num(layout.fontSize)}">${textGroup.join("")}</g>`);
	const codeEmoji = emojiUses.join("");
	if (codeEmoji) body.push(`<g>${codeEmoji}</g>`);
	if (sprites) defs.push(...sprites.defs);

	// Subtle edge so the window reads well on any backdrop.
	const inset = `x="${num(win.x + 0.5)}" y="${num(win.y + 0.5)}" width="${num(win.width - 1)}" height="${num(win.height - 1)}" rx="${num(Math.max(0, win.radius - 0.5))}"`;
	body.push(`<rect ${inset} fill="none" stroke="${light ? "#000" : "#fff"}" stroke-opacity="${light ? 0.09 : 0.1}"/>`);

	return (
		`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${num(W)}" height="${num(H)}" viewBox="0 0 ${num(W)} ${num(H)}">` +
		(defs.length ? `<defs>${defs.join("")}</defs>` : "") +
		body.join("") +
		"</svg>"
	);
}
