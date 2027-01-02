import { Action, ActionPanel, Alert, Icon, List, confirmAlert } from "@vicinae/api";
import { ErrorView } from "./components/error-view";
import { useArdiaQuery } from "./hooks/useArdiaQuery";
import { useFavicons } from "./hooks/useFavicons";
import { act, ardia, call } from "./lib/ardia";
import { planCleanup } from "./lib/cleanup";
import { isBlank } from "./lib/tab-location";
import type { Profile, Tab } from "./lib/types";
import { host } from "./lib/url";

export default function Command() {
  const { data, error, isLoading, revalidate } = useArdiaQuery(async () => {
    const [tabs, profiles] = await Promise.all([
      call<Tab[]>("tabs.list"),
      call<Profile[]>("profiles.list"),
    ]);
    return { tabs: tabs.filter((t) => !isBlank(t)), profiles };
  }, []);

  const plan = data ? planCleanup(data.tabs, data.profiles) : undefined;
  const faviconFor = useFavicons([
    ...(plan?.duplicates ?? []).map((d) => ({
      url: d.keep.url,
      profile: d.keep.profile,
    })),
    ...(plan?.domains ?? []).flatMap((d) =>
      d.tabs[0] ? [{ url: d.tabs[0].url, profile: d.tabs[0].profile }] : [],
    ),
  ]);

  if (error && !data) {
    return (
      <List>
        <ErrorView error={error} retry={() => void revalidate()} />
      </List>
    );
  }

  const close = async (title: string, message: string, ids: string[]) => {
    if (
      await confirmAlert({
        title,
        message,
        primaryAction: { title: "Close", style: Alert.ActionStyle.Destructive },
      })
    ) {
      void act("Close tabs", () => ardia(["tabs", "close", ...ids]), revalidate);
    }
  };

  return (
    <List
      isLoading={isLoading}
      searchBarPlaceholder="Clean up tabs (pinned and active tabs are never closed)"
    >
      <List.EmptyView
        icon={Icon.Check}
        title="Nothing to Clean Up"
        description="No duplicate tabs, crowded domains or tabs to sleep."
      />
      <List.Section title="Duplicates" subtitle={`${plan?.duplicateIds.length ?? 0} extra tabs`}>
        {plan && plan.duplicateIds.length > 0 && (
          <List.Item
            icon={Icon.CopyClipboard}
            title="Close All Duplicates"
            subtitle={`${plan.duplicateIds.length} tabs`}
            actions={
              <ActionPanel>
                <Action
                  title="Close Duplicates"
                  icon={Icon.XMarkCircle}
                  onAction={() =>
                    void close(
                      "Close all duplicate tabs?",
                      `${plan.duplicateIds.length} tabs will be closed.`,
                      plan.duplicateIds,
                    )
                  }
                />
              </ActionPanel>
            }
          />
        )}
        {(plan?.duplicates ?? []).map((d) => (
          <List.Item
            key={d.keep.id}
            icon={faviconFor(d.keep.url, d.keep.profile) ?? Icon.Globe}
            title={d.keep.title || d.keep.url}
            subtitle={host(d.keep.url)}
            accessories={[{ text: `${d.extra.length} extra` }]}
            actions={
              <ActionPanel>
                <Action
                  title="Close Extra Copies"
                  icon={Icon.XMarkCircle}
                  onAction={() =>
                    void close(
                      "Close duplicates?",
                      d.keep.title,
                      d.extra.map((t) => t.id),
                    )
                  }
                />
              </ActionPanel>
            }
          />
        ))}
      </List.Section>

      <List.Section title="Tabs by Domain" subtitle="2 or more">
        {(plan?.domains ?? []).map((d) => (
          <List.Item
            key={d.host}
            icon={
              d.tabs[0] ? (faviconFor(d.tabs[0].url, d.tabs[0].profile) ?? Icon.Globe) : Icon.Globe
            }
            title={d.host}
            accessories={[{ text: `${d.tabs.length} tabs` }]}
            actions={
              <ActionPanel>
                <Action
                  title={`Close ${d.tabs.length} Tabs`}
                  icon={Icon.XMarkCircle}
                  onAction={() =>
                    void close(
                      `Close ${d.tabs.length} tabs of ${d.host}?`,
                      "Pinned and active tabs are kept.",
                      d.tabs.map((t) => t.id),
                    )
                  }
                />
              </ActionPanel>
            }
          />
        ))}
      </List.Section>

      <List.Section title="Sleep Tabs by Profile">
        {(plan?.sleep ?? []).map((s) => (
          <List.Item
            key={s.profile.id}
            icon={Icon.Moon}
            title={s.profile.name}
            accessories={[{ text: `${s.ids.length} awake` }]}
            actions={
              <ActionPanel>
                <Action
                  title="Put Tabs to Sleep"
                  icon={Icon.Moon}
                  onAction={() =>
                    void act("Sleep tabs", () => ardia(["tabs", "sleep", ...s.ids]), revalidate)
                  }
                />
              </ActionPanel>
            }
          />
        ))}
      </List.Section>
    </List>
  );
}
