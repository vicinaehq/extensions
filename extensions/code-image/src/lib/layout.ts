/**
 * Geometry of the code image.
 *
 * Widths come from real font metrics (hmtx advances of the bundled font and of
 * any fallback fonts), measured per grapheme cluster. Every run of text is later
 * positioned at an explicit x coordinate, so measurement and rendering cannot
 * drift apart. Long lines are never cut: in fixed-width mode they either wrap
 * (when enabled) or the image grows and a warning is reported.
 */
import type { ThemedToken } from "shiki/core";
import { type FontManager, graphemes, type LoadedFallback } from "./fonts/font-manager";
import type { CornerRadius } from "./settings";

export interface TextStyle {
	color: string;
	bold: boolean;
	italic: boolean;
	underline: boolean;
	strike: boolean;
}

export type PieceFont = "main" | "missing" | LoadedFallback;

export interface Piece {
	text: string;
	/** Width in px. */
	width: number;
	style: TextStyle;
	font: PieceFont;
	/** Colour-emoji glyph ids; drawn as bitmaps instead of text. */
	emoji?: number[];
	/**
	 * Width in px of each grapheme cluster, for pieces that are not printable
	 * ASCII (ASCII pieces are uniformly `width / text.length` per character).
	 */
	advances?: number[];
}

export interface PositionedPiece extends Piece {
	/** x relative to the code content origin. */
	x: number;
}

export interface VisualLine {
	/** Present on the first visual row of each source line. */
	lineNumber?: number;
	pieces: PositionedPiece[];
}

export interface LayoutInput {
	lines: ThemedToken[][];
	foreground: string;
	fontSize: number;
	lineNumbers: boolean;
	windowControls: boolean;
	title: string;
	padding: number;
	/** Requested image width (logical px); undefined = fit content. */
	targetWidth?: number;
	wrap: boolean;
	/** Line height as a multiple of the font size. */
	lineSpacing: number;
	corners: CornerRadius;
}

export interface CodeLayout {
	width: number;
	height: number;
	fontSize: number;
	/** Advance of one monospace cell in px. */
	cellWidth: number;
	lineHeight: number;
	/** Distance from the top of a line box to its baseline. */
	baselineOffset: number;
	window: { x: number; y: number; width: number; height: number; radius: number };
	titleBar?: {
		height: number;
		controls: { cx: number; cy: number; r: number }[];
		title?: { x: number; baseline: number; fontSize: number; pieces: PositionedPiece[] };
	};
	/** Top-left of the first line box; x is where code text starts. */
	content: { x: number; y: number };
	/** Right edge for right-aligned line numbers (absolute x). */
	gutterRight?: number;
	lines: VisualLine[];
	usedFallbacks: Set<LoadedFallback>;
	usesEmoji: boolean;
	/** Width of the longest source line (px, unwrapped). */
	longestLine: number;
	/** Fixed-width mode: horizontal room available for code. */
	availableWidth?: number;
	/** Fixed-width mode: the requested width was too small and the image grew. */
	widened: boolean;
	/** Why the image grew: the requested width cannot hold the window itself, and/or the longest unwrapped line. */
	widenedFor: { minWidth: boolean; longLine: boolean };
	/** Number of source lines that were wrapped. */
	wrappedLines: number;
	/** Title had to be shortened with an ellipsis. */
	titleTruncated: boolean;
}

const ITALIC = 1;
const BOLD = 2;
const UNDERLINE = 4;
const STRIKETHROUGH = 8;
const PRINTABLE_ASCII = /^[\x20-\x7e]*$/;
const BREAK_AFTER = new Set([" ", ",", ";", ")", "]", "}", ">", ".", ":", "|", "&", "+", "-", "*", "/", "=", "?", "!"]);

const round = (n: number) => Math.round(n);

export function styleOf(token: ThemedToken, foreground: string): TextStyle {
	const fs = token.fontStyle ?? 0;
	return {
		color: token.color ?? foreground,
		bold: fs > 0 && (fs & BOLD) !== 0,
		italic: fs > 0 && (fs & ITALIC) !== 0,
		underline: fs > 0 && (fs & UNDERLINE) !== 0,
		strike: fs > 0 && (fs & STRIKETHROUGH) !== 0,
	};
}

