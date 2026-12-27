import { Action, ActionPanel, Alert, confirmAlert, Icon, Keyboard, List } from "@vicinae/api";
import { dirname } from "node:path";
import { useEffect, useState } from "react";
import { AddForm } from "./add-download";
import { drawBars, Segment } from "./draw";
import { bytes, count, duration, host, kindOf, longDuration, look, percent, sourceOf, speed } from "./format";
import { act, add, Download, drop, openMdm, Outcome, segmentsOf } from "./mdm";
import { attempt, ProblemView, useListing } from "./use-listing";

const sections: { title: string; has: (d: Download) => boolean }[] = [
  { title: "Downloading", has: (d) => d.status === "Downloading" },
  { title: "Waiting", has: (d) => d.status === "Queued" },
  { title: "Paused", has: (d) => d.status === "Stopped" },
  { title: "Failed", has: (d) => d.status === "Error" },
  { title: "Finished", has: (d) => d.status === "Complete" },
];

// File names go into Markdown, where some characters have a meaning.
const plain = (name: string) => name.replace(/[\\`*_[\]<>#|~!]/g, "\\$&").replace(/\s+/g, " ");

function check(outcome: Outcome) {
  if (outcome.done.length === 0 && outcome.skipped.length > 0) throw new Error(`MDM skipped it: ${outcome.skipped[0].why}`);
}

function accessories(d: Download): List.Item.Accessory[] {
  const { label, color } = look(d);
  if (d.status === "Downloading") {
    const done = percent(d);
    return [
      ...(d.left ? [{ text: `${duration(d.left)} left` }] : []),
      { text: speed(d.speed) },
      { text: { value: done === undefined ? bytes(d.downloaded) : `${done}%`, color } },
    ];
  }
  const done = percent(d);
  return [
    { tag: { value: sourceOf(d), color: sourceOf(d) === "Web" ? "#2e9d52" : "#7e4fd0" } },
    ...(d.size ? [{ text: bytes(d.size) }] : []),
    { text: { value: d.status === "Stopped" && done !== undefined ? `${label} ${done}%` : label, color } },
  ];
}

export default function Downloads() {
  const { data, error, reload } = useListing();
  const [filter, setFilter] = useState("all");
  const [showDetail, setShowDetail] = useState(true);
  const [selected, setSelected] = useState<string>();
  const [segments, setSegments] = useState<{ id: number; list: Segment[] }>();
  const current = data?.downloads.find((d) => String(d.id) === selected);

  useEffect(() => {
    if (!current || !showDetail) return;
    let open = true;
    segmentsOf(current).then((list) => open && setSegments({ id: current.id, list }));
    return () => {
      open = false;
    };
  }, [data, selected, showDetail]);

  const detail = (d: Download) => {
    const category = data?.categories.find((c) => c.key === d.category)?.name ?? d.category;
    const queue = data?.queues.find((q) => q.ids.includes(d.id))?.name;
    const parts = segments?.id === d.id ? segments.list : [];
    const { label, color } = look(d);
    const running = d.status === "Downloading";
    const done = percent(d);
    const busy = parts.filter((p) => p.cursor < p.end).length;
    const bars = d.downloaded > 0 ? drawBars(d, parts) : "";
    const row = (title: string, text?: string | null) => (text ? <List.Item.Detail.Metadata.Label key={title} title={title} text={text} /> : null);
    const about = [
      row("From", host(d.url)),
      row("Saved in", dirname(d.path)),
      row("Category", category),
      row("Queue", queue),
      row("Added", d.added),
      row("Finished", d.finished ? new Date(d.finished * 1000).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : undefined),
    ];
    // Vicinae keeps the rows in the lower part of the panel when there is Markdown, so without bars it is rows only.
    if (!bars)
      return (
        <List.Item.Detail
          metadata={
            <List.Item.Detail.Metadata>
              {row("Name", d.file || d.url)}
              <List.Item.Detail.Metadata.Label title="Status" text={{ value: label, color }} />
              {row("Reason", d.error)}
              {row("Transfer rate", running ? speed(d.speed) : undefined)}
              {row("Downloaded", d.status === "Complete" || !d.downloaded ? undefined : bytes(d.downloaded))}
              {row("Size", d.size ? bytes(d.size) : "Unknown")}
              <List.Item.Detail.Metadata.Separator />
              {about}
            </List.Item.Detail.Metadata>
          }
        />
      );
    const now = running ? [speed(d.speed), d.left ? `${longDuration(d.left)} left` : ""] : [d.error ? plain(d.error) : label];
    const lines = [
      [`**${done}%**`, ...now].filter(Boolean).join(" · "),
      [`${bytes(d.downloaded)} of ${bytes(d.size ?? 0)}`, running && busy ? count(busy, "connection") : ""].filter(Boolean).join(" · "),
    ];
    return (
      <List.Item.Detail
        markdown={`### ${plain(d.file || d.url)}\n\n${bars}\n\n${lines.join("\n\n")}`}
        metadata={<List.Item.Detail.Metadata>{about}</List.Item.Detail.Metadata>}
      />
    );
  };

  // Also when MDM goes away while the list is open, instead of leaving old numbers up.
  if (error) return <List><ProblemView error={error} reload={reload} /></List>;

  const all = data?.downloads ?? [];
  const shown = all.filter((d) => {
    if (filter === "all") return true;
    const [kind, value] = [filter.slice(0, 1), filter.slice(2)];
    return kind === "s" ? sections.find((s) => s.title === value)?.has(d) : d.category === value;
  });
  const running = all.filter((d) => d.status === "Downloading");
  const paused = all.filter((d) => d.status === "Stopped");

  const doAct = (title: string, done: string, action: "pause" | "start", ids: number[]) =>
    attempt(title, async () => (check(await act(action, ids)), done)).then(reload);

  const remove = async (d: Download, withFile: boolean) => {
    if (withFile) {
      const agreed = await confirmAlert({
        title: `Delete ${d.file}?`,
        message: "The file is deleted from the disk as well as from the list.",
        primaryAction: { title: "Delete File", style: Alert.ActionStyle.Destructive },
      });
      if (!agreed) return;
    }
    await attempt(withFile ? "Deleting" : "Removing", async () => (check(await drop(d, withFile)), withFile ? "File deleted" : "Removed from the list, file kept"));
    reload();
  };

  const general = (
    <ActionPanel.Section>
      <Action.Push title="Add Download" icon="icons/add.svg" shortcut={Keyboard.Shortcut.Common.New} target={<AddForm onAdded={reload} />} />
      {running.length > 0 && (
        <Action title="Pause All" icon="icons/pause-all.svg" onAction={() => doAct("Pausing", `Paused ${count(running.length, "download")}`, "pause", running.map((d) => d.id))} />
      )}
      {paused.length > 0 && (
        <Action title="Resume All" icon="icons/start.svg" onAction={() => doAct("Resuming", `Resumed ${count(paused.length, "download")}`, "start", paused.map((d) => d.id))} />
      )}
      <Action title="Open Mister Download Manager" icon="logo.png" onAction={() => attempt("Opening", async () => (await openMdm(), "Opened"))} />
    </ActionPanel.Section>
  );

  const actions = (d: Download) => {
    const there = d.status === "Complete" && d.exists !== false;
    return (
      <ActionPanel>
        <ActionPanel.Section>
          {there && <Action.Open title="Open" target={d.path} icon="icons/file.svg" />}
          {d.status === "Downloading" && <Action title="Pause" icon="icons/pause.svg" onAction={() => doAct("Pausing", "Paused", "pause", [d.id])} />}
          {["Stopped", "Queued"].includes(d.status) && (
            <Action title={d.status === "Queued" ? "Start Now" : "Resume"} icon="icons/start.svg" onAction={() => doAct("Starting", "Started", "start", [d.id])} />
          )}
          {d.status === "Error" && <Action title="Try Again" icon="icons/start.svg" onAction={() => doAct("Trying again", "Started again", "start", [d.id])} />}
          {d.status === "Complete" && !there && (
            <Action
              title="Download Again"
              icon="icons/start.svg"
              onAction={() => attempt("Adding", async () => (await add({ url: d.url, dir: dirname(d.path) }), "Download added")).then(reload)}
            />
          )}
          {there && <Action.ShowInFinder title="Show in Folder" icon="icons/folder.svg" path={d.path} />}
          <Action title={showDetail ? "Hide Details" : "Show Details"} icon={Icon.Info01} shortcut={{ modifiers: ["cmd"], key: "d" }} onAction={() => setShowDetail(!showDetail)} />
          <Action.CopyToClipboard title="Copy Link" icon="icons/link.svg" content={d.url} shortcut={Keyboard.Shortcut.Common.Copy} />
        </ActionPanel.Section>
        {general}
        <ActionPanel.Section>
          <Action title="Remove from List" icon="icons/remove.svg" shortcut={Keyboard.Shortcut.Common.Remove} onAction={() => remove(d, false)} />
          <Action title="Delete File" icon="icons/delete.svg" style="destructive" onAction={() => remove(d, true)} />
        </ActionPanel.Section>
      </ActionPanel>
    );
  };

  return (
    <List
      isLoading={!data}
      isShowingDetail={showDetail && shown.length > 0}
      onSelectionChange={(id) => setSelected(id ?? undefined)}
      searchBarPlaceholder="Search downloads"
      searchBarAccessory={
        <List.Dropdown tooltip="Filter" value={filter} onChange={setFilter}>
          <List.Dropdown.Item title="All Downloads" value="all" icon="files/folder.png" />
          <List.Dropdown.Section title="Status">
            {sections.map((s) => (
              <List.Dropdown.Item key={s.title} title={s.title} value={`s:${s.title}`} />
            ))}
          </List.Dropdown.Section>
          <List.Dropdown.Section title="Category">
            {(data?.categories ?? []).map((c) => (
              <List.Dropdown.Item key={c.key} title={c.name} value={`c:${c.key}`} />
            ))}
          </List.Dropdown.Section>
        </List.Dropdown>
      }
    >
      {data &&
        sections.map((section) => {
          const items = shown.filter(section.has).sort((a, b) => (b.finished ?? 0) - (a.finished ?? 0) || b.id - a.id);
          if (items.length === 0) return null;
          const title = section.title === "Downloading" ? `Downloading, ${speed(data.speed)}` : section.title;
          return (
            <List.Section key={section.title} title={title}>
              {items.map((d) => {
                return (
                  <List.Item
                    key={d.id}
                    id={String(d.id)}
                    icon={`files/${kindOf(d)}.png`}
                    title={d.file || d.url}
                    subtitle={showDetail ? undefined : d.status === "Error" && d.error ? d.error : host(d.url)}
                    keywords={[host(d.url), d.category ?? ""]}
                    accessories={showDetail ? accessories(d).slice(-1) : accessories(d)}
                    detail={showDetail && String(d.id) === selected ? detail(d) : undefined}
                    actions={actions(d)}
                  />
                );
              })}
            </List.Section>
          );
        })}
      <List.EmptyView icon="logo.png" title={data ? "No downloads here" : "Reading downloads"} actions={<ActionPanel>{general}</ActionPanel>} />
    </List>
  );
}
