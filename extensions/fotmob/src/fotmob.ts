import { Cache, environment } from "@vicinae/api";

export interface Status {
  utcTime: string;
  started?: boolean;
  finished?: boolean;
  cancelled?: boolean;
  ongoing?: boolean;
  scoreStr?: string;
  liveTime?: { short: string; long: string };
  reason?: { short: string; long: string };
}

export interface Fixture {
  id: string;
  league: string;
  leagueId: number;
  home: { id: string; name: string };
  away: { id: string; name: string };
  status: Status;
}

export interface Stat {
  title: string;
  key: string;
  type: string;
  format?: string;
  stats: [number | string | null, number | string | null];
  rawStats?: ({ value?: number; total?: number } | null)[];
}

export interface Shot {
  id: number;
  eventType: string;
  teamId: number;
  playerName: string;
  x: number;
  y: number;
  min: number;
  minAdded: number | null;
  expectedGoals: number | null;
  shotType: string;
  situation: string;
  isOwnGoal: boolean;
  isOnTarget: boolean;
  isBlocked: boolean;
}

export interface MatchEvent {
  type: string;
  time: number;
  overloadTime: number | null;
  isHome?: boolean;
  nameStr?: string;
  ownGoal?: boolean;
  goalDescription?: string | null;
  assistStr?: string | null;
  newScore?: [number, number];
  card?: string;
  swap?: { name: string }[];
  halfStrShort?: string;
}

export interface LineupPlayer {
  id: number;
  name: string;
  lastName?: string;
  shirtNumber?: string;
  isCaptain?: boolean;
  horizontalLayout?: { x: number; y: number };
  performance?: {
    rating?: number;
    events?: { type: string }[];
    substitutionEvents?: { time: number; type: string }[];
  };
  unavailability?: { type: string; expectedReturn?: string };
}

export interface LineupTeam {
  id: number;
  name: string;
  rating?: number;
  formation?: string;
  starters?: LineupPlayer[];
  subs?: LineupPlayer[];
  unavailable?: LineupPlayer[];
  coach?: { name: string };
}

export interface PlayerValue {
  value?: number;
  total?: number;
  type: string;
}

export interface PlayerStats {
  id: number;
  name: string;
  teamId: number;
  teamName: string;
  isGoalkeeper: boolean;
  stats: { title: string; stats: Record<string, { key: string | null; stat: PlayerValue }> }[];
}

export interface FormMatch {
  resultString: string;
  score: string;
  date?: { utcTime: string } | null;
  tooltipText?: { utcTime: string };
  tournamentName?: string;
  home: { id: string | number; name: string };
  away: { id: string | number; name: string };
}

export interface Meeting {
  time: { utcTime: string };
  league: { name: string };
  home: { id: string | number; name: string };
  away: { id: string | number; name: string };
  status: Status;
}

export interface Zones {
  left: number;
  center: number;
  right: number;
}

export interface Match {
  general: {
    matchId: string;
    leagueName: string;
    leagueId: number;
    leagueRoundName?: string;
    teamColors?: Record<"darkMode" | "lightMode", { home: string; away: string }>;
  };
  header: { teams: { id: number; name: string; score?: number }[]; status: Status };
  events: MatchEvent[];
  venue?: string;
  referee?: string;
  insights: string[];
  form: FormMatch[][];
  groups: { title: string; key: string; stats: Stat[] }[];
  players: PlayerStats[];
  shots: Shot[];
  momentum: { minute: number; value: number }[];
  zones?: { home: { total: Zones }; away: { total: Zones } };
  lineup?: { lineupType?: string; homeTeam: LineupTeam; awayTeam: LineupTeam };
  h2h?: { summary: number[]; matches: Meeting[] };
}

export interface TableRow {
  id: number;
  name: string;
  position: number;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goals: string;
  difference: number;
  points: number;
  // the league's colour for a qualifying or relegation place
  colour?: string;
  form: string[];
}

export interface Table {
  name: string;
  rows: TableRow[];
}

