/**
 * Font loading, Unicode coverage and fallback discovery.
 *
 * One FontManager per bundled code font (see catalog.ts). Each font covers Latin
 * and usually Greek, Cyrillic and many symbols. For anything else (CJK, Arabic,
 * emoji, Nerd Font icons, ...) system fonts are located on demand through
 * fontconfig (`fc-match`) — a local lookup, no network — and handed to resvg as
 * raw buffers, because WebAssembly cannot see system fonts.
 */
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { type BundledFont, FACE_STYLES, type FaceStyle } from "./catalog";
import { EmojiFont } from "./emoji";
import { SfntFont } from "./sfnt";

/** How one text style (regular/bold/italic/bold italic) is drawn with this font. */
export interface FaceInfo {
	/** Family name resvg must be asked for to get this face. */
	family: string;
	/** The font has no bold face for this style: thicken the outlines. */
	syntheticBold: boolean;
	/** The font has no italic face for this style: slant the upright glyphs. */
	syntheticItalic: boolean;
}

/** Safety limits for fallback discovery. Lookups are counted per render; fonts and bytes are what stays loaded. */
const MAX_FALLBACK_LOOKUPS = 64;
/** Distinct emoji tried when searching for a colour emoji font (per render / in total). */
const MAX_EMOJI_SAMPLES = 3;
const MAX_EMOJI_ATTEMPTS = 16;
const MAX_FALLBACK_FONTS = 8;
const MAX_FALLBACK_BYTES = 160 * 1024 * 1024;
const FC_TIMEOUT_MS = 3000;

export type ClusterFontKind = "main" | "fallback" | "emoji" | "missing";

export interface ClusterInfo {
	kind: ClusterFontKind;
	/** Width in em units (multiply by font size). */
	width: number;
	/** Fallback face used for this cluster ("fallback" kind only). */
	fallback?: LoadedFallback;
	/** Emoji glyph ids ("emoji" kind only). */
	emojiGlyphs?: number[];
}

export interface LoadedFallback {
	id: number;
	family: string;
	file: string;
	font: SfntFont;
	buffer: Uint8Array;
}

