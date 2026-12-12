/**
 * Colour emoji support for bitmap (CBDT/CBLC) emoji fonts such as Noto Color Emoji.
 *
 * resvg cannot draw CBDT glyphs, so emoji are rendered as embedded PNG <image>
 * elements instead. Multi-code-point sequences (ZWJ families, skin tones, flags,
 * keycaps) are resolved through the font's GSUB ligature lookups.
 */
import type { SfntFont } from "./sfnt";

export interface EmojiGlyph {
	/** PNG bytes of the bitmap strike. */
	png: Uint8Array;
	/** All metrics below are in em units (multiply by font size). */
	width: number;
	height: number;
	bearingX: number;
	/** Distance from the baseline up to the top of the bitmap. */
	bearingY: number;
	advance: number;
}

interface Strike {
	ppem: number;
	indexSubTableArrayOffset: number;
	numberOfIndexSubTables: number;
}

interface LigatureLookup {
	/** first glyph -> candidate ligatures (components after the first glyph). */
	byFirst: Map<number, { components: number[]; glyph: number }[]>;
}

const VS16 = 0xfe0f;

export class EmojiFont {
	readonly font: SfntFont;
	private readonly view: DataView;
	private readonly cblc: number;
	private readonly cbdt: number;
	private readonly strike: Strike | undefined;
	private ligatures: LigatureLookup[] | undefined;
	private readonly glyphCache = new Map<number, EmojiGlyph | null>();

	constructor(font: SfntFont) {
		this.font = font;
		this.view = font.dataView;
		const cblc = font.table("CBLC");
		const cbdt = font.table("CBDT");
		if (!cblc || !cbdt) throw new Error("Font has no CBDT/CBLC tables");
		this.cblc = cblc.offset;
		this.cbdt = cbdt.offset;
		this.strike = this.pickStrike();
	}

	/**
	 * Resolve a grapheme cluster to emoji glyph ids using cmap + GSUB ligatures.
	 * Returns undefined when the font cannot draw the cluster.
	 */
	glyphsForCluster(cluster: string): number[] | undefined {
		const cps = Array.from(cluster, (c) => c.codePointAt(0) ?? 0);
		const attempt = (codePoints: number[]) => {
			const gids = codePoints.map((cp) => this.font.glyphId(cp));
			if (gids.some((g) => g === 0)) return undefined;
			const result = this.applyLigatures(gids);
			return result.every((g) => this.glyph(g) !== undefined || this.font.advanceOfGlyph(g) === 0)
				? result.filter((g) => this.glyph(g) !== undefined)
				: undefined;
		};
		// Try the exact sequence first, then without emoji variation selectors
		// (fonts differ in whether VS16 participates in their ligatures).
		const exact = attempt(cps);
		if (exact && exact.length > 0) return exact;
		const stripped = cps.filter((cp) => cp !== VS16);
		if (stripped.length !== cps.length) {
			const r = attempt(stripped);
			if (r && r.length > 0) return r;
		}
		return undefined;
	}

	/** Bitmap and metrics of a glyph (cached). */
	glyph(gid: number): EmojiGlyph | undefined {
		const cached = this.glyphCache.get(gid);
		if (cached !== undefined) return cached ?? undefined;
		let result: EmojiGlyph | undefined;
		try {
			result = this.readGlyph(gid);
		} catch {
			result = undefined;
		}
		this.glyphCache.set(gid, result ?? null);
		return result;
	}

	private pickStrike(): Strike | undefined {
		const v = this.view;
		const numSizes = v.getUint32(this.cblc + 4);
		let best: Strike | undefined;
		for (let i = 0; i < numSizes; i++) {
			const rec = this.cblc + 8 + i * 48;
			const strike: Strike = {
				indexSubTableArrayOffset: v.getUint32(rec),
				numberOfIndexSubTables: v.getUint32(rec + 8),
				ppem: v.getUint8(rec + 45),
			};
			// Prefer the largest strike: it is downscaled for crisp results.
			if (!best || strike.ppem > best.ppem) best = strike;
		}
		return best;
	}