export interface SquadPlayer {
  id: number;
  name: string;
  position?: string;
  shirt?: number;
  country?: string;
  age?: number;
  height?: number;
  rating?: number;
  goals?: number;
  assists?: number;
  yellows?: number;
  reds?: number;
  value?: string;
  // when a player who is out should return
  back?: string;
}

export interface Transfer {
  name: string;
  club?: string;
  clubId?: number;
  fee?: string;
}

export interface TopPlayer {
  id: number;
  name: string;
  value: number | string;
  team?: string;
  teamId?: number;
}

export interface Ranking {
  title: string;
  value: string;
  rank: number;
}

export interface Season {
  name: string;
  position: number;
  teams: number;
}

export interface Trophy {
  name: string;
  won: number;
  second: number;
  seasons?: string[];
}

export interface NextOpponent {
  opponentId: number;
  short: string;
  home: boolean;
  difficulty: number;
  at: string;
}

export interface Team {
  id: number;
  name: string;
  fixtures: Fixture[];
  colour?: string;
  ground?: string;
  top: { title: string; players: TopPlayer[] }[];
  run: NextOpponent[];
  lineup?: LineupTeam;
  rankings: Ranking[];
  seasons: Season[];
  trophies: Trophy[];
  tables: Table[];
  squad: { title: string; players: SquadPlayer[] }[];
  transfers: { title: string; moves: Transfer[] }[];
}

interface Side {
  id: number;
  name: string;
}

export interface Tie {
  home?: Side;
  away?: Side;
  score?: string;
  note?: string;
}

export interface Move {
  name: string;
  from: Side;
  to: Side;
  fee?: string;
  at: string;
}

export interface Winner {
  season: string;
  winner: Side;
  second?: string;
}

export interface League {
  id: number;
  name: string;
  season: string;
  colour?: string;
  fixtures: Fixture[];
  tables: Table[];
  leaders: { title: string; players: TopPlayer[] }[];
  rounds: { name: string; ties: Tie[] }[];
  moves: Move[];
  winners: Winner[];
}

export interface Measure {
  title: string;
  value: string;
  // percent of players in the same position this one is ahead of
  better: number;
}

export interface PlayerMatch {
  fixture: Fixture;
  teamId: number;
  minutes: number;
  goals: number;
  assists: number;
  rating?: number;
}

export interface CareerSeason {
  season: string;
  teamId: number;
  team: string;
  matches: string;
  goals: string;
  assists: string;
  rating?: string;
}

export interface CoachJob {
  teamId: number;
  team: string;
  years: string;
  matches: number;
  won: number;
  drawn: number;
  lost: number;
}

export interface Worth {
  at: string;
  value: number;
}

export interface Player {
  id: number;
  name: string;
  position?: string;
  team?: Side;
  colour?: string;
  injury?: string;
  facts: [string, string][];
  seasonName?: string;
  season: { title: string; value: string }[];
  traits: Measure[];
  groups: { title: string; items: Measure[] }[];
  shots: Shot[];
  matches: PlayerMatch[];
  next?: Fixture;
  career: CareerSeason[];
  national: CareerSeason[];
  jobs: CoachJob[];
  worth: Worth[];
  trophies: Trophy[];
}

export interface NewsItem {
  id: string;
  title: string;
  url: string;
  source: string;
  picture?: string;
  icon?: string;
  lead?: string;
  at: string;
}

export interface SearchResult {
  type: "team" | "league";
  id: number;
  name: string;
  note?: string;
}

export interface SearchAll {
  teams: SearchResult[];
  leagues: SearchResult[];
  players: { id: number; name: string; team?: string }[];
  matches: Fixture[];
}

export interface Saved<T> {
  data: T;
  // when FotMob made this copy, not when it was fetched
  at: number;
  problem?: string;
}

const site = "https://www.fotmob.com";
// change the name when the saved shape changes, so old copies are not read
const cache = new Cache({ namespace: "pages-4", capacity: 30 * 1024 * 1024 });

