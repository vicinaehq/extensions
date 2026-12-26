import { accessSync, constants } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";

// Launchers started by the desktop session often miss user-level bin directories.
const EXTRA_DIRS = [
	join(homedir(), ".local/bin"),
	"/usr/local/bin",
	"/opt/homebrew/bin",
];

export const PATH_ENV = [process.env.PATH ?? "", ...EXTRA_DIRS].join(delimiter);

export function findBinary(name: string): string | null {
	for (const dir of PATH_ENV.split(delimiter)) {
		if (!dir) continue;
		const candidate = join(dir, name);
		try {
			accessSync(candidate, constants.X_OK);
			return candidate;
		} catch {
			// keep looking
		}
	}
	return null;
}

export const errorMessage = (error: unknown): string =>
	error instanceof Error ? error.message : String(error);
