/**
 * Shiki wrapper: a single highlighter per process using the pure-JavaScript
 * regex engine (no Oniguruma WebAssembly), with lazily registered grammars
 * and a small tokenization cache so appearance-only changes never re-tokenize.
 */
import { createHighlighterCoreSync, type HighlighterCore, type ThemedToken } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import { getLanguage, PLAIN_TEXT } from "./languages";
import { allShikiThemes } from "./themes";

export interface HighlightedCode {
	/** Language actually used (plain text if the grammar failed to load). */
	language: string;
	lines: ThemedToken[][];
	themeType: "dark" | "light";
	background: string;
	foreground: string;
	lineNumberColor: string | undefined;
}

let highlighter: HighlighterCore | undefined;

function getHighlighter(): HighlighterCore {
	highlighter ??= createHighlighterCoreSync({
		themes: allShikiThemes(),
		langs: [],
		// `forgiving` skips the rare grammar pattern the JS engine cannot translate
		// instead of failing the whole snippet.
		engine: createJavaScriptRegexEngine({ forgiving: true }),
	});
	return highlighter;
}

function ensureLanguage(hl: HighlighterCore, langId: string): string {
	if (langId === PLAIN_TEXT) return PLAIN_TEXT;
	const info = getLanguage(langId);
	if (!info?.grammar) return PLAIN_TEXT;
	if (!hl.getLoadedLanguages().includes(langId)) hl.loadLanguageSync(info.grammar);
	return langId;
}

const CACHE_SIZE = 4;
const cache = new Map<string, HighlightedCode>();

export function highlight(code: string, langId: string, themeName: string): HighlightedCode {
	const key = `${themeName}\u0000${langId}\u0000${code}`;
	const hit = cache.get(key);
	if (hit) {
		cache.delete(key);
		cache.set(key, hit);
		return hit;
	}
	const hl = getHighlighter();
	let lang = PLAIN_TEXT;
	try {
		lang = ensureLanguage(hl, langId);
	} catch (error) {
		console.error(`Failed to load grammar "${langId}"`, error);
	}
	const theme = hl.getTheme(themeName);
	const lines = hl.codeToTokensBase(code, {
		lang,
		theme: themeName,
		// Lines longer than this are emitted as a single plain token instead of
		// risking pathological regex time; the text itself is always kept.
		tokenizeMaxLineLength: 20_000,
		tokenizeTimeLimit: 500,
	});
	const colors = (theme.colors ?? {}) as Record<string, string | undefined>;
	const result: HighlightedCode = {
		language: lang,
		lines,
		themeType: theme.type === "light" ? "light" : "dark",
		background: theme.bg,
		foreground: theme.fg,
		lineNumberColor: colors["editorLineNumber.foreground"],
	};
	cache.set(key, result);
	while (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value as string);
	return result;
}

export function themeName(theme: { name?: string; displayName?: string }): string {
	return theme.name ?? theme.displayName ?? "unknown";
}
