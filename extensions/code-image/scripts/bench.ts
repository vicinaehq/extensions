/** Micro-benchmark of rasterisation cost per visual feature. npm run bench */
import { readFileSync } from "node:fs";
import path from "node:path";
import { CodeImageEngine } from "../src/lib/engine";
import { type Appearance, DEFAULT_APPEARANCE, DEFAULT_STYLE, type StyleOptions } from "../src/lib/settings";

const root = process.env.CODE_IMAGE_ROOT ?? process.cwd();
const code = readFileSync(path.join(root, "tests/fixtures/sample.ts"), "utf8");
const engine = await CodeImageEngine.create(path.join(root, "assets"));
const variants: [string, Partial<Appearance>, Partial<StyleOptions>][] = [
	["full", {}, {}],
	["no-shadow", {}, { shadow: false }],
	["no-backdrop", { frame: "transparent" }, {}],
	["block", { frame: "block" }, {}],
	["no-ligatures", {}, { ligatures: false }],
	["adwaita-mono", {}, { font: "adwaita-mono" }],
];
for (const [name, a, s] of variants) {
	const img = await engine.prepare({
		code,
		title: "x.ts",
		language: "auto",
		appearance: { ...DEFAULT_APPEARANCE, ...a },
		style: { ...DEFAULT_STYLE, ...s },
		tabSize: 4,
	});
	for (const zoom of [0.5, 1, 2, 4]) {
		engine.renderPng(img, zoom);
		const t = performance.now();
		const r = engine.renderPng(img, zoom);
		console.log(`${name.padEnd(12)} zoom ${zoom}  ${r.width}x${r.height}  ${(performance.now() - t).toFixed(0)}ms`);
	}
}
