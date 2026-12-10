/**
 * Minimal, dependency-free OpenType/TrueType reader.
 *
 * Only what the layout engine needs is parsed: the character map (cmap),
 * horizontal metrics (hhea/hmtx), units per em (head), the family name (name)
 * and which glyph formats the font carries (outlines vs. colour bitmaps).
 * TrueType collections (.ttc) are supported by selecting a face index.
 */

export type SfntTables = Map<string, { offset: number; length: number }>;

export interface FontMetrics {
	unitsPerEm: number;
	ascender: number;
	descender: number;
	lineGap: number;
}

export class SfntFont {
	readonly data: Uint8Array;
	readonly family: string;
	readonly metrics: FontMetrics;
	/** Font has vector outlines (glyf / CFF / CFF2). */
	readonly hasOutlines: boolean;
	/** Font has colour bitmap glyphs in the CBDT/CBLC tables (e.g. Noto Color Emoji). */
	readonly hasCbdt: boolean;
	readonly tables: SfntTables;
	readonly faceOffset: number;

	private readonly view: DataView;
	private readonly advances: Uint16Array;
	private readonly cmapLookup: (cp: number) => number;
	private readonly glyphCache = new Map<number, number>();

	constructor(data: Uint8Array, faceIndex = 0) {
		this.data = data;
		this.view = new DataView(data.buffer, data.byteOffset, data.byteLength);
		this.faceOffset = resolveFaceOffset(this.view, faceIndex);
		this.tables = readTableDirectory(this.view, this.faceOffset);

		const head = this.requireTable("head");
		const unitsPerEm = this.view.getUint16(head.offset + 18);

		const hhea = this.requireTable("hhea");
		const ascender = this.view.getInt16(hhea.offset + 4);
		const descender = this.view.getInt16(hhea.offset + 6);
		const lineGap = this.view.getInt16(hhea.offset + 8);
		const numberOfHMetrics = this.view.getUint16(hhea.offset + 34);

		const maxp = this.requireTable("maxp");
		const numGlyphs = this.view.getUint16(maxp.offset + 4);

		this.metrics = { unitsPerEm, ascender, descender, lineGap };
		this.advances = readAdvances(this.view, this.requireTable("hmtx").offset, numberOfHMetrics, numGlyphs);
		this.cmapLookup = buildCmapLookup(this.view, this.requireTable("cmap").offset);
		this.family = readFamilyName(this.view, this.tables.get("name")?.offset) ?? "Unknown";
		this.hasOutlines = this.tables.has("glyf") || this.tables.has("CFF ") || this.tables.has("CFF2");
		this.hasCbdt = this.tables.has("CBDT") && this.tables.has("CBLC");
	}

	/** Glyph id for a code point, 0 (.notdef) when missing. */
	glyphId(codePoint: number): number {
		let gid = this.glyphCache.get(codePoint);
		if (gid === undefined) {
			gid = this.cmapLookup(codePoint);
			this.glyphCache.set(codePoint, gid);
		}
		return gid;
	}

	hasGlyph(codePoint: number): boolean {
		return this.glyphId(codePoint) !== 0;
	}

	/** Advance width of a glyph in font units. */
	advanceOfGlyph(gid: number): number {
		if (this.advances.length === 0) return this.metrics.unitsPerEm / 2;
		return this.advances[Math.min(gid, this.advances.length - 1)] ?? 0;
	}

	/** Advance width of a code point in em units (1 = font size). */
	advanceEm(codePoint: number): number {
		return this.advanceOfGlyph(this.glyphId(codePoint)) / this.metrics.unitsPerEm;
	}

	table(tag: string): { offset: number; length: number } | undefined {
		return this.tables.get(tag);
	}

	get dataView(): DataView {
		return this.view;
	}

	private requireTable(tag: string) {
		const t = this.tables.get(tag);
		if (!t) throw new Error(`Font "${tag}" table missing`);
		return t;
	}
}

function tagAt(view: DataView, offset: number): string {
	return String.fromCharCode(
		view.getUint8(offset),
		view.getUint8(offset + 1),
		view.getUint8(offset + 2),
		view.getUint8(offset + 3),
	);
}

function resolveFaceOffset(view: DataView, faceIndex: number): number {
	if (view.byteLength < 12) throw new Error("Not a font file");
	if (tagAt(view, 0) !== "ttcf") return 0;
	const numFonts = view.getUint32(8);
	const index = Math.max(0, Math.min(faceIndex, numFonts - 1));
	return view.getUint32(12 + index * 4);
}

function readTableDirectory(view: DataView, faceOffset: number): SfntTables {
	const sfntVersion = view.getUint32(faceOffset);
	const valid = sfntVersion === 0x00010000 || sfntVersion === 0x4f54544f || sfntVersion === 0x74727565;
	if (!valid) throw new Error("Unsupported font format (expected TrueType/OpenType)");
	const numTables = view.getUint16(faceOffset + 4);
	const tables: SfntTables = new Map();
	for (let i = 0; i < numTables; i++) {
		const rec = faceOffset + 12 + i * 16;
		tables.set(tagAt(view, rec), { offset: view.getUint32(rec + 8), length: view.getUint32(rec + 12) });
	}
	return tables;
}

