import { LocalStorage } from "@vicinae/api";
import { randomUUID } from "node:crypto";
import { openAsBlob } from "node:fs";
import { basename } from "node:path";

export type Auth = "key" | "password" | "none";
export type Server = {
  id: string;
  name: string;
  url: string;
  auth: Auth;
  key?: string;
  username?: string;
  password?: string;
  remoteFolder?: string;
  localFolder?: string;
  // Set when the server refused the sign-in, so nothing retries it and gets this computer banned.
  refused?: boolean;
};

export type Torrent = {
  hash: string;
  name: string;
  state: string;
  progress: number;
  size: number;
  completed: number;
  dlspeed: number;
  upspeed: number;
  eta: number;
  ratio: number;
  category: string;
  tags: string;
  num_seeds: number;
  num_leechs: number;
  num_complete: number;
  num_incomplete: number;
  added_on: number;
  completion_on: number;
  save_path: string;
  content_path: string;
  magnet_uri: string;
  tracker: string;
  trackers_count?: number;
  uploaded: number;
  downloaded?: number;
  availability?: number;
  time_active?: number;
  seeding_time?: number;
  dl_limit: number;
  up_limit: number;
  force_start: boolean;
  error?: string;
};

export type Category = { name: string; savePath: string };
export type Snapshot = {
  rid: number;
  torrents: Record<string, Torrent>;
  categories: Record<string, Category>;
  tags: string[];
  state: {
    dl_info_speed?: number;
    up_info_speed?: number;
    dl_info_data?: number;
    up_info_data?: number;
    alltime_dl?: number;
    alltime_ul?: number;
    free_space_on_disk?: number;
    total_peer_connections?: number;
    dht_nodes?: number;
    connection_status?: string;
    dl_rate_limit?: number;
    up_rate_limit?: number;
  };
};

export type Problem = "unreachable" | "not-qbittorrent" | "refused" | "banned" | "other";
export class QbtError extends Error {
  constructor(
    public problem: Problem,
    message: string,
  ) {
    super(message);
  }
}
export const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

const refused = (s: Pick<Server, "auth">) =>
  new QbtError(
    "refused",
    s.auth === "key" ? "Sign-in refused: check the API key" : s.auth === "password" ? "Sign-in refused: check the username and password" : "This server asks for a sign-in",
  );
const banned = () => new QbtError("banned", "Too many failed sign-ins: wait for qBittorrent's ban to end");

export function normaliseUrl(text: string): string {
  const typed = text.trim();
  if (!typed) throw new QbtError("other", "Enter the address of the Web UI");
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(typed) ? typed : `http://${typed}`);
  } catch {
    throw new QbtError("other", "That is not an address");
  }
  if (!/^https?:$/.test(url.protocol)) throw new QbtError("other", "The address starts with http:// or https://");
  if (url.username || url.password) throw new QbtError("other", "Leave the username and password out of the address");
  return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
}

export async function loadServers(): Promise<Server[]> {
  const saved = await LocalStorage.getItem<string>("servers");
  try {
    return saved ? JSON.parse(saved) : [];
  } catch {
    return [];
  }
}
export const saveServers = (servers: Server[]) => LocalStorage.setItem("servers", JSON.stringify(servers));
export const newId = () => randomUUID();

export async function putServer(server: Server) {
  const servers = await loadServers();
  const at = servers.findIndex((s) => s.id === server.id);
  if (at < 0) servers.push(server);
  else servers[at] = server;
  await LocalStorage.removeItem(`session:${server.id}`);
  await saveServers(servers);
}

export async function dropServer(id: string) {
  await LocalStorage.removeItem(`session:${id}`);
  await saveServers((await loadServers()).filter((s) => s.id !== id));
}

export async function lastServer(servers: Server[]): Promise<Server | undefined> {
  const id = await LocalStorage.getItem<string>("last-server");
  return servers.find((s) => s.id === id) ?? servers[0];
}
export const rememberServer = (id: string) => LocalStorage.setItem("last-server", id);

