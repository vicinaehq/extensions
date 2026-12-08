/** Export operations (clipboard / files) with user feedback. */
import { mkdir, readdir, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Clipboard, environment } from "@vicinae/api";
import { ClipboardToolMissingError, copyPngToClipboard } from "../lib/clipboard-image";
import type { CodeImageEngine, PreparedImage } from "../lib/engine";
import { languageTitle } from "../lib/languages";
import { decideExportScale, fmt } from "../lib/limits";
import { resolveSaveDirectory, writeNewFile } from "../lib/save";

export interface ExportedPng {
	png: Uint8Array;
	width: number;
	height: number;
	scale: number;
	reducedFrom?: number;
}

/** Let Vicinae paint a toast before a long synchronous rasterisation starts. */
export function yieldToUi(): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, 30));
}

export function rasterizeForExport(engine: CodeImageEngine, image: PreparedImage, requestedScale: number): ExportedPng {
	const { scale, reduced } = decideExportScale(image.width, image.height, requestedScale);
	const { png, width, height } = engine.renderPng(image, scale);
	return { png, width, height, scale, reducedFrom: reduced ? requestedScale : undefined };
}

export function describeSize(r: ExportedPng): string {
	const base = `${fmt(r.width)} × ${fmt(r.height)} px`;
	return r.reducedFrom ? `${base} — scale lowered to ${r.scale}× (from ${r.reducedFrom}×) to stay within size limits` : base;
}

export interface CopyOutcome {
	/** "image" = real image/png data; "file" = a file reference fallback. */
	kind: "image" | "file";
	detail?: string;
}

/**
 * Put the PNG on the clipboard as image data. When no clipboard tool (wl-copy,
 * xclip or Windows PowerShell) is available, fall back to Vicinae's clipboard with a file reference (works for
 * file managers and some apps) and report why.
 */
export async function copyPng(png: Uint8Array): Promise<CopyOutcome> {
	try {
		await copyPngToClipboard(png);
		return { kind: "image" };
	} catch (error) {
		if (!(error instanceof ClipboardToolMissingError)) throw error;
		const file = await writeClipboardFallbackFile(png);
		await Clipboard.copy({ file });
		return { kind: "file", detail: error.message };
	}
}

/** Fallback files must outlive the editor, so they live in the support dir (last 5 kept). */
async function writeClipboardFallbackFile(png: Uint8Array): Promise<string> {
	const dir = path.join(environment.supportPath, "clipboard");
	await mkdir(dir, { recursive: true });
	const file = await writeNewFile(dir, "code-image", "png", png);
	const entries = await readdir(dir);
	const files = await Promise.all(
		entries.filter((e) => e.endsWith(".png")).map(async (e) => ({ f: path.join(dir, e), t: (await stat(path.join(dir, e))).mtimeMs })),
	);
	files.sort((a, b) => b.t - a.t);
	await Promise.all(files.slice(5).map(({ f }) => rm(f, { force: true })));
	return file;
}

export async function saveToDisk(
	data: Uint8Array | string,
	extension: "png" | "svg",
	title: string,
	language: string,
	saveDirectory?: string,
): Promise<string> {
	const dir = await resolveSaveDirectory(saveDirectory);
	return writeNewFile(dir, title.trim() || languageTitle(language), extension, data);
}

export function tildify(p: string): string {
	const home = os.homedir();
	return p.startsWith(`${home}${path.sep}`) ? `~${path.sep}${p.slice(home.length + 1)}` : p;
}
