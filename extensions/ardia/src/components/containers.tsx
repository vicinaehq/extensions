import { Action, ActionPanel, Color, Icon, List, closeMainWindow, showHUD } from "@vicinae/api";
import { useArdiaQuery } from "../hooks/useArdiaQuery";
import { call } from "../lib/ardia";
import { focusFallbackHud } from "../lib/desktop";
import { emojiDataUri } from "../lib/icons";
import { openWindow } from "../lib/open";
import { showFailureToast } from "../lib/toast";
import type { Container, Profile } from "../lib/types";
import { ErrorView } from "./error-view";

function containerIcon(container: Container) {
  if (container.icon && container.icon !== "none") return emojiDataUri(container.icon);
  return {
    source: Icon.CircleFilled,
    tintColor: COLORS[container.color] ?? Color.SecondaryText,
  };
}

const COLORS: Record<string, Color> = {
  blue: Color.Blue,
  green: Color.Green,
  orange: Color.Orange,
  pink: Color.Magenta,
  purple: Color.Purple,
  red: Color.Red,
  yellow: Color.Yellow,
};

async function openContainerWindow(profile: Profile, container: Container) {
  try {
    const raised = await openWindow({ profile: profile.id, container: container.id });
    await closeMainWindow();
    if (raised) await showHUD(`New window in ${profile.name} · ${container.name}`);
    else await showHUD(focusFallbackHud(`New window in ${profile.name} · ${container.name}`));
  } catch (e) {
    await showFailureToast(e, "Could not open window");
  }
}

/** A profile's containers (separate sign-ins); picking one opens a new window in it. */
export function ContainerList({ profile }: { profile: Profile }) {
  const { data, error, isLoading, revalidate } = useArdiaQuery(
    async () =>
      (await call<{ containers: Container[] }>("profiles.containers", { profile: profile.id }))
        .containers,
    [profile.id],
  );

  if (error && !data) {
    return (
      <List>
        <ErrorView error={error} retry={revalidate} />
      </List>
    );
  }

  return (
    <List
      isLoading={isLoading}
      navigationTitle={`Containers in ${profile.name}`}
      searchBarPlaceholder="Open a new window in container"
    >
      <List.EmptyView
        icon={Icon.Box}
        title="No Containers"
        description="Add them in Ardia under Settings › Profiles › Containers."
      />
      {(data ?? []).map((c) => (
        <List.Item
          key={c.id}
          icon={containerIcon(c)}
          title={c.name}
          actions={
            <ActionPanel>
              <Action
                title="New Window in Container"
                icon={Icon.AppWindow}
                onAction={() => void openContainerWindow(profile, c)}
              />
            </ActionPanel>
          }
        />
      ))}
    </List>
  );
}

export function NewWindowInContainer({ profile }: { profile: Profile }) {
  return (
    <Action.Push
      title="New Window in Container…"
      icon={Icon.Box}
      shortcut={{ modifiers: ["cmd", "shift"], key: "n" }}
      target={<ContainerList profile={profile} />}
    />
  );
}
