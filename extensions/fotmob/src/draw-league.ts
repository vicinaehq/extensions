import { image, ink, isHex, muted, onColour, text, W } from "./draw";
import { box, cut, day, green, isPlaying, Meet, panel, picture, rows } from "./draw-team";
import type { Fixture, League, Move, Tie, Winner } from "./fotmob";
import { leagueLogo, statusText } from "./fotmob";
import { Images, smallCrest } from "./images";

export function drawLeague(league: League, images: Images): string {
  const colour = isHex(league.colour) ? league.colour : "#3987e5";
  const on = onColour(colour);
  const leader = league.tables.length === 1 ? league.tables[0].rows[0] : undefined;
  const [last] = league.winners;
  const played = league.fixtures.filter((f) => f.status.finished).length;
  const cards: [string, string, number?][] = [];
  if (leader?.played) cards.push([leader.name, `top on ${leader.points} points`, leader.id]);
  if (last) cards.push([last.winner.name, `won in ${last.season}`, last.winner.id]);
  if (league.fixtures.length) cards.push([`${played} of ${league.fixtures.length}`, "matches played"]);
  const width = (W - 8 * (cards.length - 1)) / Math.max(1, cards.length);
  return image(league.name, cards.length ? 176 : 104, [
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${colour}"/><stop offset="1" stop-color="${colour}" stop-opacity="0.55"/></linearGradient></defs>`,
    box(0, 0, W, 104, "url(#g)", 16),
    box(18, 14, 76, 76, "#ffffff", 14),
    picture(images, leagueLogo(league.id, "light"), 26, 22, 60),
    text(114, 52, cut(league.name, 26), 34, on, "start", 700),
    text(114, 82, league.season, 18, on, "start"),
    ...cards.flatMap(([title, note, team], i) => {
      const x = i * (width + 8);
      const left = team ? 58 : 18;
      return [
        box(x, 114, width, 62, panel()),
        team ? picture(images, smallCrest(team), x + 12, 128, 34) : "",
        text(x + left, 141, cut(title, 16), 18, ink(), "start", 700),
        text(x + left, 163, note, 14, muted(), "start"),
      ];
    }),
  ]);
}

export const fixtureRow = (f: Fixture): Meet => ({
  home: f.home,
  away: f.away,
  score: f.status.scoreStr ?? statusText(f.status),
  note: isPlaying(f) ? statusText(f.status) : day(f.status.utcTime),
  result: isPlaying(f) ? "W" : undefined,
});

const undecided = { id: 0, name: "To be decided" };

export const tieRow = (tie: Tie): Meet => ({
  home: tie.home ?? undecided,
  away: tie.away ?? undecided,
  score: tie.score ?? "v",
  note: tie.note ?? "",
});

export const drawMoves = (moves: Move[], images: Images) =>
  rows("Transfers", moves, 58, 6, (m, y) => [
    box(0, y + 2, W, 54, panel(), 10),
    text(14, y + 28, cut(m.name, 24), 18, ink(), "start", 700),
    text(14, y + 47, day(m.at), 13, muted(), "start"),
    picture(images, smallCrest(m.from.id), 262, y + 14, 30),
    text(306, y + 36, "→", 20, muted()),
    picture(images, smallCrest(m.to.id), 322, y + 14, 30),
    text(364, y + 36, cut(`${m.from.name} to ${m.to.name}`, 25), 15, muted(), "start"),
    text(686, y + 36, m.fee ?? "", 16, m.fee?.startsWith("€") ? green : muted(), "end", 600),
  ]);

export const drawWinners = (winners: Winner[], images: Images) =>
  rows("Winners", winners, 46, 8, (w, y) => [
    box(0, y + 2, W, 42, panel(), 10),
    text(14, y + 29, w.season, 16, muted(), "start"),
    picture(images, smallCrest(w.winner.id), 130, y + 8, 30),
    text(174, y + 30, cut(w.winner.name, 26), 18, ink(), "start", 700),
    text(686, y + 29, w.second ? `ahead of ${cut(w.second, 24)}` : "", 15, muted(), "end"),
  ]);
