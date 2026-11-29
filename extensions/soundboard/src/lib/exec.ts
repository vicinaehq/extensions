import { execFile } from "node:child_process";
import { accessSync, constants } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";

export function which(bin: string): string | undefined {
  const dirs = [...(process.env.PATH ?? "").split(delimiter), "/usr/bin", "/bin", join(homedir(), ".local/bin")];
  for (const d of dirs) {
    if (!d) continue;
    const p = join(d, bin);
    try {
      accessSync(p, constants.X_OK);
      return p;
    } catch {
      /* keep looking */
    }
  }
}

/** A failed run; `exitCode` is the program's exit status when it ran and exited non-zero. */
export class RunError extends Error {
  constructor(
    message: string,
    readonly exitCode?: number,
  ) {
    super(message);
  }
}

/** Run a program (never through a shell) and return stdout; rejects with a RunError on failure. */
export function run(bin: string, args: string[], timeoutMs = 5000): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { timeout: timeoutMs }, (err, stdout, stderr) => {
      if (err) {
        const code = typeof err.code === "number" ? err.code : undefined;
        reject(new RunError(String(stderr).trim() || err.message, code));
      } else resolve(String(stdout));
    });
  });
}

export function errorMessage(e: unknown) {
  return e instanceof Error ? e.message : String(e);
}
