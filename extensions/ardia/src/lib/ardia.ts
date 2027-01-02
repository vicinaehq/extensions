import { execFile } from "child_process";
import { existsSync } from "fs";
import { homedir } from "os";
import { join } from "path";
import { getPreferenceValues, showToast, Toast } from "@vicinae/api";
import { debugLog } from "./log";
import { operationLabel, redactMessage } from "./log-format";
import { showFailureToast } from "./toast";
import type { Preferences } from "./types";

const CLI_NOT_FOUND =
  "The ardia CLI was not found. Install Ardia's command line tool, or set its path in the extension preferences (Ardia CLI Path). Run `which ardia` in a terminal to find it.";

function knownCliPaths(): string[] {
  const paths = [join(homedir(), ".local/bin/ardia"), "/usr/local/bin/ardia", "/usr/bin/ardia"];
  if (process.env.XDG_BIN_HOME) paths.push(join(process.env.XDG_BIN_HOME, "ardia"));
  return paths;
}

/** Ask the user's login shell, which knows the PATH a GUI launcher does not get. */
function findInShell(): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile(
      process.env.SHELL || "/bin/sh",
      ["-lic", "command -v ardia"],
      { timeout: 5000 },
      (err, stdout) => {
        if (err) return resolve(undefined);
        const lines = stdout.trim().split("\n").filter(Boolean);
        const candidate = lines[lines.length - 1]?.trim();
        resolve(
          candidate && candidate.startsWith("/") && existsSync(candidate) ? candidate : undefined,
        );
      },
    );
  });
}

let cachedBin: string | undefined;

export async function resolveArdiaBin(): Promise<string> {
  const custom = (getPreferenceValues<Preferences>().ardiaPath ?? "").trim();
  if (custom) {
    const expanded = custom.replace(/^~(?=\/|$)/, homedir());
    if (!existsSync(expanded)) {
      throw new Error(`The configured Ardia CLI path does not exist: ${expanded}`);
    }
    return expanded;
  }

  if (cachedBin && existsSync(cachedBin)) return cachedBin;

  cachedBin = knownCliPaths().find((p) => existsSync(p)) ?? (await findInShell());
  if (!cachedBin) throw new Error(CLI_NOT_FOUND);
  return cachedBin;
}

export type ArdiaRunOptions = {
  timeout?: number;
  env?: Record<string, string>;
};

const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** PATH for child processes; never contains empty segments (cwd lookups). */
function childPath(): string {
  const parts = (process.env.PATH ?? "").split(":").filter(Boolean);
  for (const dir of [join(homedir(), ".local/bin"), "/usr/local/bin", "/usr/bin", "/bin"]) {
    if (!parts.includes(dir)) parts.push(dir);
  }
  return parts.join(":");
}

export async function ardia(args: string[], opts: ArdiaRunOptions = {}): Promise<string> {
  const started = Date.now();
  const op = operationLabel(args);
  const timeout = opts.timeout ?? 60_000;

  let file: string;
  try {
    file = await resolveArdiaBin();
  } catch (e) {
    debugLog("ardia", "error", {
      op,
      ms: Date.now() - started,
      message: redactMessage(errorText(e)),
    });
    throw e;
  }

  return new Promise((resolve, reject) => {
    execFile(
      file,
      args,
      {
        timeout,
        maxBuffer: 64 * 1024 * 1024,
        env: { ...process.env, ...opts.env, PATH: childPath() },
      },
      (err, stdout, stderr) => {
        if (!err) {
          debugLog("ardia", "ok", { op, ms: Date.now() - started });
          return resolve(stdout);
        }
        const e = err as unknown as {
          code?: string | number | null;
          killed?: boolean;
          message?: string;
        };
        const message = (stderr || stdout || e.message || "").trim();
        let failure: string;
        if (e.code === "ENOENT") failure = CLI_NOT_FOUND;
        else if (e.killed) failure = `ardia ${args[0] ?? ""} timed out after ${timeout} ms`;
        else if (e.code === 2) {
          failure =
            message ||
            "Ardia isn't answering. Is Ardia running and is control allowed in its settings?";
        } else failure = message || "ardia command failed";

        debugLog("ardia", "error", {
          op,
          ms: Date.now() - started,
          code: e.code ?? undefined,
          killed: e.killed || undefined,
          message: redactMessage(failure),
        });
        return reject(new Error(failure));
      },
    );
  });
}

export async function call<T = unknown>(
  method: string,
  params: Record<string, unknown> = {},
  opts: ArdiaRunOptions = {},
): Promise<T> {
  const out = await ardia(["call", method, "--json", "--params", JSON.stringify(params)], opts);
  if (!out.trim()) return null as T;
  try {
    return JSON.parse(out) as T;
  } catch {
    return out as T;
  }
}

/** Run an action, toast on success/failure (same contract as the Raycast original). */
export async function act(
  title: string,
  fn: () => Promise<unknown>,
  onDone?: () => void,
): Promise<boolean> {
  const toast = await showToast({ style: Toast.Style.Animated, title });
  try {
    await fn();
    toast.style = Toast.Style.Success;
    toast.title = `${title} ✓`;
    onDone?.();
    return true;
  } catch (e) {
    await toast.hide();
    await showFailureToast(e, `${title} failed`);
    return false;
  }
}
