import { Action, ActionPanel, Color, Icon, List, closeMainWindow, showHUD } from "@vicinae/api";
import { NewWindowInContainer } from "./components/containers";
import { ErrorView } from "./components/error-view";
import { useArdiaQuery } from "./hooks/useArdiaQuery";
import { act, call } from "./lib/ardia";
import { focusFallbackHud } from "./lib/desktop";
import { profileIconSpec } from "./lib/icons";
import { openWindow } from "./lib/open";
import type { Profile } from "./lib/types";

export default function Command() {
  const { data, error, isLoading, revalidate } = useArdiaQuery(
    () => call<Profile[]>("profiles.list"),
    [],
  );

  const createWindow = async (profile: Profile) => {
    let raised = false;
    const ok = await act("New window", async () => {
      raised = await openWindow({ profile: profile.id });
    });
    if (!ok) return;
    await closeMainWindow();
    if (!raised) await showHUD(focusFallbackHud(`New window in ${profile.name}`));
  };

  if (error && !data) {
    return (
      <List>
        <ErrorView error={error} retry={() => void revalidate()} />
      </List>
    );
  }

  return (
    <List isLoading={isLoading} searchBarPlaceholder="Open a new window in profile">
      <List.EmptyView icon={Icon.Person} title="No Profiles" />
      {(data ?? []).map((p) => (
        <List.Item
          key={p.id}
          icon={profileIconSpec(p)}
          title={p.name}
          accessories={p.default ? [{ tag: { value: "default", color: Color.Blue } }] : []}
          actions={
            <ActionPanel>
              <Action
                title="New Window"
                icon={Icon.AppWindow}
                onAction={() => void createWindow(p)}
              />
              <NewWindowInContainer profile={p} />
            </ActionPanel>
          }
        />
      ))}
    </List>
  );
}
