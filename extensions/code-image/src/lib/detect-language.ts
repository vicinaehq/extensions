/**
 * Offline language auto-detection.
 *
 * Signals, strongest first:
 *  1. the file name in the Title field ("main.rs", "Dockerfile"),
 *  2. a shebang line,
 *  3. unambiguous structure (valid JSON, <?php, <!DOCTYPE html>, unified diffs, ...),
 *  4. weighted syntax heuristics, with highlight.js relevance as tie-breaker,
 *     refined with syntax checks (TypeScript vs JavaScript, JSX, HTML vs XML, TOML vs INI).
 */
import hljs from "highlight.js/lib/core";
import hBash from "highlight.js/lib/languages/bash";
import hC from "highlight.js/lib/languages/c";
import hClojure from "highlight.js/lib/languages/clojure";
import hCmake from "highlight.js/lib/languages/cmake";
import hCpp from "highlight.js/lib/languages/cpp";
import hCsharp from "highlight.js/lib/languages/csharp";
import hCss from "highlight.js/lib/languages/css";
import hDart from "highlight.js/lib/languages/dart";
import hDiff from "highlight.js/lib/languages/diff";
import hDockerfile from "highlight.js/lib/languages/dockerfile";
import hElixir from "highlight.js/lib/languages/elixir";
import hErlang from "highlight.js/lib/languages/erlang";
import hFsharp from "highlight.js/lib/languages/fsharp";
import hGo from "highlight.js/lib/languages/go";
import hGraphql from "highlight.js/lib/languages/graphql";
import hGroovy from "highlight.js/lib/languages/groovy";
import hHaskell from "highlight.js/lib/languages/haskell";
import hIni from "highlight.js/lib/languages/ini";
import hJava from "highlight.js/lib/languages/java";
import hJavascript from "highlight.js/lib/languages/javascript";
import hJson from "highlight.js/lib/languages/json";
import hJulia from "highlight.js/lib/languages/julia";
import hKotlin from "highlight.js/lib/languages/kotlin";
import hLua from "highlight.js/lib/languages/lua";
import hMakefile from "highlight.js/lib/languages/makefile";
import hMarkdown from "highlight.js/lib/languages/markdown";
import hNix from "highlight.js/lib/languages/nix";
import hObjectivec from "highlight.js/lib/languages/objectivec";
import hOcaml from "highlight.js/lib/languages/ocaml";
import hPerl from "highlight.js/lib/languages/perl";
import hPhp from "highlight.js/lib/languages/php";
import hPowershell from "highlight.js/lib/languages/powershell";
import hProtobuf from "highlight.js/lib/languages/protobuf";
import hPython from "highlight.js/lib/languages/python";
import hR from "highlight.js/lib/languages/r";
import hRuby from "highlight.js/lib/languages/ruby";
import hRust from "highlight.js/lib/languages/rust";
import hScala from "highlight.js/lib/languages/scala";
import hScss from "highlight.js/lib/languages/scss";
import hSql from "highlight.js/lib/languages/sql";
import hSwift from "highlight.js/lib/languages/swift";
import hTypescript from "highlight.js/lib/languages/typescript";
import hXml from "highlight.js/lib/languages/xml";
import hYaml from "highlight.js/lib/languages/yaml";
import { languageFromFilename, PLAIN_TEXT } from "./languages";

