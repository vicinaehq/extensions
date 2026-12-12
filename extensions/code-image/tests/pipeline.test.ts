import assert from "node:assert/strict";
import path from "node:path";
import { describe, it, before } from "node:test";
import { expandTabs, normalizeCode, normalizeTitle } from "../src/lib/code";
import { detectLanguage } from "../src/lib/detect-language";
import { CodeImageEngine, type PreparedImage } from "../src/lib/engine";
import { decideExportScale, MAX_OUTPUT_PIXELS, MAX_OUTPUT_SIDE } from "../src/lib/limits";
import { BUNDLED_FONTS } from "../src/lib/fonts/catalog";
import {
	type Appearance,
	DEFAULT_APPEARANCE,
	DEFAULT_STYLE,
	normalizeAppearance,
	parseCustomWidth,
	type StyleOptions,
	styleFromPreferences,
} from "../src/lib/settings";
import { renderPng, shareRepeatedImages } from "../src/lib/rasterize";
import { erf, splitColor } from "../src/lib/svg";
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, utimes, writeFile } from "node:fs/promises";
import os from "node:os";
import { resolveSaveDirectory, slugify, writeFileAtomic, writeNewFile } from "../src/lib/save";
import { sweepStaleSessions, TempFiles } from "../src/lib/temp-files";
import { clipboardCandidates, ClipboardToolMissingError, copyPngToClipboard } from "../src/lib/clipboard-image";

const root = process.env.CODE_IMAGE_ROOT ?? process.cwd();
let engine: CodeImageEngine;

before(async () => {
	engine = await CodeImageEngine.create(path.join(root, "assets"));
});

function prepare(
	code: string,
	a: Partial<Appearance> = {},
	title = "",
	language = "auto",
	style: Partial<StyleOptions> = {},
): Promise<PreparedImage> {
	return engine.prepare({
		code,
		title,
		language,
		appearance: { ...DEFAULT_APPEARANCE, ...a },
		style: { ...DEFAULT_STYLE, ...style },
		tabSize: 4,
	});
}

