import { useState } from "react";
import {
  Action,
  ActionPanel,
  Alert,
  Icon,
  List,
  closeMainWindow,
  confirmAlert,
  showHUD,
} from "@vicinae/api";
import { ErrorView } from "./components/error-view";
import { useArdiaQuery } from "./hooks/useArdiaQuery";
import { useFavicons } from "./hooks/useFavicons";
import { useProfileSelection } from "./hooks/useProfileSelection";
import { act, call } from "./lib/ardia";
import { focusFallbackHud } from "./lib/desktop";
import { formatTimestamp } from "./lib/format";
import { openInArdia } from "./lib/open";
import type { HistoryItem } from "./lib/types";
import { host } from "./lib/url";

export default function Command() {
  const [query, setQuery] = useState("");
  const {
    profiles,
    profile,
    setProfile,
    isLoading: profilesLoading,
    error: profilesError,
    revalidate: revalidateProfiles,
  } = useProfileSelection();
  const { data, error, isLoading, revalidate } = useArdiaQuery(
    async () =>
      (
        await call<{ items: HistoryItem[] }>("history.search", {
          query,
          limit: 100,
          profile,
        })
      ).items,
    [query, profile],
    { keepPreviousData: true },
  );
  const items = data ?? [];
  const faviconFor = useFavicons(items.map((h) => ({ url: h.url, profile })));

  const open = async (url: string) => {
    let raised = false;
    const ok = await act("Open in Ardia", async () => {
      raised = await openInArdia(url);
    });
    if (!ok) return;
    await closeMainWindow();
    if (!raised) await showHUD(focusFallbackHud("Opened in Ardia"));
  };

  const remove = async (h: HistoryItem) => {
    if (
      await confirmAlert({
        title: "Remove this entry from history?",
        message: "Every visit to this address will be removed. This cannot be undone.",
        primaryAction: { title: "Remove", style: Alert.ActionStyle.Destructive },
      })
    ) {
      void act("Remove entry", () => call("history.remove", { urls: [h.url] }), revalidate);
    }
  };

  if ((error && !data) || (profilesError && profiles.length === 0)) {
    const failure = error ?? profilesError!;
    return (
      <List>
        <ErrorView
          error={failure}
          retry={() => {
            if (error) void revalidate();
            if (profilesError) void revalidateProfiles();
          }}
        />
      </List>
    );
  }

  return (
    <List
      isLoading={isLoading || profilesLoading}
      onSearchTextChange={setQuery}
      throttle
      searchBarPlaceholder="Search history"
      searchBarAccessory={
        profiles.length > 0 ? (
          <List.Dropdown tooltip="Profile" value={profile} onChange={setProfile}>
            {profiles.map((p) => (
              <List.Dropdown.Item key={p.id} title={p.name} value={p.id} />
            ))}
          </List.Dropdown>
        ) : undefined
      }
    >
      <List.EmptyView icon={Icon.Clock} title="No History Found" />
      {items.map((h) => (
        <List.Item
          key={h.id}
          icon={faviconFor(h.url, profile) ?? Icon.Clock}
          title={h.title || h.url}
          subtitle={host(h.url)}
          keywords={[h.url]}
          accessories={[{ text: `${h.visits}×` }, { tag: formatTimestamp(h.lastVisit) }]}
          actions={
            <ActionPanel>
              <Action title="Open in Ardia" icon={Icon.Globe} onAction={() => void open(h.url)} />
              <Action.OpenInBrowser title="Open in Default Browser" url={h.url} />
              <Action.CopyToClipboard title="Copy URL" content={h.url} />
              <Action
                title="Remove from History"
                icon={Icon.Trash}
                style={Action.Style.Destructive}
                onAction={() => void remove(h)}
              />
            </ActionPanel>
          }
        />
      ))}
    </List>
  );
}
