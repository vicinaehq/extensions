import { environment, launchCommand, LaunchType, updateCommandMetadata } from "@vicinae/api";
import { speed } from "./format";
import { loadServers, sync } from "./qbt";

async function describe(): Promise<string> {
  const servers = await loadServers();
  if (!servers.length) return "No servers yet";
  const results = await Promise.allSettled(servers.map((s) => sync(s)));
  let down = 0;
  let up = 0;
  const lost: string[] = [];
  results.forEach((r, i) => {
    if (r.status === "rejected") return lost.push(servers[i].name);
    down += r.value.state.dl_info_speed ?? 0;
    up += r.value.state.up_info_speed ?? 0;
  });
  if (lost.length === servers.length) return "Not connected";
  const speeds = down || up ? `Down ${speed(down)}, up ${speed(up)}` : "Idle";
  return lost.length ? `${speeds}, ${lost.join(", ")} not connected` : speeds;
}

// Runs in the background to keep the subtitle fresh. Opened by hand, it shows the list.
export default async function TransferStatus() {
  await updateCommandMetadata({ subtitle: await describe() });
  if (environment.launchType !== LaunchType.Background) await launchCommand({ name: "torrents", type: LaunchType.UserInitiated });
}
