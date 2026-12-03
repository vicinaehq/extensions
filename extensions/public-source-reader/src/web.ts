import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

type SearchResult = { title?: string; url: string; description?: string };

async function command(args: string[], signal: AbortSignal) {
  const home = await mkdtemp(join(tmpdir(), "source-reader-"));
  try {
    const { stdout } = await run("webrouter", args, {
      cwd: home,
      env: { HOME: home, PATH: process.env.PATH },
      signal,
      timeout: 45_000,
      maxBuffer: 8 * 1024 * 1024,
    });
    return JSON.parse(stdout);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new Error("Install the WebRouter CLI and add it to Vicinae’s PATH.");
    }
    throw new Error("WebRouter could not complete the request. Try again later.");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}

export async function search(query: string, signal: AbortSignal): Promise<SearchResult[]> {
  const reply = await command(["search", "--timeout", "30", "--no-data-apis", "-n", "5", "--", query], signal);
  return (reply.results ?? []).filter((item: SearchResult) => {
    try {
      const url = new URL(item.url);
      return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password;
    } catch {
      return false;
    }
  });
}

export async function read(url: string, signal: AbortSignal): Promise<string> {
  const reply = await command(["extract", "--timeout", "30", "--format", "text", "--", url], signal);
  const document = reply.documents?.find((item: {url: string}) => item.url === url);
  if (!document?.content?.trim()) throw new Error("The selected page returned no readable text.");
  return document.content.trim();
}
