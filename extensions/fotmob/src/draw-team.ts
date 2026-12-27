import { colours, dark, image, ink, isHex, muted, onColour, text, track, W } from "./draw";
import type { Fixture, Match, MatchEvent, Ranking, Season, Table, Team, TopPlayer, Transfer, Trophy } from "./fotmob";
import { statusText } from "./fotmob";
import { crest, Images, photo, smallCrest } from "./images";

export const green = "#2fb36a";
export const amber = "#d9a326";
export const red = "#d64545";
export const grey = "#7b8088";
export const panel = () => (dark() ? "#24262b" : "#f1f2f4");

export const box = (x: number, y: number, w: number, h: number, fill: string, r = 12) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"/>`;
export const picture = (images: Images, url: string, x: number, y: number, size: number) =>
  images[url] ? `<image x="${x}" y="${y}" width="${size}" height="${size}" xlink:href="${images[url]}"/>` : "";
export const cut = (value: string, length: number) => (value.length > length ? `${value.slice(0, length - 1)}…` : value);

export const isPlaying = (f: Fixture) => Boolean(f.status.started && !f.status.finished && !f.status.cancelled);
export const isAhead = (f: Fixture) => !f.status.started && !f.status.finished && !f.status.cancelled;

const goals = (f: Fixture) => f.status.scoreStr?.split("-").map((n) => parseInt(n, 10)) ?? [];
function result(f: Fixture, id: number): "W" | "D" | "L" | undefined {
  const [home, away] = goals(f);
  if (!f.status.finished || home === undefined || away === undefined) return undefined;
  const ahead = f.home.id === String(id) ? home - away : away - home;
  return ahead > 0 ? "W" : ahead < 0 ? "L" : "D";
}
export const resultColour = { W: green, D: grey, L: red };
const opponent = (f: Fixture, id: number) => (f.home.id === String(id) ? f.away : f.home);

export const day = (value: string) => new Date(value).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });
function countdown(value: string) {
  const hours = (Date.parse(value) - Date.now()) / 3600_000;
  if (hours < 0) return "due to start";
  if (hours < 1) return `in ${Math.max(1, Math.round(hours * 60))} min`;
  if (hours < 48) return `in ${Math.round(hours)} hours`;
  return `in ${Math.round(hours / 24)} days`;
}

const ordinal = (n: number) => `${n}${n % 100 > 10 && n % 100 < 14 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;

export function drawBanner(team: Team, images: Images): string {
  const colour = isHex(team.colour) ? team.colour : "#3987e5";
  const on = onColour(colour);
  const table = team.tables[0];
  const place = table?.rows.find((r) => r.id === team.id);
  const facts: [string, string][] = place
    ? [
        [ordinal(place.position), cut(table.name, 16)],
        [String(place.points), "points"],
        [`${place.won}-${place.drawn}-${place.lost}`, "won, drawn, lost"],
        [place.difference > 0 ? `+${place.difference}` : String(place.difference), "goal difference"],
      ]
    : [];
  return image(team.name, facts.length ? 196 : 124, [
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${colour}"/><stop offset="1" stop-color="${colour}" stop-opacity="0.55"/></linearGradient></defs>`,
    box(0, 0, W, 124, "url(#g)", 16),
    picture(images, crest(team.id), 20, 14, 96),
    text(136, 60, cut(team.name, 24), team.name.length > 17 ? 32 : 38, on, "start", 700),
    text(136, 92, cut(team.ground ?? "", 46), 18, on, "start", 400),
    ...facts.flatMap(([value, label], i) => {
      const x = i * 177;
      return [box(x, 134, 169, 62, panel()), text(x + 84, 163, value, 25, ink(), "middle", 700), text(x + 84, 185, label, 15, muted())];
    }),
  ]);
}

