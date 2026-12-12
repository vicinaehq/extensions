/** Saving exports to disk: target directory, safe file names, atomic writes. */
import { existsSync } from "node:fs";
import { mkdir, open, readFile, rename, unlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export function expandHome(p: string): string {
	if (p === "~") return os.homedir();
	if (p.startsWith("~/") || (path.sep === "\\" && p.startsWith("~\\"))) return path.join(os.homedir(), p.slice(2));
	return p;
}

/** XDG_PICTURES_DIR from ~/.config/user-dirs.dirs, without spawning xdg-user-dir. */
async function xdgPicturesDir(): Promise<string | undefined> {
	// user-dirs.dirs is a freedesktop convention; Windows has no equivalent file.
	if (process.platform === "win32") return undefined;
	const config = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config");
	try {
		const text = await readFile(path.join(config, "user-dirs.dirs"), "utf8");
		const m = /^XDG_PICTURES_DIR="([^"]+)"/m.exec(text);
		if (!m?.[1]) return undefined;
		const dir = m[1].replace(/^\$(?:HOME|\{HOME\})(?=\/|$)/, os.homedir());
		// The spec only allows $HOME-relative or absolute paths; ignore anything else.
		if (!path.isAbsolute(dir)) return undefined;
		return path.resolve(dir) === os.homedir() ? undefined : dir;
	} catch {
		return undefined;
	}
}

/**
 * Directory for saved images: the user preference if set, otherwise the XDG
 * Pictures directory, ~/Pictures, ~/Downloads or the home directory.
 */
export async function resolveSaveDirectory(preference?: string): Promise<string> {
	const configured = preference?.trim();
	if (configured) {
		// Relative folders are taken relative to home, not the launcher's working directory.
		const dir = path.resolve(os.homedir(), expandHome(configured));
		await mkdir(dir, { recursive: true });
		return dir;
	}
	const candidates = [await xdgPicturesDir(), path.join(os.homedir(), "Pictures"), path.join(os.homedir(), "Downloads")];
	for (const c of candidates) if (c && existsSync(c)) return c;
	return os.homedir();
}

export function slugify(title: string): string {
	const slug = title
		.normalize("NFKD")
		.replace(/[̀-ͯ]/g, "")
		.replace(/[^\w.-]+/g, "-")
		.replace(/^[-.]+|[-.]+$/g, "")
		.slice(0, 60);
	// Windows reserves device names even before a file extension (e.g. CON.ts-<timestamp>.png).
	if (/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])\./i.test(slug)) return `_${slug}`;
	return slug || "code";
}

function timestamp(d = new Date()): string {
	const p = (n: number) => String(n).padStart(2, "0");
	return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

const MAX_NAME_ATTEMPTS = 1000;

/**
 * Claim a free name in `dir`, e.g. "main.rs-20261208-193012.png", by creating an
 * empty placeholder exclusively. Concurrent exports therefore never pick the
 * same name, and an existing file is never overwritten.
 */
export async function reserveUniquePath(dir: string, title: string, extension: string, now = new Date()): Promise<string> {
	const base = `${slugify(title)}-${timestamp(now)}`;
	for (let i = 1; i <= MAX_NAME_ATTEMPTS; i++) {
		const candidate = path.join(dir, i === 1 ? `${base}.${extension}` : `${base}-${i}.${extension}`);
		try {
			await (await open(candidate, "wx")).close();
			return candidate;
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
		}
	}
	throw new Error(`Couldn't find a free file name for ${base}.${extension} in ${dir}`);
}

/** Save `data` under a new unique name in `dir` and return its path. */
export async function writeNewFile(dir: string, title: string, extension: string, data: Uint8Array | string): Promise<string> {
	const file = await reserveUniquePath(dir, title, extension);
	try {
		await writeFileAtomic(file, data);
	} catch (error) {
		await unlink(file).catch(() => undefined);
		throw error;
	}
	return file;
}

/** Write via a temporary sibling + rename so a crash never leaves a half-written image. */
export async function writeFileAtomic(file: string, data: Uint8Array | string): Promise<void> {
	const unique = `${process.pid}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
	const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${unique}.tmp`);
	try {
		await writeFile(tmp, data);
		await rename(tmp, file);
	} catch (error) {
		await unlink(tmp).catch(() => undefined);
		throw error;
	}
}
