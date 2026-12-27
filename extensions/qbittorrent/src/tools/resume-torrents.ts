import { Tool } from "@vicinae/api";
import { findServer } from "../find-server";
import { act } from "../qbt";

type Input = {
  /** The hashes of the torrents, from List Torrents. */
  hashes: string[];
  /** The server's name. Needed when there is more than one. */
  server?: string;
};

export const confirmation: Tool.Confirmation<Input> = async ({ hashes, server }) => ({
  message: `Resume ${hashes.length} torrent(s) on ${(await findServer(server)).name}?`,
});

export default async function tool({ hashes, server }: Input) {
  if (!hashes.length || !hashes.every((h) => /^[0-9a-f]{40,64}$/i.test(h))) throw new Error("Use hashes from List Torrents");
  const target = await findServer(server);
  await act(target, "resume", hashes);
  return `Resume sent to ${target.name}`;
}
