import { getPreferenceValues } from "@vicinae/api";
import { createHash } from "node:crypto";
import { readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, extname, join, relative, resolve, sep } from "node:path";

export type Prefs = {
  folders?: string;
  volume?: string;
  exclusive?: boolean;
  mic?: boolean;
  micVolume?: string;
  recentCount?: string;
};

export type Sound = {
  id: string; // stable short hash of the absolute path
  path: string;
  name: string; // file name without extension
  section: string; // folder label shown as the list section
};

export const AUDIO_EXTENSIONS = new Set([".mp3", ".wav", ".ogg", ".oga", ".flac", ".opus"]);
const MAX_DEPTH = 4;

export const prefs = () => getPreferenceValues<Prefs>();

export const expandHome = (p: string) => resolve(p.replace(/^~(?=$|\/)/, homedir()));

export function soundFolders(p: Prefs = prefs()): string[] {
  const list = (p.folders || "~/Sounds")
    .split(",")
    .map((f) => f.trim())
    .filter(Boolean)
    .map(expandHome);
  return [...new Set(list)];
}

/** Where clips saved from MyInstants go (first sound folder). They're listed before other folders. */
export const myInstantsDir = (p: Prefs = prefs()) => join(soundFolders(p)[0], "MyInstants");

export const soundId = (path: string) => createHash("sha1").update(path).digest("hex").slice(0, 12);

export const prettyName = (file: string) =>
  basename(file, extname(file))
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const tidy = (p: string) => p.replace(homedir(), "~");

export async function scanSounds(folders = soundFolders()): Promise<Sound[]> {
  const sounds: Sound[] = [];

  async function walk(root: string, dir: string, depth: number) {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name.startsWith(".")) continue;
      const full = join(dir, e.name);
      if (e.isDirectory()) {
        if (depth < MAX_DEPTH) await walk(root, full, depth + 1);
      } else if (e.isFile() && AUDIO_EXTENSIONS.has(extname(e.name).toLowerCase())) {
        const rel = relative(root, dir);
        sounds.push({
          id: soundId(full),
          path: full,
          name: prettyName(e.name),
          section: rel ? `${tidy(root)}/${rel}` : tidy(root),
        });
      }
    }
  }

  for (const f of folders) await walk(f, f, 0);
  // Downloaded MyInstants clips first, then everything else by folder and name.
  const dl = myInstantsDir();
  const rank = (s: Sound) => (s.path.startsWith(dl + sep) ? 0 : 1);
  return sounds.sort(
    (a, b) =>
      rank(a) - rank(b) ||
      a.section.localeCompare(b.section) ||
      a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
  );
}

/** Resolve a sound by id, exact name, or the best partial name match. */
export async function findSound(query: string): Promise<Sound | undefined> {
  const q = query.trim().toLowerCase();
  if (!q) return undefined;
  const sounds = await scanSounds();
  return (
    sounds.find((s) => s.id === q) ??
    sounds.find((s) => s.name.toLowerCase() === q) ??
    sounds.find((s) => s.name.toLowerCase().startsWith(q)) ??
    sounds.find((s) => s.name.toLowerCase().includes(q))
  );
}
