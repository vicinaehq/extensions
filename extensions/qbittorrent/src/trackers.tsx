import { Action, ActionPanel, Color, List } from "@vicinae/api";
import { useCallback, useEffect, useState } from "react";
import { getJson, message, post, Server, Torrent } from "./qbt";
import { trackerName } from "./tracker-name";
import { attempt } from "./use-servers";

type Tracker = { url: string; status: number; num_peers: number; num_seeds: number; num_leeches: number; msg: string };

const states: Record<number, [string, Color]> = {
  0: ["Off", Color.SecondaryText],
  1: ["Not asked yet", Color.SecondaryText],
  2: ["Working", Color.Green],
  3: ["Updating", Color.Orange],
  4: ["Not working", Color.Red],
  5: ["Tracker error", Color.Red],
  6: ["Unreachable", Color.Red],
};

export function Trackers({ server, torrent }: { server: Server; torrent: Torrent }) {
  const [trackers, setTrackers] = useState<Tracker[]>();
  const [error, setError] = useState<string>();
  const load = useCallback(
    () =>
      getJson<Tracker[]>(server, `torrents/trackers?hash=${torrent.hash}`)
        .then((list) => (setTrackers(list), setError(undefined)))
        .catch((e) => setError(message(e))),
    [server, torrent.hash],
  );
  useEffect(() => {
    load();
    const timer = setInterval(load, 3000);
    return () => clearInterval(timer);
  }, [load]);
  const known = (n: number) => (n < 0 ? "?" : String(n));

  return (
    <List isLoading={!trackers && !error} navigationTitle={`Trackers of ${torrent.name}`} searchBarPlaceholder="Search trackers">
      {trackers?.map((t) => {
        const [label, color] = states[t.status] ?? ["Unknown", Color.SecondaryText];
        const name = trackerName(t.url);
        return (
          <List.Item
            key={t.url}
            id={t.url.replace(/\W+/g, "-")}
            icon={t.status === 2 ? "icons/done.svg" : t.status >= 4 ? "icons/failed.svg" : "icons/waiting.svg"}
            title={name}
            // A tracker's message can repeat its address, which may carry your private key.
            subtitle={t.msg.replace(/\S+:\/\/\S+/g, "")}
            accessories={[
              { text: `${known(t.num_seeds)} seeds` },
              { text: `${known(t.num_leeches)} leechers` },
              { tag: { value: label, color } },
            ]}
            actions={
              <ActionPanel>
                <Action
                  title="Ask Trackers Again"
                  icon="icons/start.svg"
                  onAction={() =>
                    attempt("Asking the trackers", async () => {
                      await post(server, "torrents/reannounce", { hashes: torrent.hash });
                      await load();
                      return "Asked";
                    })
                  }
                />
                <Action.CopyToClipboard title="Copy Tracker Name" icon="icons/copy.svg" content={name} />
              </ActionPanel>
            }
          />
        );
      })}
      <List.EmptyView icon="icons/link.svg" title={error ?? "No trackers"} />
    </List>
  );
}
