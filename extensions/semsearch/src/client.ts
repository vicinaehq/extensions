import { execFile } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { promisify } from "util";
import { FileKind, SearchHit, SearchResponse } from "./types";

const execFileAsync = promisify(execFile);

export function normalizeDaemonUrl(raw?: string): string {
  const trimmed = (raw || "").trim().replace(/\/+$/, "");
  return trimmed || "http://127.0.0.1:47821";
}

function resolveCliBinary(): string {
  const homeDir = os.homedir();
  const candidates = [
    path.join(homeDir, ".local", "bin", "semsearch"),
    path.resolve(__dirname, "..", "..", "target", "release", "semsearch"),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      return p;
    }
  }
  return "semsearch";
}

export async function searchSemantic(
  query: string,
  kind: FileKind | "all" = "all",
  limit = 30,
  daemonUrl?: string
): Promise<SearchResponse> {
  const trimmed = query.trim();
  if (!trimmed) {
    return { query: "", results: [], strong_count: 0, weak_count: 0, took_ms: 0 };
  }

  const baseUrl = normalizeDaemonUrl(daemonUrl);

  try {
    const url = `${baseUrl}/search?q=${encodeURIComponent(trimmed)}&kind=${encodeURIComponent(kind)}&limit=${limit}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const resp = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (resp.ok) {
      return (await resp.json()) as SearchResponse;
    }
  } catch {
    // Daemon offline; fall back to local CLI
  }

  const bin = resolveCliBinary();
  const { stdout } = await execFileAsync(
    bin,
    ["search", trimmed, "--kind", kind, "--limit", String(limit), "--json"],
    { timeout: 15000, maxBuffer: 10 * 1024 * 1024 }
  );
  return JSON.parse(stdout.trim()) as SearchResponse;
}

export async function openSearchHit(hit: SearchHit, daemonUrl?: string): Promise<void> {
  const baseUrl = normalizeDaemonUrl(daemonUrl);
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    const resp = await fetch(`${baseUrl}/open`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        path: hit.path,
        kind: hit.kind,
        loc: hit.loc,
        vault_name: hit.vault_name,
        open_uri: hit.open_uri,
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (resp.ok) {
      return;
    }
  } catch {
    // Fall back to CLI open
  }

  const bin = resolveCliBinary();
  const args = ["open", hit.path];
  if (hit.loc != null) {
    args.push("--loc", String(hit.loc));
  }
  if (hit.vault_name) {
    args.push("--vault", hit.vault_name);
  }
  await execFileAsync(bin, args, { timeout: 5000 });
}