/** highlight.js name -> Shiki id. */
const HLJS_LANGUAGES: [string, unknown, string][] = [
	["bash", hBash, "shellscript"],
	["c", hC, "c"],
	["clojure", hClojure, "clojure"],
	["cmake", hCmake, "cmake"],
	["cpp", hCpp, "cpp"],
	["csharp", hCsharp, "csharp"],
	["css", hCss, "css"],
	["dart", hDart, "dart"],
	["diff", hDiff, "diff"],
	["dockerfile", hDockerfile, "dockerfile"],
	["elixir", hElixir, "elixir"],
	["erlang", hErlang, "erlang"],
	["fsharp", hFsharp, "fsharp"],
	["go", hGo, "go"],
	["graphql", hGraphql, "graphql"],
	["groovy", hGroovy, "groovy"],
	["haskell", hHaskell, "haskell"],
	["ini", hIni, "ini"],
	["java", hJava, "java"],
	["javascript", hJavascript, "javascript"],
	["json", hJson, "json"],
	["julia", hJulia, "julia"],
	["kotlin", hKotlin, "kotlin"],
	["lua", hLua, "lua"],
	["makefile", hMakefile, "makefile"],
	["markdown", hMarkdown, "markdown"],
	["nix", hNix, "nix"],
	["objectivec", hObjectivec, "objective-c"],
	["ocaml", hOcaml, "ocaml"],
	["perl", hPerl, "perl"],
	["php", hPhp, "php"],
	["powershell", hPowershell, "powershell"],
	["protobuf", hProtobuf, "proto"],
	["python", hPython, "python"],
	["r", hR, "r"],
	["ruby", hRuby, "ruby"],
	["rust", hRust, "rust"],
	["scala", hScala, "scala"],
	["scss", hScss, "scss"],
	["sql", hSql, "sql"],
	["swift", hSwift, "swift"],
	["typescript", hTypescript, "typescript"],
	["xml", hXml, "xml"],
	["yaml", hYaml, "yaml"],
];

let registered = false;
const HLJS_TO_SHIKI = new Map<string, string>();
const SHIKI_TO_HLJS = new Map<string, string>();

function ensureRegistered() {
	if (registered) return;
	registered = true;
	for (const [name, def, shiki] of HLJS_LANGUAGES) {
		hljs.registerLanguage(name, def as Parameters<typeof hljs.registerLanguage>[1]);
		HLJS_TO_SHIKI.set(name, shiki);
		if (!SHIKI_TO_HLJS.has(shiki)) SHIKI_TO_HLJS.set(shiki, name);
	}
}

/** Only the beginning of large snippets is analysed; it is plenty and keeps typing responsive. */
const MAX_DETECT_CHARS = 6000;

const SHEBANGS: [RegExp, string][] = [
	[/\b(ba|z|k|da)?sh\b/, "shellscript"],
	[/\bfish\b/, "fish"],
	[/\bpython[0-9.]*\b/, "python"],
	// Before the node rule: "\bnode\b" also matches the "node" in "ts-node".
	[/\bts-node\b|\btsx\b/, "typescript"],
	[/\b(node|deno|bun)\b/, "javascript"],
	[/\bruby\b/, "ruby"],
	[/\bperl\b/, "perl"],
	[/\bphp\b/, "php"],
	[/\blua\b/, "lua"],
	[/\bpwsh\b/, "powershell"],
	[/\bRscript\b/, "r"],
	[/\belixir\b/, "elixir"],
	[/\bjulia\b/, "julia"],
];

export function detectLanguage(code: string, title?: string): string {
	if (title) {
		const fromName = languageFromFilename(title);
		if (fromName) return fromName;
	}
	const sample = code.length > MAX_DETECT_CHARS ? code.slice(0, MAX_DETECT_CHARS) : code;
	const trimmed = sample.trim();
	if (!trimmed) return PLAIN_TEXT;

	const structural = detectStructural(trimmed);
	if (structural) return structural;

	return refine(scoreLanguages(trimmed), trimmed) ?? PLAIN_TEXT;
}

/**
 * Combine hand-written syntax heuristics with highlight.js relevance.
 * Heuristics are decisive for common languages, where highlight.js often ties
 * on short snippets (e.g. CSS vs Python vs Dart for a three-line function).
 */
