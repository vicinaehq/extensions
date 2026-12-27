import { environment } from "@vicinae/api";
import type { LineupPlayer, LineupTeam, Match, Shot, Zones } from "./fotmob";

export const W = 700;
const esc = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export const dark = () => environment.appearance !== "light";
export const ink = () => (dark() ? "#f0efec" : "#16181d");
export const muted = () => (dark() ? "#a5a8ae" : "#5b5f66");
export const track = () => (dark() ? "#3a3d44" : "#d9dbe0");

export const text = (x: number, y: number, value: string, size: number, fill: string, anchor = "middle", weight = 400) =>
  `<text x="${x}" y="${y}" font-family="sans-serif" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}">${esc(value)}</text>`;

export const image = (alt: string, height: number, body: string[]) => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${height}" viewBox="0 0 ${W} ${height}">${body.join("")}</svg>`;
  return `![${alt}](data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")})`;
};

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const distance = (a: string, b: string) => {
  const [p, q] = [channels(a), channels(b)];
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
};
export const isHex = (value?: string): value is string => /^#[0-9a-f]{6}$/i.test(value ?? "");

export function colours(match: Match): [string, string] {
  const set = match.general.teamColors?.[dark() ? "darkMode" : "lightMode"];
  const home = isHex(set?.home) ? set.home : "#3987e5";
  const away = isHex(set?.away) ? set.away : "#d95926";
  return [home, distance(home, away) < 60 ? "#d9a326" : away];
}

export const onColour = (hex: string) => {
  const [r, g, b] = channels(hex);
  return r * 0.299 + g * 0.587 + b * 0.114 > 150 ? "#16181d" : "#ffffff";
};

const line = `fill="none" stroke="#ffffff" stroke-opacity="0.45" stroke-width="2"`;

function pitch(height: number): string[] {
  const m = 8;
  const [w, h] = [W - 2 * m, height - 2 * m];
  const [sx, sy] = [w / 105, h / 68];
  const box = (depth: number, width: number) => {
    const [bw, bh, y] = [depth * sx, width * sy, height / 2 - (width * sy) / 2];
    return (
      `<rect x="${m}" y="${y}" width="${bw}" height="${bh}" ${line}/>` +
      `<rect x="${W - m - bw}" y="${y}" width="${bw}" height="${bh}" ${line}/>`
    );
  };
  return [
    `<rect width="${W}" height="${height}" rx="10" fill="#2c6e49"/>`,
    `<rect x="${m}" y="${m}" width="${w}" height="${h}" ${line}/>`,
    `<line x1="${W / 2}" y1="${m}" x2="${W / 2}" y2="${height - m}" ${line}/>`,
    `<circle cx="${W / 2}" cy="${height / 2}" r="${9.15 * sy}" ${line}/>`,
    box(16.5, 40.3),
    box(5.5, 18.3),
  ];
}

const ratingColour = (rating: number) => (rating >= 7 ? "#2fb36a" : rating >= 5 ? "#e08a1e" : "#d64545");
const shortName = (p: LineupPlayer) => {
  // some pages only give the full name
  const name = p.lastName || p.name.split(" ").slice(1).join(" ") || p.name;
  return name.length > 15 ? `${name.slice(0, 14)}…` : name;
};

export function drawLineup(team: LineupTeam, colour: string): string {
  const height = 400;
  const body = pitch(height);
  for (const p of team.starters ?? []) {
    if (!p.horizontalLayout) continue;
    const x = 55 + ((p.horizontalLayout.x - 0.1) / 0.77) * (W - 140);
    const y = 12 + p.horizontalLayout.y * (height - 44);
    const { rating, events = [], substitutionEvents = [] } = p.performance ?? {};
    const goals = events.filter((e) => e.type === "goal").length;
    body.push(
      `<circle cx="${x}" cy="${y}" r="19" fill="${colour}" stroke="#ffffff" stroke-width="2"/>`,
      text(x, y + 6, p.shirtNumber ?? "", 17, onColour(colour), "middle", 700),
      text(x, y + 38, shortName(p) + (p.isCaptain ? " (c)" : ""), 16, "#ffffff", "middle", 600),
    );
    if (rating) {
      body.push(
        `<rect x="${x + 12}" y="${y - 27}" width="36" height="20" rx="6" fill="${ratingColour(rating)}"/>`,
        text(x + 30, y - 12, rating.toFixed(1), 15, "#ffffff", "middle", 700),
      );
    }
    const cards = events.filter((e) => /card/i.test(e.type));
    if (cards.length) {
      const red = cards.some((e) => /red|secondYellow/i.test(e.type));
      body.push(`<rect x="${x - 32}" y="${y - 22}" width="10" height="15" rx="2" fill="${red ? "#d64545" : "#f2c230"}"/>`);
    }
    if (goals) {
      body.push(
        `<circle cx="${x - 26}" cy="${y + 10}" r="9" fill="#ffffff"/>`,
        text(x - 26, y + 15, goals > 1 ? String(goals) : "G", 13, "#16181d", "middle", 700),
      );
    }
    const off = substitutionEvents.find((e) => e.type === "subOut");
    if (off) body.push(text(x + 24, y + 13, `${off.time}'`, 14, "#ffd3d3", "start", 600));
  }
  return image(`${team.name} line-up`, height, body);
}