export function drawMatch(f: Fixture, images: Images): string {
  const playing = isPlaying(f);
  const started = playing || f.status.finished;
  const side = (team: Fixture["home"], x: number) => [
    picture(images, crest(team.id), x - 38, 40, 76),
    text(x, 142, cut(team.name, 18), 20, ink(), "middle", 700),
  ];
  const middle = started ? (f.status.scoreStr ?? "").replace(/\s/g, "").replace("-", " - ") : statusText(f.status);
  const note = playing ? statusText(f.status) : started || f.status.cancelled ? day(f.status.utcTime) : `${day(f.status.utcTime)}, ${countdown(f.status.utcTime)}`;
  return image("Match", 160, [
    box(0, 0, W, 160, panel()),
    text(W / 2, 28, f.league, 16, muted()),
    ...side(f.home, 120),
    ...side(f.away, W - 120),
    text(W / 2, 90, middle, started ? 46 : 34, ink(), "middle", 700),
    text(W / 2, 122, note, 17, playing ? green : muted(), "middle", 600),
  ]);
}

export function drawForm(fixtures: Fixture[], id: number, images: Images): string {
  const last = fixtures.filter((f) => result(f, id)).slice(-5);
  if (!last.length) return "";
  const width = 134;
  return image(
    "Form",
    118,
    last.flatMap((f, i) => {
      const x = i * (width + 7.5);
      const r = result(f, id) ?? "D";
      const [home, away] = goals(f);
      const other = opponent(f, id);
      return [
        box(x, 0, width, 118, panel()),
        box(x, 112, width, 6, resultColour[r], 3),
        picture(images, smallCrest(other.id), x + 14, 14, 40),
        box(x + 70, 18, 50, 32, resultColour[r], 8),
        text(x + 95, 41, r, 20, "#ffffff", "middle", 700),
        text(x + width / 2, 78, `${home} - ${away}`, 19, ink(), "middle", 700),
        text(x + width / 2, 100, `${f.home.id === String(id) ? "v" : "at"} ${cut(other.name, 11)}`, 15, muted()),
      ];
    }),
  );
}

export function drawRun(team: Team, images: Images): string {
  const run = team.run.slice(0, 5);
  if (!run.length) return "";
  const width = 134;
  const colours: Record<number, string> = { 1: green, 2: amber, 3: amber, 4: red, 5: red };
  return image(
    "Next league matches",
    104,
    run.flatMap((m, i) => {
      const x = i * (width + 7.5);
      return [
        box(x, 0, width, 104, panel()),
        box(x, 98, width, 6, colours[m.difficulty] ?? grey, 3),
        picture(images, smallCrest(m.opponentId), x + 12, 12, 40),
        text(x + 90, 40, m.short, 20, ink(), "middle", 700),
        text(x + width / 2, 80, `${m.home ? "Home" : "Away"}, ${new Date(m.at).toLocaleDateString([], { day: "numeric", month: "short" })}`, 15, muted()),
      ];
    }),
  );
}

export function drawTopPlayers(groups: { title: string; players: TopPlayer[] }[], images: Images): string {
  if (!groups.length) return "";
  const width = 226;
  return image(
    "Top players",
    196,
    groups.slice(0, 3).flatMap(({ title, players: [first, ...rest] }, i) => {
      const x = i * (width + 11);
      return [
        box(x, 0, width, 196, panel()),
        text(x + 14, 27, title, 16, muted(), "start", 600),
        picture(images, photo(first.id), x + 10, 40, 84),
        first.teamId ? picture(images, smallCrest(first.teamId), x + width - 46, 34, 30) : "",
        text(x + width - 16, 98, String(first.value), 42, ink(), "end", 700),
        text(x + 14, 146, cut(first.name, 22), 17, ink(), "start", 700),
        ...rest.slice(0, 1).flatMap((p) => [
          text(x + 14, 175, cut(p.name, 19), 15, muted(), "start"),
          text(x + width - 16, 175, String(p.value), 15, muted(), "end", 600),
        ]),
      ];
    }),
  );
}

// Vicinae shrinks tall pictures, so long lists are split
export function rows<T>(alt: string, list: T[], height: number, most: number, draw: (item: T, y: number) => string[], head?: string[]): string {
  const parts: string[] = [];
  for (let i = 0; i < list.length; i += most) {
    const part = list.slice(i, i + most);
    const top = head && i === 0 ? 28 : 0;
    parts.push(image(alt, top + part.length * height, [...(top ? (head ?? []) : []), ...part.flatMap((item, n) => draw(item, top + n * height))]));
  }
  return parts.join("\n\n");
}

