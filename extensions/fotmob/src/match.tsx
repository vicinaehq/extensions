import { Action, ActionPanel, Color, Detail, Icon, List, useNavigation } from "@vicinae/api";
import { useEffect, useState } from "react";
import { Bar, colours, drawBars, drawLineup, drawMomentum, drawShots, drawZones } from "./draw";
import { drawEvents, drawMatch, drawMeetings, drawRated, drawSides, drawTitle } from "./draw-team";
import { crest, Images, photo, smallCrest, useImages } from "./images";
import { liveStatus, useLive, type LiveScore } from "./live";
import { ShowPlayer } from "./player";
import {
  clock,
  Fixture,
  LineupTeam,
  loadMatch,
  Match,
  matchPath,
  matchUrl,
  message,
  playerImage,
  PlayerStats,
  PlayerValue,
  Saved,
  saved,
  Shot,
  Stat,
} from "./fotmob";

const minute = (e: { time: number; overloadTime?: number | null }) =>
  `${e.time}${e.overloadTime ? `+${e.overloadTime}` : ""}'`;

export function useMatch(id: string) {
  const [match, setMatch] = useState<Saved<Match> | undefined>(() => saved<Match>(matchPath(id)));
  const [error, setError] = useState<string>();
  const [isLoading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);
  const finished = match?.data.header.status.finished;
  useEffect(() => {
    let current = true;
    const refresh = () => {
      setLoading(true);
      loadMatch(id)
        .then((next) => {
          if (!current) return;
          setMatch(next);
          setError(undefined);
        })
        .catch((problem) => current && setError(message(problem)))
        .finally(() => current && setLoading(false));
    };
    refresh();
    const timer = finished ? undefined : setInterval(refresh, 60_000);
    return () => {
      current = false;
      if (timer) clearInterval(timer);
    };
  }, [id, version, finished]);
  return { match, error, isLoading, reload: () => setVersion((v) => v + 1) };
}

function distance(value: number) {
  return `${(value / 1000).toFixed(1)} km`;
}

function show(value: Stat["stats"][number], format?: string) {
  if (value === null || value === undefined) return "0";
  return format === "distance" ? distance(Number(value)) : String(value);
}

function toBar(stat: Stat): Bar {
  const number = (i: 0 | 1) => stat.rawStats?.[i]?.value ?? (parseFloat(String(stat.stats[i])) || 0);
  return {
    title: stat.title,
    labels: [show(stat.stats[0], stat.format), show(stat.stats[1], stat.format)],
    values: [number(0), number(1)],
  };
}

function bars(match: Match, group: string): Bar[] {
  const stats = match.groups.find((g) => g.key === group)?.stats ?? [];
  return stats.filter((s) => s.type !== "title" && s.stats[0] !== null).map(toBar);
}

const join = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join("\n\n");

function ago(at: number) {
  const minutes = Math.round((Date.now() - at) / 60_000);
  return minutes < 1 ? "just now" : minutes < 60 ? `${minutes} min ago` : `at ${clock(at)}`;
}

const shortDate = (value: string) => new Date(value).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" });

export function matchPictures(fixture: Fixture, match?: Match): string[] {
  const sides = [fixture.home.id, fixture.away.id];
  const earlier = [...(match?.form.flat() ?? []), ...(match?.h2h?.matches ?? [])].flatMap((m) => [m.home.id, m.away.id]);
  return [...sides.map(crest), ...[...sides, ...earlier].map(smallCrest), ...(match ? bestRated(match).map((p) => photo(p.id)) : [])];
}

export function overview({ data: match, at, problem }: Saved<Match>, source: string, fixture: Fixture, images: Images): string {
  const { status } = match.header;
  const facts = [
    match.general.leagueName,
    match.general.leagueRoundName && `round ${match.general.leagueRoundName}`,
    match.venue,
    match.referee && `referee ${match.referee.split(",")[0]}`,
  ];
  return join(
    drawMatch({ ...fixture, status }, images),
    status.ongoing && `*${source || `FotMob's score from ${ago(at)}`}*`,
    problem && `*${problem}. Showing the saved copy.*`,
    drawMomentum(match),
    match.events.length > 0 && drawEvents(match, images),
    match.groups.length > 0 && `### Top stats\n\n${drawSides(match, images)}\n\n${drawBars(match, bars(match, "top_stats"), "Top stats")}`,
    match.insights.length > 0 && `### Worth knowing\n${match.insights.map((i) => `- ${i}`).join("\n")}`,
    facts.filter(Boolean).join(" · "),
  );
}

