import { Action, ActionPanel, Form, Icon, List, showToast, Toast, useNavigation } from "@vicinae/api";
import { useEffect, useState } from "react";
import { Auth, message, newId, normaliseUrl, putServer, QbtError, Server, test } from "./qbt";

const LOCAL = "http://127.0.0.1:8080";

export function ServerForm({ server, start, onSaved }: { server?: Server; start?: Partial<Server>; onSaved: () => void }) {
  const { pop } = useNavigation();
  const from = { ...start, ...server };
  const [auth, setAuth] = useState<Auth>(from.auth ?? "key");
  const [problem, setProblem] = useState<{ field: "name" | "url" | "secret"; text: string }>();
  const [busy, setBusy] = useState(false);

  const submit = async (values: Form.Values) => {
    const text = (id: string) => ((values[id] as string | undefined) ?? "").trim();
    let url: string;
    try {
      url = normaliseUrl(text("url"));
    } catch (error) {
      return setProblem({ field: "url", text: message(error) });
    }
    const next: Server = {
      id: server?.id ?? newId(),
      name: text("name") || new URL(url).hostname,
      url,
      auth,
      // An empty secret keeps the saved one, so editing never shows it.
      key: auth === "key" ? text("key") || server?.key : undefined,
      username: auth === "password" ? text("username") : undefined,
      password: auth === "password" ? (values.password as string) || server?.password : undefined,
      remoteFolder: text("remoteFolder") || undefined,
      localFolder: (values.localFolder as string[] | undefined)?.[0] ?? server?.localFolder,
    };
    if (auth === "key" && !next.key) return setProblem({ field: "secret", text: "Enter the API key" });
    if (auth === "password" && !next.password) return setProblem({ field: "secret", text: "Enter the password" });
    setBusy(true);
    const toast = await showToast({ style: Toast.Style.Animated, title: "Testing the connection" });
    try {
      const { version } = await test(next);
      await putServer(next);
      toast.style = Toast.Style.Success;
      toast.title = `Saved: qBittorrent ${version.replace(/^v/, "")}`;
      onSaved();
      pop();
    } catch (error) {
      const kind = error instanceof QbtError ? error.problem : "other";
      const secret = (kind === "refused" || kind === "banned") && auth !== "none";
      setProblem({ field: secret ? "secret" : "url", text: message(error) });
      toast.style = Toast.Style.Failure;
      toast.title = message(error);
    }
    setBusy(false);
  };

  const error = (field: "name" | "url" | "secret") => (problem?.field === field ? problem.text : undefined);
  const saved = server ? "Empty: keep the saved one" : "";

  return (
    <Form
      isLoading={busy}
      navigationTitle={server ? `Edit ${server.name}` : "Add Server"}
      actions={
        <ActionPanel>
          <Action.SubmitForm title="Test and Save" icon="icons/done.svg" onSubmit={submit} />
        </ActionPanel>
      }
    >
      <Form.TextField id="name" title="Name" placeholder="Seedbox" defaultValue={from.name} />
      <Form.TextField id="url" title="Address" placeholder="https://example.com/qbittorrent" defaultValue={from.url} error={error("url")} onChange={() => setProblem(undefined)} />
      <Form.Dropdown id="auth" title="Sign In With" value={auth} onChange={(v) => (setAuth(v as Auth), setProblem(undefined))}>
        <Form.Dropdown.Item title="API key (qBittorrent 5.2 and newer)" value="key" />
        <Form.Dropdown.Item title="Username and password" value="password" />
        <Form.Dropdown.Item title="Nothing" value="none" />
      </Form.Dropdown>
      {auth === "key" && <Form.PasswordField id="key" title="API Key" placeholder={saved || "Preferences, WebUI, API Key"} error={error("secret")} onChange={() => setProblem(undefined)} />}
      {auth === "password" && <Form.TextField id="username" title="Username" defaultValue={from.username ?? "admin"} />}
      {auth === "password" && <Form.PasswordField id="password" title="Password" placeholder={saved} error={error("secret")} onChange={() => setProblem(undefined)} />}
      <Form.Separator />
      <Form.Description text="Only for a server elsewhere whose files you can also reach from this computer, to open them from the list." />
      <Form.TextField id="remoteFolder" title="Folder on Server" placeholder="/downloads" defaultValue={from.remoteFolder} />
      <Form.FilePicker id="localFolder" title="Same Folder Here" canChooseDirectories canChooseFiles={false} allowMultipleSelection={false} />
    </Form>
  );
}

type Found = "open" | "locked" | undefined;

async function findLocal(): Promise<Found> {
  try {
    await test({ id: "local", name: "", url: LOCAL, auth: "none" });
    return "open";
  } catch (error) {
    return error instanceof QbtError && error.problem === "refused" ? "locked" : undefined;
  }
}

// What every command shows while there is no server yet.
export function FirstRun({ onSaved }: { onSaved: () => void }) {
  const [found, setFound] = useState<Found>();
  const [looking, setLooking] = useState(true);
  useEffect(() => {
    findLocal().then((result) => (setFound(result), setLooking(false)));
  }, []);
  const local: Partial<Server> = { name: "This computer", url: LOCAL };
  // Rows appear together once the look is over, so the highlight starts on This computer when it is there.
  if (looking) return <List isLoading searchBarPlaceholder="Looking for qBittorrent" />;
  return (
    <List searchBarPlaceholder="Connect qBittorrent">
      <List.Section title="Connect qBittorrent">
        {found && (
          <List.Item
            id="local"
            icon="extension_icon.png"
            title="This computer"
            subtitle={found === "open" ? "Found, no sign-in needed" : "Found, needs a sign-in"}
            actions={
              <ActionPanel>
                {found === "open" ? (
                  <Action
                    title="Add This Computer"
                    icon="icons/add.svg"
                    onAction={async () => {
                      await putServer({ id: newId(), name: "This computer", url: LOCAL, auth: "none" });
                      onSaved();
                    }}
                  />
                ) : (
                  <Action.Push title="Sign In" icon="icons/add.svg" target={<ServerForm start={local} onSaved={onSaved} />} />
                )}
              </ActionPanel>
            }
          />
        )}
        <List.Item
          id="add"
          icon={Icon.Plus}
          title="Add Server"
          subtitle="A seedbox, a NAS or another computer"
          actions={
            <ActionPanel>
              <Action.Push title="Add Server" icon="icons/add.svg" target={<ServerForm onSaved={onSaved} />} />
            </ActionPanel>
          }
        />
      </List.Section>
    </List>
  );
}