export function drawTable(table: Table, id: number, images: Images): string {
  const columns: [string, number][] = [
    ["P", 372],
    ["W-D-L", 440],
    ["GD", 518],
    ["Pts", 566],
  ];
  const head = [...columns.map(([label, x]) => text(x, 19, label, 15, muted())), text(642, 19, "Form", 15, muted())];
  return rows(
    table.name,
    table.rows,
    38,
    10,
    (r, y) => {
      const mine = r.id === id;
      const values = [String(r.played), `${r.won}-${r.drawn}-${r.lost}`, r.difference > 0 ? `+${r.difference}` : String(r.difference), String(r.points)];
      return [
        mine ? box(0, y + 1, W, 36, dark() ? "#3a3f4b" : "#dbe4f5", 8) : "",
        isHex(r.colour) ? box(0, y + 6, 5, 26, r.colour, 2) : "",
        text(32, y + 26, String(r.position), 18, muted(), "middle", 600),
        picture(images, smallCrest(r.id), 56, y + 5, 28),
        text(96, y + 26, cut(r.name, 22), 19, ink(), "start", mine ? 700 : 500),
        ...values.map((value, i) => text(columns[i][1], y + 26, value, 18, i === 3 ? ink() : muted(), "middle", i === 3 ? 700 : 400)),
        ...r.form.map((f, i) => box(598 + i * 19, y + 12, 14, 14, resultColour[f as "W"] ?? grey, 4)),
      ];
    },
    head,
  );
}

export const drawFixtures = (list: Fixture[], id: number, images: Images) =>
  rows("Fixtures", list, 50, 7, (f, y) => {
    const other = opponent(f, id);
    const r = result(f, id);
    const playing = isPlaying(f);
    const label = r || playing ? (f.status.scoreStr ?? "") : statusText(f.status);
    return [
      box(0, y + 2, W, 46, panel(), 10),
      text(16, y + 32, day(f.status.utcTime), 16, muted(), "start"),
      picture(images, smallCrest(other.id), 146, y + 9, 32),
      text(192, y + 32, `${f.home.id === String(id) ? "v" : "at"} ${cut(other.name, 20)}`, 19, ink(), "start", 600),
      text(568, y + 31, cut(f.league, 17), 15, muted(), "end"),
      box(584, y + 9, 106, 32, r ? resultColour[r] : playing ? green : track(), 8),
      text(637, y + 31, label, 17, r || playing ? "#ffffff" : ink(), "middle", 700),
    ];
  });

export const drawTransfers = (moves: Transfer[], images: Images) =>
  rows("Transfers", moves, 50, 7, (t, y) => [
    box(0, y + 2, W, 46, panel(), 10),
    t.clubId ? picture(images, smallCrest(t.clubId), 14, y + 9, 32) : "",
    text(60, y + 32, cut(t.name, 24), 19, ink(), "start", 700),
    text(330, y + 32, cut(t.club ?? "", 22), 17, muted(), "start"),
    text(686, y + 32, t.fee ?? "", 17, t.fee?.startsWith("€") ? green : muted(), "end", 600),
  ]);

export const drawRankings = (stats: Ranking[], teams: number) =>
  rows("Season stats", stats, 46, 8, (s, y) => {
    const share = Math.max(0.03, (teams + 1 - s.rank) / teams);
    const colour = share > 0.7 ? green : share > 0.35 ? amber : red;
    return [
      text(4, y + 21, s.title, 18, ink(), "start", 600),
      text(560, y + 21, s.value, 18, ink(), "end", 700),
      text(696, y + 21, `${ordinal(s.rank)} of ${teams}`, 16, colour, "end", 600),
      box(4, y + 30, W - 8, 8, track(), 4),
      box(4, y + 30, (W - 8) * share, 8, colour, 4),
    ];
  });

