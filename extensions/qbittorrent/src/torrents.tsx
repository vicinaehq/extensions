import { Action, ActionPanel, Alert, confirmAlert, Form, Icon, Keyboard, List, open, useNavigation } from "@vicinae/api";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { useEffect, useState } from "react";
import { AddForm } from "./add-torrent";
import { drawBars } from "./draw";
import { Files } from "./files";
import { Peers } from "./peers";
import { StatisticsView } from "./statistics";
import { trackerName } from "./tracker-name";
import { Trackers } from "./trackers";
import { bytes, count, duration, Group, groups, look, percent, speed } from "./format";
import { act, Action as Verb, getJson, post, putServer, remove, Server, Snapshot, Torrent } from "./qbt";
import { FirstRun, ServerForm } from "./setup";
import { attempt, Live, useServers } from "./use-servers";

type Row = { server: Server; torrent: Torrent; data: Snapshot };

// Names go into Markdown, where some characters have a meaning.
const plain = (name: string) => name.replace(/[\\`*_[\]<>#|~!]/g, "\\$&").replace(/\s+/g, " ");

// Where a torrent's files are on this computer, if they can be reached from it at all.
export function localPath(server: Server, torrent: Torrent): string | undefined {
  const path = torrent.content_path;
  if (!path) return;
  if (["127.0.0.1", "localhost", "[::1]"].includes(new URL(server.url).hostname)) return existsSync(path) ? path : undefined;
  const from = server.remoteFolder?.replace(/[\\/]+$/, "");
  if (!from || !server.localFolder || !path.startsWith(`${from}/`)) return;
  const here = join(server.localFolder, path.slice(from.length + 1));
  return existsSync(here) ? here : undefined;
}

function TagsForm({ row, done }: { row: Row; done: () => void }) {
  const { pop } = useNavigation();
  return (
    <Form
      actions={
        <ActionPanel>
          <Action.SubmitForm
            title="Save Tags"
            onSubmit={(values) =>
              attempt("Saving tags", async () => {
                const before = row.torrent.tags.split(",").map((t) => t.trim()).filter(Boolean);
                const after = String(values.tags ?? "").split(",").map((t) => t.trim()).filter(Boolean);
                const gone = before.filter((t) => !after.includes(t));
                if (gone.length) await post(row.server, "torrents/removeTags", { hashes: row.torrent.hash, tags: gone.join(",") });
                if (after.length) await post(row.server, "torrents/addTags", { hashes: row.torrent.hash, tags: after.join(",") });
                done();
                pop();
                return "Tags saved";
              })
            }
          />
        </ActionPanel>
      }
    >
      <Form.TextField id="tags" title="Tags" placeholder="linux, iso" defaultValue={row.torrent.tags} info="Separated by commas" />
    </Form>
  );
}

function LimitsForm({ row, done }: { row: Row; done: () => void }) {
  const { pop } = useNavigation();
  const [problem, setProblem] = useState<string>();
  const kib = (value: number) => (value > 0 ? String(Math.round(value / 1024)) : "");
  return (
    <Form
      actions={
        <ActionPanel>
          <Action.SubmitForm
            title="Save Limits"
            onSubmit={(values) => {
              const down = String(values.down ?? "").trim();
              const up = String(values.up ?? "").trim();
              if (![down, up].every((v) => /^\d*$/.test(v))) return setProblem("Whole numbers only");
              attempt("Saving limits", async () => {
                await post(row.server, "torrents/setDownloadLimit", { hashes: row.torrent.hash, limit: String(Number(down) * 1024) });
                await post(row.server, "torrents/setUploadLimit", { hashes: row.torrent.hash, limit: String(Number(up) * 1024) });
                done();
                pop();
                return "Limits saved";
              });
            }}
          />
        </ActionPanel>
      }
    >
      <Form.TextField id="down" title="Download Limit" placeholder="KiB/s, empty for none" defaultValue={kib(row.torrent.dl_limit)} error={problem} />
      <Form.TextField id="up" title="Upload Limit" placeholder="KiB/s, empty for none" defaultValue={kib(row.torrent.up_limit)} />
    </Form>
  );
}

function detail(row: Row, pieces: number[], many: boolean) {
  const { server, torrent: t } = row;
  const { label, color, group } = look(t);
  const done = percent(t);
  const line = (title: string, text?: string) => (text ? <List.Item.Detail.Metadata.Label key={title} title={title} text={text} /> : null);
  const date = (at: number) => (at > 0 ? new Date(at * 1000).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : undefined);
  const about = [
    line("Tracker", t.tracker ? `${trackerName(t.tracker)}${(t.trackers_count ?? 0) > 1 ? ` and ${t.trackers_count! - 1} more` : ""}` : t.trackers_count ? "None working" : "None"),
    many ? line("Server", server.name) : null,
    line("Ratio", t.ratio >= 0 ? t.ratio.toFixed(2) : undefined),
    line("Downloaded", t.downloaded ? bytes(t.downloaded) : undefined),
    line("Uploaded", t.uploaded ? bytes(t.uploaded) : undefined),
    line("Availability", t.availability !== undefined && t.availability >= 0 ? t.availability.toFixed(2) : undefined),
    line("Active for", duration(t.time_active ?? 0)),
    line("Seeding for", duration(t.seeding_time ?? 0)),
    line("Saved in", t.save_path),
    line("Category", t.category),
    line("Tags", t.tags),
    line("Added", date(t.added_on)),
    line("Finished", date(t.completion_on)),
  ];
  const now = group === "Downloading" && !t.dlspeed ? [label] : group === "Downloading" || group === "Seeding" ? [] : [label];
  const known = (n: number) => (n < 0 ? "?" : n);
  const lines = [
    [`**${done}%**`, ...now, `↓ ${speed(t.dlspeed)}`, `↑ ${speed(t.upspeed)}`, duration(t.eta) && group === "Downloading" ? `${duration(t.eta)} left` : ""].filter(Boolean).join(" · "),
    [t.size > 0 ? `${bytes(t.completed)} of ${bytes(t.size)}` : "Size not known yet", t.error ? plain(t.error) : ""].filter(Boolean).join(" · "),
    `Seeds ${t.num_seeds} (${known(t.num_complete)}) · Peers ${t.num_leechs} (${known(t.num_incomplete)}) · Ratio ${t.ratio >= 0 ? t.ratio.toFixed(2) : "none"}`,
  ];
  return (
    <List.Item.Detail
      markdown={`### ${plain(t.name)}\n\n${drawBars(t.progress, group === "Downloading" || group === "Paused" ? pieces : [])}\n\n${lines.join("\n\n")}`}
      metadata={
        <List.Item.Detail.Metadata>
          <List.Item.Detail.Metadata.Label title="Status" text={{ value: label, color }} />
          {about}
        </List.Item.Detail.Metadata>
      }
    />
  );
}

