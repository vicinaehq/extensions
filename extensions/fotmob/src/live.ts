import { useEffect, useState } from "react";
import type { Fixture, Status } from "./fotmob";

export interface LiveScore {
  home: number;
  away: number;
  // "67", "45+2", "Half Time" or "Finished"
  minute: string;
  period: string;
  at: number;
}

export interface LiveState {
  scores: Record<string, LiveScore>;
  problem?: string;
}

interface Row {
  kickoff: string;
  home: string;
  away: string;
  homeScore: number;
  awayScore: number;
  minute: string;
  period: string;
}

interface Answer {
  at: number;
  matches: Row[];
}

// Our own server asks GOAL API once for everyone, so the extension needs no key.
const server = "https://fotmob-live.h1n054ur.dev/v1/live";
const every = 20_000;
const tooOld = 10 * 60_000;

const filler = new Set(["fc", "afc", "cf", "sc", "ac", "the", "and", "city", "town", "united", "utd", "club"]);
const nicknames: Record<string, string> = { qpr: "queens park rangers", wolves: "wolverhampton wanderers" };
const words = (name: string) =>
  (nicknames[name.toLowerCase()] ?? name)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((w) => (w === "utd" ? "united" : w));

function likeness(a: string, b: string): number {
  const [p, q] = [words(a), words(b)];
  if (p.join(" ") === q.join(" ")) return 3;
  const shared = p.filter((w) => q.includes(w));
  if (shared.some((w) => !filler.has(w))) return 2;
  return 0;
}

// Both teams have to match, and only one candidate may fit. Otherwise FotMob's score stays.
export function pair(fixture: Fixture, rows: Row[]): Row | undefined {
  const kickoff = Date.parse(fixture.status.utcTime);
  const scored = rows
    .filter((r) => Math.abs(Date.parse(r.kickoff) - kickoff) <= 15 * 60_000)
    .map((r) => ({ r, home: likeness(fixture.home.name, r.home), away: likeness(fixture.away.name, r.away) }))
    .filter((s) => s.home && s.away)
    .sort((a, b) => b.home + b.away - (a.home + a.away));
  if (scored.length > 1 && scored[0].home + scored[0].away === scored[1].home + scored[1].away) return undefined;
  return scored[0]?.r;
}

export const canBeLive = (f: Fixture) => {
  const since = Date.now() - Date.parse(f.status.utcTime);
  return since > -60_000 && since < 4 * 3600_000 && !f.status.finished && !f.status.cancelled;
};

let last: Answer | undefined;
let problem: string | undefined;
let loading: Promise<void> | undefined;
let timer: ReturnType<typeof setInterval> | undefined;
const views = new Set<() => void>();

function load() {
  loading ??= (async () => {
    try {
      const response = await fetch(server, { signal: AbortSignal.timeout(10_000) });
      if (!response.ok) throw new Error(`The live score server answered ${response.status}`);
      last = (await response.json()) as Answer;
      problem = Date.now() - last.at > tooOld ? "Live scores are behind, so these are FotMob's" : undefined;
    } catch {
      problem = "Could not reach the live scores, so some can be behind";
    }
  })().finally(() => {
    loading = undefined;
    views.forEach((view) => view());
  });
  return loading;
}

function scoresFor(fixtures: Fixture[]): Record<string, LiveScore> {
  if (!last || Date.now() - last.at > tooOld) return {};
  const { at, matches } = last;
  return Object.fromEntries(
    fixtures.flatMap((f) => {
      const row = pair(f, matches);
      return row ? [[f.id, { home: row.homeScore, away: row.awayScore, minute: row.minute, period: row.period, at }]] : [];
    }),
  );
}

// Every open view shares one timer, and it stops when the last one closes.
function watch(view: () => void) {
  views.add(view);
  timer ??= setInterval(load, every);
  void load();
  return () => {
    views.delete(view);
    if (views.size) return;
    clearInterval(timer);
    timer = undefined;
  };
}

export function useLive(fixtures: Fixture[]): LiveState {
  const [state, setState] = useState<LiveState>({ scores: {} });
  const wanted = fixtures.filter(canBeLive);
  const ids = wanted.map((f) => f.id).sort().join();
  useEffect(() => {
    if (!ids) return setState({ scores: {} });
    const show = () => setState({ scores: scoresFor(wanted), problem });
    show();
    return watch(show);
  }, [ids]);
  return state;
}

export async function liveNow(fixture: Fixture): Promise<LiveScore | undefined> {
  await load();
  return scoresFor([fixture])[fixture.id];
}

export function liveStatus(status: Status, live?: LiveScore): Status {
  if (!live || status.finished) return status;
  const finished = live.period === "FINISHED";
  const minute = live.period === "HALF_TIME" ? "HT" : /^\d/.test(live.minute) ? `${live.minute}'` : live.minute;
  return {
    ...status,
    started: true,
    finished,
    ongoing: !finished,
    scoreStr: `${live.home} - ${live.away}`,
    liveTime: { short: minute, long: minute },
    reason: finished ? { short: "FT", long: "Full-Time" } : status.reason,
  };
}
