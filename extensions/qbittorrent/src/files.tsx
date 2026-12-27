import { Action, ActionPanel, List } from "@vicinae/api";
import { useCallback, useEffect, useState } from "react";
import { bytes } from "./format";
import { getJson, message, post, Server, Torrent } from "./qbt";
import { attempt } from "./use-servers";

type File = { index: number; name: string; size: number; progress: number; priority: number };
// Skip comes last, so that Enter never drops a file from the download.
const priorities: [number, string][] = [
  [1, "Normal"],
  [6, "High"],
  [7, "Highest"],
  [0, "Skip"],
];

export function Files({ server, torrent }: { server: Server; torrent: Torrent }) {
  const [files, setFiles] = useState<File[]>();
  const [error, setError] = useState<string>();
  const load = useCallback(
    () =>
      getJson<File[]>(server, `torrents/files?hash=${torrent.hash}`)
        .then((list) => setFiles(list.map((f, i) => ({ ...f, index: f.index ?? i }))))
        .catch((e) => setError(message(e))),
    [server, torrent.hash],
  );
  useEffect(() => {
    load();
    const timer = setInterval(load, 3000);
    return () => clearInterval(timer);
  }, [load]);

  return (
    <List isLoading={!files && !error} navigationTitle={torrent.name} searchBarPlaceholder="Search files">
      {files?.map((f) => (
        <List.Item
          key={f.index}
          id={String(f.index)}
          icon={f.priority === 0 ? "icons/remove.svg" : f.progress >= 1 ? "icons/done.svg" : "icons/file.svg"}
          title={f.name}
          accessories={[
            { text: bytes(f.size) },
            { text: `${Math.floor(f.progress * 100)}%` },
            { tag: priorities.find(([value]) => value === f.priority)?.[1] ?? "Mixed" },
          ]}
          actions={
            <ActionPanel>
              {priorities.filter(([value]) => value !== f.priority).map(([value, title]) => (
                <Action
                  key={value}
                  title={value === 0 ? "Skip This File" : `${title} Priority`}
                  icon={value === 0 ? "icons/remove.svg" : "icons/start.svg"}
                  onAction={() =>
                    attempt("Changing priority", async () => {
                      await post(server, "torrents/filePrio", { hash: torrent.hash, id: String(f.index), priority: String(value) });
                      await load();
                      return "Priority changed";
                    })
                  }
                />
              ))}
            </ActionPanel>
          }
        />
      ))}
      <List.EmptyView icon="icons/file.svg" title={error ?? "No files yet"} description={error ? undefined : "A magnet link has none until its details arrive"} />
    </List>
  );
}