export function drawShots(match: Match, only?: Shot): string {
  const height = 400;
  const [home, away] = colours(match);
  const body = pitch(height);
  const homeId = match.header.teams[0].id;
  // FotMob measures y from the attacking side's right touchline
  const spot = (s: Shot) => {
    const [px, py] = [8 + (s.x / 105) * (W - 16), height - 8 - (s.y / 68) * (height - 16)];
    return s.teamId === homeId ? [px, py] : [W - px, height - py];
  };
  const shots = match.shots.filter((s) => !s.isOwnGoal);
  // goals go last so nothing covers them
  for (const s of [...shots].sort((a, b) => Number(a.eventType === "Goal") - Number(b.eventType === "Goal"))) {
    const [x, y] = spot(s);
    const colour = s.teamId === homeId ? home : away;
    const goal = s.eventType === "Goal";
    const r = 6 + Math.sqrt(s.expectedGoals ?? 0) * 22;
    const faded = only && only.id !== s.id ? 0.2 : 1;
    body.push(
      `<circle cx="${x}" cy="${y}" r="${r}" fill="${colour}" fill-opacity="${(goal ? 1 : 0.75) * faded}" stroke="#ffffff" stroke-opacity="${(goal ? 1 : 0.55) * faded}" stroke-width="${goal ? 4 : 1.5}"/>`,
    );
    if (goal && !only) body.push(text(x, y - r - 6, `${s.playerName.split(" ").pop()} ${s.min}'`, 15, "#ffffff", "middle", 700));
  }
  body.push(
    text(22, 32, `‹ ${match.header.teams[1].name}`, 16, "#ffffff", "start", 600),
    text(W - 22, 32, `${match.header.teams[0].name} ›`, 16, "#ffffff", "end", 600),
  );
  return image("Shot map", height, body);
}

export function drawMomentum(match: Match): string {
  const data = match.momentum;
  if (data.length < 2) return "";
  const height = 170;
  const mid = 85;
  const [home, away] = colours(match);
  const end = Math.max(90, data[data.length - 1].minute);
  const at = (minute: number) => 10 + (minute / end) * (W - 20);
  const bar = Math.max(2, (W - 20) / end - 1.5);
  const body = data
    .filter((d) => d.value)
    .map((d) => {
      const h = (Math.min(100, Math.abs(d.value)) / 100) * 55;
      return `<rect x="${at(d.minute) - bar / 2}" y="${d.value > 0 ? mid - h : mid}" width="${bar}" height="${h}" fill="${d.value > 0 ? home : away}"/>`;
    });
  body.push(
    `<line x1="10" y1="${mid}" x2="${W - 10}" y2="${mid}" stroke="${track()}" stroke-width="1.5"/>`,
    `<line x1="${at(45)}" y1="22" x2="${at(45)}" y2="148" stroke="${muted()}" stroke-dasharray="4 4"/>`,
    text(at(45), 166, "HT", 14, muted()),
  );
  for (const e of match.events.filter((e) => e.type === "Goal")) {
    const x = at(e.time);
    const y = e.isHome ? 14 : 158;
    body.push(
      `<line x1="${x}" y1="${mid}" x2="${x}" y2="${y}" stroke="${ink()}" stroke-opacity="0.5"/>`,
      `<circle cx="${x}" cy="${y}" r="10" fill="${ink()}"/>`,
      text(x, y + 5, "G", 13, dark() ? "#16181d" : "#ffffff", "middle", 700),
    );
  }
  return image("Momentum", height, body);
}

export interface Bar {
  title: string;
  labels: [string, string];
  values: [number, number];
}

export function drawBars(match: Match, bars: Bar[], alt: string): string {
  // Vicinae shrinks tall pictures, so long lists are split
  if (bars.length > 6) {
    const half = Math.ceil(bars.length / 2);
    return `${drawBars(match, bars.slice(0, half), alt)}\n\n${drawBars(match, bars.slice(half), alt)}`;
  }
  const [home, away] = colours(match);
  const row = 46;
  const body = bars.flatMap(({ title, labels, values }, i) => {
    const y = i * row;
    const sum = values[0] + values[1];
    const share = sum ? values[0] / sum : 0.5;
    const width = W - 24;
    const cut = Math.round(share * width);
    const shape = (x: number, w: number, fill: string) =>
      w > 0 ? `<rect x="${x}" y="${y + 28}" width="${w}" height="9" rx="4" fill="${fill}"/>` : "";
    return [
      text(10, y + 20, labels[0], 18, ink(), "start", 700),
      text(W / 2, y + 20, title, 17, muted()),
      text(W - 10, y + 20, labels[1], 18, ink(), "end", 700),
      shape(10, sum ? cut : width / 2, sum ? home : track()),
      shape(14 + (sum ? cut : width / 2), sum ? width - cut : width / 2, sum ? away : track()),
    ];
  });
  return image(alt, bars.length * row, body);
}

export function drawZones(match: Match): string {
  if (!match.zones) return "";
  const teams = match.header.teams;
  const [home, away] = colours(match);
  const height = 190;
  const half = (x: number, name: string, zones: Zones, colour: string) => {
    const sides: [string, number][] = [
      ["Left", zones.left],
      ["Centre", zones.center],
      ["Right", zones.right],
    ];
    const top = Math.max(...sides.map(([, v]) => v));
    return [
      text(x + 165, 20, name, 17, ink(), "middle", 700),
      ...sides.flatMap(([label, value], i) => {
        const y = 32 + i * 52;
        const w = 90 + (value / 100) * 230;
        return [
          `<path d="M${x},${y} H${x + w - 20} L${x + w},${y + 22} L${x + w - 20},${y + 44} H${x} Z" fill="${colour}" fill-opacity="${value === top ? 1 : 0.55}" stroke="${track()}"/>`,
          text(x + 12, y + 29, `${label} ${value}%`, 17, value === top ? onColour(colour) : ink(), "start", 700),
        ];
      }),
    ];
  };
  return image("Attack direction", height, [
    ...half(10, teams[0].name, match.zones.home.total, home),
    ...half(360, teams[1].name, match.zones.away.total, away),
  ]);
}
