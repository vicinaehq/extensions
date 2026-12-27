import { Action, ActionPanel, Alert, confirmAlert, Keyboard, List } from "@vicinae/api";
import { useEffect, useState } from "react";
import { dropServer, loadServers, saveServers, Server, test } from "./qbt";
import { FirstRun, ServerForm } from "./setup";
import { attempt } from "./use-servers";

const how = { key: "API key", password: "Password", none: "No sign-in" };

export default function Servers() {
  const [servers, setServers] = useState<Server[]>();
  const load = () => loadServers().then(setServers);
  useEffect(() => {
    load();
  }, []);

  if (servers && !servers.length) return <FirstRun onSaved={load} />;

  const move = async (from: number, to: number) => {
    const next = [...servers!];
    next.splice(to, 0, ...next.splice(from, 1));
    await saveServers(next);
    setServers(next);
  };

  return (
    <List isLoading={!servers} searchBarPlaceholder="Search servers">
      {servers?.map((s, i) => (
        <List.Item
          key={s.id}
          id={s.id}
          icon="extension_icon.png"
          title={s.name}
          subtitle={s.url}
          accessories={[{ tag: how[s.auth] }]}
          actions={
            <ActionPanel>
              <Action.Push title="Edit" icon="icons/settings.svg" target={<ServerForm server={s} onSaved={load} />} />
              <Action
                title="Test Connection"
                icon="icons/done.svg"
                onAction={() => attempt("Testing", async () => `${s.name}: qBittorrent ${(await test(s)).version.replace(/^v/, "")}`)}
              />
              <Action.Push title="Add Server" icon="icons/add.svg" shortcut={Keyboard.Shortcut.Common.New} target={<ServerForm onSaved={load} />} />
              {i > 0 && <Action title="Move Up" icon="icons/start.svg" onAction={() => move(i, i - 1)} />}
              {i < servers.length - 1 && <Action title="Move Down" icon="icons/start.svg" onAction={() => move(i, i + 1)} />}
              <Action
                title="Remove Server"
                icon="icons/delete.svg"
                style="destructive"
                shortcut={Keyboard.Shortcut.Common.Remove}
                onAction={async () => {
                  const agreed = await confirmAlert({
                    title: `Remove ${s.name}?`,
                    message: "It is only forgotten here. Nothing changes on the server.",
                    primaryAction: { title: "Remove", style: Alert.ActionStyle.Destructive },
                  });
                  if (agreed) await dropServer(s.id).then(load);
                }}
              />
            </ActionPanel>
          }
        />
      ))}
    </List>
  );
}
