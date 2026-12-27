import { showToast, Toast } from "@vicinae/api";
import { useCallback, useEffect, useRef, useState } from "react";
import { loadServers, message, QbtError, Server, Snapshot, sync } from "./qbt";

export type Live = { server: Server; data?: Snapshot; error?: QbtError };

// Keeps every server's torrents up to date while a page is open. Each one has its own clock, so a slow
// or dead server never holds up the others.
export function useServers() {
  const [servers, setServers] = useState<Server[]>();
  const [live, setLive] = useState<Record<string, Live>>({});
  const stops = useRef<(() => void)[]>([]);
  const wake = useRef<Record<string, () => void>>({});

  const watch = useCallback((server: Server) => {
    let open = true;
    let turn = 0;
    let timer: ReturnType<typeof setTimeout>;
    let data: Snapshot | undefined;
    const run = async () => {
      const mine = ++turn;
      clearTimeout(timer);
      let wait = 2000;
      try {
        const fresh = await sync(server, data);
        if (!open || mine !== turn) return;
        data = fresh;
        const busy = Object.values(fresh.torrents).some((t) => t.dlspeed || t.upspeed);
        wait = busy ? 1500 : 4000;
        setLive((all) => ({ ...all, [server.id]: { server, data: fresh } }));
      } catch (problem) {
        if (!open || mine !== turn) return;
        const error = problem instanceof QbtError ? problem : new QbtError("other", message(problem));
        data = undefined;
        // A refused sign-in or a ban stays until the person does something about it.
        wait = error.problem === "refused" || error.problem === "banned" ? 0 : 10_000;
        setLive((all) => ({ ...all, [server.id]: { server, error } }));
      }
      if (wait) timer = setTimeout(run, wait);
    };
    run();
    wake.current[server.id] = run;
    return () => {
      open = false;
      clearTimeout(timer);
    };
  }, []);

  const restart = useCallback(async () => {
    stops.current.forEach((stop) => stop());
    const saved = await loadServers();
    wake.current = {};
    setLive({});
    setServers(saved);
    stops.current = saved.map(watch);
  }, [watch]);

  useEffect(() => {
    restart();
    return () => stops.current.forEach((stop) => stop());
  }, [restart]);

  const reload = useCallback((id?: string) => Object.entries(wake.current).forEach(([key, run]) => (!id || key === id) && run()), []);

  return { servers, live: (servers ?? []).map((s) => live[s.id] ?? { server: s }), reload, restart };
}

// Runs an action with a message for the start, the end and any failure.
export async function attempt(title: string, work: () => Promise<string | void>) {
  const toast = await showToast({ style: Toast.Style.Animated, title });
  try {
    const result = await work();
    toast.style = Toast.Style.Success;
    if (result) toast.title = result;
  } catch (error) {
    toast.style = Toast.Style.Failure;
    toast.title = message(error);
  }
}
