/**
 * Rendering pipeline: code → (detect) → Shiki tokens → layout → SVG → PNG/SVG.
 * One engine per extension worker; fonts, grammars and WASM are reused.
 */
import path from "node:path";
import { assertCodeSize, normalizeCode, normalizeTitle } from "./code";
import { detectLanguage } from "./detect-language";
import { DEFAULT_FONT_ID, getBundledFont } from "./fonts/catalog";
import { FontManager } from "./fonts/font-manager";
import { highlight, themeName } from "./highlighter";
import { AUTO_LANGUAGE, getLanguage, PLAIN_TEXT } from "./languages";
import { layoutCode } from "./layout";
import { fmt } from "./limits";
import { initRasterizer, outlineSvg, type RasterResult, renderPng } from "./rasterize";
import {
	type Appearance,
	DEFAULT_STYLE,
	frameParams,
	LINE_SPACING_FACTORS,
	type StyleOptions,
	targetWidth,
} from "./settings";
import { buildSvg } from "./svg";
import { getThemeFamily } from "./themes";

export interface RenderRequest {
	code: string;
	title: string;
	/** Shiki language id or "auto". */
	language: string;
	appearance: Appearance;
	/** Typography and window style (extension preferences); defaults when omitted. */
	style?: StyleOptions;
	tabSize: number;
}

export interface PreparedImage {
	svg: string;
	/** Logical size (1×). */
	width: number;
	height: number;
	fontBuffers: Uint8Array[];
	/** Default font family the SVG text is set in. */
	fontFamily: string;
	/** Display name of the code font. */
	fontTitle: string;
	/** Language actually used for highlighting. */
	language: string;
	/** Code after normalisation (what is drawn). */
	code: string;
	/** User-facing remarks about the result (never silent changes). */
	notes: string[];
	widened: boolean;
	wrappedLines: number;
	longestLine: number;
	missingGlyphs: number[];
}

/** Font managers kept in memory (each holds the font files and discovered fallbacks). */
const MAX_LOADED_FONTS = 3;

export class CodeImageEngine {
	private readonly detectCache = new Map<string, string>();
	private readonly fontCache = new Map<string, Promise<FontManager>>();

	private constructor(private readonly fontRoot: string) {}

	/** Load the WASM rasteriser and the given (or default) font. */
	static async create(assetsPath: string, fontId: string = DEFAULT_FONT_ID): Promise<CodeImageEngine> {
		const engine = new CodeImageEngine(path.join(assetsPath, "fonts"));
		await Promise.all([engine.fonts(fontId), initRasterizer(path.join(assetsPath, "resvg.wasm"))]);
		return engine;
	}

	/** Font manager for a bundled font id; unknown ids use the default font. */
	fonts(fontId: string): Promise<FontManager> {
		const font = getBundledFont(fontId) ?? (getBundledFont(DEFAULT_FONT_ID) as NonNullable<ReturnType<typeof getBundledFont>>);
		let loading = this.fontCache.get(font.id);
		if (!loading) {
			loading = FontManager.load(this.fontRoot, font);
			loading.catch(() => this.fontCache.delete(font.id));
			if (this.fontCache.size >= MAX_LOADED_FONTS) {
				const oldest = this.fontCache.keys().next().value;
				if (oldest !== undefined) this.fontCache.delete(oldest);
			}
			this.fontCache.set(font.id, loading);
		}
		return loading;
	}

	detect(code: string, title: string): string {
		const key = `${title}\u0000${code}`;
		let lang = this.detectCache.get(key);
		if (!lang) {
			lang = detectLanguage(code, title);
			if (this.detectCache.size > 32) this.detectCache.clear();
			this.detectCache.set(key, lang);
		}
		return lang;
	}