	private readGlyph(gid: number): EmojiGlyph | undefined {
		const strike = this.strike;
		if (!strike) return undefined;
		const v = this.view;
		const arrayStart = this.cblc + strike.indexSubTableArrayOffset;
		for (let i = 0; i < strike.numberOfIndexSubTables; i++) {
			const entry = arrayStart + i * 8;
			const first = v.getUint16(entry);
			const last = v.getUint16(entry + 2);
			if (gid < first || gid > last) continue;
			const sub = arrayStart + v.getUint32(entry + 4);
			const indexFormat = v.getUint16(sub);
			const imageFormat = v.getUint16(sub + 2);
			const imageDataOffset = this.cbdt + v.getUint32(sub + 4);
			let start: number | undefined;
			let end: number | undefined;
			let bigMetricsAt: number | undefined;
			switch (indexFormat) {
				case 1: {
					start = v.getUint32(sub + 8 + (gid - first) * 4);
					end = v.getUint32(sub + 8 + (gid - first + 1) * 4);
					break;
				}
				case 3: {
					start = v.getUint16(sub + 8 + (gid - first) * 2);
					end = v.getUint16(sub + 8 + (gid - first + 1) * 2);
					break;
				}
				case 2: {
					const imageSize = v.getUint32(sub + 8);
					bigMetricsAt = sub + 12;
					start = imageSize * (gid - first);
					end = start + imageSize;
					break;
				}
				case 4: {
					const numGlyphs = v.getUint32(sub + 8);
					for (let g = 0; g < numGlyphs; g++) {
						const rec = sub + 12 + g * 4;
						if (v.getUint16(rec) === gid) {
							start = v.getUint16(rec + 2);
							end = v.getUint16(rec + 6);
							break;
						}
					}
					break;
				}
				case 5: {
					const imageSize = v.getUint32(sub + 8);
					bigMetricsAt = sub + 12;
					const numGlyphs = v.getUint32(sub + 20);
					for (let g = 0; g < numGlyphs; g++) {
						if (v.getUint16(sub + 24 + g * 2) === gid) {
							start = imageSize * g;
							end = start + imageSize;
							break;
						}
					}
					break;
				}
				default:
					return undefined;
			}
			if (start === undefined || end === undefined || end <= start) return undefined;
			return this.decodeImage(imageFormat, imageDataOffset + start, bigMetricsAt, strike.ppem, gid);
		}
		return undefined;
	}

	private decodeImage(
		imageFormat: number,
		at: number,
		bigMetricsAt: number | undefined,
		ppem: number,
		gid: number,
	): EmojiGlyph | undefined {
		const v = this.view;
		let height: number;
		let width: number;
		let bearingX: number;
		let bearingY: number;
		let advance: number;
		let dataAt: number;
		if (imageFormat === 17) {
			height = v.getUint8(at);
			width = v.getUint8(at + 1);
			bearingX = v.getInt8(at + 2);
			bearingY = v.getInt8(at + 3);
			advance = v.getUint8(at + 4);
			dataAt = at + 5;
		} else if (imageFormat === 18) {
			height = v.getUint8(at);
			width = v.getUint8(at + 1);
			bearingX = v.getInt8(at + 2);
			bearingY = v.getInt8(at + 3);
			advance = v.getUint8(at + 4);
			dataAt = at + 8;
		} else if (imageFormat === 19 && bigMetricsAt !== undefined) {
			height = v.getUint8(bigMetricsAt);
			width = v.getUint8(bigMetricsAt + 1);
			bearingX = v.getInt8(bigMetricsAt + 2);
			bearingY = v.getInt8(bigMetricsAt + 3);
			advance = v.getUint8(bigMetricsAt + 4);
			dataAt = at;
		} else {
			return undefined;
		}
		const length = v.getUint32(dataAt);
		const pngStart = this.font.data.byteOffset + dataAt + 4;
		if (dataAt + 4 + length > v.byteLength) return undefined;
		const png = new Uint8Array(this.font.data.buffer, pngStart, length);
		// Prefer the hmtx advance (what the font promises to text shapers) when present.
		const hmtxAdvance = this.font.advanceOfGlyph(gid) / this.font.metrics.unitsPerEm;
		return {
			png,
			width: width / ppem,
			height: height / ppem,
			bearingX: bearingX / ppem,
			bearingY: bearingY / ppem,
			advance: hmtxAdvance > 0 ? hmtxAdvance : advance / ppem,
		};
	}