function readAdvances(view: DataView, offset: number, numberOfHMetrics: number, numGlyphs: number): Uint16Array {
	const advances = new Uint16Array(Math.max(numGlyphs, numberOfHMetrics));
	let last = 0;
	for (let i = 0; i < numberOfHMetrics; i++) {
		last = view.getUint16(offset + i * 4);
		advances[i] = last;
	}
	// Glyphs beyond numberOfHMetrics reuse the last advance (monospace fonts rely on this).
	for (let i = numberOfHMetrics; i < advances.length; i++) advances[i] = last;
	return advances;
}

function buildCmapLookup(view: DataView, cmapOffset: number): (cp: number) => number {
	const numTables = view.getUint16(cmapOffset + 2);
	let best: { score: number; offset: number } | undefined;
	for (let i = 0; i < numTables; i++) {
		const rec = cmapOffset + 4 + i * 8;
		const platformId = view.getUint16(rec);
		const encodingId = view.getUint16(rec + 2);
		const subOffset = cmapOffset + view.getUint32(rec + 4);
		const format = view.getUint16(subOffset);
		let score = 0;
		if (format === 12 && (platformId === 3 || platformId === 0)) score = 4;
		else if (format === 4 && platformId === 3 && (encodingId === 1 || encodingId === 10)) score = 3;
		else if (format === 4 && platformId === 0) score = 2;
		if (score > 0 && (!best || score > best.score)) best = { score, offset: subOffset };
	}
	if (!best) return () => 0;
	const sub = best.offset;
	const format = view.getUint16(sub);
	return format === 12 ? cmapFormat12(view, sub) : cmapFormat4(view, sub);
}

function cmapFormat4(view: DataView, sub: number): (cp: number) => number {
	const segCountX2 = view.getUint16(sub + 6);
	const segCount = segCountX2 / 2;
	const endCodes = sub + 14;
	const startCodes = endCodes + segCountX2 + 2;
	const idDeltas = startCodes + segCountX2;
	const idRangeOffsets = idDeltas + segCountX2;
	return (cp) => {
		if (cp > 0xffff) return 0;
		let lo = 0;
		let hi = segCount - 1;
		while (lo <= hi) {
			const mid = (lo + hi) >> 1;
			const end = view.getUint16(endCodes + mid * 2);
			if (cp > end) {
				lo = mid + 1;
				continue;
			}
			const start = view.getUint16(startCodes + mid * 2);
			if (cp < start) {
				hi = mid - 1;
				continue;
			}
			const delta = view.getInt16(idDeltas + mid * 2);
			const rangeOffsetPos = idRangeOffsets + mid * 2;
			const rangeOffset = view.getUint16(rangeOffsetPos);
			if (rangeOffset === 0) return (cp + delta) & 0xffff;
			const glyphPos = rangeOffsetPos + rangeOffset + (cp - start) * 2;
			if (glyphPos + 2 > view.byteLength) return 0;
			const gid = view.getUint16(glyphPos);
			return gid === 0 ? 0 : (gid + delta) & 0xffff;
		}
		return 0;
	};
}

function cmapFormat12(view: DataView, sub: number): (cp: number) => number {
	const numGroups = view.getUint32(sub + 12);
	const groups = sub + 16;
	return (cp) => {
		let lo = 0;
		let hi = numGroups - 1;
		while (lo <= hi) {
			const mid = (lo + hi) >> 1;
			const g = groups + mid * 12;
			const start = view.getUint32(g);
			const end = view.getUint32(g + 4);
			if (cp < start) hi = mid - 1;
			else if (cp > end) lo = mid + 1;
			else return view.getUint32(g + 8) + (cp - start);
		}
		return 0;
	};
}

function readFamilyName(view: DataView, nameOffset: number | undefined): string | undefined {
	if (nameOffset === undefined) return undefined;
	const count = view.getUint16(nameOffset + 2);
	const stringOffset = nameOffset + view.getUint16(nameOffset + 4);
	const candidates: { priority: number; value: string }[] = [];
	for (let i = 0; i < count; i++) {
		const rec = nameOffset + 6 + i * 12;
		const platformId = view.getUint16(rec);
		const encodingId = view.getUint16(rec + 2);
		const languageId = view.getUint16(rec + 4);
		const nameId = view.getUint16(rec + 6);
		const length = view.getUint16(rec + 8);
		const offset = stringOffset + view.getUint16(rec + 10);
		// fontdb (used by resvg) prefers the typographic family (16), then the legacy family (1).
		if (nameId !== 1 && nameId !== 16) continue;
		let value: string | undefined;
		if (platformId === 3 || platformId === 0) {
			let s = "";
			for (let j = 0; j + 1 < length; j += 2) s += String.fromCharCode(view.getUint16(offset + j));
			value = s;
		} else if (platformId === 1 && encodingId === 0) {
			let s = "";
			for (let j = 0; j < length; j++) s += String.fromCharCode(view.getUint8(offset + j));
			value = s;
		}
		if (!value) continue;
		const english = platformId === 1 ? languageId === 0 : languageId === 0x409;
		const priority = (nameId === 16 ? 10 : 0) + (english ? 5 : 0) + (platformId === 3 ? 1 : 0);
		candidates.push({ priority, value });
	}
	candidates.sort((a, b) => b.priority - a.priority);
	return candidates[0]?.value;
}