export const matchUrl = (id: string) => `${site}/match/${id}`;
export const teamLogo = (id: string | number) => `https://images.fotmob.com/image_resources/logo/teamlogo/${id}.png`;
export const leagueLogo = (id: string | number, background = environment.appearance) =>
  `https://images.fotmob.com/image_resources/logo/leaguelogo/${background === "light" ? "" : "dark/"}${id}.png`;
export const teamUrl = (id: string | number) => `${site}/teams/${id}`;
export const leagueUrl = (id: string | number) => `${site}/leagues/${id}`;
export const playerUrl = (id: string | number) => `${site}/players/${id}`;
export const playerImage = (id: string | number) => `https://images.fotmob.com/image_resources/playerimages/${id}.png`;

export const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/* eslint-disable @typescript-eslint/no-explicit-any */
const request = (url: string) =>
  fetch(url, {
    headers: { "user-agent": "Mozilla/5.0 (compatible; vicinae-fotmob/1.0)", "accept-language": "en" },
    signal: AbortSignal.timeout(20_000),
  });

async function get(url: string): Promise<Response> {
  let response: Response;
  try {
    // a dropped connection gets one more try, a timeout does not
    response = await request(url).catch((error) => {
      if (error?.name === "TimeoutError") throw error;
      return request(url);
    });
  } catch {
    throw new Error("Could not reach FotMob. Check your connection");
  }
  if (response.status === 404) throw new Error("FotMob has no page for this");
  if (!response.ok) throw new Error(`FotMob refused the request (${response.status})`);
  return response;
}

async function fetchPage(path: string): Promise<{ props: any; at: number }> {
  const response = await get(site + path);
  const html = await response.text();
  const json = html.match(/<script id="__NEXT_DATA__"[^>]*>(.*?)<\/script>/s)?.[1];
  if (!json) throw new Error("FotMob's page has changed and could not be read");
  const age = Number(response.headers.get("age") ?? 0);
  return { props: JSON.parse(json).props?.pageProps, at: Date.now() - age * 1000 };
}

export function saved<T>(path: string): Saved<T> | undefined {
  const text = cache.get(path);
  return text ? (JSON.parse(text) as Saved<T>) : undefined;
}

async function load<T>(path: string, pick: (props: any) => T | undefined, maxAge: number): Promise<Saved<T>> {
  const old = saved<T>(path);
  if (old && Date.now() - old.at < maxAge) return old;
  try {
    const { props, at } = await fetchPage(path);
    const data = pick(props);
    if (!data) throw new Error("FotMob's page has changed and could not be read");
    const fresh = { data, at };
    cache.set(path, JSON.stringify(fresh));
    return fresh;
  } catch (error) {
    if (old) return { ...old, problem: message(error) };
    throw error;
  }
}

function pickMatch(props: any): Match | undefined {
  const { general, header, content } = props ?? {};
  if (!general || !header?.teams || !content) return undefined;
  const facts = content.matchFacts ?? {};
  return {
    general,
    header: { teams: header.teams, status: header.status },
    events: facts.events?.events ?? [],
    venue: facts.infoBox?.Stadium?.name,
    referee: facts.infoBox?.Referee?.text,
    insights: (facts.insights ?? [])
      .filter((i: any) => i.text)
      .map((i: any) => {
        // lines about a team leave its name out
        const team = i.type === "team" && header.teams.find((t: any) => t.id === i.teamId)?.name;
        return team ? `**${team}:** ${i.text}` : i.text;
      }),
    form: facts.teamForm ?? [],
    groups: content.stats?.Periods?.All?.stats ?? [],
    players: Object.values(content.playerStats ?? {}).map((p: any) => ({ ...p, shotmap: undefined })) as PlayerStats[],
    shots: content.shotmap?.shots ?? [],
    momentum: content.momentum?.main?.data ?? [],
    zones: content.attackingZones ?? undefined,
    lineup: content.lineup?.homeTeam ? content.lineup : undefined,
    h2h: content.h2h ?? undefined,
  };
}

export const matchPath = (id: string) => `/match/${id}`;