function scoreLanguages(text: string): string | undefined {
	const scores = new Map<string, number>();
	for (const [lang, rules] of Object.entries(HEURISTICS)) {
		let score = 0;
		for (const [re, weight] of rules) if (re.test(text)) score += weight;
		if (score > 0) scores.set(lang, score);
	}
	const js = scores.get("javascript") ?? 0;
	if (js > 0 && TS_HINTS.test(text)) scores.set("typescript", js + 4);

	const ranked = [...scores.entries()].sort((a, b) => b[1] - a[1]);
	const [first, second] = ranked;
	if (first && first[1] >= 4 && first[1] - (second?.[1] ?? 0) >= 3) return first[0];

	// Close call or weak signal: let highlight.js relevance break the tie.
	ensureRegistered();
	const totals = new Map<string, number>();
	for (const [lang, score] of ranked.slice(0, 6)) totals.set(lang, score * 1.5);
	try {
		const auto = hljs.highlightAuto(text);
		const candidates = new Set<string>([...totals.keys()]);
		const autoLang = auto.language ? HLJS_TO_SHIKI.get(auto.language) : undefined;
		if (autoLang) candidates.add(autoLang);
		for (const lang of candidates) {
			const hl = SHIKI_TO_HLJS.get(lang === "typescript" ? "javascript" : lang);
			if (!hl) continue;
			const relevance = hljs.highlight(text, { language: hl, ignoreIllegals: true }).relevance;
			totals.set(lang, (totals.get(lang) ?? 0) + Math.min(relevance, 12));
		}
	} catch {
		// highlight.js failure only removes the tie-breaker.
	}
	const best = [...totals.entries()].sort((a, b) => b[1] - a[1])[0];
	return best && best[1] >= 3 ? best[0] : undefined;
}

type Rule = [RegExp, number];