async function send(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, { ...init, redirect: "manual", signal: AbortSignal.timeout(init.body instanceof FormData ? 60_000 : 8_000) });
  } catch (error) {
    const slow = error instanceof Error && error.name === "TimeoutError";
    throw new QbtError("unreachable", slow ? "No answer in time" : "Nothing answers: check the address and that the Web UI is on");
  }
}

async function login(server: Server): Promise<string> {
  const response = await send(`${server.url}/api/v2/auth/login`, {
    method: "POST",
    body: new URLSearchParams({ username: server.username ?? "", password: server.password ?? "" }),
  });
  if (response.status === 403) throw banned();
  if (response.status === 401) throw refused(server);
  // Before 5.2 a wrong password is a 200 with "Fails."; 5.2 answers 204 with the cookie.
  const body = await response.text();
  if (response.ok && body.startsWith("Fails")) throw refused(server);
  const cookie = response.headers.getSetCookie()[0]?.split(";")[0];
  if (!response.ok || !cookie) throw new QbtError("not-qbittorrent", "Something else answers there: check the address and its path");
  return cookie;
}

type Body = URLSearchParams | FormData;

// One call to the Web API. Signs in when there is no session, and once more when it has expired.
export async function call(server: Server, path: string, body?: Body): Promise<Response> {
  if (server.refused) throw refused(server);
  const store = `session:${server.id}`;
  let cookie = server.auth === "password" ? await LocalStorage.getItem<string>(store) : undefined;
  let fresh = false;
  const refuse = async (error: QbtError) => {
    if ((error.problem === "refused" || error.problem === "banned") && server.auth !== "none") {
      server.refused = true;
      const servers = await loadServers();
      const saved = servers.find((s) => s.id === server.id);
      if (saved) await saveServers(servers.map((s) => (s === saved ? { ...s, refused: true } : s)));
    }
    throw error;
  };
  for (;;) {
    if (server.auth === "password" && !cookie) {
      cookie = await login(server).catch(refuse);
      fresh = true;
      await LocalStorage.setItem(store, cookie!);
    }
    const headers: Record<string, string> = {};
    if (server.auth === "key") headers.authorization = `Bearer ${server.key}`;
    else if (cookie) headers.cookie = cookie;
    const response = await send(`${server.url}/api/v2/${path}`, { method: body ? "POST" : "GET", headers, body });
    if (response.status === 401 || response.status === 403) {
      if (server.auth === "password" && !fresh) {
        cookie = undefined;
        await LocalStorage.removeItem(store);
        continue;
      }
      return refuse(refused(server));
    }
    return response;
  }
}

async function expectOk(response: Response, what: string): Promise<string> {
  const text = await response.text();
  if (response.ok) return text;
  throw new QbtError("other", `${what}: ${text.trim().slice(0, 120) || `error ${response.status}`}`);
}

// Checks a server before it is saved, and tells the four ways it can fail apart.
export async function test(server: Server): Promise<{ version: string; api: string }> {
  const probe = { ...server, refused: false, id: `test:${newId()}` };
  try {
    const response = await call(probe, "app/webapiVersion");
    const api = (await response.text()).trim();
    if (!response.ok || !/^\d+\.\d+(\.\d+)?$/.test(api))
      throw new QbtError("not-qbittorrent", "Something else answers there: check the address and its path");
    const version = (await expectOk(await call(probe, "app/version"), "Version")).trim();
    return { version, api };
  } finally {
    await LocalStorage.removeItem(`session:${probe.id}`);
  }
}

const atLeast = (version: string, wanted: string) => {
  const [a, b] = [version, wanted].map((v) => v.split(".").map(Number));
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  return true;
};
const apiVersions = new Map<string, string>();
async function apiVersion(server: Server): Promise<string> {
  let version = apiVersions.get(server.url);
  if (!version) apiVersions.set(server.url, (version = (await expectOk(await call(server, "app/webapiVersion"), "Version")).trim()));
  return version;
}

