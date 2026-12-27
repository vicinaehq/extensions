import { Tool } from "@vicinae/api";
import { findServer } from "../find-server";
import { linksIn } from "../links";
import { add } from "../qbt";

type Input = {
  /** The magnet link, info hash or .torrent web link. */
  link: string;
  /** The server's name. Needed when there is more than one. */
  server?: string;
  /** True to add it paused. */
  paused?: boolean;
};

export const confirmation: Tool.Confirmation<Input> = async ({ link, server }) => ({
  message: "Add this torrent?",
  info: [
    { name: "Link", value: link },
    { name: "Server", value: (await findServer(server)).name },
  ],
});

export default async function tool({ link, server, paused }: Input) {
  const links = linksIn(link, true);
  if (!links.length) throw new Error("Not a magnet or torrent link");
  const target = await findServer(server);
  await add(target, { links, paused });
  return `Sent to ${target.name}`;
}
