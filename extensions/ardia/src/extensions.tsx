import { Action, ActionPanel, Alert, Color, Icon, List, confirmAlert } from "@vicinae/api";
import { ErrorView } from "./components/error-view";
import { useArdiaQuery } from "./hooks/useArdiaQuery";
import { useProfileSelection } from "./hooks/useProfileSelection";
import { act, call } from "./lib/ardia";
import type { ExtensionInfo } from "./lib/types";

export default function Command() {
  const {
    profiles,
    profile: effectiveProfile,
    setProfile,
    isLoading: profilesLoading,
    error: profilesError,
    revalidate: revalidateProfiles,
  } = useProfileSelection();

  const { data, error, isLoading, revalidate } = useArdiaQuery(
    () => call<ExtensionInfo[]>("extensions.list", { profile: effectiveProfile }),
    [effectiveProfile],
  );

  const run = (
    title: string,
    method: string,
    e: ExtensionInfo,
    extra: Record<string, unknown> = {},
  ) =>
    act(title, () => call(method, { profile: effectiveProfile, id: e.id, ...extra }), revalidate);

  if ((error && !data) || (profilesError && !profiles)) {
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
      isShowingDetail
      searchBarPlaceholder="Search extensions"
      searchBarAccessory={
        <List.Dropdown tooltip="Profile" value={effectiveProfile} onChange={setProfile}>
          {profiles.map((p) => (
            <List.Dropdown.Item key={p.id} title={p.name} value={p.id} />
          ))}
        </List.Dropdown>
      }
    >
      <List.EmptyView icon={Icon.Plug} title="No Extensions" />
      {(data ?? []).map((e) => (
        <List.Item
          key={e.id}
          icon={Icon.Plug}
          title={e.name}
          subtitle={e.version}
          keywords={[e.id, e.description ?? ""]}
          accessories={[
            ...(e.pinned ? [{ icon: Icon.Tack, tooltip: "Pinned" }] : []),
            {
              tag: {
                value: e.enabled ? "enabled" : "disabled",
                color: e.enabled ? Color.Green : Color.SecondaryText,
              },
            },
          ]}
          detail={<List.Item.Detail markdown={e.description || "_No description_"} />}
          actions={
            <ActionPanel>
              <Action
                title={e.enabled ? "Disable" : "Enable"}
                icon={Icon.Power}
                onAction={() =>
                  void run(e.enabled ? "Disable" : "Enable", "extensions.setEnabled", e, {
                    enabled: !e.enabled,
                  })
                }
              />
              <Action
                title={e.pinned ? "Unpin from Toolbar" : "Pin to Toolbar"}
                icon={e.pinned ? Icon.TackDisabled : Icon.Tack}
                onAction={() =>
                  void run(e.pinned ? "Unpin" : "Pin", "extensions.setPinned", e, {
                    pinned: !e.pinned,
                  })
                }
              />
              <Action
                title="Reload"
                icon={Icon.ArrowClockwise}
                onAction={() => void run("Reload", "extensions.reload", e)}
              />
              <Action.OpenInBrowser
                title="Open in Chrome Web Store"
                url={`https://chromewebstore.google.com/detail/${e.id}`}
              />
              <Action.CopyToClipboard title="Copy Extension ID" content={e.id} />
              <Action
                title="Uninstall"
                icon={Icon.Trash}
                style={Action.Style.Destructive}
                onAction={async () => {
                  if (
                    await confirmAlert({
                      title: `Uninstall ${e.name}?`,
                      message: `From profile “${profiles.find((p) => p.id === effectiveProfile)?.name ?? effectiveProfile}”.`,
                      primaryAction: { title: "Uninstall", style: Alert.ActionStyle.Destructive },
                    })
                  ) {
                    void run("Uninstall", "extensions.uninstall", e);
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
