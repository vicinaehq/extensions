import { Action, ActionPanel, Icon, List, Toast, getPreferenceValues, showToast } from "@vicinae/api";
import { useCallback, useEffect, useRef, useState } from "react";
import { playFile, stopAll } from "./lib/audio";
import { errorMessage } from "./lib/exec";
import { BASE, Instant, cachedCopy, fetchText, parseInstants, saveWithToast as save } from "./lib/myinstants";
import { RecentEntry, loadRecent, promoteInstant, recordInstantPlay, removeRecent } from "./lib/recent";
import { prefs } from "./lib/sounds";

const fail = (title: string, e: unknown) => showToast({ style: Toast.Style.Failure, title, message: errorMessage(e) });

/** Play like any soundboard sound (into the virtual mic too, when enabled) and keep a copy in Recent. */
async function playClip(i: Instant) {
  try {
    const file = await cachedCopy(i);
    // Play before recording: with Recent turned off, recording prunes the cached copy.
    await playFile(file);
    await recordInstantPlay(i, file);
  } catch (e) {
    await fail(`Couldn't play ${i.name}`, e);
  }
}

const stop = () => stopAll().catch((e) => fail("Couldn't stop sounds", e));

export default function Command() {
  const { region = "us" } = getPreferenceValues<{ region?: string }>();
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<Instant[]>([]);
  const [recent, setRecent] = useState<Extract<RecentEntry, { kind: "instant" }>[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const ctrl = useRef<AbortController | undefined>(undefined);

  const refreshRecent = useCallback(async () => {
    setRecent((await loadRecent()).filter((e): e is Extract<RecentEntry, { kind: "instant" }> => e.kind === "instant"));
  }, []);

  useEffect(() => {
    refreshRecent();
  }, [refreshRecent]);

  useEffect(() => {
    ctrl.current?.abort();
    const c = new AbortController();
    ctrl.current = c;
    const q = query.trim();
    const url = q ? `${BASE}/en/search/?name=${encodeURIComponent(q)}` : `${BASE}/en/index/${encodeURIComponent(region)}/`;
    setLoading(true);
    setError(undefined);
    const timer = setTimeout(
      async () => {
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
      },
      q ? 350 : 0,
    );
    return () => {
      clearTimeout(timer);
      c.abort();
    };
  }, [query, region]);

  const actions = (i: Instant, recentKey?: string) => (
    <ActionPanel>
      <Action
        title="Play"
        icon={Icon.Play}
        onAction={async () => {
          await playClip(i);
          await refreshRecent();
        }}
      />
      <Action
        title="Save to Soundboard"
        icon={Icon.Download}
        shortcut={{ modifiers: ["ctrl"], key: "s" }}
        onAction={async () => {
          const saved = await save(i);
          if (saved) await promoteInstant(i.mp3, saved);
          await refreshRecent();
        }}
      />
      <Action title="Stop All Sounds" icon={Icon.Stop} shortcut={{ modifiers: ["ctrl"], key: "." }} onAction={stop} />
      {i.page && <Action.OpenInBrowser title="Open on MyInstants" url={i.page} />}
      <Action.CopyToClipboard title="Copy MP3 Link" content={i.mp3} />
      {recentKey && (
        <Action
          title="Remove from Recent"
          icon={Icon.Trash}
          onAction={async () => {
            await removeRecent(recentKey);
            await refreshRecent();
          }}
        />
      )}
    </ActionPanel>
  );

  const showRecent = !query.trim() && recent.length > 0;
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
        !loading && items.length === 0 && !showRecent && <List.EmptyView icon={Icon.MagnifyingGlass} title="No sounds found" />
      )}
      {showRecent && (
        <List.Section title="Recent" subtitle={String(recent.length)}>
          {recent.map((r) => (
            <List.Item
              key={r.key}
              title={r.name}
              icon={Icon.Clock}
              actions={actions({ name: r.name, mp3: r.mp3, page: r.page }, r.key)}
            />
          ))}
        </List.Section>
      )}
      <List.Section
        title={query.trim() ? `Results for "${query.trim()}"` : `Popular (${region.toUpperCase()})`}
        subtitle={String(items.length)}
      >
        {items.map((i) => (
          <List.Item key={i.mp3} title={i.name} icon={Icon.SpeakerHigh} actions={actions(i)} />
        ))}
      </List.Section>
    </List>
  );
}
