import { Action, ActionPanel, Clipboard, closeMainWindow, Form, showToast, Toast, useNavigation } from "@vicinae/api";
import { useEffect, useState } from "react";
import { count } from "./format";
import { linksIn } from "./links";
import { add, getJson, lastServer, loadServers, message, rememberServer, Server } from "./qbt";
import { FirstRun } from "./setup";

export function AddForm({ serverId, onAdded }: { serverId?: string; onAdded?: () => void }) {
  const { pop } = useNavigation();
  const [servers, setServers] = useState<Server[]>();
  const [id, setId] = useState(serverId ?? "");
  const [links, setLinks] = useState("");
  const [problem, setProblem] = useState<string>();
  const [categories, setCategories] = useState<string[]>([]);
  const [folder, setFolder] = useState("");
  const server = servers?.find((s) => s.id === id);

  const load = async () => {
    const saved = await loadServers();
    setServers(saved);
    if (!serverId) setId((await lastServer(saved))?.id ?? "");
  };

  useEffect(() => {
    load();
    Clipboard.readText()
      .then((text) => setLinks((typed) => typed || linksIn(text).join("\n")))
      .catch(() => undefined);
  }, []);

  // Categories and the usual folder belong to the chosen server.
  useEffect(() => {
    if (!server) return;
    let on = true;
    setCategories([]);
    setFolder("");
    getJson<Record<string, unknown>>(server, "torrents/categories")
      .then((all) => on && setCategories(Object.keys(all).sort()))
      .catch(() => undefined);
    getJson<{ save_path: string }>(server, "app/preferences")
      .then((p) => on && setFolder(p.save_path))
      .catch(() => undefined);
    return () => {
      on = false;
    };
  }, [server?.id]);

  if (servers && servers.length === 0) return <FirstRun onSaved={load} />;

  const submit = async (values: Form.Values, paused: boolean) => {
    if (!server) return;
    const text = (name: string) => ((values[name] as string | undefined) ?? "").trim();
    const found = linksIn(links, true);
    const files = (values.files as string[] | undefined) ?? [];
    if (!found.length && !files.length) return setProblem("Enter a magnet or web link, or choose a .torrent file");
    const limit = (name: string) => (/^\d+$/.test(text(name)) ? Number(text(name)) : undefined);
    const toast = await showToast({ style: Toast.Style.Animated, title: "Adding" });
    try {
      await add(server, {
        links: found,
        files,
        category: text("category") || undefined,
        folder: text("folder") || undefined,
        name: found.length + files.length === 1 ? text("name") || undefined : undefined,
        paused: paused || undefined,
        downLimit: limit("down"),
        upLimit: limit("up"),
      });
      await rememberServer(server.id);
      toast.style = Toast.Style.Success;
      toast.title = `${count(found.length + files.length, "torrent")} sent to ${server.name}`;
      if (onAdded) {
        onAdded();
        pop();
      } else await closeMainWindow();
    } catch (error) {
      toast.style = Toast.Style.Failure;
      toast.title = message(error);
    }
  };

  return (
    <Form
      isLoading={!servers}
      actions={
        <ActionPanel>
          <Action.SubmitForm title={`Add to ${server?.name ?? "Server"}`} icon="icons/start.svg" onSubmit={(values) => submit(values, false)} />
          <Action.SubmitForm title="Add Paused" icon="icons/pause.svg" onSubmit={(values) => submit(values, true)} />
        </ActionPanel>
      }
    >
      {(servers?.length ?? 0) > 1 && (
        <Form.Dropdown id="server" title="Server" value={id} onChange={setId}>
          {servers!.map((s) => (
            <Form.Dropdown.Item key={s.id} title={s.name} value={s.id} />
          ))}
        </Form.Dropdown>
      )}
      <Form.TextArea id="links" title="Links" placeholder="Magnet or .torrent links, one per line" value={links} error={problem} onChange={(text) => (setLinks(text), setProblem(undefined))} />
      <Form.FilePicker id="files" title="Torrent Files" canChooseFiles allowMultipleSelection />
      <Form.Dropdown id="category" title="Category" defaultValue="">
        <Form.Dropdown.Item title="No category" value="" />
        {categories.map((c) => (
          <Form.Dropdown.Item key={c} title={c} value={c} />
        ))}
      </Form.Dropdown>
      <Form.TextField id="folder" title="Save In" placeholder={folder ? `${folder} (usual folder)` : "The server's usual folder"} />
      <Form.TextField id="name" title="Name" placeholder="As the torrent names it" />
      <Form.TextField id="down" title="Download Limit" placeholder="KiB/s" />
      <Form.TextField id="up" title="Upload Limit" placeholder="KiB/s" />
    </Form>
  );
}

export default function AddTorrent() {
  return <AddForm />;
}
