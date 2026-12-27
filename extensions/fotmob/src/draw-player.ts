import { image, ink, isHex, muted, onColour, text, track, W } from "./draw";
import { amber, box, cut, day, green, grey, panel, picture, red, resultColour, rows } from "./draw-team";
import type { CareerSeason, CoachJob, Measure, Player, PlayerMatch, Shot, Worth } from "./fotmob";
import { crest, Images, photo, smallCrest } from "./images";

export const euros = (value: number) =>
  value >= 1_000_000 ? `€${(value / 1_000_000).toFixed(1).replace(/\.0$/, "")}m` : `€${Math.round(value / 1000)}k`;

export function drawPlayer(p: Player, images: Images): string {
  const colour = isHex(p.colour) ? p.colour : "#3987e5";
  const on = onColour(colour);
  const width = (W - 8 * (p.season.length - 1)) / Math.max(1, p.season.length);
  return image(p.name, p.season.length ? 212 : 140, [
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${colour}"/><stop offset="1" stop-color="${colour}" stop-opacity="0.55"/></linearGradient></defs>`,
    box(0, 0, W, 140, "url(#g)", 16),
    picture(images, photo(p.id), 14, 12, 128),
    text(160, 66, cut(p.name, 22), p.name.length > 16 ? 30 : 36, on, "start", 700),
    text(160, 100, cut([p.position, p.team?.name].filter(Boolean).join(", "), 38), 18, on, "start"),
    p.team ? picture(images, crest(p.team.id), W - 96, 34, 72) : "",
    ...p.season.flatMap(({ title, value }, i) => {
      const x = i * (width + 8);
      return [box(x, 150, width, 62, panel()), text(x + width / 2, 179, value, 25, ink(), "middle", 700), text(x + width / 2, 201, title, 15, muted())];
    }),
  ]);
}

export const drawMeasures = (list: Measure[]) =>
  rows("Compared with players in the same position", list, 46, 8, (m, y) => {
    const colour = m.better > 70 ? green : m.better > 35 ? amber : red;
    return [
      text(4, y + 21, m.title, 18, ink(), "start", 600),
      text(520, y + 21, m.value, 18, ink(), "end", 700),
      text(696, y + 21, `better than ${Math.round(m.better)}%`, 15, colour, "end", 600),
      box(4, y + 30, W - 8, 8, track(), 4),
      box(4, y + 30, (W - 8) * Math.max(0.02, m.better / 100), 8, colour, 4),
    ];
  });

export const drawPlayerMatches = (list: PlayerMatch[], images: Images) =>
  rows("Matches", list, 50, 7, ({ fixture: f, teamId, ...m }, y) => {
    const home = f.home.id === String(teamId);
    const [a, b] = (f.status.scoreStr ?? "0 - 0").split(" - ").map(Number);
    const ahead = home ? a - b : b - a;
    const other = home ? f.away : f.home;
    const did = [m.goals && `${m.goals} G`, m.assists && `${m.assists} A`].filter(Boolean).join("  ");
    return [
      box(0, y + 2, W, 46, panel(), 10),
      text(14, y + 32, day(f.status.utcTime), 15, muted(), "start"),
      picture(images, smallCrest(other.id), 134, y + 9, 32),
      text(178, y + 32, `${home ? "v" : "at"} ${cut(other.name, 17)}`, 18, ink(), "start", 600),
      box(372, y + 10, 72, 30, resultColour[ahead > 0 ? "W" : ahead < 0 ? "L" : "D"], 8),
      text(408, y + 31, f.status.scoreStr ?? "", 16, "#ffffff", "middle", 700),
      text(500, y + 32, did, 17, ink(), "middle", 700),
      text(612, y + 32, m.minutes ? `${m.minutes}'` : "unused", 15, muted(), "end"),
      m.rating ? box(628, y + 10, 58, 30, m.rating >= 7 ? green : m.rating >= 5 ? "#e08a1e" : red, 8) : "",
      m.rating ? text(657, y + 31, m.rating.toFixed(1), 17, "#ffffff", "middle", 700) : "",
    ];
  });

