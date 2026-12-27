import { Action, ActionPanel, List } from "@vicinae/api";
import { useEffect, useState } from "react";
import { bytes, speed } from "./format";
import { getJson, message, Server, Torrent } from "./qbt";

type Peer = { client?: string; progress: number; dl_speed: number; up_speed: number; downloaded: number; uploaded: number; country?: string; connection?: string; flags?: string };

export function Peers({ server, torrent }: { server: Server; torrent: Torrent }) {
  const [peers, setPeers] = useState<[string, Peer][]>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    let on = true;
    const load = () =>
      getJson<{ peers?: Record<string, Peer> }>(server, `sync/torrentPeers?hash=${torrent.hash}&rid=0`)
        .then((data) => {
          if (!on) return;
          setPeers(Object.entries(data.peers ?? {}).sort(([, a], [, b]) => b.dl_speed + b.up_speed - (a.dl_speed + a.up_speed)));
          setError(undefined);
        })
        .catch((e) => on && setError(message(e)));
    load();
    const timer = setInterval(load, 2000);
    return () => {
      on = false;
      clearInterval(timer);
    };
  }, [server, torrent.hash]);

  return (
    <List isLoading={!peers && !error} navigationTitle={`Peers of ${torrent.name}`} searchBarPlaceholder="Search peers">
      {peers?.map(([address, p]) => (
        <List.Item
          key={address}
          id={address}
          icon="icons/link.svg"
          title={address}
          subtitle={p.client}
          keywords={[p.client ?? "", p.country ?? ""]}
          accessories={[
            ...(p.country && p.country !== "N/A" ? [{ text: p.country }] : []),
            { text: `${Math.floor(p.progress * 100)}%`, tooltip: "How much of the torrent this peer has" },
            { text: `↓ ${speed(p.dl_speed)}`, tooltip: `${bytes(p.downloaded)} downloaded from this peer` },
            { text: `↑ ${speed(p.up_speed)}`, tooltip: `${bytes(p.uploaded)} uploaded to this peer` },
            ...(p.flags ? [{ tag: p.flags, tooltip: p.connection }] : []),
          ]}
          actions={
            <ActionPanel>
              <Action.CopyToClipboard title="Copy Address" icon="icons/copy.svg" content={address} />
            </ActionPanel>
          }
        />
      ))}
      <List.EmptyView icon="icons/link.svg" title={error ?? "No peers connected"} />
    </List>
  );
}
