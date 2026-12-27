import { loadServers, Server } from "./qbt";

export async function findServer(name?: string): Promise<Server> {
  const servers = await loadServers();
  if (!servers.length) throw new Error("No qBittorrent server is set up yet");
  if (!name && servers.length === 1) return servers[0];
  const found = servers.find((s) => s.name.toLowerCase() === name?.trim().toLowerCase());
  if (!found) throw new Error(`Say which server: ${servers.map((s) => s.name).join(", ")}`);
  return found;
}