	async prepare(req: RenderRequest): Promise<PreparedImage> {
		const code = normalizeCode(req.code, { tabSize: req.tabSize });
		assertCodeSize(code);
		const title = normalizeTitle(req.title);
		const a = req.appearance;
		const style = req.style ?? DEFAULT_STYLE;
		const fonts = await this.fonts(style.font);
		let language = req.language === AUTO_LANGUAGE ? this.detect(code, title) : req.language;
		if (language !== PLAIN_TEXT && !getLanguage(language)) language = PLAIN_TEXT;

		const family = getThemeFamily(a.theme);
		const variant = a.darkMode ? family.dark : family.light;
		const hl = highlight(code, language, themeName(variant.theme));
		// The grammar may have failed to load; report the language actually used.
		language = hl.language;

		const frame = frameParams(a, style);
		const target = targetWidth(a);
		// Coverage and layout run as one step so a concurrent render can't prune the fallbacks used here.
		const { layout, svg, fontBuffers, missingGlyphs } = await fonts.withCoverage(`${code}\n${title}`, (missingGlyphs) => {
			const layout = layoutCode(
				{
					lines: hl.lines,
					foreground: hl.foreground,
					fontSize: style.fontSize,
					lineNumbers: a.lineNumbers,
					windowControls: style.windowButtons !== "none",
					title,
					padding: frame.padding,
					targetWidth: target,
					wrap: a.wrap,
					lineSpacing: LINE_SPACING_FACTORS[style.lineSpacing],
					corners: style.corners,
				},
				fonts,
			);
			const svg = buildSvg(
				layout,
				{
					themeType: hl.themeType,
					windowBackground: hl.background,
					foreground: hl.foreground,
					lineNumberColor: hl.lineNumberColor,
					backdrop: frame.background ? variant.backdrop : undefined,
					shadow: frame.shadow,
					font: { family: fonts.family, faces: fonts.faces },
					ligatures: style.ligatures,
					windowButtons: style.windowButtons === "graphite" ? "graphite" : "colored",
				},
				fonts.emojiFont,
			);
			return { layout, svg, missingGlyphs, fontBuffers: fonts.fontBuffers(layout.usedFallbacks) };
		});

		const notes: string[] = [];
		if (layout.widened && target !== undefined) {
			const needed = Math.ceil(layout.longestLine);
			// Wrapping only helps when the requested width itself can hold the window.
			notes.push(
				layout.widenedFor.minWidth
					? `${fmt(target)} px leaves too little room for code; the image was widened to ${fmt(layout.width)} px.`
					: `The longest line needs ${fmt(needed)} px of text, so the image was widened to ${fmt(layout.width)} px instead of ${fmt(target)} px. Enable “Wrap long lines” to keep ${fmt(target)} px.`,
			);
		}
		if (layout.wrappedLines > 0) {
			notes.push(`${layout.wrappedLines} long line${layout.wrappedLines === 1 ? "" : "s"} wrapped to fit ${fmt(layout.width)} px.`);
		}
		if (missingGlyphs.length > 0) {
			const sample = missingGlyphs
				.slice(0, 4)
				.map((cp) => `U+${cp.toString(16).toUpperCase().padStart(4, "0")}`)
				.join(", ");
			notes.push(`No installed font can display ${missingGlyphs.length} character(s) (${sample}); they appear as boxes.`);
		}
		if (layout.titleTruncated) notes.push("The title was shortened to fit the window.");

		return {
			svg,
			width: layout.width,
			height: layout.height,
			fontBuffers,
			fontFamily: fonts.family,
			fontTitle: fonts.title,
			language,
			code,
			notes,
			widened: layout.widened,
			wrappedLines: layout.wrappedLines,
			longestLine: layout.longestLine,
			missingGlyphs,
		};
	}

	renderPng(image: PreparedImage, zoom: number): RasterResult {
		return renderPng(image.svg, image.fontBuffers, image.fontFamily, zoom);
	}

	/** SVG with text converted to outlines (portable, matches the PNG exactly). */
	exportSvg(image: PreparedImage): string {
		return outlineSvg(image.svg, image.fontBuffers, image.fontFamily);
	}
}
