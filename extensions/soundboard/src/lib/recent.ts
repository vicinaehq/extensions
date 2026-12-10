import { LocalStorage } from "@vicinae/api";
import { readdir, unlink } from "node:fs/promises";
import { join } from "node:path";
import { Instant, previewDir } from "./myinstants";
import { Sound, prefs, prettyName, soundId } from "./sounds";

const KEY = "recent";

export type RecentEntry =
  | { kind: "library"; key: string; id: string; name: string; at: number }
  | { kind: "instant"; key: string; name: string; mp3: string; page?: string; file: string; at: number };

export function recentLimit(): number {
  const n = Number.parseInt(prefs().recentCount ?? "10", 10);
  return Number.isFinite(n) ? Math.max(0, Math.min(50, n)) : 10;
}

export async function loadRecent(): Promise<RecentEntry[]> {
  try {
    const list = JSON.parse((await LocalStorage.getItem<string>(KEY)) ?? "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

async function store(list: RecentEntry[]) {
  await LocalStorage.setItem(KEY, JSON.stringify(list));
  await pruneCache(list).catch(() => undefined);
}

async function push(entry: RecentEntry) {
  const limit = recentLimit();
  const list = (await loadRecent()).filter((e) => e.key !== entry.key);
  await store(limit ? [entry, ...list].slice(0, limit) : []);
}

export const recordLibraryPlay = (s: Sound) =>
  push({ kind: "library", key: `lib:${s.id}`, id: s.id, name: s.name, at: Date.now() });

export const recordInstantPlay = (i: Instant, file: string) =>
  push({ kind: "instant", key: `mi:${i.mp3}`, name: i.name, mp3: i.mp3, page: i.page, file, at: Date.now() });

/** A clip was saved to the sound folder: point its Recent entry (if any) at the saved file instead. */
export async function promoteInstant(mp3: string, savedPath: string) {
  const list = await loadRecent();
  const idx = list.findIndex((e) => e.kind === "instant" && e.mp3 === mp3);
  if (idx < 0) return;
  const id = soundId(savedPath);
  const entry: RecentEntry = { kind: "library", key: `lib:${id}`, id, name: prettyName(savedPath), at: list[idx].at };
  const next = list.filter((e, i) => i === idx || e.key !== entry.key);
  next[next.findIndex((e) => e.kind === "instant" && e.mp3 === mp3)] = entry;
  await store(next);
}

export async function removeRecent(key: string) {
  await store((await loadRecent()).filter((e) => e.key !== key));
}

export const clearRecent = () => store([]);

/** Delete cached MyInstants copies that are no longer in Recent, so the cache never grows unbounded. */
async function pruneCache(list: RecentEntry[]) {
  const keep = new Set(list.flatMap((e) => (e.kind === "instant" ? [e.file] : [])));
  const dir = previewDir();
  let files: string[] = [];
  try {
    files = await readdir(dir);
  } catch {
    return;
  }
  await Promise.all(
    files.map((f) => join(dir, f)).filter((f) => !keep.has(f)).map((f) => unlink(f).catch(() => undefined)),
  );
}
