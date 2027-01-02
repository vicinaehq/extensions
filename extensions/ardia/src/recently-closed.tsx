import { Action, ActionPanel, Icon, List, closeMainWindow, showHUD } from "@vicinae/api";
import { ErrorView } from "./components/error-view";
import { useArdiaQuery } from "./hooks/useArdiaQuery";
import { useFavicons } from "./hooks/useFavicons";
import { act, call } from "./lib/ardia";
import type { ClosedEntry, ClosedItem } from "./lib/closed";
import { closedEntries, restoreClosedEntry } from "./lib/closed-actions";
import { focusFallbackHud } from "./lib/desktop";
import { formatTimestamp } from "./lib/format";
import type { Profile } from "./lib/types";
import { host } from "./lib/url";

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

function describe(item: ClosedItem) {
  switch (item.kind) {
    case "tab":
      return { icon: Icon.Globe, title: item.title || item.url, subtitle: host(item.url) };
    case "group":
      return {
        icon: Icon.Folder,
        title: item.name || "Unnamed Group",
        subtitle: count(item.tabs, "tab"),
      };
    case "window":
      return {
        icon: Icon.AppWindow,
        title: "Window",
        subtitle: [count(item.tabs, "tab"), item.groups ? count(item.groups, "group") : ""]
          .filter(Boolean)
          .join(", "),
      };
  }
}

export default function Command() {
  const { data, error, isLoading, revalidate } = useArdiaQuery(async () => {
    const [entries, profiles] = await Promise.all([
      closedEntries(),
      call<Profile[]>("profiles.list"),
    ]);
    return { entries, profiles };
  }, []);
  const names = new Map((data?.profiles ?? []).map((p) => [p.id, p.name]));
  const faviconFor = useFavicons(
    (data?.entries ?? []).flatMap((entry) =>
      entry.item.kind === "tab" ? [{ url: entry.item.url, profile: entry.item.profile }] : [],
    ),
  );

  const restore = async (entry: ClosedEntry) => {
    let raised = false;
    const ok = await act(
      "Reopen",
      async () => {
        raised = await restoreClosedEntry(entry);
      },
      revalidate,
    );
    if (!ok) return;
    await closeMainWindow();
    if (!raised) await showHUD(focusFallbackHud("Reopened in Ardia"));
  };

  if (error && !data) {
    return (
      <List>
        <ErrorView error={error} retry={() => void revalidate()} />
      </List>
    );
  }

  return (
    <List
      isLoading={isLoading}
      searchBarPlaceholder="Search recently closed tabs, groups and windows"
    >
      <List.EmptyView icon={Icon.Clock} title="Nothing Closed Recently" />
      {(data?.entries ?? []).map((entry) => {
        const { item } = entry;
        const view = describe(item);
        const icon =
          item.kind === "tab" ? (faviconFor(item.url, item.profile) ?? view.icon) : view.icon;
        return (
          <List.Item
            key={item.id}
            icon={icon}
            title={view.title}
            subtitle={view.subtitle}
            keywords={[item.kind, ...(item.kind === "tab" ? [item.url] : [])]}
            accessories={[
              ...(names.size > 1 ? [{ tag: names.get(item.profile) ?? item.profile }] : []),
              { tag: formatTimestamp(item.closedAt) },
            ]}
            actions={
              <ActionPanel>
                <Action
                  title="Reopen"
                  icon={Icon.RotateAntiClockwise}
                  onAction={() => void restore(entry)}
                />
                {item.kind === "tab" && (
                  <Action.CopyToClipboard title="Copy URL" content={item.url} />
                )}
              </ActionPanel>
            }
          />
        );
      })}
    </List>
  );
}