export function drawSeasons(seasons: Season[], colour?: string): string {
  if (seasons.length < 2) return "";
  const line = isHex(colour) ? colour : "#3987e5";
  const lowest = Math.max(...seasons.map((s) => s.teams));
  const x = (i: number) => 30 + (i / (seasons.length - 1)) * (W - 60);
  const y = (position: number) => 36 + ((position - 1) / (lowest - 1)) * 190;
  return image("League finishes", 270, [
    box(0, 0, W, 270, panel()),
    ...[1, Math.round(lowest / 2), lowest].map((p) => `<line x1="20" y1="${y(p)}" x2="${W - 20}" y2="${y(p)}" stroke="${track()}" stroke-width="1"/>`),
    `<polyline points="${seasons.map((s, i) => `${x(i)},${y(s.position)}`).join(" ")}" fill="none" stroke="${line}" stroke-width="3"/>`,
    ...seasons.flatMap((s, i) => [
      `<circle cx="${x(i)}" cy="${y(s.position)}" r="13" fill="${s.position === 1 ? "#e0b030" : line}"/>`,
      text(x(i), y(s.position) + 5, String(s.position), 14, s.position === 1 ? "#16181d" : onColour(line), "middle", 700),
      i % 2 === (seasons.length - 1) % 2 ? text(x(i), 258, s.name, 13, muted()) : "",
    ]),
  ]);
}

export function drawTrophies(trophies: Trophy[]): string {
  const width = 226;
  const list = trophies.slice(0, 9);
  return image(
    "Trophies",
    Math.ceil(list.length / 3) * 84 - 8,
    list.flatMap((t, i) => {
      const [x, y] = [(i % 3) * (width + 11), Math.floor(i / 3) * 84];
      return [
        box(x, y, width, 76, panel()),
        text(x + 38, y + 50, String(t.won), 34, "#e0b030", "middle", 700),
        text(x + 74, y + 34, cut(t.name, 17), 16, ink(), "start", 700),
        text(x + 74, y + 57, `${t.second} runner-up`, 14, muted(), "start"),
      ];
    }),
  );
}

// Vicinae can't show a picture beside the page title, so each page starts with this
export function drawTitle(id: string | number, name: string, note: string, colour: string | undefined, images: Images): string {
  return image(name, 60, [
    box(0, 0, W, 60, panel()),
    box(0, 10, 6, 40, isHex(colour) ? colour : grey, 3),
    picture(images, crest(id), 20, 8, 44),
    text(78, 39, cut(name, 26), 24, ink(), "start", 700),
    text(W - 18, 38, note, 18, muted(), "end", 600),
  ]);
}

// names both sides above a chart that compares them
export function drawSides(match: Match, images: Images): string {
  const [home, away] = match.header.teams;
  const [left, right] = colours(match);
  return image(`${home.name} and ${away.name}`, 56, [
    picture(images, crest(home.id), 8, 4, 40),
    text(60, 32, cut(home.name, 22), 20, ink(), "start", 700),
    box(60, 42, 90, 5, left, 2),
    picture(images, crest(away.id), W - 48, 4, 40),
    text(W - 60, 32, cut(away.name, 22), 20, ink(), "end", 700),
    box(W - 150, 42, 90, 5, right, 2),
  ]);
}

function describe(e: MatchEvent): [string, string] | undefined {
  switch (e.type) {
    case "Goal":
      return [e.nameStr ?? "Goal", [e.goalDescription?.toLowerCase(), e.assistStr].filter(Boolean).join(", ")];
    case "Card":
      return [e.nameStr ?? "Card", ""];
    case "Substitution":
      return e.swap?.length === 2 ? [e.swap[0].name, `for ${e.swap[1].name}`] : undefined;
    case "MissedPenalty":
      return [e.nameStr ?? "Penalty", "missed a penalty"];
    case "VAR":
      return ["VAR check", ""];
    default:
      return undefined;
  }
}

