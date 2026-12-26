import { existsSync, lstatSync, realpathSync, rmdirSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";

const inside = (base: string, file: string) => {
	const rel = relative(base, file);
	return (
		Boolean(rel) &&
		rel !== ".." &&
		!rel.startsWith(`..${sep}`) &&
		!isAbsolute(rel)
	);
};

/** Only regular files strictly inside the real download directory may be trashed. */
export function safeTrashPaths(dir: string, files: string[]): string[] {
	let root: string;
	try {
		root = realpathSync(dir);
	} catch {
		return [];
	}

	return [...new Set(files.map((f) => resolve(f)))].filter((file) => {
		try {
			return (
				inside(resolve(dir), file) &&
				lstatSync(file).isFile() &&
				inside(root, realpathSync(file)) &&
				realpathSync(file) === resolve(root, relative(resolve(dir), file))
			);
		} catch {
			return false;
		}
	});
}

/** Remove only empty ancestors of known payload files, never the download root or symlinks. */
export function pruneEmptyParents(dir: string, files: string[]): void {
	const root = resolve(dir);
	const realRoot = realpathSync(root);

	const parents = new Set<string>();
	for (const file of files) {
		let parent = dirname(resolve(file));
		while (inside(root, parent)) {
			parents.add(parent);
			parent = dirname(parent);
		}
	}
	for (const parent of [...parents].sort((a, b) => b.length - a.length)) {
		try {
			if (
				!lstatSync(parent).isDirectory() ||
				realpathSync(parent) !== resolve(realRoot, relative(root, parent))
			)
				continue;
			rmdirSync(parent); // atomic empty-only operation; never recursively delete unknown contents
		} catch (error) {
			if (
				!["ENOENT", "ENOTEMPTY", "EEXIST", "ENOTDIR"].includes(
					(error as NodeJS.ErrnoException).code ?? "",
				)
			)
				throw error;
		}
	}
}

/** Keep the entry until all known files are gone; never guess ownership of leftovers. */
export async function trashOwnedFiles(
	dir: string,
	files: string[],
	otherFiles: string[],
	trash: (paths: string[]) => Promise<unknown>,
	torrentRoot?: string,
): Promise<void> {
	const occupied = new Set(
		otherFiles.map((f) => {
			try {
				return realpathSync(f);
			} catch {
				return resolve(f);
			}
		}),
	);
	const existing = safeTrashPaths(dir, files);
	const safe = new Set(existing);
	for (const path of files.map((f) => resolve(f))) {
		try {
			lstatSync(path);
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
			throw error;
		}
		if (!safe.has(path))
			throw new Error(
				"An existing path cannot be safely moved to Trash. No files were moved.",
			);
	}
	if (existing.some((f) => occupied.has(realpathSync(f))))
		throw new Error(
			"Another download references these files. No files were moved.",
		);
	if (existing.length) await trash(existing);
	if (existing.some((f) => existsSync(f)))
		throw new Error(
			"Some files could not be moved to Trash. The download entry was kept.",
		);
	if (torrentRoot && existsSync(dir)) {
		const root = existsSync(torrentRoot)
			? realpathSync(torrentRoot)
			: resolve(torrentRoot);
		const sharedFolder = [...occupied].some((file) => {
			const rel = relative(root, file);
			return (
				rel === "" ||
				(rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
			);
		});
		if (!sharedFolder) pruneEmptyParents(dir, files);
		if (existsSync(torrentRoot))
			throw new Error(
				`Torrent folder contains remaining or unrelated files. They were kept for safety: ${torrentRoot}`,
			);
	}
}