export const loadMatch = (id: string, maxAge = 45_000) => {
  const status = saved<Match>(matchPath(id))?.data.header.status;
  return load(matchPath(id), pickMatch, status?.finished ? 24 * 3600_000 : maxAge);
};

const fixture = (m: any, league: string, leagueId: number): Fixture => ({
  id: String(m.id),
  league,
  leagueId,
  home: { id: String(m.home.id), name: m.home.shortName ?? m.home.name },
  away: { id: String(m.away.id), name: m.away.shortName ?? m.away.name },
  status: m.status,
});

const euros = (value?: number) =>
  !value ? undefined : value >= 1_000_000 ? `€${(value / 1_000_000).toFixed(1).replace(/\.0$/, "")}m` : `€${Math.round(value / 1000)}k`;

const tableRow = (r: any, form?: any): TableRow => ({
  id: r.id,
  name: r.shortName ?? r.name,
  position: r.idx,
  played: r.played,
  won: r.wins,
  drawn: r.draws,
  lost: r.losses,
  goals: r.scoresStr,
  difference: r.goalConDiff,
  points: r.pts,
  colour: r.qualColor ?? undefined,
  form: (form?.[r.id] ?? []).map((f: any) => f.resultString),
});

// only stats where a higher place is clearly better
const ranked = [
  "Goals per match",
  "Expected goals",
  "Shots on target per match",
  "Big chances",
  "Touches in opposition box",
  "Average possession",
  "Accurate passes per match",
  "Accurate crosses per match",
  "Goals conceded per match",
  "xG conceded",
  "Set piece goals",
  "Set piece goals conceded",
  "Interceptions per match",
  "Tackles per match",
  "Possession won final 3rd per match",
  "Distance per match",
];

const showValue = (value: any, format?: string) => {
  const n = Number(value);
  if (format === "percent") return `${n}%`;
  if (format === "meter") return `${(n / 1000).toFixed(1)} km`;
  if (format === "kph") return `${n} km/h`;
  return format === "fraction" ? String(Math.round(n * 100) / 100) : n.toLocaleString();
};

const pickRankings = (stats: any[]): Ranking[] =>
  ranked.flatMap((title) => {
    const found = stats.find((s) => s.header === title)?.participant;
    if (!found?.rank) return [];
    return [{ title, value: showValue(found.value, found.stat?.format), rank: found.rank }];
  });

// cups and qualifiers hold several group tables in one entry, so a team only gets its own group
const pickTables = (entries: any[], id?: number): Table[] =>
  entries
    .flatMap(({ data, teamForm }) => (data?.tables ?? [data]).map((t: any) => ({ name: t?.leagueName ?? data?.leagueName ?? "", rows: (t?.table?.all ?? []).map((r: any) => tableRow(r, teamForm)) })))
    .filter((t: Table) => (id ? t.rows.some((r) => r.id === id) : t.rows.length > 0));

const squadPlayer = (p: any): SquadPlayer => ({
  id: p.id,
  name: p.name,
  position: p.positionIdsDesc?.replace(/,/g, ", ") ?? p.role?.fallback,
  shirt: p.shirtNumber ?? undefined,
  country: p.cname,
  age: p.age ?? undefined,
  height: p.height ?? undefined,
  rating: p.rating ?? undefined,
  goals: p.goals ?? undefined,
  assists: p.assists ?? undefined,
  yellows: p.ycards ?? undefined,
  reds: p.rcards ?? undefined,
  value: euros(p.transferValue),
  back: p.injury ? (p.injury.expectedReturn ?? "return date unknown") : undefined,
});

function transfer(t: any, group: string): Transfer {
  const fee = t.fee?.value ? euros(t.fee.value) : t.fee?.feeText;
  return {
    name: t.name,
    club: group === "Players in" ? t.fromClub : group === "Players out" ? t.toClub : undefined,
    clubId: group === "Players in" ? t.fromClubId : group === "Players out" ? t.toClubId : undefined,
    fee: group === "Contract extension" ? undefined : t.onLoan ? "on loan" : fee === "fee" ? undefined : fee,
  };
}

