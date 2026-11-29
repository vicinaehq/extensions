import { Action, ActionPanel, Icon, List, Toast, environment, getPreferenceValues, showToast } from "@vicinae/api";
import { access, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { useEffect, useRef, useState } from "react";
import { playFile, stopAll } from "./lib/audio";
import { errorMessage } from "./lib/exec";
import { prefs, soundFolders } from "./lib/sounds";

const BASE = "https://www.myinstants.com";
const MAX_BYTES = 10 * 1024 * 1024;
const HEADERS = { "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) Vicinae-Soundboard" };

type Instant = { name: string; mp3: string; page?: string };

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
    const name = decode(link?.[2] ?? title ?? "").trim() || mp3.split("/").pop()!.replace(/\.mp3$/i, "");
    out.push({ name, mp3: BASE + mp3, page: link ? BASE + link[1] : undefined });
  }
  return out;
}

async function fetchText(url: string, signal: AbortSignal) {
  const res = await fetch(url, { headers: HEADERS, signal });
  if (!res.ok) throw new Error(`myinstants.com answered ${res.status}`);
  return res.text();
}

async function download(url: string, dest: string) {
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

const exists = (p: string) =>
  access(p).then(
    () => true,
    () => false,
  );

async function preview(i: Instant) {
  try {
    const dir = join(environment.supportPath, "previews");
    await mkdir(dir, { recursive: true });
    const file = join(dir, `${i.mp3.split("/").pop()}`);
    if (!(await exists(file))) await download(i.mp3, file);
    await playFile(file, { ...prefs(), mic: false });
  } catch (e) {
    await showToast({ style: Toast.Style.Failure, title: "Preview failed", message: errorMessage(e) });
  }
}

async function save(i: Instant) {
  const toast = await showToast({ style: Toast.Style.Animated, title: `Saving ${i.name}…` });
  try {
    const dir = join(soundFolders()[0], "MyInstants");
    await mkdir(dir, { recursive: true });
    const dest = join(dir, `${safeFileName(i.name)}.mp3`);
    if (await exists(dest)) {
      toast.style = Toast.Style.Success;
      toast.title = "Already in your soundboard";
      toast.message = dest;
      return;
    }
    await download(i.mp3, dest);
    toast.style = Toast.Style.Success;
    toast.title = `Saved ${i.name}`;
    toast.message = dest;
  } catch (e) {
    toast.style = Toast.Style.Failure;
    toast.title = "Save failed";
    toast.message = errorMessage(e);
  }
}

export default function Command() {
  const { region = "us" } = getPreferenceValues<{ region?: string }>();
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<Instant[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const ctrl = useRef<AbortController | undefined>(undefined);

  useEffect(() => {
    ctrl.current?.abort();
    const c = new AbortController();
    ctrl.current = c;
    const q = query.trim();
    const url = q
      ? `${BASE}/en/search/?name=${encodeURIComponent(q)}`
      : `${BASE}/en/index/${encodeURIComponent(region)}/`;
    setLoading(true);
    setError(undefined);
    const timer = setTimeout(async () => {
      const timeout = setTimeout(() => c.abort(), 15000);
      try {
        const found = parseInstants(await fetchText(url, c.signal));
        if (!c.signal.aborted) setItems(found);
      } catch (e) {
        if (ctrl.current === c) setError(c.signal.aborted ? "Request timed out" : errorMessage(e));
      } finally {
        clearTimeout(timeout);
        if (ctrl.current === c) setLoading(false);
      }
    }, q ? 350 : 0);
    return () => {
      clearTimeout(timer);
      c.abort();
    };
  }, [query, region]);

  return (
    <List
      isLoading={loading}
      searchBarPlaceholder="Search myinstants.com..."
      onSearchTextChange={setQuery}
      filtering={false}
      throttle
      navigationTitle="Browse MyInstants"
    >
      {error && !loading ? (
        <List.EmptyView icon={Icon.Warning} title="Couldn't reach myinstants.com" description={error} />
      ) : (
        !loading && items.length === 0 && <List.EmptyView icon={Icon.MagnifyingGlass} title="No sounds found" />
      )}
      <List.Section
        title={query.trim() ? `Results for "${query.trim()}"` : `Popular (${region.toUpperCase()})`}
        subtitle={String(items.length)}
      >
        {items.map((i) => (
          <List.Item
            key={i.mp3}
            title={i.name}
            icon={Icon.SpeakerHigh}
            actions={
              <ActionPanel>
                <Action title="Preview" icon={Icon.Play} onAction={() => preview(i)} />
                <Action
                  title="Save to Soundboard"
                  icon={Icon.Download}
                  shortcut={{ modifiers: ["ctrl"], key: "s" }}
                  onAction={() => save(i)}
                />
                <Action title="Stop Preview" icon={Icon.Stop} shortcut={{ modifiers: ["ctrl"], key: "." }} onAction={() => stopAll().catch((e) => showToast({ style: Toast.Style.Failure, title: "Couldn't stop sounds", message: errorMessage(e) }))} />
                {i.page && <Action.OpenInBrowser title="Open on MyInstants" url={i.page} />}
                <Action.CopyToClipboard title="Copy MP3 Link" content={i.mp3} />
              </ActionPanel>
            }
          />
        ))}
      </List.Section>
    </List>
  );
}