/** Weighted syntax signals per Shiki language id (presence-based). */
const HEURISTICS: Record<string, Rule[]> = {
	python: [
		[/^\s*def \w+\s*\(.*\)\s*(->\s*[^:]+)?:\s*(#.*)?$/m, 5],
		[/^\s*class \w+(\(.*\))?:\s*$/m, 4],
		[/^\s*(from [\w.]+ import \w|import [\w.]+(\s+as \w+)?\s*$)/m, 3],
		[/^\s*(elif\b|except\b|finally:|with .+ as \w+:|async def\b)/m, 3],
		[/\bself\.\w+/, 2],
		[/\b(None|True|False)\b/, 1],
		[/\bprint\(/, 1],
		[/^\s*(if|for|while)\b.*:\s*$/m, 2],
		[/f"[^"]*\{|f'[^']*\{/, 2],
		[/[{;]\s*$/m, -3],
	],
	javascript: [
		[/\b(const|let|var)\s+[\w$]+\s*(:[^=;]+)?=/, 2],
		[/=>/, 1],
		[/\bfunction\s*[\w$]*\s*\(/, 2],
		[/\bconsole\.\w+\(/, 3],
		[/\bimport\s+.+\s+from\s+['"]/, 3],
		[/\bexport\s+(default|const|function|class|async)\b/, 3],
		[/\brequire\(['"]/, 3],
		[/===|!==/, 2],
		[/\b(document|window)\.\w+/, 2],
		[/\b(undefined|null)\b/, 1],
		[/\bawait\s+\w/, 1],
	],
	rust: [
		[/\bfn\s+\w+\s*(<[^>]*>)?\s*\(/, 4],
		[/\blet\s+(mut\s+)?\w+(\s*:\s*[\w<>&\[\]]+)?\s*=/, 1],
		[/\blet\s+mut\b/, 3],
		[/\bimpl\b(\s*<[^>]*>)?\s+\w/, 3],
		[/\b\w+!\(/, 2],
		[/\buse\s+[\w:]+(::\{[^}]*\})?;/, 3],
		[/\bmatch\s+[\w.]+\s*\{/, 2],
		[/->\s*[\w<&(]/, 1],
		[/&(mut\s+)?self\b|\bSelf\b/, 2],
		[/\b(pub|mod|struct|enum|trait)\s+\w/, 1],
	],
	go: [
		[/^package\s+\w+/m, 5],
		[/\bfunc\s+(\(\w+\s+\*?\w+\)\s+)?\w+\s*\(/, 4],
		[/:=/, 2],
		[/\bfmt\.\w+\(/, 3],
		[/^import\s+\(/m, 3],
		[/\berr\s*!=\s*nil\b/, 4],
		[/\b(chan|defer|go\s+func)\b/, 2],
	],
	java: [
		[/\bpublic\s+(static\s+)?(final\s+)?(class|void|int|String|interface|record)\b/, 4],
		[/\bSystem\.out\.print/, 4],
		[/@Override\b/, 3],
		[/^import\s+java(x)?\./m, 5],
		[/\bString\[\]\s+args/, 4],
	],
	kotlin: [
		[/\bfun\s+(<[^>]+>\s*)?\w+\s*\(/, 4],
		[/\bval\s+\w+(\s*:\s*\w+)?\s*=/, 2],
		[/\bdata\s+class\b|\bcompanion\s+object\b/, 4],
		[/\?:|!!\./, 1],
	],
	c: [
		[/^#include\s*[<"]/m, 4],
		[/\b(int|void|char|float|double|long|unsigned)\s+\*?\w+\s*\([^)]*\)\s*\{?\s*$/m, 3],
		[/\bprintf\(|\bmalloc\(|\bsizeof\(/, 2],
		[/^#define\s+\w/m, 3],
	],
	cpp: [
		[/\bstd::\w+/, 5],
		[/\bcout\s*<<|\bcin\s*>>/, 4],
		[/\btemplate\s*</, 4],
		[/\bnullptr\b|\bconstexpr\b/, 3],
		[/^#include\s*<(iostream|vector|string|memory|map|algorithm)>/m, 4],
	],
	csharp: [
		[/^using\s+System(\.\w+)*;/m, 5],
		[/\bConsole\.Write(Line)?\(/, 4],
		[/\bpublic\s+(async\s+)?(Task|void|string|int|bool)\b/, 2],
		[/\bnamespace\s+[\w.]+\s*[;{]/, 2],
		[/\{\s*get;\s*(set;)?\s*\}/, 4],
	],
	php: [
		[/\$\w+\s*=/, 2],
		[/\bfunction\s+\w+\s*\(\s*\$/, 4],
		[/\$this->/, 4],
		[/\becho\s/, 1],
	],
	ruby: [
		[/^\s*def\s+[\w.]+[?!]?(\(.*\))?\s*$/m, 3],
		[/^\s*end\s*$/m, 2],
		[/\bputs\s/, 3],
		[/\.each\s+do\s*\|/, 4],
		[/\battr_(reader|accessor|writer)\b/, 4],
		[/^\s*require\s+['"]/m, 2],
		[/\bdo\s*\|\w+(,\s*\w+)*\|/, 3],
	],
	shellscript: [
		[/^\s*(echo|export|cd|sudo|apt|pacman|npm|git|curl|mkdir|rm|cp|mv|chmod|source)\s/m, 2],
		[/^\s*(if|while|for)\s.*;\s*(then|do)\s*$/m, 4],
		[/^\s*(fi|done|esac)\s*$/m, 4],
		[/\|\s*(grep|awk|sed|xargs|sort|uniq|head|tail)\b/, 3],
		[/"\$\{?\w+\}?"/, 2],
		[/^\s*set\s+-[euxo]/m, 3],
	],
	sql: [
		[/\bSELECT\b[\s\S]+?\bFROM\b/i, 5],
		[/\b(INSERT\s+INTO|CREATE\s+(TABLE|INDEX|VIEW)|UPDATE\s+\w+\s+SET|DELETE\s+FROM|ALTER\s+TABLE)\b/i, 5],
		[/\b(WHERE|JOIN|GROUP\s+BY|ORDER\s+BY|LIMIT)\b/i, 1],
	],
	css: [
		[/^\s*[.#]?[\w-]+([\s,>+~:]+[.#]?[\w-]+)*\s*\{\s*$/m, 1],
		[
			/^\s*(color|background(-[\w-]+)?|margin(-\w+)?|padding(-\w+)?|display|font-[\w-]+|border(-[\w-]+)?|position|flex(-[\w-]+)?|grid(-[\w-]+)?|align-[\w-]+|justify-[\w-]+|transition|transform|z-index|opacity|overflow)\s*:/m,
			4,
		],
		[/@media\b|@keyframes\b|@import\s+url/, 4],
		[/:\s*[\d.]+(px|em|rem|vh|vw)\b/, 2],
	],
	yaml: [
		[/^(\s*(- )?[\w.-]+:(\s+\S.*)?\n){2,}/m, 3],
		[/^---\s*$/m, 2],
		[/^\s*-\s+[\w"']/m, 1],
		[/[;{}]\s*$/m, -3],
	],
	toml: [
		[/^\s*\[[\w.-]+\]\s*$/m, 3],
		[/^\s*[\w.-]+\s*=\s*("|\d|true|false|\[)/m, 2],
	],
	markdown: [
		[/^#{1,6}\s+\S/m, 3],
		[/\[[^\]]+\]\([^)]+\)/, 2],
		[/^```/m, 3],
		[/^\s*[-*]\s+\S/m, 1],
	],
	lua: [
		[/\blocal\s+\w+\s*=/, 3],
		[/\bfunction\s+[\w.:]+\s*\(.*\)\s*$/m, 2],
		[/~=/, 3],
		[/\bthen\s*$/m, 2],
	],
	haskell: [
		[/^\w+\s*::\s*.+->/m, 5],
		[/^\w+\s*::\s*[A-Z(\[]/m, 3],
		[/\b(putStrLn|mapM_|where\s*$)/m, 2],
		[/^import\s+qualified\b/m, 4],
		[/^module\s+[\w.]+\s+where/m, 5],
	],
	elixir: [
		[/\bdefmodule\s+\w/, 5],
		[/\bdefp?\s+\w+.*\bdo\s*$/m, 4],
		[/\|>/, 2],
	],
	swift: [
		[/\bfunc\s+\w+\s*(<[^>]+>)?\s*\(.*\)\s*(->\s*\S+)?\s*\{/, 2],
		[/\b(guard|if)\s+let\b/, 4],
		[/^import\s+(UIKit|SwiftUI|Foundation)\b/m, 5],
		[/\b(let|var)\s+\w+\s*:\s*[A-Z]\w*/, 1],
	],
	dart: [
		[/\bWidget\s+build\(/, 5],
		[/^import\s+'package:/m, 5],
		[/\bvoid\s+main\(\)/, 2],
		[/\bfinal\s+\w+\s*=/, 1],
	],
	powershell: [
		[/\b(Write-Host|Get-\w+|Set-\w+|New-\w+|Remove-\w+)\b/, 4],
		[/\s-(eq|ne|gt|lt|like|match)\s/, 3],
		[/\$\w+\s*=/, 1],
	],
	nix: [
		[/\bmkDerivation\b|\bpkgs\.\w+|\bfetchFromGitHub\b/, 4],
		[/^\s*\{[\w\s,?.]*\}:\s*$/m, 4],
		[/\blet\b[\s\S]+\bin\b/, 1],
	],
};


function detectStructural(text: string): string | undefined {
	const firstLine = text.split("\n", 1)[0] ?? "";
	if (firstLine.startsWith("#!")) {
		for (const [re, lang] of SHEBANGS) if (re.test(firstLine)) return lang;
	}
	if (/^<\?php\b/.test(text) || /<\?php\b/.test(text.slice(0, 500))) return "php";
	if (/^<!doctype html/i.test(text) || /^<html[\s>]/i.test(text)) return "html";
	if (/^<\?xml\b/.test(text)) return "xml";
	if (/^(diff --git |--- \S.*\n\+\+\+ \S|Index: \S)/m.test(text) && /^@@ .* @@/m.test(text)) return "diff";
	if (/^(\{|\[)/.test(text) && looksLikeJson(text)) return "json";
	if (/^(FROM|ARG)\s+\S+/im.test(firstLine) && /^(RUN|CMD|COPY|ENTRYPOINT|WORKDIR|ENV|EXPOSE)\s/m.test(text)) return "dockerfile";
	if (/^<template[\s>]/.test(text) && /<script\b|<style\b/.test(text)) return "vue";
	if (/^---\n[\s\S]*?\n---\n[\s\S]*<[A-Za-z]/.test(text) && /\bAstro\./.test(text)) return "astro";
	if (/^\s*pragma solidity\b/m.test(text) || /^\s*contract\s+\w+\s*(is\s+[\w, ]+)?\{/m.test(text)) return "solidity";
	if (/^\s*(model|datasource|generator)\s+\w+\s*\{/m.test(text) && /@(id|default|relation|unique)\b/.test(text)) return "prisma";
	if (/^\s*(resource|provider|variable|module|terraform|output|data)\s+"[^"]+"(\s+"[^"]+")?\s*\{/m.test(text)) return "hcl";
	if (/^\s*(const|pub|fn)\s+\w+.*=\s*@import\("std"\)/m.test(text) || /@import\("std"\)/.test(text)) return "zig";
	if (/^\s*@(vertex|fragment|compute)\b/m.test(text) || /\bvar<(uniform|storage|private)/.test(text)) return "wgsl";
	if (/^\s*(function|set -g|set -x)\b.*\n[\s\S]*^\s*end\s*$/m.test(text) && /\$argv\b|\bset -[gxUl]/.test(text)) return "fish";
	if (/^\s*\\(documentclass|begin\{document\}|usepackage)/m.test(text)) return "latex";
	return undefined;
}

function looksLikeJson(text: string): boolean {
	if (text.length > 200_000) return /^[[{][\s\S]*[\]}]$/.test(text) && /"\s*:/.test(text);
	try {
		JSON.parse(text);
		return true;
	} catch {
		return false;
	}
}

const TS_HINTS =
	/(^|\n)\s*(export\s+)?(interface|type|enum|namespace|declare)\s+\w|:\s*(string|number|boolean|void|unknown|any|never|Record<|Promise<|readonly)\b|\bas\s+(const|unknown|any|string|number)\b|\bimport\s+type\b|<[A-Z]\w*(,\s*\w+)*>\(|\bimplements\s+\w|\b(public|private|protected|readonly)\s+\w+\s*[:;=(]/;
const JSX_HINTS = /<([A-Z][\w.]*|div|span|section|button|ul|li|p|a|img|form|input|main|header|footer|nav)(\s[^<>]*)?\/?>[\s\S]*?(<\/\1>|\/>)|return\s*\(\s*\n?\s*</;
const HTML_TAGS = /<(html|head|body|div|span|p|a|ul|ol|li|section|article|nav|header|footer|main|script|style|link|meta|button|form|input|img|table|tr|td|h[1-6])\b/i;

function refine(lang: string | undefined, text: string): string | undefined {
	switch (lang) {
		case "javascript":
		case "typescript": {
			const ts = lang === "typescript" || TS_HINTS.test(text);
			if (JSX_HINTS.test(text)) return ts ? "tsx" : "jsx";
			return ts ? "typescript" : "javascript";
		}
		case "xml":
			if (/^\s*<template[\s>]/.test(text)) return "vue";
			return HTML_TAGS.test(text) ? "html" : "xml";
		case "ini":
			if (/^\s*\[\[[\w.-]+\]\]/m.test(text) || /^\s*[\w.-]+\s*=\s*("|\[|\{|\d|true|false)/m.test(text)) return "toml";
			return "ini";
		case "json":
			return /^\s*\/\/|\/\*/m.test(text) ? "jsonc" : "json";
		case "c":
			if (/\b(class|namespace|template|std::|public:|private:|nullptr|auto\s+\w+\s*=)\b/.test(text)) return "cpp";
			if (/@(interface|implementation|property)\b|\[\w+\s+\w+[:\]]/.test(text)) return "objective-c";
			return "c";
		case "css":
			if (/\$[\w-]+\s*:|@mixin\b|@include\b|&[:.\w-]/.test(text)) return "scss";
			return "css";
		default:
			return lang;
	}
}
