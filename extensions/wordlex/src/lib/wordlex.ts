/**
 * Shell-out wrapper for the `wordlex` CLI binary.
 *
 * Spawns the installed `wordlex` binary with JSON output flags. This reuses
 * the exact same SQLite database and query logic from the desktop app — no
 * data duplication.
 *
 * Requires the WordLex desktop app to be installed (the `wordlex` binary
 * must be on $PATH).
 */

import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { closeMainWindow, showToast, Toast } from "@vicinae/api";
import type { KeyModifier } from "@vicinae/api";
import type { WordDetail, SearchResult } from "./types";

const EXEC_TIMEOUT_MS = 3000;

const execFileAsync = promisify(execFile);

/** Platform-aware command modifier: 'cmd' (Command) on macOS, 'ctrl' (Control) on Linux/Windows */
const isMac = typeof process !== "undefined" && process.platform === "darwin";
export const cmdModifier: KeyModifier = isMac ? "cmd" : "ctrl";

/** Launch the WordLex desktop app with a word pre-loaded in the search bar. */
export async function openInWordLex(word: string) {
  const child = spawn("wordlex", [`--search=${word}`], {
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  });
  // spawn reports a missing binary asynchronously via the 'error' event, so a
  // try/catch around spawn never fires. Surface the failure to the user here.
  child.on("error", () => {
    showToast({
      style: Toast.Style.Failure,
      title: "Could not open WordLex",
      message:
        "Is WordLex installed? Make sure the 'wordlex' command is available on your PATH.",
    });
  });
  child.unref();
  // Match Action.OpenInBrowser: close the launcher once the app has been
  // launched. The child is detached, so it survives the launcher closing.
  try {
    await closeMainWindow();
  } catch {
    // Closing the launcher is best-effort; the app still opens.
  }
}

/**
 * Look up a word and return its full detail without blocking the UI thread.
 * Returns null if the word is not found.
 * Rejects if the binary is missing or the DB is unavailable.
 */
export async function lookupWordAsync(
  word: string
): Promise<WordDetail | null> {
  const sanitized = word.trim().toLowerCase();
  if (!sanitized) return null;

  const trimmed = await runWordlexJson([`--cli-json=${sanitized}`]);
  if (!trimmed || trimmed === "null") return null;

  return JSON.parse(trimmed) as WordDetail;
}

/**
 * Prefix search for the type-ahead list, without blocking the UI thread.
 * Returns an array of lightweight search results.
 */
export async function searchWordsAsync(
  prefix: string
): Promise<SearchResult[]> {
  const sanitized = prefix.trim().toLowerCase();
  if (!sanitized) return [];

  const trimmed = await runWordlexJson([`--search-json=${sanitized}`]);
  if (!trimmed || trimmed === "[]") return [];

  return JSON.parse(trimmed) as SearchResult[];
}

/**
 * Fetch a random word's full detail from the database, without blocking the
 * UI thread.
 * Returns null if no word is found (unlikely but possible on empty DB).
 */
export async function randomWordAsync(): Promise<WordDetail | null> {
  const trimmed = await runWordlexJson(["--random-json"]);
  if (!trimmed || trimmed === "null") return null;

  return JSON.parse(trimmed) as WordDetail;
}

/** Run `wordlex <args>` asynchronously and return trimmed stdout. */
async function runWordlexJson(args: string[]): Promise<string> {
  try {
    const { stdout } = await execFileAsync("wordlex", args, {
      timeout: EXEC_TIMEOUT_MS,
      encoding: "utf-8",
      windowsHide: true,
    });
    return stdout.trim();
  } catch (err: unknown) {
    throw toWordLexError(err);
  }
}

/** Normalize child_process failures into actionable Error messages. */
function toWordLexError(err: unknown): Error {
  if (isExecError(err) && (err.code === "ENOENT" || err.status === 127)) {
    return new Error(
      "WordLex not found. Install it from https://github.com/vedesh-padal/wordlex/releases and make sure the 'wordlex' command is on your PATH.",
      { cause: err }
    );
  }
  if (isExecError(err)) {
    const stderr = stderrText(err.stderr);
    if (/database not found/i.test(stderr)) {
      return new Error(
        "WordLex's database is not set up yet. Open the WordLex app once to initialize it, then try again.",
        { cause: err }
      );
    }
    if (stderr) {
      return new Error(stderr, { cause: err });
    }
  }
  return err instanceof Error ? err : new Error(String(err));
}

/**
 * Extract a human-readable message from WordLex's stderr. The JSON commands
 * emit `{"error":"..."}`; other failures may be plain text.
 */
function stderrText(stderr: string | Buffer | undefined): string {
  const raw = String(stderr ?? "").trim();
  if (!raw) return "";

  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed === "object" &&
      "error" in parsed &&
      typeof (parsed as { error: unknown }).error === "string"
    ) {
      return (parsed as { error: string }).error.trim();
    }
  } catch {
    // Not JSON; fall through to the raw stderr.
  }

  return raw;
}

/** Type guard for Node.js child_process exec errors */
function isExecError(err: unknown): err is {
  status?: number | null;
  code?: string | number;
  stderr?: string | Buffer;
} {
  return (
    typeof err === "object" &&
    err !== null &&
    ("status" in err || "code" in err)
  );
}
