import { randomUUID } from "node:crypto";
import {
	mkdirSync,
	readdirSync,
	renameSync,
	rmSync,
	rmdirSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";

function processExists(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ESRCH") return false;
		return true; // Never steal a lock on an uncertain permission/error result.
	}
}

/** Cross-process lock. Publish a nonempty directory atomically; reclaim only dead owners. */
export function acquireMutation(dir: string, name: string): () => void {
	mkdirSync(dir, { recursive: true, mode: 0o700 });
	const target = join(dir, `.${name}.lock`);
	const owner = `${process.pid}-${randomUUID()}`;
	const temporary = join(dir, `.${name}-${owner}.tmp`);
	mkdirSync(temporary, { mode: 0o700 });
	try {
		writeFileSync(join(temporary, owner), "", { mode: 0o600 });
		for (let attempt = 0; attempt < 3; attempt++) {
			try {
				renameSync(temporary, target);
				return () => {
					rmSync(join(target, owner), { force: true });
					// A new owner might already have published a nonempty lock.
					try {
						rmdirSync(target);
					} catch {
						/* no longer ours */
					}
				};
			} catch (error) {
				if (
					!["EEXIST", "ENOTEMPTY"].includes(
						(error as NodeJS.ErrnoException).code ?? "",
					)
				)
					throw error;
			}
			let owners: string[];
			try {
				owners = readdirSync(target);
			} catch (error) {
				if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
				throw error;
			}
			if (
				owners.some((entry) => {
					const pid = Number(entry.match(/^(\d+)-[a-f0-9-]+$/)?.[1]);
					return !Number.isSafeInteger(pid) || pid <= 1 || processExists(pid);
				})
			)
				break;
			// Remove only the exact dead owner's entry; never recursively remove a published lock.
			for (const entry of owners) rmSync(join(target, entry), { force: true });
		}
		throw new Error(
			"Another download action is in progress. Try again shortly.",
		);
	} finally {
		rmSync(temporary, { recursive: true, force: true });
	}
}