// Characters that never take horizontal space on their own.
const ZERO_WIDTH = /^[\p{Mn}\p{Me}​-‏⁠︀-️\u{e0100}-\u{e01ef}]$/u;
const EMOJI_CLUSTER = /\p{Emoji_Presentation}|\p{Extended_Pictographic}️|^[#*0-9]️?⃣$|\p{Regional_Indicator}/u;
const PRINTABLE_ASCII = /^[\x20-\x7e]*$/;

let segmenter: Intl.Segmenter | undefined;
export function graphemes(text: string): string[] {
	if (PRINTABLE_ASCII.test(text)) return text.split("");
	segmenter ??= new Intl.Segmenter(undefined, { granularity: "grapheme" });
	const out: string[] = [];
	for (const s of segmenter.segment(text)) out.push(s.segment);
	return out;
}

export function isEmojiCluster(cluster: string): boolean {
	return EMOJI_CLUSTER.test(cluster);
}

export class FontManager {
	/** Display name, e.g. "JetBrains Mono". */
	readonly title: string;
	/** Family name of the regular face; the default family of every SVG text. */
	readonly family: string;
	readonly main: SfntFont;
	readonly mainBuffers: Uint8Array[];
	readonly faces: Record<FaceStyle, FaceInfo>;
	/** Advance of every glyph in the monospace font, in em. */
	readonly cellWidth: number;

	private readonly fallbacks: LoadedFallback[] = [];
	private emoji: EmojiFont | undefined;
	private readonly emojiTried = new Set<number>();
	private readonly lookedUp = new Map<number, LoadedFallback | null>();
	private readonly clusterCache = new Map<string, ClusterInfo>();
	private fallbackBytes = 0;
	private lookups = 0;
	private fontconfigAvailable = true;
	/** Serialises coverage + layout so one render never prunes fallbacks another is about to use. */
	private queue: Promise<unknown> = Promise.resolve();

	private constructor(title: string, loaded: Partial<Record<FaceStyle, { font: SfntFont; buffer: Uint8Array }>>) {
		const regular = loaded.regular;
		if (!regular) throw new Error(`${title} has no regular face`);
		this.title = title;
		this.main = regular.font;
		this.family = regular.font.family;
		this.mainBuffers = FACE_STYLES.flatMap((s) => (loaded[s] ? [loaded[s].buffer] : []));
		this.cellWidth = regular.font.advanceEm(0x30);
		const family = (s: FaceStyle) => loaded[s]?.font.family;
		const bold = family("bold");
		const italic = family("italic");
		this.faces = {
			regular: { family: this.family, syntheticBold: false, syntheticItalic: false },
			bold: { family: bold ?? this.family, syntheticBold: !bold, syntheticItalic: false },
			italic: { family: italic ?? this.family, syntheticBold: false, syntheticItalic: !italic },
			boldItalic: family("boldItalic")
				? { family: family("boldItalic") as string, syntheticBold: false, syntheticItalic: false }
				: bold
					? { family: bold, syntheticBold: false, syntheticItalic: true }
					: { family: italic ?? this.family, syntheticBold: true, syntheticItalic: !italic },
		};
	}

	/** Load a bundled font from `<fontRoot>/<id>/`. */
	static async load(fontRoot: string, font: BundledFont): Promise<FontManager> {
		const loaded: Partial<Record<FaceStyle, { font: SfntFont; buffer: Uint8Array }>> = {};
		await Promise.all(
			FACE_STYLES.map(async (style) => {
				const file = font.files[style as keyof BundledFont["files"]];
				if (!file) return;
				const buffer = new Uint8Array(await readFile(path.join(fontRoot, font.id, file)));
				loaded[style] = { font: new SfntFont(buffer), buffer };
			}),
		);
		return new FontManager(font.title, loaded);
	}

	get emojiFont(): EmojiFont | undefined {
		return this.emoji;
	}

	/**
	 * Run `ensureCoverage(text)` and then `use` (which lays out with the loaded
	 * fallbacks) as one exclusive step, so concurrent renders on this manager
	 * cannot prune each other's fallbacks in between.
	 */
	withCoverage<T>(text: string, use: (missing: number[]) => T): Promise<T> {
		const run = this.queue.then(async () => use(await this.ensureCoverage(text)));
		this.queue = run.catch(() => undefined);
		return run;
	}

	/**
	 * Make sure every character in `text` has the best available font loaded.
	 * Returns the code points that no installed font can display.
	 * Concurrent callers must go through `withCoverage`.
	 */
	private async ensureCoverage(text: string): Promise<number[]> {
		if (PRINTABLE_ASCII.test(text.replace(/\n/g, ""))) return [];
		this.lookups = 0;
		const needEmoji: string[] = [];
		const uncovered = new Set<number>();
		const seenClusters = new Set<string>();
		for (const line of text.split("\n")) {
			if (PRINTABLE_ASCII.test(line)) continue;
			for (const cluster of graphemes(line)) {
				if (cluster.length === 1 && cluster.charCodeAt(0) < 0x7f) continue;
				if (seenClusters.has(cluster)) continue;
				seenClusters.add(cluster);
				if (isEmojiCluster(cluster)) {
					needEmoji.push(cluster);
					continue;
				}
				for (const ch of cluster) {
					if (ZERO_WIDTH.test(ch)) continue;
					const cp = ch.codePointAt(0) ?? 0;
					if (!this.main.hasGlyph(cp)) uncovered.add(cp);
				}
			}
		}

		// Keep memory bounded without capping the session: when the fallback set
		// is full, drop fallbacks this text does not need and look them up again later.
		if (this.fallbacks.length >= MAX_FALLBACK_FONTS || this.fallbackBytes >= MAX_FALLBACK_BYTES / 2) {
			this.pruneFallbacks(uncovered);
		}

		if (needEmoji.length > 0) await this.ensureEmojiFont(needEmoji);

		const missing = new Set<number>();
		for (const cp of uncovered) {
			if (this.fallbacks.some((f) => f.font.hasGlyph(cp))) continue;
			const found = await this.lookupFallback(cp);
			if (!found) missing.add(cp);
		}
		// Emoji the colour font cannot draw fall back to regular glyph lookup.
		for (const cluster of needEmoji) {
			if (this.emoji?.glyphsForCluster(cluster)) continue;
			for (const ch of cluster) {
				const cp = ch.codePointAt(0) ?? 0;
				if (ZERO_WIDTH.test(ch) || cp === 0x200d || this.main.hasGlyph(cp)) continue;
				if (this.fallbacks.some((f) => f.font.hasGlyph(cp))) continue;
				if (!(await this.lookupFallback(cp))) missing.add(cp);
			}
		}
		this.clusterCache.clear();
		return [...missing];
	}

	/** Font and width for one grapheme cluster. Call within `withCoverage`. */
	resolveCluster(cluster: string): ClusterInfo {
		const cached = this.clusterCache.get(cluster);
		if (cached) return cached;
		const info = this.computeCluster(cluster);
		if (this.clusterCache.size > 20000) this.clusterCache.clear();
		this.clusterCache.set(cluster, info);
		return info;
	}

	/** Buffers resvg needs to draw text that uses the given fallbacks. */
	fontBuffers(usedFallbacks: Iterable<LoadedFallback>): Uint8Array[] {
		const out = [...this.mainBuffers];
		for (const f of usedFallbacks) out.push(f.buffer);
		return out;
	}

	private computeCluster(cluster: string): ClusterInfo {
		if (isEmojiCluster(cluster) && this.emoji) {
			const glyphs = this.emoji.glyphsForCluster(cluster);
			if (glyphs && glyphs.length > 0) {
				let width = 0;
				for (const g of glyphs) width += this.emoji.glyph(g)?.advance ?? 0;
				return { kind: "emoji", width, emojiGlyphs: glyphs };
			}
		}
		const base: number[] = [];
		for (const ch of cluster) {
			if (ZERO_WIDTH.test(ch) || ch === "‍") continue;
			base.push(ch.codePointAt(0) ?? 0);
		}
		if (base.length === 0) return { kind: "main", width: 0 };
		if (base.every((cp) => this.main.hasGlyph(cp))) {
			let width = 0;
			for (const cp of base) width += this.main.advanceEm(cp);
			return { kind: "main", width };
		}
		for (const fb of this.fallbacks) {
			if (base.every((cp) => fb.font.hasGlyph(cp) || this.main.hasGlyph(cp))) {
				let width = 0;
				for (const cp of base) width += fb.font.hasGlyph(cp) ? fb.font.advanceEm(cp) : this.main.advanceEm(cp);
				return { kind: "fallback", width, fallback: fb };
			}
		}
		// Nothing can draw it: render the main font's .notdef box ("tofu") so the
		// character is visibly present instead of silently disappearing.
		const notdef = this.main.advanceOfGlyph(0) / this.main.metrics.unitsPerEm || this.cellWidth;
		return { kind: "missing", width: base.length * notdef };
	}

	/**
	 * Find a colour emoji font. A failed attempt (an emoji the installed font
	 * lacks, a slow fc-match) is not final: other emoji are tried later, up to a
	 * total budget so a system without emoji fonts does not spawn fc-match forever.
	 */
	private async ensureEmojiFont(clusters: string[]): Promise<void> {
		let tried = 0;
		for (const cluster of clusters) {
			if (this.emoji || tried >= MAX_EMOJI_SAMPLES || this.emojiTried.size >= MAX_EMOJI_ATTEMPTS) return;
			const cp = cluster.codePointAt(0) ?? 0x1f600;
			if (this.emojiTried.has(cp)) continue;
			this.emojiTried.add(cp);
			tried++;
			const match = await fcMatch(`emoji:color=true:charset=${cp.toString(16)}`).catch(() => undefined);
			if (!match) continue;
			try {
				const buffer = new Uint8Array(await readFile(match.file));
				const font = new SfntFont(buffer, match.index);
				if (font.hasCbdt && font.hasGlyph(cp)) this.emoji = new EmojiFont(font);
				else if (font.hasOutlines && font.hasGlyph(cp) && !this.fallbacks.some((f) => f.file === match.file)) {
					this.addFallback(match.file, font, buffer);
				}
			} catch {
				// Unreadable or unsupported emoji font: try another emoji next time.
			}
		}
	}

	/** Drop loaded fallbacks that cover none of `needed`; forget cached lookups that pointed at them. */
	private pruneFallbacks(needed: Set<number>): void {
		const keep = this.fallbacks.filter((f) => [...needed].some((cp) => f.font.hasGlyph(cp)));
		if (keep.length === this.fallbacks.length) return;
		this.fallbacks.length = 0;
		this.fallbacks.push(...keep);
		this.fallbackBytes = keep.reduce((sum, f) => sum + f.buffer.byteLength, 0);
		// Also forget misses: some may have been refused only because the byte budget was full.
		for (const [cp, fb] of this.lookedUp) if (!fb || !keep.includes(fb)) this.lookedUp.delete(cp);
	}

	private async lookupFallback(cp: number): Promise<LoadedFallback | undefined> {
		if (this.lookedUp.has(cp)) return this.lookedUp.get(cp) ?? undefined;
		if (!this.fontconfigAvailable || this.lookups >= MAX_FALLBACK_LOOKUPS) return undefined;
		if (this.fallbacks.length >= MAX_FALLBACK_FONTS) return undefined;
		this.lookups++;
		let result: LoadedFallback | undefined;
		try {
			const match = await fcMatch(`monospace:charset=${cp.toString(16)}`);
			if (match) {
				const existing = this.fallbacks.find((f) => f.file === match.file && f.font.hasGlyph(cp));
				if (existing) result = existing;
				else {
					const buffer = new Uint8Array(await readFile(match.file));
					if (this.fallbackBytes + buffer.byteLength <= MAX_FALLBACK_BYTES) {
						const font = new SfntFont(buffer, match.index);
						if (font.hasOutlines && font.hasGlyph(cp)) result = this.addFallback(match.file, font, buffer);
					}
				}
			}
		} catch (error) {
			if ((error as NodeJS.ErrnoException)?.code === "ENOENT") this.fontconfigAvailable = false;
		}
		this.lookedUp.set(cp, result ?? null);
		return result;
	}

	private nextFallbackId = 0;

	private addFallback(file: string, font: SfntFont, buffer: Uint8Array): LoadedFallback {
		const fb: LoadedFallback = { id: this.nextFallbackId++, family: font.family, file, font, buffer };
		this.fallbacks.push(fb);
		this.fallbackBytes += buffer.byteLength;
		return fb;
	}
}

function fcMatch(pattern: string): Promise<{ file: string; index: number } | undefined> {
	return new Promise((resolve, reject) => {
		execFile(
			"fc-match",
			["--format", "%{file}\n%{index}", pattern],
			{ timeout: FC_TIMEOUT_MS, encoding: "utf8" },
			(error, stdout) => {
				if (error) return reject(error);
				const [file, index] = stdout.split("\n");
				if (!file) return resolve(undefined);
				resolve({ file, index: Number.parseInt(index ?? "0", 10) || 0 });
			},
		);
	});
}