function pickTeam(props: any, id: number): Team | undefined {
  const page = props?.fallback?.[`team-${id}`];
  // false when FotMob lists no fixtures for a team
  const matches = page?.fixtures === false ? [] : page?.fixtures?.allFixtures?.fixtures;
  if (!page?.details || !matches) return undefined;
  const { overview, details } = page;
  const venue = overview?.venue;
  const capacity = venue?.statPairs?.find(([title]: [string]) => title === "Capacity")?.[1];
  return {
    id,
    name: details.name,
    fixtures: matches
      .map((m: any) => fixture(m, m.tournament?.name ?? "", m.tournament?.leagueId))
      .sort((a: Fixture, b: Fixture) => Date.parse(a.status.utcTime) - Date.parse(b.status.utcTime)),
    colour: overview?.teamColors?.darkMode,
    ground: venue?.widget?.name && [venue.widget.name, venue.widget.city, capacity && `${Number(capacity).toLocaleString()} seats`].filter(Boolean).join(", "),
    top: [
      ["Best rated", "byRating"],
      ["Top scorers", "byGoals"],
      ["Most assists", "byAssists"],
    ].flatMap(([title, key]) => {
      const players = (overview?.topPlayers?.[key]?.players ?? []).map((p: any) => ({ id: p.id, name: p.name, value: p.value }));
      return players.length ? [{ title, players }] : [];
    }),
    run: (overview?.fixtureDifficulty?.fixtures ?? []).map((f: any) => ({
      opponentId: f.opponentId,
      short: f.opponentShortName,
      home: f.isHome,
      difficulty: f.difficulty,
      at: f.matchDateUtc,
    })),
    lineup: overview?.lastLineupStats?.starters?.length ? overview.lastLineupStats : undefined,
    rankings: pickRankings(page.stats?.teams ?? []),
    seasons: (page.history?.historicalTableData?.ranks ?? []).map((r: any) => ({ name: r.shortSeasonName, position: r.position, teams: r.numberOfTeams })),
    trophies: (page.history?.trophyList ?? [])
      .map((t: any) => ({ name: t.name, won: Number(t.won), second: Number(t.runnerup) }))
      .filter((t: Trophy) => t.won > 0)
      .sort((a: Trophy, b: Trophy) => b.won - a.won),
    tables: pickTables(page.table ?? [], id),
    squad: (page.squad?.squad ?? []).map((g: any) => ({
      title: g.title.charAt(0).toUpperCase() + g.title.slice(1),
      players: g.members.map(squadPlayer),
    })),
    transfers: Object.entries(page.transfers?.data ?? {}).map(([title, moves]) => ({
      title,
      moves: ((moves as any[]) ?? []).map((t) => transfer(t, title)),
    })),
  };
}

export const loadTeam = (id: number, maxAge = 5 * 60_000) => load<Team>(`/teams/${id}/overview`, (props) => pickTeam(props, id), maxAge);

const roundNames: Record<string, string> = {
  playoff: "Play-offs",
  "1/16": "Round of 32",
  "1/8": "Round of 16",
  "1/4": "Quarter-finals",
  "1/2": "Semi-finals",
  final: "Final",
  bronze: "Third place",
};

function pickTie(m: any): Tie {
  // before a draw FotMob gives two possible opponents
  const side = (key: string): Side | undefined => {
    const [first, second] = [m[`${key}TeamShortName`], m[`${key}TeamShortName2`]];
    if (!m[`${key}TeamId`] || first === "TBD") return undefined;
    return second && second !== first ? { id: 0, name: `${first} or ${second}` } : { id: m[`${key}TeamId`], name: m[`${key}Team`] };
  };
  const [home, away] = [side("home"), side("away")];
  // the third place match has no aggregate, only its own score
  const result = m.aggregatedResult ?? (m.winner ? m : undefined);
  const games = m.matches ?? [];
  const last = games.at(-1)?.status;
  const through = [home, away].find((t) => t && t.id === (m.aggregatedWinner ?? m.winner))?.name;
  const how = last?.reason?.short === "Pen" ? "on penalties" : last?.reason?.short === "AET" ? "after extra time" : games.length > 1 ? "on aggregate" : "";
  const played = Boolean(m.winner) || games.some((g: any) => g.status?.started);
  return {
    home,
    away,
    score: played && result ? `${result.homeScore} - ${result.awayScore}` : undefined,
    note: through ? [through, "won", how].filter(Boolean).join(" ") : last ? new Date(last.utcTime).toLocaleDateString([], { day: "numeric", month: "short" }) : "",
  };
}

