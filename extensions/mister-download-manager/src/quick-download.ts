import { Clipboard, getSelectedText, LaunchProps, showHUD } from "@vicinae/api";
import { count, host } from "./format";
import { add, linksIn, message, ready } from "./mdm";

const quiet = (read: () => Promise<string>) => read().catch(() => "");

export default async function QuickDownload({ arguments: args }: LaunchProps<{ arguments: { url?: string } }>) {
  const typed = args?.url?.trim();
  let links = typed ? linksIn(typed) : linksIn(await quiet(getSelectedText));
  if (!typed && links.length === 0) links = linksIn(await quiet(Clipboard.readText));
  if (links.length === 0) return void (await showHUD(typed ? "That is not a link" : "No link selected or copied"));
  try {
    for (const url of links) await ready(() => add({ url }));
    await showHUD(links.length === 1 ? `Downloading from ${host(links[0])}` : `${count(links.length, "download")} started`);
  } catch (error) {
    await showHUD(message(error));
  }
}
