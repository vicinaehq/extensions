import { Toast, environment, showToast } from "@vicinae/api";
import { access, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { errorMessage } from "./exec";
import { soundFolders } from "./sounds";

export const BASE = "https://www.myinstants.com";
const MAX_BYTES = 10 * 1024 * 1024;
const HEADERS = { "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) Vicinae-Soundboard" };

export type Instant = { name: string; mp3: string; page?: string };

const decode = (s: string) =>
  s
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, "&");

export function parseInstants(html: string): Instant[] {
  const out: Instant[] = [];
  const seen = new Set<string>();
  // Each instant is a <div class="instant"> holding a play('/media/sounds/x.mp3') button and a link to its page.
  for (const block of html.split('<div class="instant">').slice(1)) {
    const mp3 = block.match(/play\('(\/media\/sounds\/[^']+\.mp3)'/)?.[1];
    if (!mp3 || seen.has(mp3) || !/^\/media\/sounds\/[\w.%()\-]+\.mp3$/i.test(mp3)) continue;
    seen.add(mp3);
    const link = block.match(/<a href="(\/[a-z-]+\/instant\/[^"]+)"[^>]*class="instant-link[^"]*">([^<]*)<\/a>/);
    const title = block.match(/title="Play (.*?) sound"/)?.[1];
    const name = decode(link?.[2] ?? title ?? "").trim() || (mp3.split("/").pop() ?? "").replace(/\.mp3$/i, "");
    out.push({ name, mp3: BASE + mp3, page: link ? BASE + link[1] : undefined });
  }
  return out;
}

export async function fetchText(url: string, signal: AbortSignal) {
  const res = await fetch(url, { headers: HEADERS, signal });
  if (!res.ok) throw new Error(`myinstants.com answered ${res.status}`);
  return res.text();
}

/** Only myinstants.com sound URLs are ever downloaded. */
function assertInstantUrl(url: string) {
  const u = new URL(url);
  if (u.origin !== BASE || !/^\/media\/sounds\/[\w.%()\-]+\.mp3$/i.test(u.pathname)) throw new Error("Not a MyInstants sound URL");
}

async function download(url: string, dest: string) {
  assertInstantUrl(url);
  const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(20000) });
  if (!res.ok || !res.body) throw new Error(`Download failed (${res.status})`);
  if (Number(res.headers.get("content-length") ?? 0) > MAX_BYTES) throw new Error("File is larger than 10 MB");
  // Stream with a hard cap so a missing or wrong content-length can't make us buffer a huge file.
  const chunks: Uint8Array[] = [];
  let total = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BYTES) {
      await reader.cancel();
      throw new Error("File is larger than 10 MB");
    }
    chunks.push(value);
  }
  await writeFile(dest, Buffer.concat(chunks));
}

const safeFileName = (name: string) =>
  name
    .replace(/[^\p{L}\p{N} ._()-]+/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80) || "sound";

export const exists = (p: string) =>
  access(p).then(
    () => true,
    () => false,
  );

export const previewDir = () => join(environment.supportPath, "previews");

/** Local copy of a clip, downloaded once and kept while it is in Recent. */
export async function cachedCopy(i: Pick<Instant, "mp3">): Promise<string> {
  const dir = previewDir();
  await mkdir(dir, { recursive: true });
  const file = join(dir, decodeURIComponent(new URL(i.mp3).pathname.split("/").pop() ?? "sound.mp3").replace(/[/\\]/g, "_"));
  if (!(await exists(file))) await download(i.mp3, file);
  return file;
}

/** Save a clip into the first sound folder. Returns the path and whether it already existed. */
export async function saveToSoundboard(i: Instant): Promise<{ dest: string; existed: boolean }> {
  const dir = join(soundFolders()[0], "MyInstants");
  await mkdir(dir, { recursive: true });
  const dest = join(dir, `${safeFileName(i.name)}.mp3`);
  if (await exists(dest)) return { dest, existed: true };
  await download(i.mp3, dest);
  return { dest, existed: false };
}

/** Save with progress/result toasts. Resolves to the saved path, or undefined on failure. */
export async function saveWithToast(i: Instant): Promise<string | undefined> {
  const toast = await showToast({ style: Toast.Style.Animated, title: `Saving ${i.name}…` });
  try {
    const { dest, existed } = await saveToSoundboard(i);
    toast.style = Toast.Style.Success;
    toast.title = existed ? "Already in your soundboard" : `Saved ${i.name}`;
    toast.message = dest;
    return dest;
  } catch (e) {
    toast.style = Toast.Style.Failure;
    toast.title = "Save failed";
    toast.message = errorMessage(e);
    return undefined;
  }
}