function symbol(e: MatchEvent, x: number, y: number): string {
  if (e.type === "Card") return box(x - 7, y - 10, 14, 20, e.card === "Yellow" ? "#f2c230" : red, 3);
  if (e.type === "Substitution")
    return `<path d="M${x - 11},${y + 5} l6,-11 l6,11 z" fill="${green}"/><path d="M${x},${y - 5} l6,11 l6,-11 z" fill="${red}"/>`;
  const [fill, letter] = e.type === "Goal" ? [ink(), "G"] : e.type === "VAR" ? [grey, "V"] : [red, "X"];
  return `<circle cx="${x}" cy="${y}" r="11" fill="${fill}"/>${text(x, y + 5, letter, 14, e.type === "Goal" && dark() ? "#16181d" : "#ffffff", "middle", 700)}`;
}

export function drawEvents(match: Match, images: Images): string {
  const [home, away] = match.header.teams;
  const events = match.events.filter((e) => (e.type === "Half" ? e.halfStrShort : describe(e)));
  return rows("Goals, cards and changes", events, 44, 8, (e, y) => {
    if (e.type === "Half") {
      return [
        `<line x1="0" y1="${y + 22}" x2="${W}" y2="${y + 22}" stroke="${track()}"/>`,
        box(W / 2 - 34, y + 8, 68, 28, track(), 8),
        text(W / 2, y + 28, e.halfStrShort ?? "", 16, ink(), "middle", 700),
      ];
    }
    const [name, note] = describe(e) ?? ["", ""];
    const goal = e.type === "Goal";
    const title = cut(name, 24);
    return [
      goal ? box(0, y + 2, W, 40, panel(), 10) : "",
      text(62, y + 28, `${e.time}${e.overloadTime ? `+${e.overloadTime}` : ""}'`, 17, muted(), "end", 600),
      picture(images, smallCrest(e.isHome ? home.id : away.id), 76, y + 8, 28),
      symbol(e, 130, y + 22),
      text(156, y + 28, title, 18, ink(), "start", goal ? 700 : 500),
      text(430, y + 28, cut(note, goal && e.newScore ? 23 : 32), 15, muted(), "start"),
      goal && e.newScore ? text(W - 14, y + 29, e.newScore.join(" - "), 20, ink(), "end", 700) : "",
    ];
  });
}

export interface Meet {
  home: { id: string | number; name: string };
  away: { id: string | number; name: string };
  score: string;
  note: string;
  result?: string;
}

export const drawMeetings = (list: Meet[], images: Images) =>
  rows("Results", list, 58, 6, (m, y) => [
    box(0, y + 2, W, 54, panel(), 10),
    picture(images, smallCrest(m.home.id), 14, y + 13, 32),
    text(58, y + 35, cut(m.home.name, 20), 18, ink(), "start", 600),
    box(W / 2 - 44, y + 8, 88, 26, resultColour[m.result as "W"] ?? track(), 8),
    text(W / 2, y + 28, m.score, 18, resultColour[m.result as "W"] ? "#ffffff" : ink(), "middle", 700),
    text(W / 2, y + 50, m.note, 13, muted()),
    text(W - 58, y + 35, cut(m.away.name, 20), 18, ink(), "end", 600),
    picture(images, smallCrest(m.away.id), W - 46, y + 13, 32),
  ]);

export interface Rated {
  id: number;
  name: string;
  teamId: number;
  rating: number;
  note: string;
}

export const drawRated = (players: Rated[], images: Images) =>
  rows("Best rated", players, 58, 6, (p, y) => [
    box(0, y + 2, W, 54, panel(), 10),
    picture(images, photo(p.id), 12, y + 5, 48),
    picture(images, smallCrest(p.teamId), 74, y + 14, 30),
    text(120, y + 36, cut(p.name, 24), 20, ink(), "start", 700),
    text(596, y + 35, p.note, 15, muted(), "end"),
    box(620, y + 13, 66, 32, p.rating >= 7 ? green : p.rating >= 5 ? "#e08a1e" : red, 8),
    text(653, y + 36, p.rating.toFixed(1), 20, "#ffffff", "middle", 700),
  ]);
