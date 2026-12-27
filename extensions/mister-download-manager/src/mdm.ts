import { confirmAlert, getApplications, getPreferenceValues, showToast, Toast } from "@vicinae/api";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createConnection } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";

export type Status = "Queued" | "Downloading" | "Stopped" | "Complete" | "Error";

export type Download = {
  id: number;
  file: string;
  url: string;
  path: string;
  status: Status;
  size?: number | null;
  downloaded: number;
  speed: number;
  left?: number | null;
  error?: string | null;
  exists?: boolean | null;
  kind?: "video" | "torrent" | "gallery" | null;
  category?: string;
  added?: string | null;
  finished?: number | null;
  redownload?: boolean;
};
export type Queue = { name: string; running: boolean; ids: number[] };
export type Category = { key: string; name: string };
export type Listing = { downloads: Download[]; queues: Queue[]; categories: Category[]; speed: number; free?: number | null };
export type Outcome = { done: number[]; skipped: { id: number; why: string }[] };
export type NewDownload = { url: string; dir?: string; name?: string; category?: string; queue?: string; later?: boolean };

export type Problem = "closed" | "api-off" | "other";
export class MdmError extends Error {
  constructor(
    message: string,
    readonly problem: Problem = "other",
  ) {
    super(message);
  }
}
export const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const expand = (path: string) => path.trim().replace(/^~(?=[\\/]|$)/, homedir());

function dataFolder(): string {
  const { dataFolder } = getPreferenceValues<{ dataFolder?: string }>();
  if (dataFolder?.trim()) return expand(dataFolder);
  if (process.platform === "win32") return join(process.env.APPDATA ?? join(homedir(), "AppData", "Roaming"), "misterdownloadmanager");
  if (process.platform === "darwin") return join(homedir(), "Library", "Application Support", "misterdownloadmanager");
  return join(process.env.XDG_DATA_HOME || join(homedir(), ".local", "share"), "misterdownloadmanager");
}

const closed = () => new MdmError("Mister Download Manager is not running", "closed");

// The port and token change at every start, so they are read for each request.
async function address(): Promise<{ port: number; token: string }> {
  try {
    const { port, token } = JSON.parse(await readFile(join(dataFolder(), "ipc.json"), "utf8"));
    if (port && token) return { port, token };
  } catch {
    // no file, or it is being written: MDM is closed or still starting
  }
  throw closed();
}

async function exchange(request: object): Promise<string> {
  const { port, token } = await address();
  return new Promise((resolve, reject) => {
    const socket = createConnection({ host: "127.0.0.1", port });
    let answer = "";
    socket.setEncoding("utf8");
    socket.setTimeout(8000, () => socket.destroy(new MdmError("Mister Download Manager did not answer")));
    socket.on("connect", () => socket.write(`${JSON.stringify({ ...request, token })}\n`));
    socket.on("data", (chunk) => {
      answer += chunk;
      if (answer.endsWith("\n")) socket.end();
    });
    socket.on("error", (error: NodeJS.ErrnoException) => reject(error.code === "ECONNREFUSED" ? closed() : error));
    socket.on("close", () => (answer ? resolve(answer.trim()) : reject(closed())));
  });
}

async function ask(request: object): Promise<string> {
  for (let attempt = 1; ; attempt++) {
    const answer = await exchange(request);
    if (!["busy", "timeout", "denied"].includes(answer)) return answer;
    if (attempt === 4)
      throw new MdmError(answer === "denied" ? "Mister Download Manager refused the connection" : "Mister Download Manager is busy, try again");
    await wait(300 * attempt);
  }
}

async function question<T>(request: object): Promise<T> {
  const text = await ask(request);
  let answer: T & { error?: string; code?: string };
  try {
    answer = JSON.parse(text);
  } catch {
    throw new MdmError(`Unexpected answer: ${text.slice(0, 80)}`);
  }
  if (answer.error) {
    if (answer.code === "api-off") throw new MdmError("Mister Download Manager's automation API is off", "api-off");
    throw new MdmError(answer.error);
  }
  return answer;
}

async function command(request: object) {
  const answer = await ask(request);
  if (answer === "ok") return;
  try {
    const { error } = JSON.parse(answer);
    if (error) throw new MdmError(error);
  } catch (error) {
    if (error instanceof MdmError) throw error;
    throw new MdmError(`Unexpected answer: ${answer.slice(0, 80)}`);
  }
}

export const list = () => question<Listing>({ query: "list" });
export const act = (action: "pause" | "start" | "remove" | "delete", ids: number[]) => question<Outcome>({ action, ids });
export const setQueue = (queue: string, running: boolean) => command({ action: running ? "start_queue" : "stop_queue", queue });
export const switchApiOn = () => question<{ api: boolean }>({ api: true });