function teamSheet(team: LineupTeam, colour: string, images: Images): string {
  const bench = (team.subs ?? []).map((p) => {
    const on = p.performance?.substitutionEvents?.find((e) => e.type === "subIn");
    const rating = p.performance?.rating;
    return `${p.shirtNumber ?? ""} ${p.name}${on ? ` (on ${on.time}'${rating ? `, ${rating.toFixed(1)}` : ""})` : ""}`.trim();
  });
  const out = (team.unavailable ?? []).map(
    (p) => `${p.name} (${p.unavailability?.type ?? "out"}${p.unavailability?.expectedReturn ? `, back ${p.unavailability.expectedReturn}` : ""})`,
  );
  return join(
    drawTitle(team.id, team.name, [team.formation, team.rating && `rated ${team.rating.toFixed(1)}`].filter(Boolean).join(" · "), colour, images),
    Boolean(team.starters?.length) && drawLineup(team, colour),
    bench.length > 0 && `**Bench:** ${bench.join(", ")}`,
    out.length > 0 && `**Out:** ${out.join(", ")}`,
    team.coach && `**Manager:** ${team.coach.name}`,
  );
}

function lineups(match: Match, images: Images): string {
  if (!match.lineup) return "Line-ups are not out yet.";
  const [home, away] = colours(match);
  return join(
    match.lineup.lineupType === "predicted" && "*Predicted line-ups*",
    teamSheet(match.lineup.homeTeam, home, images),
    teamSheet(match.lineup.awayTeam, away, images),
  );
}

function shots(match: Match, images: Images): string {
  if (!match.shots.length) return "No shots recorded for this match.";
  return join(
    drawShots(match),
    "Bigger circles are better chances. Goals have a white ring.",
    drawSides(match, images),
    drawBars(match, [...bars(match, "expected_goals"), ...bars(match, "shots")], "Shots and xG"),
  );
}

function passing(match: Match, images: Images): string {
  const stats = bars(match, "passes");
  return stats.length ? join(drawSides(match, images), drawBars(match, stats, "Passing")) : "No passing numbers for this match.";
}

function movement(match: Match, images: Images): string {
  const physical = bars(match, "physical_metrics");
  const runners = match.players
    .map((p) => ({ p, speed: find(p, "physical_metrics_topspeed")?.value, far: find(p, "physical_metrics_distance_covered")?.value }))
    .filter((r) => r.speed || r.far);
  const top = (key: "speed" | "far") =>
    [...runners]
      .sort((a, b) => (b[key] ?? 0) - (a[key] ?? 0))
      .slice(0, 5)
      .map((r, i) => `${i + 1}. ${r.p.name} (${r.p.teamName}): ${key === "speed" ? `${r.speed?.toFixed(1)} km/h` : distance(r.far ?? 0)}`)
      .join("\n");
  if (!physical.length && !match.zones && !runners.length) return "FotMob has no movement data for this match.";
  return join(
    drawSides(match, images),
    match.zones && `### Where the attacks came from\n\n${drawZones(match)}`,
    physical.length > 0 && drawBars(match, physical, "Movement"),
    runners.length > 0 && `### Fastest\n${top("speed")}`,
    runners.length > 0 && `### Most ground covered\n${top("far")}`,
  );
}

function headToHead(match: Match, images: Images): string {
  const [home, away] = match.header.teams;
  const form = match.form.map((games, i) => {
    const team = match.header.teams[i];
    return join(
      drawTitle(team.id, team.name, `last ${games.length}`, colours(match)[i], images),
      drawMeetings(
        games.map((g) => {
          const when = g.date?.utcTime ?? g.tooltipText?.utcTime;
          return { ...g, result: g.resultString, note: [when && shortDate(when), g.tournamentName].filter(Boolean).join(", ") };
        }),
        images,
      ),
    );
  });
  const played = (match.h2h?.matches ?? []).filter((m) => m.status.finished).slice(0, 10);
  const [won, drawn, lost] = match.h2h?.summary ?? [];
  if (!form.length && !played.length) return "No earlier meetings found.";
  return join(
    won !== undefined &&
      join(
        drawSides(match, images),
        drawBars(match, [{ title: `${drawn} drawn`, labels: [`${won} won`, `${lost} won`], values: [won, lost] }], `${home.name} and ${away.name}`),
      ),
    played.length > 0 && "### Earlier meetings",
    drawMeetings(
      played.map((m) => ({ home: m.home, away: m.away, score: m.status.scoreStr ?? "", note: `${shortDate(m.time.utcTime)}, ${m.league.name}` })),
      images,
    ),
    form.length > 0 && "### Form",
    ...form,
  );
}

const find = (player: PlayerStats, key: string): PlayerValue | undefined =>
  player.stats.flatMap((g) => Object.values(g.stats)).find((s) => s.key === key)?.stat;

function showPlayerValue({ value, total, type }: PlayerValue): string {
  if (value === undefined) return "0";
  if (type === "distance") return distance(value);
  if (type === "speed") return `${value.toFixed(1)} km/h`;
  if (type === "double") return value.toFixed(2);
  if (total !== undefined) return `${value}/${total}${total ? ` (${Math.round((value / total) * 100)}%)` : ""}`;
  return String(value);
}

const bestRated = (match: Match) => ranked(match).filter((p) => find(p, "rating_title")?.value).slice(0, 12);

function playersSummary(match: Match, images: Images): string {
  const best = bestRated(match).map((p) => {
    const count = (key: string, one: string, many: string) => {
      const value = find(p, key)?.value;
      return value ? `${value} ${value === 1 ? one : many}` : "";
    };
    return {
      id: p.id,
      name: p.name,
      teamId: p.teamId,
      rating: find(p, "rating_title")?.value ?? 0,
      note: [count("goals", "goal", "goals"), count("assists", "assist", "assists")].filter(Boolean).join(", "),
    };
  });
  if (!best.length) return "Player stats appear once the match is under way.";
  return join("### Best rated", drawRated(best, images), "Press Enter for every player's full stats.");
}

const ranked = (match: Match) =>
  [...match.players].sort((a, b) => (find(b, "rating_title")?.value ?? 0) - (find(a, "rating_title")?.value ?? 0));

function Common({ match, reload }: { match: Match; reload?: () => void }) {
  const [home, away] = match.header.teams;
  return (
    <>
      <Action.OpenInBrowser title="Open in FotMob" icon={Icon.Globe} url={matchUrl(match.general.matchId)} />
      <Action.CopyToClipboard title="Copy Score" content={`${home.name} ${home.score ?? 0}-${away.score ?? 0} ${away.name}`} />
      {reload && (
        <Action title="Refresh" icon={Icon.ArrowClockwise} shortcut={{ modifiers: ["ctrl"], key: "r" }} onAction={reload} />
      )}
    </>
  );
}

function Players({ match }: { match: Match }) {
  return (
    <List isShowingDetail navigationTitle="Players" searchBarPlaceholder="Search players">
      {match.header.teams.map((team) => (
        <List.Section key={team.id} title={team.name}>
          {ranked(match)
            .filter((p) => p.teamId === team.id)
            .map((p) => (
              <List.Item
                key={p.id}
                title={p.name}
                keywords={[p.teamName]}
                icon={playerImage(p.id)}
                accessories={[{ text: find(p, "rating_title")?.value?.toFixed(1) ?? "" }]}
                detail={
                  <List.Item.Detail
                    metadata={
                      <List.Item.Detail.Metadata>
                        {p.stats.flatMap((group) => [
                          <List.Item.Detail.Metadata.Label key={group.title} title={group.title} text=" " />,
                          ...Object.entries(group.stats)
                            .filter(([, s]) => s.key && s.stat.type !== "boolean")
                            .map(([title, s]) => (
                              <List.Item.Detail.Metadata.Label key={group.title + title} title={title} text={showPlayerValue(s.stat)} />
                            )),
                          <List.Item.Detail.Metadata.Separator key={`${group.title}-end`} />,
                        ])}
                      </List.Item.Detail.Metadata>
                    }
                  />
                }
                actions={
                  <ActionPanel>
                    <ShowPlayer id={p.id} name={p.name} />
                    <Action.OpenInBrowser title="Open Player in FotMob" icon={Icon.Globe} url={`https://www.fotmob.com/players/${p.id}`} />
                    <Common match={match} />
                  </ActionPanel>
                }
              />
            ))}
        </List.Section>
      ))}
    </List>
  );
}

const words = (value: string) => value.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
const outcome = (s: Shot) =>
  s.eventType === "Goal" ? "Goal" : s.isBlocked ? "Blocked" : s.eventType === "AttemptSaved" ? "Saved" : s.eventType === "Post" ? "Hit the post" : "Missed";

function Shots({ match }: { match: Match }) {
  return (
    <List isShowingDetail navigationTitle="Shots" searchBarPlaceholder="Search shots">
      {match.shots
        .filter((s) => !s.isOwnGoal)
        .map((s) => (
          <List.Item
            key={s.id}
            title={`${minute({ time: s.min, overloadTime: s.minAdded })} ${s.playerName}`}
            keywords={[outcome(s), match.header.teams.find((t) => t.id === s.teamId)?.name ?? ""]}
            icon={{ source: Icon.CircleFilled, tintColor: s.eventType === "Goal" ? Color.Green : s.isOnTarget ? Color.Orange : Color.SecondaryText }}
            accessories={[{ text: (s.expectedGoals ?? 0).toFixed(2) }]}
            detail={
              <List.Item.Detail
                markdown={join(
                  drawShots(match, s),
                  `### ${outcome(s)}, ${(s.expectedGoals ?? 0).toFixed(2)} xG`,
                  `${s.playerName}, ${words(s.shotType)}, ${words(s.situation)}`,
                )}
              />
            }
            actions={
              <ActionPanel>
                <Common match={match} />
              </ActionPanel>
            }
          />
        ))}
    </List>
  );
}

export function withLive(match: Match, live?: LiveScore): Match {
  if (!live || match.header.status.finished) return match;
  const [home, away] = match.header.teams;
  return {
    ...match,
    header: {
      status: liveStatus(match.header.status, live),
      teams: [
        { ...home, score: live.home },
        { ...away, score: live.away },
      ],
    },
  };
}

export function scoreSource(score?: LiveScore): string {
  if (!score) return "";
  const from = Date.now() - score.at < 3 * 60_000 ? "" : ` from ${ago(score.at)}`;
  return `Live score${from}. The rest of the page can be 10 minutes behind`;
}

export function MatchPage({ fixture }: { fixture: Fixture }) {
  const { id } = fixture;
  const title = `${fixture.home.name} v ${fixture.away.name}`;
  const { push } = useNavigation();
  const { match: page, error, isLoading, reload } = useMatch(id);
  const live = useLive([{ ...fixture, status: page?.data.header.status ?? fixture.status }]);
  const score = live.scores[id];
  const images = useImages(matchPictures(fixture, page?.data));
  const copy = page && { ...page, data: withLive(page.data, score) };
  if (!copy) {
    return (
      <List isLoading={isLoading} navigationTitle={title}>
        {error && (
          <List.EmptyView
            title="Could not load this match"
            description={error}
            icon={Icon.Exclamationmark}
            actions={
              <ActionPanel>
                <Action title="Try Again" icon={Icon.ArrowClockwise} onAction={reload} />
                <Action.OpenInBrowser title="Open in FotMob" icon={Icon.Globe} url={matchUrl(id)} />
              </ActionPanel>
            }
          />
        )}
      </List>
    );
  }
  const match = copy.data;
  const tabs = [
    { name: "Overview", icon: Icon.SoccerBall, page: overview(copy, scoreSource(score), fixture, images) },
    { name: "Line-ups", icon: Icon.TwoPeople, page: lineups(match, images) },
    { name: "Shots", icon: Icon.BullsEye, page: shots(match, images), more: match.shots.length > 0 && <Shots match={match} />, moreTitle: "Go Through Each Shot" },
    { name: "Passing", icon: Icon.Switch, page: passing(match, images) },
    { name: "Movement", icon: Icon.Gauge, page: movement(match, images) },
    { name: "Players", icon: Icon.Person, page: playersSummary(match, images), more: match.players.length > 0 && <Players match={match} />, moreTitle: "Show All Players" },
    { name: "Head to Head", icon: Icon.Clock, page: headToHead(match, images) },
  ];
  return (
    <List isShowingDetail isLoading={isLoading} navigationTitle={title} searchBarPlaceholder={title}>
      {tabs.map((tab) => (
        <List.Item
          key={tab.name}
          id={tab.name}
          title={tab.name}
          icon={tab.icon}
          detail={<List.Item.Detail markdown={tab.page} />}
          actions={
            <ActionPanel>
              {tab.more && <Action title={tab.moreTitle} icon={Icon.AppWindowList} onAction={() => push(tab.more)} />}
              <Action
                title="Open Full Width"
                icon={Icon.Maximize}
                onAction={() =>
                  push(
                    <Detail
                      markdown={tab.page}
                      navigationTitle={`${title}: ${tab.name}`}
                      actions={
                        <ActionPanel>
                          <Common match={match} />
                        </ActionPanel>
                      }
                    />,
                  )
                }
              />
              <Common match={match} reload={reload} />
            </ActionPanel>
          }
        />
      ))}
    </List>
  );
}