/** Split text into pieces that each use a single font. */
export function measureText(text: string, style: TextStyle, fonts: FontManager, fontSize: number): Piece[] {
	if (text === "") return [];
	const cell = fonts.cellWidth * fontSize;
	if (PRINTABLE_ASCII.test(text)) return [{ text, width: text.length * cell, style, font: "main" }];
	const out: Piece[] = [];
	let current: Piece | undefined;
	for (const cluster of graphemes(text)) {
		let font: PieceFont = "main";
		let width = cell;
		let emoji: number[] | undefined;
		if (!(cluster.length === 1 && cluster.charCodeAt(0) < 0x7f)) {
			const info = fonts.resolveCluster(cluster);
			width = info.width * fontSize;
			if (info.kind === "emoji") emoji = info.emojiGlyphs;
			else if (info.kind === "fallback" && info.fallback) font = info.fallback;
			else if (info.kind === "missing") font = "missing";
		}
		if (emoji) {
			if (current) out.push(current);
			current = undefined;
			out.push({ text: cluster, width, style, font: "main", emoji });
			continue;
		}
		if (current && current.font === font) {
			current.text += cluster;
			current.width += width;
			current.advances?.push(width);
		} else {
			if (current) out.push(current);
			current = { text: cluster, width, style, font, advances: [width] };
		}
	}
	if (current) out.push(current);
	return out;
}

interface Unit {
	text: string;
	width: number;
	piece: Piece;
}

function explode(pieces: Piece[], fonts: FontManager, fontSize: number): Unit[] {
	const units: Unit[] = [];
	for (const piece of pieces) {
		if (piece.emoji) {
			units.push({ text: piece.text, width: piece.width, piece });
			continue;
		}
		if (PRINTABLE_ASCII.test(piece.text)) {
			const w = piece.width / piece.text.length;
			for (const ch of piece.text) units.push({ text: ch, width: w, piece });
			continue;
		}
		for (const cluster of graphemes(piece.text)) {
			const w =
				cluster.length === 1 && cluster.charCodeAt(0) < 0x7f
					? fonts.cellWidth * fontSize
					: fonts.resolveCluster(cluster).width * fontSize;
			units.push({ text: cluster, width: w, piece });
		}
	}
	return units;
}

function implode(units: Unit[]): Piece[] {
	const out: Piece[] = [];
	let current: Piece | undefined;
	let source: Piece | undefined;
	for (const u of units) {
		if (current && source === u.piece && !u.piece.emoji) {
			current.text += u.text;
			current.width += u.width;
			current.advances?.push(u.width);
		} else {
			if (current) out.push(current);
			source = u.piece;
			current = { ...u.piece, text: u.text, width: u.width, advances: u.piece.advances ? [u.width] : undefined };
		}
	}
	if (current) out.push(current);
	return out;
}

/**
 * Greedy word wrap. Prefers breaking after spaces/punctuation, falls back to a
 * hard break; continuation rows get a hanging indent matching the source line.
 */
export function wrapLine(
	pieces: Piece[],
	available: number,
	fonts: FontManager,
	fontSize: number,
): { rows: Piece[][]; indent: number } {
	const units = explode(pieces, fonts, fontSize);
	let indent = 0;
	for (const u of units) {
		if (u.text !== " ") break;
		indent += u.width;
	}
	if (indent > available * 0.5) indent = 0;

	const rows: Piece[][] = [];
	let start = 0;
	while (start < units.length) {
		const limit = rows.length === 0 ? available : available - indent;
		let width = 0;
		let end = start;
		while (end < units.length && width + (units[end] as Unit).width <= limit + 0.01) {
			width += (units[end] as Unit).width;
			end++;
		}
		if (end === units.length) {
			rows.push(implode(units.slice(start, end)));
			break;
		}
		if (end === start) end = start + 1; // a single unit wider than the row: place it anyway
		let breakAt = end;
		for (let i = end; i > start + 1; i--) {
			const prev = units[i - 1] as Unit;
			if (BREAK_AFTER.has(prev.text) || (units[i] as Unit).text === " ") {
				breakAt = i;
				break;
			}
		}
		// Avoid ugly breaks that leave most of the row empty.
		if (breakAt - start < (end - start) * 0.4) breakAt = end;
		rows.push(implode(units.slice(start, breakAt)));
		start = breakAt;
		while (start < units.length && (units[start] as Unit).text === " ") start++;
	}
	if (rows.length === 0) rows.push([]);
	return { rows, indent };
}

