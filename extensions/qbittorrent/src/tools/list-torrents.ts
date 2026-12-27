import { look, percent } from "../format";
import { loadServers, message, sync } from "../qbt";

type Input = {
  /** Only torrents whose name contains this text. */
  search?: string;
};

export default async function tool({ search }: Input) {
  const wanted = search?.toLowerCase();
  const servers = await loadServers();
  return Promise.all(
    servers.map(async (server) => {
      try {
        const all = Object.values((await sync(server)).torrents).filter((t) => !wanted || t.name.toLowerCase().includes(wanted));
        const torrents = all
          .sort((a, b) => b.added_on - a.added_on)
          .slice(0, 40)
          .map((t) => ({ hash: t.hash, name: t.name, status: look(t).label, percent: percent(t), size: t.size, down: t.dlspeed, up: t.upspeed }));
        return { server: server.name, total: all.length, torrents };
      } catch (error) {
        return { server: server.name, error: message(error) };
      }
    }),
  );
}
