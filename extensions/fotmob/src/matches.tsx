import { Action, ActionPanel, Icon, List, useNavigation } from "@vicinae/api";
import { useEffect, useState } from "react";
import { isPlaying } from "./draw-team";
import { useFollowing } from "./follow";
import Following from "./following";
import { Fixture, loadLeague, loadTeam, localDay, message, statusText, withCurrentStatus } from "./fotmob";
import { liveStatus, useLive } from "./live";
import { MatchItem, MatchPreview } from "./match-item";

const shift = (day: string, by: number) => {
  const d = new Date(`${day}T12:00:00`);
  d.setDate(d.getDate() + by);
  return localDay(d);
};

const dayName = (day: string) => {
  const today = localDay(new Date());
  const names: Record<string, string> = { [today]: "Today", [shift(today, 1)]: "Tomorrow", [shift(today, -1)]: "Yesterday" };
  const date = new Date(`${day}T12:00:00`).toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" });
  return names[day] ? `${names[day]}, ${date}` : date;
};

const order = (f: Fixture) => (isPlaying(f) ? 0 : f.status.finished || f.status.cancelled ? 2 : 1);

export default function Matches() {
  const { push } = useNavigation();
  const following = useFollowing();
  const [day, setDay] = useState(() => localDay(new Date()));
  const [fixtures, setFixtures] = useState<Fixture[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [isLoading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);

  const followed = following && [...following.teams, ...following.leagues].map((f) => `${f.type}${f.id}`).join();
  useEffect(() => {
    if (!following) return;
    let current = true;
    const refresh = async () => {
      setLoading(true);
      const results = await Promise.allSettled([
        ...following.teams.map(async ({ id }) => {
          const { data, problem } = await loadTeam(id);
          return { data: data.fixtures, problem };
        }),
        ...following.leagues.map(async ({ id }) => {
          const { data, problem } = await loadLeague(id);
          return { data: data.fixtures, problem };
        }),
      ]);
      const found = new Map<string, Fixture>();
      const problems = new Set<string>();
      // leagues come last so their fresher names and scores win
      for (const r of results) {
        if (r.status === "rejected") problems.add(message(r.reason));
        else {
          if (r.value.problem) problems.add(r.value.problem);
          r.value.data.forEach((f) => found.set(f.id, f));
        }
      }
      const all = await withCurrentStatus([...found.values()]);
      if (!current) return;
      setFixtures(all);
      setErrors([...problems]);
      setLoading(false);
    };
    refresh();
    const timer = setInterval(refresh, 60_000);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [version, followed]);

  const today = fixtures.filter((f) => localDay(f.status.utcTime) === day);
  const live = useLive(today);
  const shown = today
    .map((f) => ({ ...f, status: liveStatus(f.status, live.scores[f.id]) }))
    // finished games go last, so the list opens on a live game or the next one
    .sort((a, b) => order(a) - order(b) || a.status.utcTime.localeCompare(b.status.utcTime));
  const heading = (f: Fixture) => `${f.league} · ${isPlaying(f) ? "Live" : statusText(f.status)}`;
  const sections = [...new Set(shown.map(heading))];
  const upcoming = fixtures.map((f) => localDay(f.status.utcTime)).filter((d) => d > day).sort()[0];

  const days = (
    <ActionPanel.Section title="Day">
      <Action title="Next Day" icon={Icon.ChevronRight} shortcut={{ modifiers: ["ctrl"], key: "l" }} onAction={() => setDay(shift(day, 1))} />
      <Action title="Previous Day" icon={Icon.ChevronLeft} shortcut={{ modifiers: ["ctrl"], key: "h" }} onAction={() => setDay(shift(day, -1))} />
      <Action title="Today" icon={Icon.Calendar} shortcut={{ modifiers: ["ctrl"], key: "t" }} onAction={() => setDay(localDay(new Date()))} />
      {upcoming && <Action title={`Next Matches (${dayName(upcoming)})`} icon={Icon.Forward} onAction={() => setDay(upcoming)} />}
      <Action title="Refresh" icon={Icon.ArrowClockwise} shortcut={{ modifiers: ["ctrl"], key: "r" }} onAction={() => setVersion((v) => v + 1)} />
      <Action title="Choose Teams and Leagues" icon={Icon.Pencil} onAction={() => push(<Following />)} />
    </ActionPanel.Section>
  );

  return (
    <List isShowingDetail={shown.length > 0} onSelectionChange={setSelected} isLoading={isLoading} navigationTitle={[dayName(day), live.problem].filter(Boolean).join(" · ")} searchBarPlaceholder={`Search matches: ${dayName(day)}`}>
      {sections.map((section) => (
        <List.Section key={section} title={section}>
          {shown
            .filter((f) => heading(f) === section)
            .map((f) => (
              <MatchItem
                key={f.id}
                fixture={f}
                detail={f.id === (selected ?? shown[0].id) ? <MatchPreview key={f.id} fixture={f} live={live} /> : <List.Item.Detail markdown="" />}
              >
                {days}
              </MatchItem>
            ))}
        </List.Section>
      ))}
      <List.EmptyView
        title={errors[0] ?? (isLoading ? "Loading matches" : `No matches on ${dayName(day)}`)}
        icon={Icon.SoccerBall}
        actions={<ActionPanel>{days}</ActionPanel>}
      />
    </List>
  );
}
