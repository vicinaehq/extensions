import { Action, ActionPanel, Clipboard, List } from "@vicinae/api";
import { useState } from "react";
import { Client, deviceZone, EventType, https, link, segment, time } from "./api";
import { Active, ask, attempt, Common, Info, Load, toast } from "./ui";

type Slot = { start: string; end?: string };
export function Slots({ c, e, url }: { c: Client; e: EventType; url: string }) {
  const [week, set] = useState(0);
  const load = async () => {
    const start = Date.now() + week * 604800000;
    const map = await c.get<Record<string, (Slot | string)[]>>("slots", {
      eventTypeId: e.id,
      start: new Date(start).toISOString(),
      end: new Date(start + 604800000).toISOString(),
      timeZone: deviceZone(),
      format: "range",
    });
    return Object.values(map)
      .flat()
      .map((x) => (typeof x === "string" ? { start: x } : x))
      .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  };
  return (
    <Load key={week} load={load}>
      {(slots, reload) => {
        const more = <Action title="Next Seven Days" onAction={() => set(week + 1)} />;
        const prev = week > 0 ? <Action title="Previous Seven Days" onAction={() => set(week - 1)} /> : null;
        return (
          <List
            navigationTitle={`${c.account.name}: ${e.title}`}
            searchBarPlaceholder="Search available times"
            isShowingDetail={!!slots.length}
          >
            <List.EmptyView
              title="No free times in these seven days"
              actions={
                <ActionPanel>
                  {more}
                  {prev}
                  <Common reload={reload} />
                </ActionPanel>
              }
            />
            {slots.map((s) => {
              const zone = c.account.second || c.account.zone;
              const end = s.end ?? new Date(Date.parse(s.start) + e.lengthInMinutes * 60000).toISOString();
              const local = time(s.start);
              const other = zone !== deviceZone() ? time(s.start, zone) : undefined;
              const copy = [`${e.title} (${e.lengthInMinutes} min)`, local, other, url].filter(Boolean).join("\n");
              return (
                <List.Item
                  key={s.start}
                  title={local}
                  detail={
                    <Info
                      rows={[
                        [e.title, `${e.lengthInMinutes} min`],
                        ["Starts", local],
                        ["Ends", time(end)],
                        [zone, other],
                      ]}
                    />
                  }
                  actions={
                    <ActionPanel>
                      <Action.CopyToClipboard title="Copy Time and Link" content={copy} />
                      {more}
                      {prev}
                      <Common reload={reload} />
                    </ActionPanel>
                  }
                />
              );
            })}
          </List>
        );
      }}
    </Load>
  );
}
export function Events({ quick = false }: { quick?: boolean }) {
  return (
    <Active>
      {(c) => (
        <Load load={() => c.get<EventType[]>("event-types")}>
          {(events, reload) => (
            <List
              navigationTitle={c.account.name}
              searchBarPlaceholder="Search event types"
              isShowingDetail={!!events.length}
            >
              <List.EmptyView
                title="No event types yet"
                description="Create an event type in Cal.com first."
                actions={
                  <ActionPanel>
                    <Common reload={reload} />
                  </ActionPanel>
                }
              />
              {events.map((e) => {
                let url: string;
                try {
                  url = link(c.account, e);
                } catch {
                  return <List.Item key={e.id} title={e.title} subtitle="Booking address unavailable" />;
                }
                const slots = <Action.Push title="Show Free Slots" target={<Slots c={c} e={e} url={url} />} />;
                return (
                  <List.Item
                    key={e.id}
                    icon="extension_icon.png"
                    title={e.title}
                    subtitle={`${e.lengthInMinutes} min`}
                    keywords={[e.slug]}
                    detail={
                      <Info
                        rows={[
                          [c.account.name, url],
                          ["Duration", `${e.lengthInMinutes} min`],
                          ["Location", e.locations?.map((l) => l.type).join(", ")],
                          ["Visibility", e.hidden ? "Hidden" : "Listed"],
                        ]}
                      />
                    }
                    actions={
                      <ActionPanel>
                        {quick && slots}
                        <Action.CopyToClipboard title="Copy Link" content={url} />
                        <Action.Paste title="Paste Link" content={url} />
                        <Action.OpenInBrowser title="Open Booking Page" url={url} />
                        {!quick && slots}
                        <Action
                          title="Create and Copy One-Time Link"
                          onAction={() =>
                            attempt(async () => {
                              if (!(await ask(c, "Create one-time link", e.title))) return;
                              const r = await c.change<{ bookingUrl: string }>(
                                `event-types/${segment(e.id)}/private-links`,
                                "POST",
                                { maxUsageCount: 1 },
                              );
                              const u = https(r.bookingUrl);
                              if (!u) throw Error("Cal.com did not return a valid link.");
                              await Clipboard.copy(u.href);
                              await toast("One-time link copied");
                            })
                          }
                        />
                        <Common reload={reload} />
                      </ActionPanel>
                    }
                  />
                );
              })}
            </List>
          )}
        </Load>
      )}
    </Active>
  );
}
export default function Share() {
  return <Events />;
}