// The same id goes out on every retry, so a slow answer can't add the download twice.
export const add = (download: NewDownload) => command({ ...download, silent: true, id: randomUUID() });

// MDM refuses to remove a running download, so it is paused first.
export async function drop(download: Download, withFile: boolean): Promise<Outcome> {
  if (download.status === "Downloading") {
    await act("pause", [download.id]);
    for (let i = 0; i < 20; i++) {
      await wait(150);
      if ((await list()).downloads.find((d) => d.id === download.id)?.status !== "Downloading") break;
    }
  }
  return act(withFile ? "delete" : "remove", [download.id]);
}

const linkPattern = /^(https?:\/\/[^\s/]+|ftps?:\/\/[^\s/]+|magnet:\?)\S*$/i;

// Drops the punctuation around a link in a sentence, but keeps a bracket that belongs to it.
function trim(part: string): string {
  const link = part.replace(/^[<("']+/, "").replace(/[>"',]+$/, "");
  return link.endsWith(")") && !link.includes("(") ? link.replace(/\)+$/, "") : link;
}

// MDM answers "ok" to anything, so links are checked here.
export function linksIn(text: string): string[] {
  const links = text
    .split(/\s+/)
    .map(trim)
    .filter((part) => linkPattern.test(part));
  return [...new Set(links)];
}

const run = ([program, ...args]: string[]) =>
  new Promise<boolean>((resolve) => {
    const child = spawn(program, args, { detached: true, stdio: "ignore" });
    child.on("error", () => resolve(false));
    child.on("exit", (code) => resolve(code === 0 || program === "explorer.exe"));
    child.unref();
    setTimeout(() => resolve(true), 1500);
  });

async function launchers(): Promise<string[][]> {
  const { appPath } = getPreferenceValues<{ appPath?: string }>();
  if (appPath?.trim()) {
    const path = expand(appPath);
    return process.platform === "darwin" && path.endsWith(".app") ? [["open", path]] : [[path]];
  }
  if (process.platform === "darwin") return [["open", "-a", "Mister Download Manager"]];
  const found = (await getApplications()).find((app) => /mister ?download ?manager/i.test(`${app.name} ${app.id}`));
  if (process.platform === "win32") return found ? [["explorer.exe", found.path]] : [];
  return [...(found ? [["gio", "launch", found.path]] : []), ["misterdownloadmanager"]];
}

// Opens MDM. When it is already running, this brings its window up.
export async function openMdm() {
  for (const launcher of await launchers()) {
    // Its own systemd scope, so restarting Vicinae doesn't close MDM and its downloads.
    if (process.platform === "linux" && (await run(["systemd-run", "--user", "--scope", "--collect", "--quiet", ...launcher]))) return;
    if (await run(launcher)) return;
  }
  throw new MdmError("Mister Download Manager was not found. Install it, or set its path in the extension settings.");
}

async function isRunning() {
  try {
    await exchange({ query: "list" });
    return true;
  } catch {
    return false;
  }
}

export async function startMdm() {
  if (await isRunning()) return;
  await openMdm();
  for (let i = 0; i < 60; i++) {
    await wait(500);
    if (await isRunning()) return;
  }
  throw new MdmError("Mister Download Manager did not start");
}

export async function offerApi(): Promise<boolean> {
  const agreed = await confirmAlert({
    title: "Switch on MDM's automation API?",
    message:
      "The list and the pause, resume and queue controls need it. It only answers programs on this computer that can read MDM's token. You can switch it off again in MDM's options.",
    primaryAction: { title: "Switch On" },
  });
  if (agreed) await switchApiOn();
  return agreed;
}

// For commands without a view: starts MDM and offers the API when either is missing.
export async function ready<T>(work: () => Promise<T>): Promise<T | undefined> {
  for (;;) {
    try {
      return await work();
    } catch (error) {
      if (!(error instanceof MdmError) || error.problem === "other") throw error;
      if (error.problem === "closed") {
        await showToast({ style: Toast.Style.Animated, title: "Starting Mister Download Manager" });
        await startMdm();
      } else if (!(await offerApi())) return undefined;
    }
  }
}

// How far each connection got, from the file MDM keeps beside an unfinished download. Only the byte positions are used.
export async function segmentsOf(download: Download): Promise<{ start: number; cursor: number; end: number }[]> {
  if (download.status === "Complete" || download.status === "Queued") return [];
  try {
    const { segments } = JSON.parse(await readFile(`${download.path}.mdm.json`, "utf8"));
    return Array.isArray(segments) ? segments.filter((s) => [s?.start, s?.cursor, s?.end].every(Number.isFinite)) : [];
  } catch {
    return [];
  }
}