export default function Torrents() {
  const { servers, live, reload, restart } = useServers();
  const [filter, setFilter] = useState("all");
  const [showDetail, setShowDetail] = useState(true);
  const [selected, setSelected] = useState<string>();
  const [pieces, setPieces] = useState<{ key: string; list: number[] }>();

  const rows: Row[] = live.flatMap(({ server, data }) => (data ? Object.values(data.torrents).map((torrent) => ({ server, torrent, data })) : []));
  const key = (r: Row) => `${r.server.id}:${r.torrent.hash}`;
  const current = rows.find((r) => key(r) === selected);

  useEffect(() => {
    if (!current || !showDetail || current.torrent.progress >= 1) return;
    let on = true;
    getJson<number[]>(current.server, `torrents/pieceStates?hash=${current.torrent.hash}`)
      .then((list) => on && setPieces({ key: key(current), list }))
      .catch(() => undefined);
    return () => {
      on = false;
    };
  }, [selected, showDetail, current?.torrent.progress]);

  if (servers && servers.length === 0) return <FirstRun onSaved={restart} />;

  const many = (servers?.length ?? 0) > 1;
  const shown = rows.filter((r) => filter === "all" || (filter.startsWith("s:") ? r.server.id === filter.slice(2) : look(r.torrent).group === filter.slice(2)));
  const down = live.reduce((sum, e) => sum + (e.data?.state.dl_info_speed ?? 0), 0);
  const up = live.reduce((sum, e) => sum + (e.data?.state.up_info_speed ?? 0), 0);
  const broken = live.filter((e) => e.error && (!filter.startsWith("s:") || e.server.id === filter.slice(2)));

  const run = (title: string, done: string, server: Server, work: () => Promise<void>) =>
    attempt(title, async () => (await work(), done)).then(() => setTimeout(() => reload(server.id), 300));

  const onEvery = (verb: "pause" | "resume", server?: Server) => {
    const targets = (server ? [server] : live.filter((e) => e.data).map((e) => e.server));
    const name = server ? ` on ${server.name}` : many ? " on every server" : "";
    return attempt(verb === "pause" ? "Pausing" : "Resuming", async () => {
      const results = await Promise.allSettled(targets.map((s) => act(s, verb, "all")));
      reload();
      const failed = targets.filter((_, i) => results[i].status === "rejected");
      if (failed.length) throw new Error(`Could not ${verb} on ${failed.map((s) => s.name).join(", ")}`);
      return `${verb === "pause" ? "Paused" : "Resumed"} everything${name}`;
    });
  };

  const general = (server?: Server) => (
    <ActionPanel.Section>
      <Action.Push title="Add Torrent" icon="icons/add.svg" shortcut={Keyboard.Shortcut.Common.New} target={<AddForm serverId={server?.id} onAdded={() => reload()} />} />
      <Action title={many ? "Pause All on Every Server" : "Pause All"} icon="icons/pause-all.svg" onAction={() => onEvery("pause")} />
      <Action title={many ? "Resume All on Every Server" : "Resume All"} icon="icons/start.svg" onAction={() => onEvery("resume")} />
      {many && server && <Action title={`Pause All on ${server.name}`} icon="icons/pause.svg" onAction={() => onEvery("pause", server)} />}
      {many && server && <Action title={`Resume All on ${server.name}`} icon="icons/start.svg" onAction={() => onEvery("resume", server)} />}
      <Action.Push title="Statistics" icon="icons/done.svg" shortcut={{ modifiers: ["cmd", "shift"], key: "s" }} target={<StatisticsView />} />
      <Action.Push title="Add Server" icon="icons/settings.svg" target={<ServerForm onSaved={restart} />} />
    </ActionPanel.Section>
  );

  const confirmRemove = async (row: Row, withFiles: boolean) => {
    const agreed = await confirmAlert({
      title: `${withFiles ? "Delete the files of" : "Remove"} ${row.torrent.name}?`,
      message: withFiles
        ? `The torrent and its files are deleted from ${row.server.name}.`
        : `The torrent is removed from ${row.server.name}. Its files stay.`,
      primaryAction: { title: withFiles ? "Delete Files" : "Remove", style: Alert.ActionStyle.Destructive },
    });
    if (agreed) await run("Removing", withFiles ? "Torrent and files deleted" : "Removed, files kept", row.server, () => remove(row.server, row.torrent.hash, withFiles));
  };

  const actions = (row: Row) => {
    const { server, torrent: t, data } = row;
    const { paused } = look(t);
    const here = localPath(server, t);
    const verb = (title: string, done: string, name: Verb, icon: string) => (
      <Action title={title} icon={icon} onAction={() => run(title, done, server, () => act(server, name, [t.hash]))} />
    );
    return (
      <ActionPanel>
        <ActionPanel.Section>
          {paused ? verb("Resume", "Resumed", "resume", "icons/start.svg") : verb("Pause", "Paused", "pause", "icons/pause.svg")}
          {here && <Action.Open title="Open" icon="icons/file.svg" target={here} />}
          {here && <Action.ShowInFinder title="Show in Folder" icon="icons/folder.svg" path={here} />}
          <Action.Push title="Show Peers" icon="icons/link.svg" shortcut={{ modifiers: ["cmd", "shift"], key: "p" }} target={<Peers server={server} torrent={t} />} />
          <Action.Push title="Show Trackers" icon="icons/magnet.svg" shortcut={{ modifiers: ["cmd", "shift"], key: "t" }} target={<Trackers server={server} torrent={t} />} />
          <Action.Push title="Show Files" icon="icons/file.svg" target={<Files server={server} torrent={t} />} />
          <Action title={showDetail ? "Hide Details" : "Show Details"} icon={Icon.Info01} shortcut={{ modifiers: ["cmd"], key: "d" }} onAction={() => setShowDetail(!showDetail)} />
          <Action.CopyToClipboard title="Copy Magnet Link" icon="icons/magnet.svg" content={t.magnet_uri} shortcut={Keyboard.Shortcut.Common.Copy} />
          <Action title="Open Web UI" icon="icons/link.svg" onAction={() => open(server.url)} />
        </ActionPanel.Section>
        <ActionPanel.Section title="Torrent">
          <Action
            title={t.force_start ? "Stop Forcing" : "Force Start"}
            icon="icons/start.svg"
            onAction={() => run("Changing", t.force_start ? "No longer forced" : "Forced to start", server, () => post(server, "torrents/setForceStart", { hashes: t.hash, value: String(!t.force_start) }))}
          />
          {verb("Recheck Files", "Checking", "recheck", "icons/done.svg")}
          {verb("Ask Trackers Again", "Asked the trackers", "reannounce", "icons/waiting.svg")}
          <ActionPanel.Submenu title="Set Category" icon="icons/folder.svg">
            {["", ...Object.keys(data.categories).sort()].map((name) => (
              <Action
                key={name}
                title={name || "No Category"}
                icon={name === t.category ? "icons/done.svg" : "icons/folder.svg"}
                onAction={() => run("Setting category", "Category set", server, () => post(server, "torrents/setCategory", { hashes: t.hash, category: name }))}
              />
            ))}
          </ActionPanel.Submenu>
          <Action.Push title="Edit Tags" icon="icons/copy.svg" target={<TagsForm row={row} done={() => reload(server.id)} />} />
          <Action.Push title="Set Speed Limits" icon="icons/settings.svg" target={<LimitsForm row={row} done={() => reload(server.id)} />} />
        </ActionPanel.Section>
        {general(server)}
        <ActionPanel.Section>
          <Action title="Remove Torrent" icon="icons/remove.svg" shortcut={Keyboard.Shortcut.Common.Remove} onAction={() => confirmRemove(row, false)} />
          <Action title="Remove with Files" icon="icons/delete.svg" style="destructive" onAction={() => confirmRemove(row, true)} />
        </ActionPanel.Section>
      </ActionPanel>
    );
  };

  return (
    <List
      isLoading={!servers || live.some((e) => !e.data && !e.error)}
      navigationTitle={`↓ ${speed(down)}  ↑ ${speed(up)}`}
      isShowingDetail={showDetail && shown.length > 0}
      onSelectionChange={(id) => setSelected(id ?? undefined)}
      searchBarPlaceholder="Search torrents"
      searchBarAccessory={
        <List.Dropdown tooltip="Filter" value={filter} onChange={setFilter}>
          <List.Dropdown.Item title="All Torrents" value="all" icon="extension_icon.png" />
          {many && (
            <List.Dropdown.Section title="Server">
              {servers?.map((s) => <List.Dropdown.Item key={s.id} title={s.name} value={`s:${s.id}`} />)}
            </List.Dropdown.Section>
          )}
          <List.Dropdown.Section title="Status">
            {groups.map((g) => (
              <List.Dropdown.Item key={g} title={g} value={`g:${g}`} />
            ))}
          </List.Dropdown.Section>
        </List.Dropdown>
      }
    >
      {broken.length > 0 && (
        <List.Section title="Not Connected">
          {broken.map((entry) => (
            <List.Item
              key={entry.server.id}
              id={entry.server.id}
              icon="icons/failed.svg"
              title={entry.server.name}
              subtitle={showDetail && shown.length ? undefined : entry.error!.message}
              detail={<List.Item.Detail markdown={`### ${plain(entry.server.name)} is not connected\n\n${plain(entry.error!.message)}\n\n${plain(entry.server.url)}`} />}
              actions={
                <ActionPanel>
                  <Action
                    title="Try Again"
                    icon="icons/start.svg"
                    onAction={async () => {
                      // Only by hand: trying a refused password again counts towards a ban.
                      if (entry.server.refused) await putServer({ ...entry.server, refused: false });
                      restart();
                    }}
                  />
                  <Action.Push title="Edit Server" icon="icons/settings.svg" target={<ServerForm server={entry.server} onSaved={restart} />} />
                  {general()}
                </ActionPanel>
              }
            />
          ))}
        </List.Section>
      )}
      {groups.map((group) => {
        const items = shown.filter((r) => look(r.torrent).group === group).sort((a, b) => b.torrent.added_on - a.torrent.added_on);
        if (!items.length) return null;
        return (
          <List.Section key={group} title={group}>
            {items.map((row) => {
              const t = row.torrent;
              const state = look(t);
              const moving = group === "Downloading";
              const accessories: List.Item.Accessory[] = [
                ...(many ? [{ tag: row.server.name }] : []),
                ...(!showDetail && moving && duration(t.eta) ? [{ text: `${duration(t.eta)} left` }] : []),
                ...(!showDetail && moving ? [{ text: `↓ ${speed(t.dlspeed)}` }] : []),
                ...(!showDetail && (moving || group === "Seeding") ? [{ text: `↑ ${speed(t.upspeed)}` }] : []),
                ...(!showDetail && t.size > 0 ? [{ text: bytes(t.size) }] : []),
                { text: { value: moving || group === "Paused" ? `${percent(t)}%` : state.label, color: state.color } },
              ];
              return (
                <List.Item
                  key={key(row)}
                  id={key(row)}
                  icon={state.icon}
                  title={t.name}
                  keywords={[row.server.name, t.category, ...t.tags.split(",")]}
                  accessories={accessories}
                  detail={showDetail && key(row) === selected ? detail(row, pieces?.key === key(row) ? pieces.list : [], many) : undefined}
                  actions={actions(row)}
                />
              );
            })}
          </List.Section>
        );
      })}
      <List.EmptyView
        icon="extension_icon.png"
        title={live.some((e) => !e.data && !e.error) ? "Reading torrents" : filter === "all" ? "No torrents yet" : "No torrents here"}
        description={rows.length ? undefined : "Press Enter to add one"}
        actions={<ActionPanel>{general()}</ActionPanel>}
      />
    </List>
  );
}
