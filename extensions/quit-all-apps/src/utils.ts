import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import type { AppTarget } from "./types";
import { UserFacingError } from "./types";

/**
 * Extract error message from any error type
 */
export function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return "Unknown error";
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface RunResult {
  stdout: string;
  stderr: string;
}

export interface RunOptions {
  timeout?: number;
  /** Hint shown to the user when the binary is not installed. */
  installHint?: string;
}

/**
 * Promise wrapper around execFile (no shell, so app names and IDs can never
 * be interpreted as shell syntax). Missing binaries become a UserFacingError
 * that tells the user what to install.
 */
export function run(
  file: string,
  args: string[],
  options: RunOptions = {},
): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    execFile(
      file,
      args,
      {
        timeout: options.timeout ?? 10_000,
        maxBuffer: 16 * 1024 * 1024,
        windowsHide: true,
        encoding: "utf8",
      },
      (error, stdout, stderr) => {
        if (!error) {
          resolve({ stdout, stderr });
          return;
        }
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
          reject(
            new UserFacingError(
              `${file} not found`,
              options.installHint ??
                `The "${file}" command is required but is not installed or not in PATH.`,
            ),
          );
          return;
        }
        // Keep stderr: callers inspect it (e.g. macOS permission errors).
        const enriched = error as Error & { stdout?: string; stderr?: string };
        enriched.stdout = stdout;
        enriched.stderr = stderr;
        reject(enriched);
      },
    );
  });
}

/** Is a process still alive? Zombies (exited, not yet reaped) count as dead. */
export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
  } catch (error) {
    // EPERM means the process exists but belongs to someone else.
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
  if (process.platform === "linux") {
    try {
      const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
      const state = stat.slice(stat.lastIndexOf(")") + 2, stat.lastIndexOf(")") + 3);
      if (state === "Z" || state === "X") return false;
    } catch {
      return false;
    }
  }
  return true;
}

export function isAppRunning(app: AppTarget): boolean {
  return app.pids.some(isAlive);
}

/** Send a signal to every pid of every app; individual failures are ignored. */
export function signalApps(apps: AppTarget[], signal: NodeJS.Signals): void {
  for (const app of apps) {
    for (const pid of app.pids) {
      try {
        process.kill(pid, signal);
      } catch {
        // already gone, or not ours to kill
      }
    }
  }
}

/**
 * PIDs that must never be touched: this extension's own process and its
 * ancestors (Vicinae itself, and whatever launched Vicinae).
 */
export function getProtectedPids(): Set<number> {
  const pids = new Set<number>([process.pid, process.ppid]);
  if (process.platform === "linux") {
    let current = process.ppid;
    for (let depth = 0; depth < 32 && current > 1; depth++) {
      try {
        const stat = readFileSync(`/proc/${current}/stat`, "utf8");
        const parent = Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1]);
        if (!Number.isFinite(parent) || parent <= 1 || pids.has(parent)) break;
        pids.add(parent);
        current = parent;
      } catch {
        break;
      }
    }
  }
  return pids;
}

/** Split a comma/newline separated preference into lowercase tokens. */
export function parseList(value: string | undefined): string[] {
  return (value ?? "")
    .split(/[,\n]/)
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

/** Group items by a key, preserving first-seen order. */
export function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const bucket = groups.get(k);
    if (bucket) bucket.push(item);
    else groups.set(k, [item]);
  }
  return groups;
}
