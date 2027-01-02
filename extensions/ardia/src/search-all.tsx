import { useState } from "react";
import { Action, ActionPanel, Color, Icon, List, closeMainWindow, showHUD } from "@vicinae/api";
import { ErrorView } from "./components/error-view";
import { useArdiaQuery } from "./hooks/useArdiaQuery";
import { useDebounced } from "./hooks/useDebounced";
import { useFavicons } from "./hooks/useFavicons";
import { act, call } from "./lib/ardia";
import { focusFallbackHud } from "./lib/desktop";
import { formatTimestamp } from "./lib/format";
import { activateTab, openInArdia } from "./lib/open";
import { isBlank } from "./lib/tab-location";
import type { HistoryItem, Profile, Tab } from "./lib/types";
import { host } from "./lib/url";

export default function Command() {
  const [q, setQ] = useState("");
  const debouncedQ = useDebounced(q, 200);

  const tabsQuery = useArdiaQuery(async () => {
    const [tabs, profiles] = await Promise.all([
      call<Tab[]>("tabs.list"),
      call<Profile[]>("profiles.list"),
    ]);
    return { tabs: tabs.filter((t) => !isBlank(t)), profiles };
  }, []);

  const historyQuery = useArdiaQuery(
    async () => {
      if (!debouncedQ.trim()) return [] as HistoryItem[];
      return (
        await call<{ items: HistoryItem[] }>("history.search", { query: debouncedQ, limit: 30 })
      ).items;
    },
    [debouncedQ],
    { keepPreviousData: true },
  );

  const names = new Map((tabsQuery.data?.profiles ?? []).map((p) => [p.id, p.name]));
  const needle = q.trim().toLowerCase();
  const tabs = (tabsQuery.data?.tabs ?? []).filter(
    (t) => !needle || `${t.customTitle ?? ""} ${t.title} ${t.url}`.toLowerCase().includes(needle),
  );
  const openUrls = new Set(tabs.map((t) => t.url));
  const history = needle
    ? (historyQuery.data ?? []).filter(
        (h) => !openUrls.has(h.url) && `${h.title ?? ""} ${h.url}`.toLowerCase().includes(needle),
      )
    : [];
  const faviconFor = useFavicons([
    ...tabs.map((t) => ({ url: t.url, profile: t.profile })),
    ...history.map((h) => ({ url: h.url })),
  ]);

  const activate = async (t: Tab) => {
    let raised = false;
    const ok = await act("Activate tab", async () => {
      raised = await activateTab(t.id, t.window);
    });
    if (!ok) return;
    await closeMainWindow();
    if (!raised) await showHUD(focusFallbackHud("Tab activated"));
  };

  const open = async (url: string) => {
    let raised = false;
    const ok = await act("Open in Ardia", async () => {
      raised = await openInArdia(url);
    });
    if (!ok) return;
    await closeMainWindow();
    if (!raised) await showHUD(focusFallbackHud("Opened in Ardia"));
  };

  if (tabsQuery.error && !tabsQuery.data) {
    return (
      <List>
        <ErrorView error={tabsQuery.error} retry={() => void tabsQuery.revalidate()} />
      </List>
    );
  }

  return (
    <List
      isLoading={tabsQuery.isLoading || historyQuery.isLoading}
      onSearchTextChange={setQ}
      searchBarPlaceholder="Search open tabs and history"
    >
      <List.EmptyView icon={Icon.Globe} title="No Results" />
      <List.Section title="Open Tabs" subtitle={`${tabs.length}`}>
        {tabs.slice(0, 50).map((t) => (
          <List.Item
            key={t.id}
            icon={faviconFor(t.url, t.profile) ?? Icon.Globe}
            title={t.customTitle || t.title || t.url}
            subtitle={host(t.url)}
            keywords={[t.url]}
            accessories={[{ tag: { value: names.get(t.profile) ?? t.profile, color: Color.Blue } }]}
            actions={
              <ActionPanel>
                <Action title="Activate Tab" icon={Icon.Eye} onAction={() => void activate(t)} />
                <Action.CopyToClipboard title="Copy URL" content={t.url} />
              </ActionPanel>
            }
          />
        ))}
      </List.Section>
      <List.Section title="History" subtitle={`${history.length}`}>
        {history.map((h) => (
          <List.Item
            key={h.id}
            icon={faviconFor(h.url) ?? Icon.Clock}
            title={h.title || h.url}
            subtitle={host(h.url)}
            keywords={[h.url]}
            accessories={[{ tag: formatTimestamp(h.lastVisit) }]}
            actions={
              <ActionPanel>
                <Action title="Open in Ardia" icon={Icon.Globe} onAction={() => void open(h.url)} />
                <Action.CopyToClipboard title="Copy URL" content={h.url} />
              </ActionPanel>
            }
          />
        ))}
      </List.Section>
    </List>
  );
}