export const emptySnapshot = (): Snapshot => ({ rid: 0, torrents: {}, categories: {}, tags: [], state: {} });

// Asks only for what changed since the last answer and folds it in.
export async function sync(server: Server, before: Snapshot = emptySnapshot()): Promise<Snapshot> {
  const response = await call(server, `sync/maindata?rid=${before.rid}`);
  const text = await expectOk(response, "Reading torrents");
  let data: any;
  try {
    data = JSON.parse(text);
  } catch {
    throw new QbtError("not-qbittorrent", "Something else answers there: check the address and its path");
  }
  const base = data.full_update ? emptySnapshot() : before;
  const torrents = { ...base.torrents };
  for (const [hash, change] of Object.entries(data.torrents ?? {})) torrents[hash] = { ...torrents[hash], ...(change as Torrent), hash };
  for (const hash of data.torrents_removed ?? []) delete torrents[hash];
  const categories = { ...base.categories };
  for (const [name, change] of Object.entries(data.categories ?? {})) categories[name] = { ...categories[name], ...(change as Category), name };
  for (const name of data.categories_removed ?? []) delete categories[name];
  const gone = new Set<string>(data.tags_removed ?? []);
  const tags = [...new Set([...base.tags, ...(data.tags ?? [])])].filter((t) => !gone.has(t));
  return { rid: data.rid ?? 0, torrents, categories, tags, state: { ...base.state, ...data.server_state } };
}

export type Action = "pause" | "resume" | "recheck" | "reannounce";

export async function act(server: Server, action: Action, hashes: string[] | "all") {
  let endpoint: string = action;
  // qBittorrent 5 renamed pause and resume.
  if (action === "pause" || action === "resume") {
    const modern = atLeast(await apiVersion(server), "2.11.0");
    if (modern) endpoint = action === "pause" ? "stop" : "start";
  }
  await post(server, `torrents/${endpoint}`, { hashes: hashes === "all" ? "all" : hashes.join("|") });
}

export async function post(server: Server, path: string, values: Record<string, string>) {
  await expectOk(await call(server, path, new URLSearchParams(values)), "qBittorrent refused");
}

export const remove = (server: Server, hash: string, deleteFiles: boolean) =>
  post(server, "torrents/delete", { hashes: hash, deleteFiles: String(deleteFiles) });

export async function getJson<T>(server: Server, path: string): Promise<T> {
  return JSON.parse(await expectOk(await call(server, path), "Reading")) as T;
}

export type AddOptions = {
  links?: string[];
  files?: string[];
  category?: string;
  folder?: string;
  name?: string;
  paused?: boolean;
  downLimit?: number;
  upLimit?: number;
};

export async function add(server: Server, o: AddOptions) {
  const form = new FormData();
  if (o.links?.length) form.set("urls", o.links.join("\n"));
  for (const file of o.files ?? []) form.append("torrents", await openAsBlob(file), basename(file));
  if (o.category) form.set("category", o.category);
  if (o.folder) form.set("savepath", o.folder);
  else if (o.category) form.set("autoTMM", "true");
  if (o.name) form.set("rename", o.name);
  if (o.paused !== undefined) {
    form.set("paused", String(o.paused));
    form.set("stopped", String(o.paused));
  }
  if (o.downLimit) form.set("dlLimit", String(o.downLimit * 1024));
  if (o.upLimit) form.set("upLimit", String(o.upLimit * 1024));
  const response = await call(server, "torrents/add", form);
  const text = await response.text();
  if (response.status === 415) throw new QbtError("other", "That is not a torrent file");
  if (response.status === 409 || text.startsWith("Fails")) throw new QbtError("other", "Not added. It may already be on this server");
  if (!response.ok) throw new QbtError("other", text.trim().slice(0, 120) || `Not added: error ${response.status}`);
}
