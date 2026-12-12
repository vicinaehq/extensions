/**
 * Render a matrix of sample images with the real pipeline (outside Vicinae).
 *   npm run samples -- [out-dir]
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { CodeImageEngine } from "../src/lib/engine";
import { BUNDLED_FONTS } from "../src/lib/fonts/catalog";
import { renderPng } from "../src/lib/rasterize";
import { type Appearance, DEFAULT_APPEARANCE, DEFAULT_STYLE, type StyleOptions } from "../src/lib/settings";

const root = process.env.CODE_IMAGE_ROOT ?? process.cwd();
const out = path.resolve(process.argv[2] ?? path.join(root, "samples-out"));
mkdirSync(out, { recursive: true });
const fixture = (f: string) => readFileSync(path.join(root, "tests/fixtures", f), "utf8");

const cases: { name: string; file: string; title?: string; a?: Partial<Appearance>; s?: Partial<StyleOptions>; svg?: boolean }[] = [
	{ name: "default-ts", file: "sample.ts", title: "snippet.ts", svg: true },
	{ name: "light-github-numbers", file: "sample.ts", a: { theme: "github", darkMode: false, lineNumbers: true } },
	{ name: "unicode-emoji", file: "unicode.py", title: "unicode.py", a: { theme: "rose-pine" } },
	{ name: "tabs-go-kanagawa", file: "tabs.go", title: "main.go", a: { theme: "kanagawa", lineNumbers: true } },
	{ name: "long-fixed-800-nowrap", file: "long-line.js", a: { widthMode: "800" } },
	{ name: "long-fixed-800-wrap", file: "long-line.js", a: { widthMode: "800", wrap: true, lineNumbers: true } },
	{ name: "transparent", file: "sample.ts", a: { frame: "transparent", theme: "one" } },
	{ name: "code-block-only", file: "sample.ts", a: { frame: "block", theme: "night-owl" }, s: { windowButtons: "none" } },
	{ name: "wide-3840", file: "sample.ts", a: { widthMode: "3840", theme: "gruvbox" } },
	{ name: "no-ligatures", file: "sample.ts", title: "snippet.ts", s: { ligatures: false } },
	{
		name: "graphite-square-relaxed",
		file: "sample.ts",
		title: "snippet.ts",
		a: { theme: "vitesse" },
		s: { windowButtons: "graphite", corners: "none", lineSpacing: "relaxed" },
	},
	...BUNDLED_FONTS.map((f) => ({
		name: `font-${f.id}`,
		file: "sample.ts",
		title: f.title,
		a: { theme: "night-owl" },
		s: { font: f.id },
	})),
];

const engine = await CodeImageEngine.create(path.join(root, "assets"));
for (const c of cases) {
	const appearance = { ...DEFAULT_APPEARANCE, ...c.a };
	const style = { ...DEFAULT_STYLE, ...c.s };
	const t0 = performance.now();
	const img = await engine.prepare({
		code: fixture(c.file),
		title: c.title ?? "",
		language: "auto",
		appearance,
		style,
		tabSize: 4,
	});
	const t1 = performance.now();
	const zoom = c.name === "wide-3840" ? 0.5 : 1;
	const { png, width, height } = engine.renderPng(img, zoom);
	const t2 = performance.now();
	writeFileSync(path.join(out, `${c.name}.png`), png);
	if (c.svg) writeFileSync(path.join(out, `${c.name}.svg`), engine.exportSvg(img));
	console.log(
		`${c.name.padEnd(24)} ${img.language.padEnd(11)} ${String(img.width).padStart(5)}×${String(img.height).padEnd(5)} -> ${width}×${height}  prepare ${(t1 - t0).toFixed(0)}ms raster ${(t2 - t1).toFixed(0)}ms${img.notes.length ? `\n    notes: ${img.notes.join(" | ")}` : ""}`,
	);
}

// Font specimen sheet for the README: one short code block per bundled font,
// rendered at 2× in two columns so the glyphs stay legible at page width.
const SPECIMEN = "// 0O Il1 {} => != <= ->\nconst sum = (a, b) => a + b;\nif (n !== 0x1F) return [n];";
const tiles = [];
for (const f of BUNDLED_FONTS) {
	const img = await engine.prepare({
		code: SPECIMEN,
		title: f.title,
		language: "javascript",
		appearance: { ...DEFAULT_APPEARANCE, frame: "block", theme: "night-owl", widthMode: "custom", customWidth: 340 },
		style: { ...DEFAULT_STYLE, font: f.id, windowButtons: "none" },
		tabSize: 4,
	});
	tiles.push(engine.renderPng(img, 2));
}
const COLUMNS = 2;
const GAP = 32;
const tileW = Math.max(...tiles.map((t) => t.width));
const tileH = Math.max(...tiles.map((t) => t.height));
const rows = Math.ceil(tiles.length / COLUMNS);
const sheetW = COLUMNS * tileW + (COLUMNS - 1) * GAP;
const sheetH = rows * tileH + (rows - 1) * GAP;
const images = tiles.map((t, i) => {
	const x = (i % COLUMNS) * (tileW + GAP);
	const y = Math.floor(i / COLUMNS) * (tileH + GAP);
	const data = Buffer.from(t.png).toString("base64");
	return `<image x="${x}" y="${y}" width="${t.width}" height="${t.height}" xlink:href="data:image/png;base64,${data}"/>`;
});
const sheet = renderPng(
	`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${sheetW}" height="${sheetH}">${images.join("")}</svg>`,
	[],
	"sans-serif",
	1,
);
writeFileSync(path.join(out, "fonts.png"), sheet.png);
console.log(`fonts.png                ${BUNDLED_FONTS.length} fonts      -> ${sheet.width}×${sheet.height}`);
