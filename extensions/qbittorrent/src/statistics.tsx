import { Action, ActionPanel, List } from "@vicinae/api";
import { useEffect, useRef, useState } from "react";
import { bytes, count, look, speed } from "./format";
import { drawGraph } from "./graph";
import { FirstRun } from "./setup";
import { Live, useServers } from "./use-servers";

type Totals = { down: number; up: number; sessionDown: number; sessionUp: number; allDown: number; allUp: number; free?: number; connections: number; torrents: number; downloading: number; seeding: number };

function totals(entries: Live[]): Totals {
  const sum: Totals = { down: 0, up: 0, sessionDown: 0, sessionUp: 0, allDown: 0, allUp: 0, connections: 0, torrents: 0, downloading: 0, seeding: 0 };
  for (const { data } of entries) {
    if (!data) continue;
    const s = data.state;
    sum.down += s.dl_info_speed ?? 0;
    sum.up += s.up_info_speed ?? 0;
    sum.sessionDown += s.dl_info_data ?? 0;
    sum.sessionUp += s.up_info_data ?? 0;
    sum.allDown += s.alltime_dl ?? 0;
    sum.allUp += s.alltime_ul ?? 0;
    sum.connections += s.total_peer_connections ?? 0;
    // Free space belongs to one disk, so it is only shown for one server.
    if (entries.length === 1) sum.free = s.free_space_on_disk;
    for (const t of Object.values(data.torrents)) {
      sum.torrents++;
      const group = look(t).group;
      if (group === "Downloading") sum.downloading++;
      if (group === "Seeding") sum.seeding++;
    }
  }
  return sum;
}

export function StatisticsView() {
  const { servers, live, restart } = useServers();
  const history = useRef<Record<string, { down: number; up: number }[]>>({});
  const [, tick] = useState(0);
  const latest = useRef(live);
  latest.current = live;
  const many = (servers?.length ?? 0) > 1;
  const groups = () => [
    ...(latest.current.length > 1 ? [{ id: "all", name: "All Servers", entries: latest.current }] : []),
    ...latest.current.map((e) => ({ id: e.server.id, name: e.server.name, entries: [e] })),
  ];

  useEffect(() => {
    const timer = setInterval(() => {
      for (const g of groups()) {
        if (!g.entries.some((e) => e.data)) continue;
        const { down, up } = totals(g.entries);
        history.current[g.id] = [...(history.current[g.id] ?? []), { down, up }].slice(-60);
      }
      tick((n) => n + 1);
    }, 2000);
    return () => clearInterval(timer);
  }, []);

  if (servers && !servers.length) return <FirstRun onSaved={restart} />;

  const row = (title: string, text: string) => <List.Item.Detail.Metadata.Label title={title} text={text} />;
  return (
    <List isLoading={!servers} isShowingDetail navigationTitle="Statistics" searchBarPlaceholder="Search servers">
      {groups().map((g) => {
        const t = totals(g.entries);
        const down = g.entries.length === 1 ? g.entries[0] : undefined;
        const state = down?.data?.state;
        return (
          <List.Item
            key={g.id}
            id={g.id}
            icon={down?.error ? "icons/failed.svg" : "extension_icon.png"}
            title={g.name}
            detail={
              down?.error ? (
                <List.Item.Detail markdown={`### ${g.name} is not connected\n\n${down.error.message}`} />
              ) : (
                <List.Item.Detail
                  markdown={`**↓ ${speed(t.down)}** · **↑ ${speed(t.up)}**\n\n${drawGraph(history.current[g.id] ?? [])}`}
                  metadata={
                    <List.Item.Detail.Metadata>
                      {row("This session", `↓ ${bytes(t.sessionDown)}  ↑ ${bytes(t.sessionUp)}`)}
                      {row("All time", `↓ ${bytes(t.allDown)}  ↑ ${bytes(t.allUp)}`)}
                      {row("Ratio", t.allDown ? (t.allUp / t.allDown).toFixed(2) : "None yet")}
                      {row("Torrents", `${t.torrents} (${t.downloading} downloading, ${t.seeding} seeding)`)}
                      {row("Peer connections", String(t.connections))}
                      {t.free !== undefined ? row("Free space", bytes(t.free)) : null}
                      {state?.dht_nodes !== undefined ? row("DHT nodes", String(state.dht_nodes)) : null}
                      {state?.connection_status ? row("Connection", String(state.connection_status)) : null}
                      {state ? row("Speed limits", `↓ ${state.dl_rate_limit ? speed(Number(state.dl_rate_limit)) : "none"}  ↑ ${state.up_rate_limit ? speed(Number(state.up_rate_limit)) : "none"}`) : null}
                      {many && !down ? row("Servers", count(g.entries.filter((e) => e.data).length, "connected", "connected")) : null}
                    </List.Item.Detail.Metadata>
                  }
                />
              )
            }
            actions={
              <ActionPanel>
                <Action title="Reconnect" icon="icons/start.svg" onAction={restart} />
              </ActionPanel>
            }
          />
        );
      })}
    </List>
  );
}

export default StatisticsView;
