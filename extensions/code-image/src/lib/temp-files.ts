/**
 * Temporary preview images.
 *
 * Qt caches images by URL, so every preview gets a unique file name. Only the
 * newest few files are kept (the UI may still be loading the previous one);
 * the session directory is removed when the editor closes, and directories
 * left behind by crashed sessions are swept on the next start.
 */
import type { Stats } from "node:fs";
import { chmod, lstat, mkdir, mkdtemp, readdir, rm, unlink, utimes, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const KEEP_FILES = 3;
const STALE_AFTER_MS = 6 * 60 * 60 * 1000;

/** Session directories are touched at least this often while an editor is open. */
const HEARTBEAT_MS = 10 * 60 * 1000;

/**
 * Root for preview files: $XDG_RUNTIME_DIR (private per user) when available,
 * otherwise a per-user directory in the system temp dir (already per user on Windows).
 */
export function tempRoot(): string {
	const runtime = process.env.XDG_RUNTIME_DIR;
	if (runtime && path.isAbsolute(runtime)) return path.join(runtime, "vicinae-code-image");
	let uid = "user";
	try {
		const info = os.userInfo();
		// Windows reports uid -1; the user name is the meaningful identity there.
		uid = info.uid >= 0 ? String(info.uid) : info.username.replace(/[^\w.-]+/g, "_") || "user";
	} catch {
		// userInfo can throw in exotic environments; a shared name is still fine.
	}
	return path.join(os.tmpdir(), `vicinae-code-image-${uid}`);
}

export class TempFiles {
	private dir: Promise<string> | undefined;
	private files: string[] = [];
	private counter = 0;
	private disposed = false;

	constructor(private readonly root = tempRoot()) {}

	private heartbeat: ReturnType<typeof setInterval> | undefined;

	private sessionDir(): Promise<string> {
		if (this.disposed) return Promise.reject(disposedError());
		if (this.dir) return this.dir;
		const pending: Promise<string> = (async () => {
			const root = (await ensurePrivateRoot(this.root)) ? this.root : os.tmpdir();
			const dir = await mkdtemp(path.join(root, root === this.root ? "session-" : "vicinae-code-image-"));
			if (this.disposed) {
				// dispose() ran while the directory was being created; don't leak it.
				await rm(dir, { recursive: true, force: true }).catch(() => undefined);
				throw disposedError();
			}
			this.startHeartbeat(dir);
			return dir;
		})().catch((error) => {
			if (this.dir === pending) this.dir = undefined;
			throw error;
		});
		this.dir = pending;
		return pending;
	}

	/** Keep the session's mtime fresh so another editor's stale-session sweep never removes it. */
	private startHeartbeat(dir: string): void {
		clearInterval(this.heartbeat);
		this.heartbeat = setInterval(() => {
			const now = new Date();
			utimes(dir, now, now).catch(() => undefined);
		}, HEARTBEAT_MS);
		this.heartbeat.unref?.();
	}

	/** Write bytes to a new uniquely named file and prune older ones. */
	async write(data: Uint8Array, extension: string, keep = KEEP_FILES): Promise<string> {
		if (this.disposed) throw disposedError();
		const name = `${Date.now().toString(36)}-${(this.counter++).toString(36)}.${extension}`;
		const dir = this.sessionDir();
		let file = path.join(await dir, name);
		try {
			await writeFile(file, data, { mode: 0o600 });
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
			// dispose() removed the directory while we were writing: stop here.
			if (this.disposed) throw disposedError();
			// The session directory disappeared (e.g. a temp cleaner): start a new one,
			// unless a concurrent write already did.
			if (this.dir === dir) {
				this.dir = undefined;
				this.files = [];
			}
			file = path.join(await this.sessionDir(), name);
			await writeFile(file, data, { mode: 0o600 });
		}
		if (this.disposed) {
			await unlink(file).catch(() => undefined);
			throw disposedError();
		}
		this.files.push(file);
		while (this.files.length > keep) {
			const old = this.files.shift();
			if (old) unlink(old).catch(() => undefined);
		}
		return file;
	}

	async dispose(): Promise<void> {
		this.disposed = true;
		clearInterval(this.heartbeat);
		this.heartbeat = undefined;
		const dir = this.dir;
		this.dir = undefined;
		this.files = [];
		if (dir) {
			const resolved = await dir.catch(() => undefined);
			if (resolved) await rm(resolved, { recursive: true, force: true }).catch(() => undefined);
		}
	}
}

function disposedError(): Error {
	return new Error("Temporary files were already cleaned up");
}

/**
 * Create `root` if needed and confirm it is a real directory owned by the
 * current user and closed to others. A directory pre-created by another user
 * in a shared temp dir is never used.
 */
async function ensurePrivateRoot(root: string): Promise<boolean> {
	try {
		await mkdir(root, { recursive: true, mode: 0o700 });
		const s = await ownDirectory(root);
		if (!s) return false;
		if ((s.mode & 0o077) !== 0) await chmod(root, 0o700);
		return true;
	} catch {
		return false;
	}
}

/** Stats of `p` when it is a real directory (not a symlink) owned by the current user. */
async function ownDirectory(p: string): Promise<Stats | undefined> {
	const s = await lstat(p);
	if (!s.isDirectory() || s.isSymbolicLink()) return undefined;
	if (typeof process.getuid === "function" && s.uid !== process.getuid()) return undefined;
	return s;
}

/** Remove session directories older than a few hours (left by crashes or kills). */
export async function sweepStaleSessions(root = tempRoot(), now = Date.now()): Promise<void> {
	let entries: string[];
	try {
		// Same checks as before writing: never follow a planted symlink or sweep someone else's directory.
		if (!(await ownDirectory(root))) return;
		entries = await readdir(root);
	} catch {
		return;
	}
	await Promise.all(
		entries
			.filter((e) => e.startsWith("session-"))
			.map(async (e) => {
				const full = path.join(root, e);
				try {
					const s = await ownDirectory(full);
					if (s && now - s.mtimeMs > STALE_AFTER_MS) await rm(full, { recursive: true, force: true });
				} catch {
					// Already gone or not ours.
				}
			}),
	);
}