	private applyLigatures(gids: number[]): number[] {
		if (gids.length < 2) return gids;
		const lookups = this.loadLigatures();
		let seq = gids;
		for (const lookup of lookups) {
			const out: number[] = [];
			let i = 0;
			while (i < seq.length) {
				const first = seq[i] as number;
				const candidates = lookup.byFirst.get(first);
				let matched: { glyph: number; length: number } | undefined;
				if (candidates) {
					for (const lig of candidates) {
						const n = lig.components.length;
						if (i + 1 + n > seq.length) continue;
						let ok = true;
						for (let k = 0; k < n; k++) {
							if (seq[i + 1 + k] !== lig.components[k]) {
								ok = false;
								break;
							}
						}
						if (ok && (!matched || n + 1 > matched.length)) matched = { glyph: lig.glyph, length: n + 1 };
					}
				}
				if (matched) {
					out.push(matched.glyph);
					i += matched.length;
				} else {
					out.push(first);
					i += 1;
				}
			}
			seq = out;
			if (seq.length === 1) break;
		}
		return seq;
	}

	private loadLigatures(): LigatureLookup[] {
		if (this.ligatures) return this.ligatures;
		const lookups: LigatureLookup[] = [];
		const gsub = this.font.table("GSUB");
		if (gsub) {
			try {
				const v = this.view;
				const lookupList = gsub.offset + v.getUint16(gsub.offset + 8);
				const lookupCount = v.getUint16(lookupList);
				for (let l = 0; l < lookupCount; l++) {
					const lookup = lookupList + v.getUint16(lookupList + 2 + l * 2);
					const type = v.getUint16(lookup);
					const subCount = v.getUint16(lookup + 4);
					const byFirst = new Map<number, { components: number[]; glyph: number }[]>();
					for (let s = 0; s < subCount; s++) {
						let sub = lookup + v.getUint16(lookup + 6 + s * 2);
						let subType = type;
						if (type === 7) {
							subType = v.getUint16(sub + 2);
							sub = sub + v.getUint32(sub + 4);
						}
						if (subType !== 4) continue;
						this.readLigatureSubtable(sub, byFirst);
					}
					if (byFirst.size > 0) lookups.push({ byFirst });
				}
			} catch {
				// A malformed GSUB only disables sequence support; single emoji still work.
			}
		}
		this.ligatures = lookups;
		return lookups;
	}

	private readLigatureSubtable(sub: number, byFirst: LigatureLookup["byFirst"]) {
		const v = this.view;
		if (v.getUint16(sub) !== 1) return;
		const coverage = readCoverage(v, sub + v.getUint16(sub + 2));
		const setCount = v.getUint16(sub + 4);
		for (let i = 0; i < setCount && i < coverage.length; i++) {
			const first = coverage[i] as number;
			const set = sub + v.getUint16(sub + 6 + i * 2);
			const ligCount = v.getUint16(set);
			let list = byFirst.get(first);
			if (!list) {
				list = [];
				byFirst.set(first, list);
			}
			for (let j = 0; j < ligCount; j++) {
				const lig = set + v.getUint16(set + 2 + j * 2);
				const glyph = v.getUint16(lig);
				const compCount = v.getUint16(lig + 2);
				const components: number[] = [];
				for (let k = 0; k < compCount - 1; k++) components.push(v.getUint16(lig + 4 + k * 2));
				list.push({ components, glyph });
			}
		}
	}
}

function readCoverage(v: DataView, at: number): number[] {
	const format = v.getUint16(at);
	const glyphs: number[] = [];
	if (format === 1) {
		const count = v.getUint16(at + 2);
		for (let i = 0; i < count; i++) glyphs.push(v.getUint16(at + 4 + i * 2));
	} else if (format === 2) {
		const count = v.getUint16(at + 2);
		const ranges: [number, number, number][] = [];
		for (let i = 0; i < count; i++) {
			const r = at + 4 + i * 6;
			ranges.push([v.getUint16(r), v.getUint16(r + 2), v.getUint16(r + 4)]);
		}
		ranges.sort((a, b) => a[2] - b[2]);
		for (const [start, end] of ranges) for (let g = start; g <= end; g++) glyphs.push(g);
	}
	return glyphs;
}
