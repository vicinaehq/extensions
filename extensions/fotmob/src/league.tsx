import { Action, Icon, List } from "@vicinae/api";
import { drawLeague, drawMoves, drawWinners, fixtureRow, tieRow } from "./draw-league";
import { drawMeetings, drawTable, drawTopPlayers, isAhead, isPlaying } from "./draw-team";
import { follow, isFollowed, unfollow, useFollowing } from "./follow";
import { League, leagueLogo, leagueUrl, loadLeague, playerImage, withCurrentStatus } from "./fotmob";
import { photo, smallCrest, useImages } from "./images";
import { liveStatus, useLive } from "./live";
import { PlayerActions } from "./player";
import { NotLoaded, Tab, Tabs } from "./tabs";
import { Fixtures, Tables } from "./team";
import { useLoad } from "./use-load";

const join = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join("\n\n");

const shownStats = [
  "Top scorer",
  "Assists",
  "FotMob rating",
  "Goals + Assists",
  "Expected goals (xG)",
  "Expected assist (xA)",
  "Chances created",
  "Clean sheets",
  "Top speed",
];

function headline(league: League) {
  const found = shownStats.flatMap((title) => league.leaders.filter((l) => l.title === title));
  return found.length >= 3 ? found : league.leaders.slice(0, 6);
}

function near(league: League) {
  const { fixtures } = league;
  return {
    playing: fixtures.filter(isPlaying),
    ahead: fixtures.filter(isAhead).slice(0, 10),
    results: fixtures.filter((f) => f.status.finished).slice(-10).reverse(),
  };
}

function pictures(league: League): string[] {
  const { playing, ahead, results } = near(league);
  const teams = [
    ...league.tables.flatMap((t) => t.rows.map((r) => r.id)),
    ...[...playing, ...ahead, ...results].flatMap((f) => [f.home.id, f.away.id]),
    ...league.rounds.flatMap((r) => r.ties.flatMap((t) => [t.home?.id, t.away?.id])),
    ...league.winners.slice(0, 16).map((w) => w.winner.id),
    ...league.moves.slice(0, 12).flatMap((m) => [m.from.id, m.to.id]),
    ...headline(league).map((l) => l.players[0].teamId),
  ];
  return [leagueLogo(league.id, "light"), ...teams.flatMap((id) => (id ? [smallCrest(id)] : [])), ...headline(league).map((l) => photo(l.players[0].id))];
}

function Leaders({ league }: { league: League }) {
  return (
    <List navigationTitle={`${league.name}: Stats`} searchBarPlaceholder="Search stats and players">
      {league.leaders.map((l) => (
        <List.Section key={l.title} title={l.title}>
          {l.players.map((p) => (
            <List.Item
              key={p.id}
              title={p.name}
              subtitle={p.team}
              keywords={[l.title, p.team ?? ""]}
              icon={playerImage(p.id)}
              accessories={[{ tag: String(p.value) }]}
              actions={<PlayerActions id={p.id} name={p.name} />}
            />
          ))}
        </List.Section>
      ))}
    </List>
  );
}

async function load(id: number) {
  const page = await loadLeague(id);
  return { ...page, data: { ...page.data, fixtures: await withCurrentStatus(page.data.fixtures) } };
}

export function LeaguePage({ id, name }: { id: number; name: string }) {
  const following = useFollowing();
  const { data: page, error, isLoading, reload } = useLoad(() => load(id), String(id), 60_000);
  const live = useLive(page?.data.fixtures ?? []);
  const images = useImages(page ? pictures(page.data) : []);
  if (!page) return <NotLoaded title={name} error={error} isLoading={isLoading} reload={reload} url={leagueUrl(id)} />;

  const league = { ...page.data, fixtures: page.data.fixtures.map((f) => ({ ...f, status: liveStatus(f.status, live.scores[f.id]) })) };
  const entry = { type: "league" as const, id, name: league.name };
  const followed = following && isFollowed(following, entry);
  const { playing, ahead, results } = near(league);
  const meetings = (title: string, list: typeof ahead) => list.length > 0 && `### ${title}\n\n${drawMeetings(list.map(fixtureRow), images)}`;
  const top = headline(league);
  const tables = league.tables.map((t) => `### ${t.name}\n\n${drawTable(t, 0, images)}`);
  const allFixtures = <Fixtures name={league.name} fixtures={league.fixtures} />;

  const tabs: (Tab | false)[] = [
    {
      name: "Overview",
      icon: Icon.House,
      page: join(
        drawLeague(league, images),
        page.problem && `*${page.problem}. Showing the saved copy.*`,
        meetings("Playing now", playing),
        meetings("Next", ahead.slice(0, 5)),
        top.length > 0 && `### Leading players\n\n${drawTopPlayers(top.slice(0, 3), images)}`,
        meetings("Latest results", results.slice(0, 5)),
      ),
      more: league.fixtures.length > 0 && allFixtures,
      moreTitle: "Show All Matches",
    },
    tables.length > 0 && {
      name: tables.length > 1 ? "Tables" : "Table",
      icon: Icon.BarChart,
      page: join(...tables),
      more: <Tables name={league.name} tables={league.tables} />,
      moreTitle: "Show Full Table",
    },
    league.fixtures.length > 0 && {
      name: "Matches",
      icon: Icon.Calendar,
      page: join(meetings("Playing now", playing), meetings("Upcoming", ahead), meetings("Results", results)),
      more: allFixtures,
      moreTitle: "Show All Matches",
    },
    league.rounds.length > 0 && {
      name: "Knockouts",
      icon: Icon.Trophy,
      page: join(...league.rounds.map((r) => `### ${r.name}\n\n${drawMeetings(r.ties.map(tieRow), images)}`)),
    },
    top.length > 0 && {
      name: "Stats",
      icon: Icon.LineChart,
      page: join(...[0, 3, 6].map((i) => drawTopPlayers(top.slice(i, i + 3), images))),
      more: <Leaders league={league} />,
      moreTitle: "Show Every Stat",
    },
    league.moves.length > 0 && { name: "Transfers", icon: Icon.Switch, page: join("### Latest transfers", drawMoves(league.moves.slice(0, 12), images)) },
    league.winners.length > 0 && { name: "Past Winners", icon: Icon.Clock, page: join("### Past winners", drawWinners(league.winners.slice(0, 16), images)) },
  ];
  return (
    <Tabs title={league.name} isLoading={isLoading} tabs={tabs.filter((t): t is Tab => Boolean(t))}>
      {followed === false && <Action title="Follow" icon={Icon.Plus} onAction={() => follow(entry)} />}
      {followed && <Action title="Unfollow" icon={Icon.Minus} onAction={() => unfollow(entry)} />}
      <Action.OpenInBrowser title="Open in FotMob" icon={Icon.Globe} url={leagueUrl(id)} />
      <Action title="Refresh" icon={Icon.ArrowClockwise} shortcut={{ modifiers: ["ctrl"], key: "r" }} onAction={reload} />
    </Tabs>
  );
}