let colorEmoji: Promise<boolean> | undefined;
/** Emoji tests need a colour emoji font from fontconfig (e.g. Noto Color Emoji). */
function hasColorEmoji(): Promise<boolean> {
	colorEmoji ??= prepare("🚀", {}, "", "text").then((img) => img.svg.includes("<image"));
	return colorEmoji;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

describe("normalizeCode", () => {
	it("expands tabs to the next tab stop", () => {
		assert.equal(expandTabs("\tx", 4), "    x");
		assert.equal(expandTabs("ab\tx", 4), "ab  x");
		assert.equal(expandTabs("abcd\tx", 4), "abcd    x");
	});
	it("normalises line endings, trims edge blank lines and trailing spaces, keeps indentation", () => {
		assert.equal(normalizeCode("\r\n\r\n  a  \r\n\tb\r\n\r\n", { tabSize: 2 }), "  a\n  b");
	});
	it("replaces control characters and lone surrogates so the SVG stays valid XML", () => {
		assert.equal(normalizeCode("a\u0000b\u001bc\ud800d", { tabSize: 4 }), "a�b�c�d");
	});
	it("replaces the XML non-characters U+FFFE and U+FFFF", () => {
		assert.equal(normalizeCode("a\ufffeb\uffffc", { tabSize: 4 }), "a�b�c");
	});
	it("keeps titles on one line and free of characters invalid in XML", () => {
		assert.equal(normalizeTitle("  a\tb\r\nc\u0001d\ufffe  "), "a b c�d�");
	});
});

describe("settings", () => {
	it("falls back to defaults for corrupted stored values", () => {
		const a = normalizeAppearance({ theme: "nope", padding: 13, widthMode: "999", frame: "block", darkMode: false });
		assert.equal(a.theme, DEFAULT_APPEARANCE.theme);
		assert.equal(a.padding, DEFAULT_APPEARANCE.padding);
		assert.equal(a.widthMode, DEFAULT_APPEARANCE.widthMode);
		assert.equal(a.frame, "block");
		assert.equal(a.darkMode, false);
	});
	it("migrates the frame settings saved by the first version", () => {
		assert.equal(normalizeAppearance({ frame: "framed", background: true }).frame, "gradient");
		assert.equal(normalizeAppearance({ frame: "framed", background: false }).frame, "transparent");
	});
	it("reads extension preferences and falls back to defaults for unknown values", () => {
		const s = styleFromPreferences({
			font: "fira-code",
			fontSize: "20",
			ligatures: false,
			lineSpacing: "relaxed",
			windowButtons: "graphite",
			corners: "none",
			shadow: false,
			exportScale: "3",
		});
		assert.deepEqual(s, {
			font: "fira-code",
			fontSize: 20,
			ligatures: false,
			lineSpacing: "relaxed",
			windowButtons: "graphite",
			corners: "none",
			shadow: false,
			scale: 3,
		});
		assert.deepEqual(styleFromPreferences({ font: "comic-sans", fontSize: "99", exportScale: "7" }), DEFAULT_STYLE);
		assert.deepEqual(styleFromPreferences(undefined), DEFAULT_STYLE);
	});
	it("validates custom widths", () => {
		assert.equal(parseCustomWidth("1440").value, 1440);
		assert.equal(parseCustomWidth("16,384 px").value, 16384);
		assert.ok(parseCustomWidth("16385").error);
		assert.ok(parseCustomWidth("150").error);
		assert.ok(parseCustomWidth("12.5").error);
		assert.ok(parseCustomWidth("").error);
	});
});

describe("export limits", () => {
	it("keeps the requested scale when it fits", () => {
		assert.deepEqual(decideExportScale(1200, 800, 4), { scale: 4, reduced: false });
	});
	it("lowers the scale (never crops) when the bitmap would be too large", () => {
		const d = decideExportScale(16384, 1000, 4);
		assert.equal(d.scale, 2);
		assert.equal(d.reduced, true);
		assert.ok(16384 * d.scale <= MAX_OUTPUT_SIDE);
	});
	it("refuses images that are too large even at 1×", () => {
		assert.throws(() => decideExportScale(16384, 8000, 1), /limit/);
		assert.ok(16384 * 8000 > MAX_OUTPUT_PIXELS);
	});
});

describe("language detection", () => {
	const cases: [string, string, string?][] = [
		["fn main() {\n    let v: Vec<i32> = vec![1, 2];\n    println!(\"{:?}\", v);\n}", "rust"],
		["def add(a, b):\n    return a + b\n\nprint(add(1, 2))", "python"],
		["package main\n\nimport \"fmt\"\n\nfunc main() {\n\tfmt.Println(\"hi\")\n}", "go"],
		["interface User { id: number; name: string }\nconst u: User = { id: 1, name: 'a' };", "typescript"],
		["const x = [1, 2, 3].map((n) => n * 2);\nconsole.log(x);", "javascript"],
		['{\n  "name": "code-image",\n  "version": "1.0.0"\n}', "json"],
		["#!/usr/bin/env bash\nset -euo pipefail\necho \"$HOME\"", "shellscript"],
		["#!/usr/bin/env ts-node\nconst x: number = 1;", "typescript"],
		["#!/usr/bin/env node\nconsole.log(1);", "javascript"],
		["SELECT id, name FROM users WHERE active = 1 ORDER BY name;", "sql"],
		["<!DOCTYPE html>\n<html><body><p>Hi</p></body></html>", "html"],
		["diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n-a\n+b", "diff"],
		["FROM node:22\nWORKDIR /app\nRUN npm ci", "dockerfile"],
		["anything at all", "rust", "lib.rs"],
		["export default function App() {\n  return (\n    <div className=\"app\">Hello</div>\n  );\n}", "jsx"],
		["class Foo:\n    def __init__(self, x):\n        self.x = x", "python"],
		["export function sum(xs: number[]): number {\n  return xs.reduce((a, b) => a + b, 0);\n}", "typescript"],
		[".card {\n  display: flex;\n  padding: 16px;\n}", "css"],
		["for f in *.txt; do\n  echo \"$f\"\ndone", "shellscript"],
		["name: build\non:\n  push:\n    branches: [main]", "yaml"],
		["[package]\nname = \"x\"\nversion = \"0.1.0\"", "toml"],
		["public class Main {\n  public static void main(String[] args) {\n    System.out.println(\"hi\");\n  }\n}", "java"],
		["#include <iostream>\nint main() { std::cout << \"hi\"; }", "cpp"],
		["#include <stdio.h>\nint main(void) {\n  printf(\"hi\\n\");\n  return 0;\n}", "c"],
		["def greet(name)\n  puts \"Hello #{name}\"\nend", "ruby"],
		["local x = 10\nif x ~= 5 then\n  print(x)\nend", "lua"],
		["fun main() {\n    val x = 5\n    println(x)\n}", "kotlin"],
		["using System;\nclass P { static void Main() { Console.WriteLine(\"hi\"); } }", "csharp"],
		["main :: IO ()\nmain = putStrLn \"hi\"", "haskell"],
	];
	for (const [code, expected, title] of cases) {
		const sample = JSON.stringify(code.split("\n")[0]!.slice(0, 32));
		it(`detects ${expected}${title ? ` from title ${title}` : ` in ${sample}`}`, () => {
			assert.equal(detectLanguage(code, title), expected);
		});
	}
	it("falls back to plain text for empty input and prose", () => {
		assert.equal(detectLanguage("", undefined), "text");
		assert.equal(detectLanguage("hello world, just some words here"), "text");
	});
});

describe("svg helpers", () => {
	it("splits #rrggbbaa colours into colour + opacity", () => {
		assert.deepEqual(splitColor("#11223380"), { hex: "#112233", alpha: 128 / 255 });
		assert.deepEqual(splitColor("#abc"), { hex: "#aabbcc", alpha: 1 });
	});
	it("erf approximation is accurate", () => {
		assert.ok(Math.abs(erf(0)) < 1e-6);
		assert.ok(Math.abs(erf(1) - 0.8427007929) < 1e-6);
		assert.ok(Math.abs(erf(-2) + 0.995322265) < 1e-6);
	});
});

describe("rendering pipeline", () => {
	it("renders a PNG with the expected dimensions at 1× and 2×", async () => {
		const img = await prepare("const a = 1;");
		const one = engine.renderPng(img, 1);
		const two = engine.renderPng(img, 2);
		assert.deepEqual([...one.png.slice(0, 8)], PNG_SIGNATURE);
		assert.equal(one.width, Math.ceil(img.width));
		assert.equal(two.width, Math.ceil(img.width * 2));
		assert.equal(two.height, Math.ceil(img.height * 2));
	});

	it("auto width fits the longest line exactly (content-driven, not window-driven)", async () => {
		const short = await prepare("x = 1", { frame: "block" }, "", "python", { windowButtons: "none" });
		const long = await prepare(`x = "${"a".repeat(200)}"`, { frame: "block" }, "", "python", { windowButtons: "none" });
		assert.ok(long.width > short.width);
		// 206 monospace cells at 15 px × 0.6 em ≈ 1854 px of text.
		assert.ok(Math.abs(long.longestLine - 206 * 15 * 0.6) < 0.5, `longest=${long.longestLine}`);
		assert.ok(long.width >= long.longestLine);
	});

	it("never truncates: fixed width without wrapping widens the image and says so", async () => {
		const code = `const s = "${"x".repeat(300)}";`;
		const img = await prepare(code, { widthMode: "800", wrap: false });
		assert.equal(img.widened, true);
		assert.ok(img.width > 800);
		assert.ok(img.notes.some((n) => /widened/.test(n)));
	});

	it("does not suggest wrapping when the requested width is too narrow for the window", async () => {
		const img = await prepare("x = 1", { widthMode: "custom", customWidth: 200, padding: 128, wrap: false });
		assert.equal(img.widened, true);
		assert.ok(img.notes.some((n) => /too little room/.test(n)));
		assert.ok(!img.notes.some((n) => /Wrap long lines/.test(n)));
	});

	it("wraps long lines to the requested width when enabled", async () => {
		const code = `const s = "${"word ".repeat(80)}";\nshort();`;
		const img = await prepare(code, { widthMode: "800", wrap: true, lineNumbers: true });
		assert.equal(img.width, 800);
		assert.equal(img.widened, false);
		assert.equal(img.wrappedLines, 1);
		// Every source character is still present in the SVG.
		const words = (img.svg.match(/word/g) ?? []).length;
		assert.equal(words, 80);
	});

	it("supports very wide custom widths", async () => {
		const img = await prepare("short", { widthMode: "custom", customWidth: 16384 });
		assert.equal(img.width, 16384);
		const d = decideExportScale(img.width, img.height, 4);
		assert.equal(d.scale, 2);
	});

	it("code-block-only frame has no padding, backdrop or shadow", async () => {
		const framed = await prepare("let x = 1;", { frame: "gradient", padding: 64 });
		const block = await prepare("let x = 1;", { frame: "block", padding: 64 });
		assert.equal(framed.width - block.width, 128);
		assert.ok(framed.svg.includes('id="bg"'));
		assert.ok(!block.svg.includes('id="bg"'));
		assert.ok(!block.svg.includes("shtl"));
	});

	it("transparent background omits the backdrop but keeps padding", async () => {
		const img = await prepare("let x = 1;", { frame: "transparent", padding: 32 });
		assert.ok(!img.svg.includes('id="bg"'));
		const { png } = engine.renderPng(img, 1);
		// Colour type 6 (RGBA) in the IHDR chunk.
		assert.equal(png[25], 6);
	});

	it("escapes markup in code and title", async () => {
		const img = await prepare('if (a < b && c > d) { s = "<tag>"; }', {}, 'a<b>&"c"');
		assert.ok(!img.svg.includes("<tag>"));
		assert.ok(img.svg.includes("&lt;tag&gt;"));
		engine.renderPng(img, 0.5);
	});

	it("handles Unicode: accents, Greek, Cyrillic without fallback warnings", async () => {
		const img = await prepare("// ünïcödé Ελληνικά Кириллица → ∀x ∈ ℝ");
		assert.deepEqual(img.missingGlyphs, []);
	});

	it("preserves indentation", async () => {
		const img = await prepare("def f():\n        return 1", {}, "", "python");
		assert.match(img.svg, /x="[\d.]+">return<\/tspan>|x="[\d.]+"[^>]*>return<\/tspan>/);
		assert.ok(img.code.includes("        return 1"));
	});

	it("exports SVG with text converted to outlines", async () => {
		const img = await prepare("console.log('hi')");
		const svg = engine.exportSvg(img);
		assert.ok(svg.startsWith("<svg"));
		assert.ok(!svg.includes("<text"));
		assert.ok(svg.includes("<path"));
	});

	it("rejects oversized snippets with a clear message", async () => {
		await assert.rejects(prepare("x\n".repeat(6000)), /limit is 5,000/);
	});
});

describe("characters and emoji", () => {
	it("renders and exports a title and code with characters invalid in XML", async () => {
		const img = await prepare("x\ufffey", {}, "x\u0001y", "text");
		assert.deepEqual([...engine.renderPng(img, 1).png.subarray(0, 8)], PNG_SIGNATURE);
		assert.ok(engine.exportSvg(img).startsWith("<svg"));
	});

	it("draws colour emoji in the title as bitmaps", async (t) => {
		if (!(await hasColorEmoji())) return t.skip("no colour emoji font installed");
		const img = await prepare("x", {}, "deploy 🚀 now 🚀", "text");
		assert.equal((img.svg.match(/<image /g) ?? []).length, 1);
		assert.match(img.svg, /<g opacity="[\d.]+"><use [^>]*\/><use [^>]*\/><\/g>/);
	});

	it("stores a repeated emoji bitmap once in the exported SVG", async (t) => {
		if (!(await hasColorEmoji())) return t.skip("no colour emoji font installed");
		const svg = engine.exportSvg(await prepare(`// ${"🚀".repeat(20)}`, {}, "", "text"));
		assert.equal((svg.match(/data:image\/png/g) ?? []).length, 1);
		assert.equal((svg.match(/<use /g) ?? []).length, 20);
	});

	it("shares repeated embedded images without changing the rendering", async () => {
		const tiny = engine.renderPng(await prepare("x", {}, "", "text"), 0.25).png;
		const href = `xlink:href="data:image/png;base64, ${Buffer.from(tiny).toString("base64")}"`;
		const image = (x: number, y: number, w: number, h: number, extra = 'preserveAspectRatio="none"') =>
			`<image x="${x}" y="${y}" width="${w}" height="${h}" ${extra} ${href}/>`;
		// One bitmap at several geometries under differing parent transforms
		// (translate, uneven scale, rotation), plus fits that are not shared.
		const body =
			`<g transform="matrix(1 0 0 1 5 5)">${image(3, 2, 20, 10)}</g>` +
			`<g transform="matrix(1.5 0 0 0.5 50 20)">${image(3, 2, 20, 10)}</g>` +
			`<g transform="matrix(1 0 0 1 60 2)">${image(1, 1, 30, 12)}</g>` +
			`<g transform="matrix(0 1 -1 0 40 30)">${image(-4, 6, 12, 25)}</g>` +
			`<g transform="matrix(1 0 0 1 80 25)">${image(7, 4, 30, 20, 'preserveAspectRatio="xMidYMid"')}</g>` +
			`<g transform="matrix(1 0 0 1 5 40)">${image(0, 0, 20, 10, 'preserveAspectRatio="none" opacity="0.5"')}</g>`;
		const open = `<svg width="120" height="80" viewBox="0 0 120 80" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><defs/>`;
		const svg = `${open}${body}</svg>`;
		const shared = shareRepeatedImages(svg);
		// One shared copy plus the two images that are left as they are.
		assert.equal((shared.match(/data:image\/png/g) ?? []).length, 3);
		// Every shared image keeps its own geometry on its <use>.
		const uses = [...shared.matchAll(/<use [^>]*\/>/g)].map(([use]) => use);
		assert.deepEqual(uses, [
			'<use xlink:href="#shared-image-1" x="3" y="2" width="20" height="10"/>',
			'<use xlink:href="#shared-image-1" x="3" y="2" width="20" height="10"/>',
			'<use xlink:href="#shared-image-1" x="1" y="1" width="30" height="12"/>',
			'<use xlink:href="#shared-image-1" x="-4" y="6" width="12" height="25"/>',
		]);
		const png = renderPng(shared, [], "x", 1).png;
		// The images are visible, so a match below is not vacuous.
		assert.notDeepEqual(renderPng(`${open}</svg>`, [], "x", 1).png, png);
		assert.deepEqual(png, renderPng(svg, [], "x", 1).png);
	});
});

describe("fonts and style options", () => {
	it("bundles monospaced fonts that each render with their own family", async () => {
		const pngs = new Set<string>();
		for (const font of BUNDLED_FONTS) {
			const fonts = await engine.fonts(font.id);
			const img = await prepare("let total = 1 + 2;", {}, "", "javascript", { font: font.id });
			assert.equal(img.fontFamily, fonts.family);
			assert.ok(img.svg.includes(`font-family="'${fonts.family}'"`), font.id);
			// Monospace: the measured line is exactly 18 cells of this font.
			assert.ok(Math.abs(img.longestLine - 18 * fonts.cellWidth * 15) < 0.01, font.id);
			pngs.add(Buffer.from(engine.renderPng(img, 1).png).toString("base64"));
		}
		assert.equal(pngs.size, BUNDLED_FONTS.length, "every font should produce a different image");
	});

	it("uses real italic faces, or a synthetic slant when a font has none", async () => {
		const code = "// a comment\nconst x = 1;";
		const real = await prepare(code, { theme: "night-owl" }, "", "javascript", { font: "jetbrains-mono" });
		assert.ok(real.svg.includes('font-style="italic"'), "theme should have italic comments");
		assert.ok(!real.svg.includes("matrix(1 0 -0.2 1"));
		const fira = await prepare(code, { theme: "night-owl" }, "", "javascript", { font: "fira-code" });
		assert.ok(fira.svg.includes('transform="matrix(1 0 -0.2 1'));
		// Commit Mono names its italic faces differently; the SVG must ask for that family.
		const commit = await engine.fonts("commit-mono");
		assert.notEqual(commit.faces.italic.family, commit.family);
		const img = await prepare(code, { theme: "night-owl" }, "", "javascript", { font: "commit-mono" });
		assert.ok(img.svg.includes(`font-family="'${commit.faces.italic.family}'"`));
	});

	it("can turn ligatures off by positioning each character", async () => {
		const on = await prepare("a => b !== c", {}, "", "javascript", { ligatures: true });
		const off = await prepare("a => b !== c", {}, "", "javascript", { ligatures: false });
		assert.ok(!/<tspan x="[\d.]+ [\d.]+/.test(on.svg));
		assert.ok(/<tspan x="[\d.]+ [\d.]+/.test(off.svg));
		assert.notDeepEqual(engine.renderPng(on, 1).png, engine.renderPng(off, 1).png);
	});

	it("keeps ligatures off when a token mixes ASCII with other characters", async () => {
		const code = "// café => résumé != x";
		const off = await prepare(code, {}, "", "javascript", { ligatures: false });
		// Each ASCII character around the accented words is positioned on its own.
		assert.match(off.svg, /<tspan x="[\d.]+ [\d.]+ [\d.]+ [\d.]+ [\d.]+"> =&gt; r<\/tspan>/);
		assert.match(off.svg, /<tspan x="[\d.]+">é<\/tspan>/);
	});

	it("applies line spacing, corner radius and window button options", async () => {
		const code = "a\nb\nc\nd";
		const compact = await prepare(code, {}, "", "text", { lineSpacing: "compact" });
		const relaxed = await prepare(code, {}, "", "text", { lineSpacing: "relaxed" });
		assert.ok(relaxed.height > compact.height);
		const square = await prepare(code, {}, "", "text", { corners: "none" });
		assert.match(square.svg, /<rect x="64" y="64" [^>]*rx="0"/);
		const graphite = await prepare(code, {}, "", "text", { windowButtons: "graphite" });
		assert.ok(graphite.svg.includes("<circle") && !graphite.svg.includes("#ff5f57"));
		const none = await prepare(code, {}, "", "text", { windowButtons: "none" });
		assert.ok(!none.svg.includes("<circle"));
		assert.ok(none.height < graphite.height, "no title bar without buttons or title");
	});

	it("leaves the shadow out when disabled in the preferences", async () => {
		const img = await prepare("let x = 1;", {}, "", "javascript", { shadow: false });
		assert.ok(!img.svg.includes("shtl"));
	});
});

describe("files", () => {
	it("keeps exported filenames portable when a title starts with a Windows device name", () => {
		assert.equal(slugify("CON.ts"), "_CON.ts");
		assert.equal(slugify("lpt1.test.js"), "_lpt1.test.js");
		assert.equal(slugify("console.ts"), "console.ts");
		assert.equal(slugify("com10.js"), "com10.js");
	});

	it("removes the temporary file when an atomic write fails", async () => {
		const dir = await mkdtemp(path.join(os.tmpdir(), "code-image-test-"));
		try {
			// Renaming onto an existing directory fails after the temp file was written.
			const target = path.join(dir, "taken");
			const { mkdir } = await import("node:fs/promises");
			await mkdir(path.join(target, "child"), { recursive: true });
			await assert.rejects(writeFileAtomic(target, "data"));
			assert.deepEqual((await readdir(dir)).filter((f) => f.endsWith(".tmp")), []);
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});

	it("recreates a preview session directory that was removed", async () => {
		const dir = await mkdtemp(path.join(os.tmpdir(), "code-image-test-"));
		const files = new TempFiles(path.join(dir, "root"));
		try {
			const first = await files.write(new Uint8Array([1]), "png");
			await rm(path.dirname(first), { recursive: true, force: true });
			const second = await files.write(new Uint8Array([2]), "png");
			assert.notEqual(path.dirname(second), path.dirname(first));
		} finally {
			await files.dispose();
			await rm(dir, { recursive: true, force: true });
		}
	});

	it("leaves no session directory behind when disposed during a write", async () => {
		const dir = await mkdtemp(path.join(os.tmpdir(), "code-image-test-"));
		const rootDir = path.join(dir, "root");
		const files = new TempFiles(rootDir);
		try {
			const pending = files.write(new Uint8Array([1]), "png");
			await files.dispose();
			await assert.rejects(pending, /already cleaned up/);
			assert.deepEqual(await readdir(rootDir).catch(() => []), []);
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});

	it("expands ${HOME} in the XDG pictures directory", { skip: process.platform === "win32" && "XDG user dirs are Linux-only" }, async () => {
		const dir = await mkdtemp(path.join(os.tmpdir(), "code-image-test-"));
		const saved = { HOME: process.env.HOME, XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME };
		try {
			process.env.HOME = dir;
			process.env.XDG_CONFIG_HOME = path.join(dir, ".config");
			await mkdir(path.join(dir, ".config"));
			await mkdir(path.join(dir, "Bilder"));
			await writeFile(path.join(dir, ".config", "user-dirs.dirs"), 'XDG_PICTURES_DIR="${HOME}/Bilder"\n');
			assert.equal(await resolveSaveDirectory(), path.join(dir, "Bilder"));
		} finally {
			for (const [k, v] of Object.entries(saved)) {
				if (v === undefined) delete process.env[k];
				else process.env[k] = v;
			}
			await rm(dir, { recursive: true, force: true });
		}
	});

	it("saves to the Pictures folder in the user profile on Windows", { skip: process.platform !== "win32" && "Windows only" }, async () => {
		const dir = await mkdtemp(path.join(os.tmpdir(), "code-image-test-"));
		const saved = process.env.USERPROFILE;
		try {
			process.env.USERPROFILE = dir;
			await mkdir(path.join(dir, "Pictures"));
			assert.equal(await resolveSaveDirectory(), path.join(dir, "Pictures"));
			assert.equal(await resolveSaveDirectory("~\\Code Images"), path.join(dir, "Code Images"));
			assert.equal(await resolveSaveDirectory("~/Shots"), path.join(dir, "Shots"));
		} finally {
			if (saved === undefined) delete process.env.USERPROFILE;
			else process.env.USERPROFILE = saved;
			await rm(dir, { recursive: true, force: true });
		}
	});

	it("gives concurrent saves with the same name separate files", async () => {
		const dir = await mkdtemp(path.join(os.tmpdir(), "code-image-test-"));
		try {
			const files = await Promise.all([
				writeNewFile(dir, "snippet", "svg", "first"),
				writeNewFile(dir, "snippet", "svg", "second"),
			]);
			assert.notEqual(files[0], files[1]);
			assert.deepEqual(await Promise.all(files.map((f) => readFile(f, "utf8"))), ["first", "second"]);
			assert.equal((await readdir(dir)).length, 2);
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});

	it("only sweeps stale sessions in a preview root it owns", async () => {
		const dir = await mkdtemp(path.join(os.tmpdir(), "code-image-test-"));
		const elsewhere = await mkdtemp(path.join(os.tmpdir(), "code-image-test-"));
		const old = new Date(Date.now() - 24 * 60 * 60 * 1000);
		try {
			const victim = path.join(elsewhere, "session-victim");
			await mkdir(victim);
			await utimes(victim, old, old);
			const planted = path.join(dir, "planted");
			await symlink(elsewhere, planted);
			await sweepStaleSessions(planted);
			assert.deepEqual(await readdir(elsewhere), ["session-victim"]);

			const real = path.join(dir, "real");
			await mkdir(path.join(real, "session-stale"), { recursive: true });
			await mkdir(path.join(real, "session-fresh"));
			await utimes(path.join(real, "session-stale"), old, old);
			await sweepStaleSessions(real);
			assert.deepEqual(await readdir(real), ["session-fresh"]);
		} finally {
			await rm(dir, { recursive: true, force: true });
			await rm(elsewhere, { recursive: true, force: true });
		}
	});

	it("never writes previews into a root it does not safely own", async () => {
		const dir = await mkdtemp(path.join(os.tmpdir(), "code-image-test-"));
		const elsewhere = await mkdtemp(path.join(os.tmpdir(), "code-image-test-"));
		const root = path.join(dir, "root");
		await symlink(elsewhere, root);
		const files = new TempFiles(root);
		try {
			const file = await files.write(new Uint8Array([1]), "png");
			assert.ok(!file.startsWith(`${elsewhere}/`) && !file.startsWith(`${root}/`), file);
		} finally {
			await files.dispose();
			await rm(dir, { recursive: true, force: true });
			await rm(elsewhere, { recursive: true, force: true });
		}
	});
});

describe("clipboard tools", () => {
	it("uses wl-copy, then xclip, depending on the Linux session", () => {
		const tools = (env: NodeJS.ProcessEnv) => clipboardCandidates(env, "linux").map((c) => c.tool);
		assert.deepEqual(tools({ WAYLAND_DISPLAY: "wayland-0", DISPLAY: ":0" }), ["wl-copy", "xclip"]);
		assert.deepEqual(tools({ DISPLAY: ":0" }), ["xclip"]);
		assert.deepEqual(tools({}), []);
	});

	it("reports missing Linux tools in the supplied session", { skip: process.platform !== "linux" }, async () => {
		const dir = await mkdtemp(path.join(os.tmpdir(), "code-image-test-"));
		try {
			const env = { PATH: dir, WAYLAND_DISPLAY: "wayland-0", DISPLAY: ":0" };
			await assert.rejects(copyPngToClipboard(new Uint8Array(), env), (error) => {
				assert.ok(error instanceof ClipboardToolMissingError);
				assert.deepEqual(error.tried, ["wl-copy", "xclip"]);
				return true;
			});
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});

	it("uses Windows PowerShell in a single-threaded apartment on Windows", () => {
		const [candidate, ...rest] = clipboardCandidates({}, "win32");
		assert.equal(rest.length, 0);
		assert.equal(candidate?.tool, "powershell");
		assert.equal(candidate?.command, "powershell.exe");
		assert.ok(candidate?.args.includes("-STA"));
		const script = Buffer.from(candidate!.args.at(-1)!, "base64").toString("utf16le");
		assert.match(script, /SetData\('PNG'/);
		assert.match(script, /\$env:CODE_IMAGE_PNG/);
	});
});
