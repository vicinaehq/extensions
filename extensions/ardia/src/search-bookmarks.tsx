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
import { openInArdia } from "./lib/open";
import type { BookmarkItem } from "./lib/types";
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
        await call<{ items: BookmarkItem[] }>("bookmarks.search", {
          query,
          limit: 100,
          profile,
        })
      ).items,
    [query, profile],
    { keepPreviousData: true },
  );
  const items = data ?? [];
  const faviconFor = useFavicons(items.flatMap((b) => (b.url ? [{ url: b.url, profile }] : [])));

  const open = async (url: string) => {
    let raised = false;
    const ok = await act("Open in Ardia", async () => {
      raised = await openInArdia(url);
    });
    if (!ok) return;
    await closeMainWindow();
    if (!raised) await showHUD(focusFallbackHud("Opened in Ardia"));
  };

  const remove = async (b: BookmarkItem, title: string, folder: boolean) => {
    if (
      await confirmAlert({
        title: folder ? `Remove folder “${title}”?` : "Remove this bookmark?",
        message: folder
          ? "The folder and everything inside it will be deleted. This cannot be undone."
          : "This cannot be undone.",
        primaryAction: { title: "Remove", style: Alert.ActionStyle.Destructive },
      })
    ) {
      void act("Remove bookmark", () => call("bookmarks.remove", { ids: [b.id] }), revalidate);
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
      searchBarPlaceholder="Search bookmarks"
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
      <List.EmptyView icon={Icon.Bookmark} title="No Bookmarks Found" />
      {items.map((b) => {
        const folder = b.kind === "folder" || !b.url;
        const title = b.title || b.url || b.id;
        const path = b.folderPath?.length ? b.folderPath.join(" / ") : undefined;
        return (
          <List.Item
            key={b.id}
            icon={folder ? Icon.Folder : (faviconFor(b.url, profile) ?? Icon.Bookmark)}
            title={title}
            subtitle={b.url ? host(b.url) : undefined}
            keywords={b.url ? [b.url] : []}
            accessories={path ? [{ text: path }] : []}
            actions={
              <ActionPanel>
                {b.url && (
                  <Action
                    title="Open in Ardia"
                    icon={Icon.Globe}
                    onAction={() => void open(b.url!)}
                  />
                )}
                {b.url && <Action.OpenInBrowser title="Open in Default Browser" url={b.url} />}
                {b.url && <Action.CopyToClipboard title="Copy URL" content={b.url} />}
                <Action
                  title={folder ? "Remove Folder" : "Remove Bookmark"}
                  icon={Icon.Trash}
                  style={Action.Style.Destructive}
                  onAction={() => void remove(b, title, folder)}
                />
              </ActionPanel>
            }
          />
        );
      })}
    </List>
  );
}
