import { LocalStorage } from "@vicinae/api";
import { useEffect, useState } from "react";

export interface Followed {
  type: "team" | "league";
  id: number;
  name: string;
}

export interface Following {
  // always one of the teams below
  myTeam: number;
  teams: Followed[];
  leagues: Followed[];
}

const initial: Following = {
  myTeam: 10260,
  teams: [{ type: "team", id: 10260, name: "Manchester United" }],
  leagues: [
    { type: "league", id: 47, name: "Premier League" },
    { type: "league", id: 42, name: "Champions League" },
    { type: "league", id: 73, name: "Europa League" },
  ],
};

const listeners = new Set<(following: Following) => void>();

export async function readFollowing(): Promise<Following> {
  const text = await LocalStorage.getItem<string>("following");
  return text ? (JSON.parse(text) as Following) : initial;
}

// one change at a time, each on top of what is stored
let queue: Promise<unknown> = Promise.resolve();
function change(edit: (following: Following) => Following): Promise<void> {
  const next = queue.then(async () => {
    const following = edit(await readFollowing());
    await LocalStorage.setItem("following", JSON.stringify(following));
    listeners.forEach((tell) => tell(following));
  });
  queue = next.catch(() => undefined);
  return next;
}

const listOf = (item: Followed) => (item.type === "team" ? "teams" : "leagues");
const without = (list: Followed[], id: number) => list.filter((f) => f.id !== id);

export const isFollowed = (following: Following, item: Followed) => following[listOf(item)].some((f) => f.id === item.id);

export const follow = (item: Followed) =>
  change((f) => (isFollowed(f, item) ? f : { ...f, [listOf(item)]: [...f[listOf(item)], item] }));

export const unfollow = (item: Followed) =>
  change((f) => (item.type === "team" && f.myTeam === item.id ? f : { ...f, [listOf(item)]: without(f[listOf(item)], item.id) }));

export const makeMyTeam = (item: Followed) =>
  change((f) => ({ ...f, myTeam: item.id, teams: [item, ...without(f.teams, item.id)] }));

export const move = (item: Followed, by: -1 | 1) =>
  change((f) => {
    const list = [...f[listOf(item)]];
    const from = list.findIndex((x) => x.id === item.id);
    const to = from + by;
    if (from < 0 || to < 0 || to >= list.length) return f;
    [list[from], list[to]] = [list[to], list[from]];
    return { ...f, [listOf(item)]: list };
  });

export function useFollowing(): Following | undefined {
  const [following, setFollowing] = useState<Following>();
  useEffect(() => {
    let current = true;
    listeners.add(setFollowing);
    readFollowing()
      .catch(() => initial)
      .then((f) => current && setFollowing(f));
    return () => {
      current = false;
      listeners.delete(setFollowing);
    };
  }, []);
  return following;
}
