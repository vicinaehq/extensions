#!/usr/bin/env node
// Bundle TypeScript entry points with esbuild and run them with Node.
// Used for unit tests and the sample renderer (Vicinae itself is not needed).
//   node scripts/run-ts.mjs --test tests/*.test.ts
//   node scripts/run-ts.mjs scripts/render-samples.ts <out-dir>
import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(root, "node_modules", ".cache", "code-image-run");
const args = process.argv.slice(2);
const testMode = args[0] === "--test";

/**
 * Expand a `*` in the file name ourselves: npm runs scripts through cmd.exe on
 * Windows, which passes `tests/*.test.ts` through literally.
 */
function expandGlob(pattern) {
	const base = path.basename(pattern);
	if (!base.includes("*")) return [pattern];
	const dir = path.dirname(pattern);
	const escaped = base.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
	const re = new RegExp(`^${escaped}$`);
	const matches = readdirSync(dir).filter((name) => re.test(name)).sort();
	return matches.map((name) => path.join(dir, name));
}

const entries = testMode ? args.slice(1).flatMap(expandGlob) : args.slice(0, 1);
const passThrough = testMode ? [] : args.slice(1);
if (entries.length === 0) {
	console.error("usage: run-ts.mjs [--test] <entry.ts...> [args]");
	process.exit(2);
}

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });
await esbuild.build({
	entryPoints: entries.map((e) => path.resolve(e)),
	outdir: outDir,
	outbase: root,
	bundle: true,
	platform: "node",
	format: "esm",
	outExtension: { ".js": ".mjs" },
	target: "node22",
	sourcemap: "inline",
	logLevel: "warning",
	banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
	define: { "process.env.CODE_IMAGE_ROOT": JSON.stringify(root) },
});

const built = entries.map((e) => path.join(outDir, path.relative(root, path.resolve(e))).replace(/\.tsx?$/, ".mjs"));
const nodeArgs = testMode ? ["--enable-source-maps", "--test", ...built] : ["--enable-source-maps", built[0], ...passThrough];
const result = spawnSync(process.execPath, nodeArgs, { stdio: "inherit", env: { ...process.env, CODE_IMAGE_ROOT: root } });
process.exit(result.status ?? 1);