function sumWidth(pieces: Piece[]): number {
	let w = 0;
	for (const p of pieces) w += p.width;
	return w;
}

function position(pieces: Piece[], startX: number): PositionedPiece[] {
	let x = startX;
	const out: PositionedPiece[] = [];
	for (const p of pieces) {
		out.push({ ...p, x });
		x += p.width;
	}
	return out;
}

function ellipsize(pieces: Piece[], maxWidth: number, ellipsis: Piece, fonts: FontManager, fontSize: number) {
	const units = explode(pieces, fonts, fontSize);
	let width = 0;
	let end = 0;
	while (end < units.length && width + (units[end] as Unit).width + ellipsis.width <= maxWidth) {
		width += (units[end] as Unit).width;
		end++;
	}
	return [...implode(units.slice(0, end)), ellipsis];
}

function cornerRadius(corners: CornerRadius, fs: number): number {
	switch (corners) {
		case "none":
			return 0;
		case "small":
			return Math.max(3, round(fs * 0.35));
		case "large":
			return Math.min(32, Math.max(10, round(fs * 1.25)));
		default:
			return Math.min(18, Math.max(6, round(fs * 0.75)));
	}
}

export function layoutCode(input: LayoutInput, fonts: FontManager): CodeLayout {
	const fs = input.fontSize;
	const cell = fonts.cellWidth * fs;
	const lineHeight = Math.round(fs * input.lineSpacing * 2) / 2;
	const m = fonts.main.metrics;
	const ascent = (m.ascender / m.unitsPerEm) * fs;
	const descent = (-m.descender / m.unitsPerEm) * fs;
	const baselineOffset = (lineHeight - (ascent + descent)) / 2 + ascent;

	const sourceLines: Piece[][] = input.lines.map((tokens) =>
		tokens.flatMap((t) => measureText(t.content, styleOf(t, input.foreground), fonts, fs)),
	);
	if (sourceLines.length === 0) sourceLines.push([]);
	const lineWidths = sourceLines.map(sumWidth);
	const longestLine = lineWidths.reduce((a, b) => Math.max(a, b), 0);

	const title = input.title.trim();
	const hasTitleBar = input.windowControls || title !== "";
	const padX = round(fs * 1.45);
	const padTop = hasTitleBar ? round(fs * 0.35) : round(fs * 1.15);
	const padBottom = round(fs * 1.15);
	const titleBarHeight = hasTitleBar ? round(fs * 2.6) : 0;
	const digits = String(sourceLines.length).length;
	const gutter = input.lineNumbers ? digits * cell + round(fs * 1.6) : 0;

	// Title bar geometry
	const dotR = Math.max(4, fs * 0.4);
	/** Centre-to-centre spacing of the window controls. */
	const dotGap = Math.max(dotR * 2 + 4, fs * 1.32);
	const controlsEnd = input.windowControls ? padX + dotR * 2 + dotGap * 2 : 0;
	const titleFont = Math.round(fs * 0.87 * 2) / 2;
	const titleStyle: TextStyle = { color: input.foreground, bold: false, italic: false, underline: false, strike: false };
	let titlePieces = title ? measureText(title, titleStyle, fonts, titleFont) : [];
	const titleWidth = sumWidth(titlePieces);
	const titleSide = input.windowControls ? controlsEnd + fs * 0.9 : padX;
	const minForControls = input.windowControls ? controlsEnd + padX : 0;
	const minForTitle = title ? titleSide * 2 + titleWidth : 0;
	const minWindow = Math.max(round(fs * 18), minForControls);

	let windowWidth: number;
	let availableWidth: number | undefined;
	const widenedFor = { minWidth: false, longLine: false };
	let wrappedLines = 0;
	const visual: VisualLine[] = [];

	const pushUnwrapped = () => {
		sourceLines.forEach((pieces, i) => visual.push({ lineNumber: i + 1, pieces: position(pieces, 0) }));
	};

	const naturalWidth = 2 * padX + gutter + longestLine;
	if (input.targetWidth === undefined) {
		windowWidth = Math.max(naturalWidth, minWindow, minForTitle);
		pushUnwrapped();
	} else {
		let fixed = input.targetWidth - 2 * input.padding;
		const minUseful = Math.max(2 * padX + gutter + cell * 12, minForControls);
		if (fixed < minUseful) {
			fixed = minUseful;
			widenedFor.minWidth = true;
		}
		availableWidth = fixed - 2 * padX - gutter;
		if (input.wrap) {
			sourceLines.forEach((pieces, i) => {
				const width = lineWidths[i] ?? 0;
				if (width <= (availableWidth as number) + 0.01) {
					visual.push({ lineNumber: i + 1, pieces: position(pieces, 0) });
					return;
				}
				wrappedLines++;
				const { rows, indent } = wrapLine(pieces, availableWidth as number, fonts, fs);
				rows.forEach((row, r) =>
					visual.push({ lineNumber: r === 0 ? i + 1 : undefined, pieces: position(row, r === 0 ? 0 : indent) }),
				);
			});
			windowWidth = fixed;
		} else {
			pushUnwrapped();
			if (longestLine > availableWidth + 0.01) {
				windowWidth = naturalWidth;
				widenedFor.longLine = true;
			} else {
				windowWidth = fixed;
			}
		}
	}
	windowWidth = Math.ceil(windowWidth);

	let titleTruncated = false;
	if (title) {
		const room = windowWidth - titleSide * 2;
		if (titleWidth > room) {
			const ell = measureText("…", titleStyle, fonts, titleFont);
			titlePieces = ellipsize(titlePieces, Math.max(0, room), ell[0] as Piece, fonts, titleFont);
			titleTruncated = true;
		}
	}

	const padding = input.padding;
	const contentHeight = visual.length * lineHeight;
	const windowHeight = titleBarHeight + padTop + contentHeight + padBottom;
	const width = windowWidth + 2 * padding;
	const height = Math.ceil(windowHeight + 2 * padding);

	const usedFallbacks = new Set<LoadedFallback>();
	let usesEmoji = false;
	const scan = (pieces: Piece[]) => {
		for (const p of pieces) {
			if (p.emoji) usesEmoji = true;
			else if (typeof p.font === "object") usedFallbacks.add(p.font);
		}
	};
	for (const line of visual) scan(line.pieces);
	scan(titlePieces);

	let titleBar: CodeLayout["titleBar"];
	if (hasTitleBar) {
		const cy = padding + titleBarHeight / 2 + fs * 0.1;
		const controls = input.windowControls
			? [0, 1, 2].map((i) => ({ cx: padding + padX + dotR + i * dotGap, cy, r: dotR }))
			: [];
		let titleInfo: NonNullable<CodeLayout["titleBar"]>["title"];
		if (title) {
			const tw = sumWidth(titlePieces);
			const tx = padding + (windowWidth - tw) / 2;
			const tAscent = (m.ascender / m.unitsPerEm) * titleFont;
			const tDescent = (-m.descender / m.unitsPerEm) * titleFont;
			titleInfo = {
				x: tx,
				baseline: cy + (tAscent - tDescent) / 2,
				fontSize: titleFont,
				pieces: position(titlePieces, 0),
			};
		}
		titleBar = { height: titleBarHeight, controls, title: titleInfo };
	}

	return {
		width,
		height,
		fontSize: fs,
		cellWidth: cell,
		lineHeight,
		baselineOffset,
		window: {
			x: padding,
			y: padding,
			width: windowWidth,
			height: height - 2 * padding,
			radius: cornerRadius(input.corners, fs),
		},
		titleBar,
		content: { x: padding + padX + gutter, y: padding + titleBarHeight + padTop },
		gutterRight: input.lineNumbers ? padding + padX + digits * cell : undefined,
		lines: visual,
		usedFallbacks,
		usesEmoji,
		longestLine,
		availableWidth,
		widened: widenedFor.minWidth || widenedFor.longLine,
		widenedFor,
		wrappedLines,
		titleTruncated,
	};
}
