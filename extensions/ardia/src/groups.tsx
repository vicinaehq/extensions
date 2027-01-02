import {
  Action,
  ActionPanel,
  Alert,
  Icon,
  Form,
  List,
  confirmAlert,
  useNavigation,
  Keyboard,
  closeMainWindow,
  showHUD,
} from "@vicinae/api";
import { ErrorView } from "./components/error-view";
import { useArdiaQuery } from "./hooks/useArdiaQuery";
import { useFavicons } from "./hooks/useFavicons";
import { act, ardia, call } from "./lib/ardia";
import { focusFallbackHud } from "./lib/desktop";
import { groupIconSpec } from "./lib/icons";
import { activateTab } from "./lib/open";
import type { Group, Profile, Tab } from "./lib/types";
import { host } from "./lib/url";

const COLORS = [
  "neutral",
  "grey",
  "blue",
  "red",
  "yellow",
  "green",
  "pink",
  "purple",
  "cyan",
  "orange",
  "none",
];

function GroupForm({
  group,
  profiles,
  onDone,
}: {
  group?: Group;
  profiles: Profile[];
  onDone: () => void;
}) {
  const { pop } = useNavigation();
  const defaultProfile = profiles.find((p) => p.default)?.id ?? profiles[0]?.id ?? "default";

  return (
    <Form
      navigationTitle={group ? `Edit ${group.name}` : "New Group"}
      actions={
        <ActionPanel>
          <Action.SubmitForm
            title={group ? "Save" : "Create Group"}
            onSubmit={async (values) => {
              const v = values as {
                name?: string;
                icon?: string;
                color?: string;
                profile?: string;
                url?: string;
                pinned?: boolean;
              };
              const args = group ? ["groups", "update", group.id] : ["groups", "create"];
              const name = (v.name ?? "").trim();
              const icon = (v.icon ?? "").trim();
              const color = (v.color ?? "").trim();
              if (!group) {
                if (name) args.push("--name", name);
                if (icon) args.push("--icon", icon);
                if (color) args.push("--color", color);
                if (v.profile) args.push("--profile", v.profile);
                if (!v.pinned) args.push("--unpinned");
                for (const u of (v.url ?? "").split(/\s+/).filter(Boolean)) args.push("--url", u);
              } else {
                if (name && name !== group.name) args.push("--name", name);
                if (icon !== (group.icon ?? "")) {
                  if (icon && icon !== "none") args.push("--icon", icon);
                  else args.push("--reset-icon");
                }
                if (color && color !== group.color) args.push("--color", color);
              }
              let ok = false;
              await act(group ? "Update group" : "Create group", async () => {
                await ardia(args);
                ok = true;
              });
              if (ok) {
                onDone();
                pop();
              }
            }}
          />
        </ActionPanel>
      }
    >
      <Form.TextField id="name" title="Name" placeholder="Group name" defaultValue={group?.name} />
      <Form.TextField
        id="icon"
        title="Icon"
        placeholder="🚀, symbol:star or none"
        defaultValue={group?.icon ?? ""}
      />
      <Form.Dropdown id="color" title="Color" defaultValue={group?.color ?? "neutral"}>
        {COLORS.map((c) => (
          <Form.Dropdown.Item key={c} value={c} title={c} />
        ))}
      </Form.Dropdown>
      {!group && (
        <>
          <Form.Dropdown id="profile" title="Profile" defaultValue={defaultProfile}>
            {profiles.map((p) => (
              <Form.Dropdown.Item key={p.id} value={p.id} title={p.name} />
            ))}
          </Form.Dropdown>
          <Form.TextArea
            id="url"
            title="URLs"
            placeholder="Optional, separated by spaces or new lines"
          />
          <Form.Checkbox id="pinned" label="Pinned" defaultValue={true} />
        </>
      )}
    </Form>
  );
}

function GroupTabs({ group, onDone }: { group: Group; onDone: () => void }) {
  const { data, error, isLoading, revalidate } = useArdiaQuery(async () => {
    const [tabs, groups] = await Promise.all([
      call<Tab[]>("tabs.list"),
      ardia(["groups", "--json"]).then((o) => JSON.parse(o) as Group[]),
    ]);
    return { tabs, ids: groups.find((g) => g.id === group.id)?.tabs ?? [] };
  }, [group.id]);

  const tabs = (data?.tabs ?? []).filter((t) => data?.ids.includes(t.id));
  const faviconFor = useFavicons(tabs.map((t) => ({ url: t.url, profile: t.profile })));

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
      navigationTitle={group.name}
      searchBarPlaceholder="Search tabs in group"
    >
      <List.EmptyView icon={Icon.AppWindowList} title="No Tabs in Group" />
      {tabs.map((t) => (
        <List.Item
          key={t.id}
          icon={faviconFor(t.url, t.profile) ?? Icon.Globe}
          title={t.customTitle || t.title || t.url}
          subtitle={host(t.url)}
          actions={
            <ActionPanel>
              <Action
                title="Activate Tab"
                icon={Icon.Eye}
                onAction={async () => {
                  let raised = false;
                  const ok = await act("Activate tab", async () => {
                    raised = await activateTab(t.id, t.window);
                  });
                  if (!ok) return;
                  await closeMainWindow();
                  if (!raised) await showHUD(focusFallbackHud("Tab activated"));
                }}
              />
              <Action.CopyToClipboard title="Copy URL" content={t.url} />
              <Action
                title="Remove from Group"
                onAction={() =>
                  void act(
                    "Remove from group",
                    () => ardia(["tabs", "move", t.id, "--top"]),
                    () => {
                      revalidate();
                      onDone();
                    },
                  )
                }
              />
            </ActionPanel>
          }
        />
      ))}
    </List>
  );
}