function pickLeague(props: any, id: number): League | undefined {
  const matches = props?.fixtures?.allMatches;
  if (!props?.details || !matches) return undefined;
  const name = props.details.name;
  return {
    id,
    name,
    season: props.details.selectedSeason ?? "",
    colour: props.details.leagueColor ?? undefined,
    fixtures: matches
      .map((m: any) => fixture(m, name, id))
      .sort((a: Fixture, b: Fixture) => Date.parse(a.status.utcTime) - Date.parse(b.status.utcTime)),
    tables: pickTables(props.table ?? []),
    leaders: (props.stats?.players ?? [])
      .filter((s: any) => s.topThree?.length)
      .map((s: any) => ({
        title: s.header,
        players: s.topThree.map((p: any) => ({ id: p.id, name: p.name, teamId: p.teamId, team: p.teamName, value: showValue(p.value, p.stat?.format) })),
      })),
    rounds: [...(props.playoff?.rounds ?? []), ...(props.playoff?.special ?? [])]
      .map((r: any) => ({ name: roundNames[r.stage] ?? r.stage, ties: r.matchups.map(pickTie) }))
      .filter((r) => r.ties.some((t: Tie) => t.home || t.away))
      .reverse(),
    moves: (props.transfers?.data ?? []).map((m: any) => ({
      name: m.name,
      from: { id: m.fromClubId, name: m.fromClub },
      to: { id: m.toClubId, name: m.toClub },
      fee: transfer(m, "").fee,
      at: m.transferDate,
    })),
    winners: (props.seasons ?? [])
      .filter((s: any) => s.winner?.name)
      .map((s: any) => ({ season: s.seasonName, winner: { id: s.winner.id, name: s.winner.name }, second: s.loser?.name })),
  };
}

export const loadLeague = (id: number) => load<League>(`/leagues/${id}/overview`, (props) => pickLeague(props, id), 5 * 60_000);

const careerSeason = (s: any): CareerSeason => ({
  season: s.seasonName ?? "",
  teamId: s.teamId,
  team: s.team,
  matches: s.appearances ?? "",
  goals: s.goals ?? "",
  assists: s.assists ?? "",
  rating: s.rating?.rating ?? undefined,
});

const coachJob = (j: any): CoachJob => ({
  teamId: j.teamId,
  team: j.teamName,
  years: [j.startDate, j.endDate].map((d) => d?.utcTime?.slice(0, 4)).filter(Boolean).join(" to "),
  matches: j.matches,
  won: j.wins,
  drawn: j.draws,
  lost: j.losses,
});

function pickTrophies(d: any): Trophy[] {
  const all = new Map<string, Trophy>();
  const won = [...(d.trophies?.playerTrophies ?? []), ...(d.trophies?.coachTrophies ?? [])].flatMap((t: any) => t.tournaments);
  for (const t of won) {
    const old = all.get(t.leagueName) ?? { name: t.leagueName, won: 0, second: 0, seasons: [] };
    all.set(t.leagueName, {
      ...old,
      won: old.won + t.seasonsWon.length,
      second: old.second + t.seasonsRunnerUp.length,
      seasons: [...(old.seasons ?? []), ...t.seasonsWon],
    });
  }
  return [...all.values()].filter((t) => t.won).sort((a, b) => b.won - a.won);
}

