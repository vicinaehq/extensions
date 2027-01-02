import {
  Action,
  ActionPanel,
  Alert,
  Color,
  Icon,
  List,
  closeMainWindow,
  confirmAlert,
  showHUD,
} from "@vicinae/api";
import { NewWindowInContainer } from "./components/containers";
import { ErrorView } from "./components/error-view";
import { useArdiaQuery } from "./hooks/useArdiaQuery";
import { act, call } from "./lib/ardia";
import { focusFallbackHud } from "./lib/desktop";
import { profileIconSpec } from "./lib/icons";
import { focusArdiaWindow, openWindow } from "./lib/open";
import type { Profile } from "./lib/types";
import { pickWindow, windowsOf, type WindowsResult } from "./lib/windows";

async function focusedWindow(): Promise<string> {
  const list = windowsOf(await call<WindowsResult>("windows"));
  const focused = pickWindow(list);
  if (!focused) throw new Error("No Ardia window open");
  return focused.id;
}

export default function Command() {
  const { data, error, isLoading, revalidate } = useArdiaQuery(
    () => call<Profile[]>("profiles.list"),
    [],
  );

  if (error && !data) {
    return (
      <List>
        <ErrorView error={error} retry={() => void revalidate()} />
      </List>
    );
  }

  return (
    <List isLoading={isLoading} searchBarPlaceholder="Search profiles">
      <List.EmptyView icon={Icon.Person} title="No Profiles" />
      {(data ?? []).map((p) => (
        <List.Item
          key={p.id}
          icon={profileIconSpec(p)}
          title={p.name}
          subtitle={p.id}
          accessories={p.default ? [{ tag: { value: "default", color: Color.Blue } }] : []}
          actions={
            <ActionPanel>
              <Action
                title="Switch Focused Window to Profile"
                icon={Icon.ArrowRight}
                onAction={async () => {
                  let raised = false;
                  const ok = await act("Switch profile", async () => {
                    const windowId = await focusedWindow();
                    await call("windows.switchProfile", {
                      window: windowId,
                      profile: p.id,
                    });
                    raised = await focusArdiaWindow(windowId);
                  });
                  if (!ok) return;
                  await closeMainWindow();
                  if (!raised) await showHUD(focusFallbackHud("Profile selected"));
                }}
              />
              <Action
                title="New Window in Profile"
                icon={Icon.AppWindow}
                onAction={async () => {
                  let raised = false;
                  const ok = await act("New window", async () => {
                    raised = await openWindow({ profile: p.id });
                  });
                  if (!ok) return;
                  await closeMainWindow();
                  if (!raised) await showHUD(focusFallbackHud("Window opened"));
                }}
              />
              <NewWindowInContainer profile={p} />
              <Action
                title="Set as Default"
                icon={Icon.Star}
                onAction={() =>
                  void act(
                    "Set default",
                    () => call("profiles.setDefault", { profile: p.id }),
                    revalidate,
                  )
                }
              />
              <Action.CopyToClipboard title="Copy Profile ID" content={p.id} />
              <Action
                title="Delete Profile"
                icon={Icon.Trash}
                style={Action.Style.Destructive}
                onAction={async () => {
                  if (
                    await confirmAlert({
                      title: `Delete profile “${p.name}”?`,
                      message: "Deletes the profile and its data.",
                      primaryAction: { title: "Delete", style: Alert.ActionStyle.Destructive },
                    })
                  ) {
                    void act(
                      "Delete profile",
                      () => call("profiles.delete", { profile: p.id }),
                      revalidate,
                    );
                  }
                }}
              />
            </ActionPanel>
          }
        />
      ))}
    </List>
  );
}