// The last 38 metres of the pitch, attacking upwards. FotMob measures y from the right touchline.
export function drawPlayerShots(shots: Shot[], colour: string | undefined): string {
  const scale = W / 68;
  const height = Math.round(38 * scale);
  const fill = isHex(colour) ? colour : "#3987e5";
  const stroke = `fill="none" stroke="#ffffff" stroke-opacity="0.45" stroke-width="2"`;
  const area = (depth: number, width: number) => `<rect x="${W / 2 - (width * scale) / 2}" y="8" width="${width * scale}" height="${depth * scale}" ${stroke}/>`;
  const goalsLast = [...shots].sort((a, b) => Number(a.eventType === "Goal") - Number(b.eventType === "Goal"));
  return image("Shots", height, [
    box(0, 0, W, height, "#2c6e49", 10),
    `<rect x="8" y="8" width="${W - 16}" height="${height}" ${stroke}/>`,
    area(16.5, 40.3),
    area(5.5, 18.3),
    `<rect x="${W / 2 - 3.66 * scale}" y="2" width="${7.32 * scale}" height="6" fill="#ffffff"/>`,
    ...goalsLast.map((s) => {
      const goal = s.eventType === "Goal";
      const [x, y] = [W - s.y * scale, Math.min(height - 10, 8 + (105 - s.x) * scale)];
      const r = 6 + Math.sqrt(s.expectedGoals ?? 0) * 22;
      return `<circle cx="${x}" cy="${y}" r="${r}" fill="${goal ? fill : "#ffffff"}" fill-opacity="${goal ? 1 : 0.35}" stroke="#ffffff" stroke-width="${goal ? 4 : 1.5}"/>`;
    }),
  ]);
}

export function drawWorth(values: Worth[], colour?: string): string {
  if (values.length < 2) return "";
  const line = isHex(colour) ? colour : "#3987e5";
  const [first, last] = [values[0].at, values[values.length - 1].at].map((v) => Date.parse(v));
  const top = Math.max(...values.map((v) => v.value));
  const x = (at: string) => 30 + ((Date.parse(at) - first) / (last - first || 1)) * (W - 60);
  const y = (value: number) => 230 - (value / top) * 180;
  const points = values.map((v) => `${x(v.at)},${y(v.value)}`).join(" ");
  const peak = values.find((v) => v.value === top) ?? values[0];
  const now = values[values.length - 1];
  const inside = (at: number) => Math.min(W - 60, Math.max(60, at));
  const years = [...new Set(values.map((v) => v.at.slice(0, 4)))].slice(1);
  const step = Math.ceil(years.length / 8);
  return image("Market value", 270, [
    box(0, 0, W, 270, panel()),
    `<polygon points="30,230 ${points} ${W - 30},230" fill="${line}" fill-opacity="0.25"/>`,
    `<polyline points="${points}" fill="none" stroke="${line}" stroke-width="3"/>`,
    ...years.filter((_, i) => i % step === 0).map((year) => text(x(`${year}-01-01`), 256, year, 14, muted())),
    `<circle cx="${x(peak.at)}" cy="${y(peak.value)}" r="6" fill="${ink()}"/>`,
    text(inside(x(peak.at)), y(peak.value) - 14, `${euros(peak.value)} at most`, 16, ink(), "middle", 700),
    ...(now === peak
      ? []
      : [`<circle cx="${x(now.at)}" cy="${y(now.value)}" r="6" fill="${ink()}"/>`, text(W - 24, Math.min(222, y(now.value) + 26), `${euros(now.value)} now`, 16, ink(), "end", 700)]),
  ]);
}

export const drawCareer = (seasons: CareerSeason[], images: Images) =>
  rows(
    "Career",
    seasons,
    46,
    8,
    (s, y) => [
      box(0, y + 2, W, 42, panel(), 10),
      text(14, y + 29, s.season, 16, muted(), "start"),
      picture(images, smallCrest(s.teamId), 116, y + 8, 30),
      text(158, y + 30, cut(s.team, 24), 18, ink(), "start", 600),
      ...[s.matches, s.goals, s.assists].map((value, i) => text(450 + i * 62, y + 30, value, 18, ink(), "middle", 600)),
      text(660, y + 30, s.rating ?? "", 18, ink(), "middle", 700),
    ],
    [...["Games", "Goals", "Assists"].map((label, i) => text(450 + i * 62, 19, label, 14, muted())), text(660, 19, "Rating", 14, muted())],
  );

export const drawJobs = (jobs: CoachJob[], images: Images) =>
  rows("As a manager", jobs, 58, 6, (j, y) => {
    const width = 240;
    const [won, drawn] = [j.won / j.matches, j.drawn / j.matches].map((share) => share * width);
    return [
      box(0, y + 2, W, 54, panel(), 10),
      picture(images, smallCrest(j.teamId), 14, y + 12, 34),
      text(62, y + 27, cut(j.team, 26), 18, ink(), "start", 700),
      text(62, y + 47, [j.years, `${j.matches} games`].filter(Boolean).join(", "), 14, muted(), "start"),
      text(446 + width / 2, y + 26, `${j.won} won, ${j.drawn} drawn, ${j.lost} lost`, 14, muted()),
      box(446, y + 35, width, 9, red, 4),
      box(446, y + 35, won + drawn, 9, grey, 4),
      box(446, y + 35, won, 9, green, 4),
    ];
  });