function pickPlayer(props: any): Player | undefined {
  const d = props?.data;
  if (!d?.name) return undefined;
  const facts = (d.playerInformation ?? []).flatMap(({ title, value }: any): [string, string][] => {
    const text = value?.fallback?.utcTime ? new Date(value.fallback.utcTime).toLocaleDateString([], { month: "short", year: "numeric" }) : value?.fallback;
    return text ? [[title, String(text)]] : [];
  });
  const main: any[] = d.mainLeague?.stats ?? [];
  const headline = ["Rating", "Goals", "Assists", "Goals conceded", "Clean sheets", "Matches"];
  const senior = d.careerHistory?.careerItems ?? {};
  const coach = d.coachStats;
  const next = d.nextMatch;
  return {
    id: d.id,
    name: d.name,
    position: d.isCoach ? "Manager" : d.positionDescription?.primaryPosition?.label,
    team: d.primaryTeam?.teamId ? { id: d.primaryTeam.teamId, name: d.primaryTeam.teamName } : undefined,
    colour: d.primaryTeam?.teamColors?.color,
    injury: d.injuryInformation?.name
      ? [d.injuryInformation.name, d.injuryInformation.expectedReturn?.expectedReturnFallback].filter(Boolean).join(", back ")
      : undefined,
    facts,
    seasonName: d.mainLeague?.leagueName && `${d.mainLeague.leagueName} ${d.mainLeague.season}`,
    season: headline
      .flatMap((title) => main.filter((s) => s.title === title))
      .slice(0, 4)
      .map((s) => ({ title: s.title, value: String(s.value) })),
    traits: (d.traits?.items ?? []).map((i: any) => ({ title: i.title, value: "", better: i.value * 100 })),
    groups: (d.firstSeasonStats?.statsSection?.items ?? []).map((g: any) => ({
      title: g.title,
      items: g.items.map((i: any) => ({ title: i.title, value: showValue(i.statValue, i.statFormat), better: i.percentileRankPer90 ?? i.percentileRank ?? 0 })),
    })),
    shots: (d.firstSeasonStats?.shotmap ?? []).filter((s: Shot) => !s.isOwnGoal),
    matches: (d.recentMatches ?? []).map((m: any): PlayerMatch => {
      const [mine, other] = [
        { id: String(m.teamId), name: m.teamName },
        { id: String(m.opponentTeamId), name: m.opponentTeamName },
      ];
      return {
        fixture: {
          id: String(m.id),
          league: m.leagueName,
          leagueId: m.leagueId,
          home: m.isHomeTeam ? mine : other,
          away: m.isHomeTeam ? other : mine,
          status: { utcTime: m.matchDate.utcTime, started: true, finished: true, scoreStr: `${m.homeScore} - ${m.awayScore}` },
        },
        teamId: m.teamId,
        minutes: m.minutesPlayed ?? 0,
        goals: m.goals ?? 0,
        assists: m.assists ?? 0,
        rating: Number(m.ratingProps?.rating) || undefined,
      };
    }),
    next: next?.matchId
      ? {
          id: String(next.matchId),
          league: next.leagueName,
          leagueId: next.leagueId,
          home: { id: String(next.homeId), name: next.homeName },
          away: { id: String(next.awayId), name: next.awayName },
          status: next.status,
        }
      : undefined,
    career: (senior.senior?.seasonEntries ?? []).map(careerSeason),
    national: (senior["national team"]?.teamEntries ?? []).map((t: any) => careerSeason({ ...t, seasonName: `since ${t.startDate?.slice(0, 4) ?? ""}` })),
    jobs: coach
      ? [
          ...(coach.activeCareerEntry ? [{ ...coachJob(coach.activeCareerEntry), years: "now" }] : []),
          ...(coach.historicalCareerEntries ?? [])
            // the current job is in both lists
            .filter((j: any) => j.teamId !== coach.activeCareerEntry?.teamId || j.matches !== coach.activeCareerEntry?.matches)
            .sort((a: any, b: any) => (b.startDate?.utcTime ?? "").localeCompare(a.startDate?.utcTime ?? "")).map(coachJob),
        ].filter((j) => j.matches)
      : [],
    worth: (d.marketValues?.values ?? []).map((v: any) => ({ at: v.date, value: v.value })),
    trophies: pickTrophies(d),
  };
}

