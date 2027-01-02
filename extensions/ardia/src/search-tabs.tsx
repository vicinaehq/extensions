import { useEffect, useState } from "react";
import {
  Action,
  ActionPanel,
  Alert,
  Color,
  Icon,
  Keyboard,
  List,
  LocalStorage,
  closeMainWindow,
  confirmAlert,
  showHUD,
} from "@vicinae/api";
import { ErrorView } from "./components/error-view";
import { SendToDevice } from "./components/send-to-device";
import { useArdiaQuery } from "./hooks/useArdiaQuery";
import { useFavicons } from "./hooks/useFavicons";
import { act, ardia, call } from "./lib/ardia";
import { focusFallbackHud } from "./lib/desktop";
import { activateTab } from "./lib/open";
import {
  isBlank,
  tabLocation,
  tabLocations,
  type TabLocation,
  type Workspace,
} from "./lib/tab-location";
import type { Profile, Tab } from "./lib/types";
import { host } from "./lib/url";

const FILTERS: { value: TabLocation; title: string }[] = [
  { value: "topApp", title: "Top Apps" },
  { value: "pinned", title: "Pinned" },
  { value: "unpinned", title: "Unpinned" },
];
const FILTER_KEY = "search-tabs-filter";
const FILTER_VALUES = new Set<string>(["all", ...FILTERS.map((f) => f.value)]);

type LocatedTab = Tab & { location: TabLocation };

export default function Command() {
  const [filter, setFilter] = useState<string>("all");

  useEffect(() => {
    let cancelled = false;
    LocalStorage.getItem<string>(FILTER_KEY)
      .then((saved) => {
        if (!cancelled && saved && FILTER_VALUES.has(saved)) setFilter(saved);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const changeFilter = (value: string) => {
    setFilter(value);
    if (FILTER_VALUES.has(value)) {
      void LocalStorage.setItem(FILTER_KEY, value).catch(() => {});
    }
  };

  const { data, error, isLoading, revalidate } = useArdiaQuery(async () => {
    const [tabs, profiles, workspace] = await Promise.all([
      call<Tab[]>("tabs.list"),
      call<Profile[]>("profiles.list"),
      call<Workspace>("workspace").catch(() => undefined),
    ]);
    const locations = workspace ? tabLocations(workspace) : new Map<string, TabLocation>();
    return {
      tabs: tabs
        .filter((t) => !isBlank(t))
        .map((t) => ({ ...t, location: tabLocation(t, locations) })),
      profiles,
    };
  }, []);

  const names = new Map((data?.profiles ?? []).map((p) => [p.id, p.name]));
  const allTabs: LocatedTab[] = data?.tabs ?? [];
  const faviconFor = useFavicons(allTabs.map((t) => ({ url: t.url, profile: t.profile })));
  const byProfile = new Map<string, LocatedTab[]>();
  for (const t of allTabs) {
    if (filter !== "all" && t.location !== filter) continue;
    const list = byProfile.get(t.profile);
    if (list) list.push(t);
    else byProfile.set(t.profile, [t]);
  }

  const run = (title: string, fn: () => Promise<unknown>) => act(title, fn, revalidate);

  const activate = async (t: LocatedTab) => {
    let raised = false;
    const ok = await act("Activate tab", async () => {
      raised = await activateTab(t.id, t.window);
    });
    if (!ok) return;
    await closeMainWindow();
    if (!raised) await showHUD(focusFallbackHud("Tab activated"));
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
      searchBarPlaceholder="Search tabs across all profiles"
      searchBarAccessory={
        <List.Dropdown tooltip="Filter Tabs" value={filter} onChange={changeFilter}>
          <List.Dropdown.Item title={`All Tabs (${allTabs.length})`} value="all" />
          {FILTERS.map(({ value, title }) => (
            <List.Dropdown.Item
              key={value}
              title={`${title} (${allTabs.filter((t) => t.location === value).length})`}
              value={value}
            />
          ))}
        </List.Dropdown>
      }
    >
      <List.EmptyView icon={Icon.Globe} title="No Tabs" description="No tabs match this view." />
      {[...byProfile.entries()].map(([profile, tabs]) => (
        <List.Section
          key={profile}
          title={names.get(profile) ?? profile}
          subtitle={`${tabs.length}`}
        >
          {tabs.map((t) => (
            <List.Item
              key={t.id}
              icon={faviconFor(t.url, t.profile) ?? Icon.Globe}
              title={t.customTitle || t.title || t.url}
              subtitle={host(t.url)}
              keywords={[t.url, t.group ?? ""]}
              accessories={[
                ...(t.playingAudio ? [{ icon: Icon.SpeakerOn }] : []),
                ...(t.muted ? [{ icon: Icon.SpeakerOff }] : []),
                ...(t.pinned ? [{ icon: Icon.Tack, tooltip: "Pinned" }] : []),
                ...(t.page === "asleep" ? [{ icon: Icon.Moon, tooltip: "Asleep" }] : []),
                ...(t.active ? [{ tag: { value: "active", color: Color.Green } }] : []),
              ]}
              actions={
                <ActionPanel>
                  <Action title="Activate Tab" icon={Icon.Eye} onAction={() => void activate(t)} />
                  <Action.CopyToClipboard title="Copy URL" content={t.url} />
                  <Action
                    title="Reload"
                    icon={Icon.ArrowClockwise}
                    shortcut={Keyboard.Shortcut.Common.Refresh}
                    onAction={() => void run("Reload", () => call("tabs.reload", { tab: t.id }))}
                  />
                  <Action
                    title={t.pinned ? "Unpin" : "Pin"}
                    icon={t.pinned ? Icon.TackDisabled : Icon.Tack}
                    shortcut={{ modifiers: ["cmd"], key: "u" }}
                    onAction={() =>
                      void run("Pin toggle", () =>
                        ardia(["tabs", t.pinned ? "unpin" : "pin", t.id]),
                      )
                    }
                  />
                  <Action
                    title={t.muted ? "Unmute" : "Mute"}
                    icon={Icon.SpeakerOff}
                    shortcut={{ modifiers: ["cmd"], key: "m" }}
                    onAction={() =>
                      void run("Mute toggle", () =>
                        ardia(["tabs", t.muted ? "unmute" : "mute", t.id]),
                      )
                    }
                  />
                  <Action
                    title="Sleep"
                    icon={Icon.Moon}
                    onAction={() => void run("Sleep", () => ardia(["tabs", "sleep", t.id]))}
                  />
                  <Action
                    title="Wake"
                    icon={Icon.Sun}
                    onAction={() => void run("Wake", () => ardia(["tabs", "wake", t.id]))}
                  />
                  <SendToDevice tab={t.id} profile={t.profile} />
                  <Action
                    title="Close Tab"
                    icon={Icon.XMarkCircle}
                    style={Action.Style.Destructive}
                    shortcut={{ modifiers: ["ctrl"], key: "x" }}
                    onAction={async () => {
                      if (
                        await confirmAlert({
                          title: "Close tab?",
                          message: t.title,
                          primaryAction: { title: "Close", style: Alert.ActionStyle.Destructive },
                        })
                      ) {
                        void run("Close", () => ardia(["tabs", "close", t.id]));
                      }
                    }}
                  />
                </ActionPanel>
              }
            />
          ))}
        </List.Section>
      ))}
    </List>
  );
}