export default function Command() {
  const { data, error, isLoading, revalidate } = useArdiaQuery(async () => {
    const [groups, profiles] = await Promise.all([
      ardia(["groups", "--json"]).then((o) => JSON.parse(o) as Group[]),
      call<Profile[]>("profiles.list"),
    ]);
    return { groups, profiles };
  }, []);

  const profiles = data?.profiles ?? [];
  const pname = (id: string) => profiles.find((p) => p.id === id)?.name ?? id;
  const groupName = (id: string | null) => data?.groups.find((g) => g.id === id)?.name;
  const run = (title: string, args: string[]) => act(title, () => ardia(args), revalidate);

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
      searchBarPlaceholder="Search tab groups"
      actions={
        <ActionPanel>
          <Action.Push
            title="New Group…"
            icon={Icon.Plus}
            target={<GroupForm profiles={profiles} onDone={revalidate} />}
          />
        </ActionPanel>
      }
    >
      <List.EmptyView
        icon={Icon.Folder}
        title="No Tab Groups"
        description="Create a group to organize related tabs."
      />
      {(data?.groups ?? []).map((g) => (
        <List.Item
          key={g.id}
          icon={groupIconSpec(g)}
          title={`${"  ".repeat(g.depth)}${g.name}`}
          subtitle={g.parent ? `in ${groupName(g.parent)}` : undefined}
          keywords={[pname(g.profile)]}
          accessories={[
            { text: `${g.tabs.length} tabs` },
            ...(g.pinned ? [{ icon: Icon.Tack, tooltip: "Pinned" }] : []),
            ...(g.collapsed ? [{ icon: Icon.ChevronRight }] : []),
            { tag: pname(g.profile) },
          ]}
          actions={
            <ActionPanel>
              <Action.Push
                title="Show Tabs"
                icon={Icon.AppWindowList}
                target={<GroupTabs group={g} onDone={revalidate} />}
              />
              <Action.Push
                title="New Group…"
                icon={Icon.Plus}
                shortcut={Keyboard.Shortcut.Common.New}
                target={<GroupForm profiles={profiles} onDone={revalidate} />}
              />
              <Action.Push
                title="Edit Group…"
                icon={Icon.Pencil}
                shortcut={Keyboard.Shortcut.Common.Edit}
                target={<GroupForm group={g} profiles={profiles} onDone={revalidate} />}
              />
              <Action
                title={g.collapsed ? "Expand" : "Collapse"}
                onAction={() =>
                  void run("Toggle collapse", [
                    "groups",
                    "update",
                    g.id,
                    g.collapsed ? "--expand" : "--collapse",
                  ])
                }
              />
              <Action
                title={g.pinned ? "Unpin Group" : "Pin Group"}
                icon={g.pinned ? Icon.TackDisabled : Icon.Tack}
                onAction={() =>
                  void run("Pin toggle", ["groups", "move", g.id, g.pinned ? "--unpin" : "--pin"])
                }
              />
              {g.parent && (
                <Action
                  title="Move to Top Level"
                  onAction={() => void run("Move group", ["groups", "move", g.id, "--top"])}
                />
              )}
              <Action
                title="Ungroup (Keep Tabs)"
                icon={Icon.XMarkCircle}
                onAction={() => void run("Ungroup", ["groups", "ungroup", g.id])}
              />
              <Action
                title="Close Group and Tabs"
                icon={Icon.XMarkCircle}
                style={Action.Style.Destructive}
                onAction={async () => {
                  if (
                    await confirmAlert({
                      title: `Close “${g.name}”?`,
                      message: `${g.tabs.length} tabs. Restorable from Recently Closed.`,
                      primaryAction: { title: "Close", style: Alert.ActionStyle.Destructive },
                    })
                  ) {
                    void run("Close group", ["groups", "close", g.id]);
                  }
                }}
              />
              <Action
                title="Delete Group and Tabs"
                icon={Icon.Trash}
                style={Action.Style.Destructive}
                onAction={async () => {
                  if (
                    await confirmAlert({
                      title: `Delete “${g.name}”?`,
                      message: `${g.tabs.length} tabs will be deleted.`,
                      primaryAction: { title: "Delete", style: Alert.ActionStyle.Destructive },
                    })
                  ) {
                    void run("Delete group", ["groups", "delete", g.id]);
                  }
                }}
              />
              <Action.CopyToClipboard title="Copy Group ID" content={g.id} />
            </ActionPanel>
          }
        />
      ))}
    </List>
  );
}