export const loadPlayer = (id: number) => load<Player>(`/players/${id}`, pickPlayer, 30 * 60_000);

// Team and league pages can be an hour old, so matches under way use their own page.
export async function withCurrentStatus(fixtures: Fixture[]): Promise<Fixture[]> {
  const now = Date.now();
  return Promise.all(
    fixtures.map(async (f) => {
      const since = now - Date.parse(f.status.utcTime);
      if (since < 0 || since > 3 * 3600_000 || f.status.finished || f.status.cancelled) return f;
      const page = await loadMatch(f.id, 10 * 60_000).catch(() => undefined);
      return page ? { ...f, status: page.data.header.status } : f;
    }),
  );
}

const newsItem = (n: any): NewsItem => ({
  id: n.id,
  title: n.title,
  url: new URL(n.page?.url ?? "/", site).href,
  source: n.sourceStr ?? "FotMob",
  picture: n.imageUrl ?? undefined,
  icon: n.sourceIconUrl ?? undefined,
  lead: n.lead ?? undefined,
  at: n.gmtTime,
});

export async function loadNews(id: number, type: "team" | "league" = "team"): Promise<NewsItem[]> {
  const response = await get(`${site}/api/data/tlnews?id=${id}&type=${type}&language=en&startIndex=0`);
  const { data } = (await response.json()) as { data?: any[] };
  return (data ?? []).map(newsItem);
}

export async function loadTrending(): Promise<NewsItem[]> {
  const response = await get(`${site}/api/trendingnews?lang=en`);
  return ((await response.json()) as any[]).map(newsItem);
}

export async function searchAll(query: string): Promise<SearchAll> {
  const response = await get(`https://apigw.fotmob.com/searchapi/suggest?lang=en&term=${encodeURIComponent(query)}`);
  const found = (await response.json()) as any;
  const options = (list: any): any[] => list?.[0]?.options ?? [];
  const pick = (type: SearchResult["type"], list: any): SearchResult[] =>
    options(list).map((o) => ({
      type,
      id: Number(o.payload.id),
      name: o.text.split("|")[0],
      note: type === "team" ? o.payload.leagueName : o.payload.countryCode === "INT" ? "International" : o.payload.countryCode,
    }));
  return {
    teams: pick("team", found.teamSuggest),
    leagues: pick("league", found.leagueSuggest),
    players: options(found.squadMemberSuggest).map((o) => ({ id: Number(o.payload.id), name: o.text.split("|")[0], team: o.payload.teamName || undefined })),
    matches: options(found.matchSuggest).map(({ payload: m }) => {
      const scored = typeof m.homeScore === "number" && typeof m.awayScore === "number";
      return {
        id: String(m.id),
        league: m.leagueName ?? "",
        leagueId: m.leagueId,
        home: { id: String(m.homeTeamId), name: m.homeName },
        away: { id: String(m.awayTeamId), name: m.awayName },
        // 6 is a finished match
        status: { utcTime: m.matchDate, started: scored, finished: m.statusId === 6, scoreStr: scored ? `${m.homeScore} - ${m.awayScore}` : undefined },
      };
    }),
  };
}

export async function search(query: string): Promise<SearchResult[]> {
  const { teams, leagues } = await searchAll(query);
  return [...teams, ...leagues];
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export const localDay = (value: Date | string) => {
  const d = new Date(value);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export const clock = (value: number | string) =>
  new Date(value).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

// FotMob puts invisible direction marks around the minute
const plain = (text: string) => text.replace(/[\u200e\u200f]/g, "").replace("’", "'");

export function statusText(status: Status): string {
  if (status.cancelled) return status.reason?.short ?? "Off";
  if (status.finished) return status.reason?.short ?? "FT";
  if (status.started) return plain(status.liveTime?.short ?? "Live");
  return clock(status.utcTime);
}
