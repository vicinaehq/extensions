import { Clipboard, getSelectedText, LaunchProps, showHUD } from "@vicinae/api";
import { count } from "./format";
import { linksIn } from "./links";
import { add, lastServer, loadServers, message } from "./qbt";

const quiet = (read: () => Promise<string>) => read().catch(() => "");

export default async function QuickAdd({ arguments: args }: LaunchProps<{ arguments: { link?: string } }>) {
  const typed = args?.link?.trim();
  let links = typed ? linksIn(typed, true) : linksIn(await quiet(getSelectedText));
  if (!typed && !links.length) links = linksIn(await quiet(Clipboard.readText));
  if (!links.length) return void (await showHUD(typed ? "That is not a torrent link" : "No magnet link selected or copied"));
  const server = await lastServer(await loadServers());
  if (!server) return void (await showHUD("Add a server first, in Manage Servers"));
  try {
    await add(server, { links });
    await showHUD(`${count(links.length, "torrent")} sent to ${server.name}`);
  } catch (error) {
    await showHUD(`${server.name}: ${message(error)}`);
  }
}
