import { Tool } from "@vicinae/api";
import { add, linksIn } from "../mdm";

type Input = {
  /** The web, FTP or magnet link to download. */
  url: string;
  /** File name to save it under. Leave out to keep the site's name. */
  name?: string;
  /** True to leave it waiting in the main queue instead of starting it. */
  later?: boolean;
};

export const confirmation: Tool.Confirmation<Input> = async ({ url, name }) => ({
  message: "Add this download?",
  info: [
    { name: "Link", value: url },
    { name: "File name", value: name },
  ],
});

export default async function tool({ url, name, later }: Input) {
  const [link] = linksIn(url);
  if (!link) throw new Error("Not a web, FTP or magnet link");
  await add({ url: link, name, later });
  return later ? "Added to the queue" : "Download started";
}
