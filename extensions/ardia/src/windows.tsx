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
import { ErrorView } from "./components/error-view";
import { useArdiaQuery } from "./hooks/useArdiaQuery";
import { act, call } from "./lib/ardia";
import { focusFallbackHud } from "./lib/desktop";
import { focusArdiaWindowById, openWindow } from "./lib/open";
import { windowsOf, type WindowsResult } from "./lib/windows";

export default function Command() {
  const { data, error, isLoading, revalidate } = useArdiaQuery(
    async () => windowsOf(await call<WindowsResult>("windows")),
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
    <List isLoading={isLoading} searchBarPlaceholder="Windows">
      <List.EmptyView icon={Icon.AppWindow} title="No Windows" />
      {(data ?? []).map((w) => (
        <List.Item
          key={w.id}
          icon={Icon.AppWindow}
          title={w.profileName ?? w.profile ?? w.id}
          subtitle={w.kind}
          accessories={w.focused ? [{ tag: { value: "focused", color: Color.Green } }] : []}
          actions={
            <ActionPanel>
              <Action
                title="Focus"
                icon={Icon.Eye}
                onAction={async () => {
                  const raised = await focusArdiaWindowById(w.id);
                  await closeMainWindow();
                  if (!raised) await showHUD(focusFallbackHud("Window selected"));
                }}
              />
              <Action
                title="New Window"
                icon={Icon.Plus}
                onAction={async () => {
                  let raised = false;
                  const ok = await act(
                    "New window",
                    async () => {
                      raised = await openWindow();
                    },
                    revalidate,
                  );
                  if (!ok) return;
                  await closeMainWindow();
                  if (!raised) await showHUD(focusFallbackHud("New window opened"));
                }}
              />
              <Action
                title="Close Window"
                icon={Icon.XMarkCircle}
                style={Action.Style.Destructive}
                onAction={async () => {
                  if (
                    await confirmAlert({
                      title: "Close this window?",
                      message: w.profileName ?? w.id,
                      primaryAction: { title: "Close", style: Alert.ActionStyle.Destructive },
                    })
                  ) {
                    void act(
                      "Close window",
                      () => call("windows.close", { window: w.id }),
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
