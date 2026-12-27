import { LocalStorage } from "@vicinae/api";
import { randomUUID } from "node:crypto";
import { hostname } from "node:os";

export interface Auth {
  server: string;
  token: string;
  userId: string;
}

export interface Item {
  Id: string;
  Name: string;
  Type: string;
  CollectionType?: string;
  ProductionYear?: number;
  CommunityRating?: number;
  SeriesName?: string;
  SeriesId?: string;
  ParentIndexNumber?: number;
  IndexNumber?: number;
  ServerId?: string;
  Overview?: string;
  ImageTags?: { Primary?: string };
  SeriesPrimaryImageTag?: string;
  UserData?: { Played: boolean; IsFavorite: boolean; PlaybackPositionTicks?: number; PlayedPercentage?: number };
}

export interface Session {
  Id: string;
  Client: string;
  DeviceName: string;
  SupportsRemoteControl: boolean;
  NowPlayingItem?: Item;
  PlayState?: { IsPaused: boolean; PositionTicks?: number };
}

export interface Task {
  Id: string;
  Name: string;
  Category: string;
  Description: string;
  State: string;
  CurrentProgressPercentage?: number;
}

export function normalizeServer(input: string): string {
  const url = input.trim().replace(/\/+$/, "").replace(/\/web(\/.*)?$/i, "");
  return /^https?:\/\//i.test(url) ? url : `https://${url}`;
}

export interface Server {
  url: string;
  name: string;
  quickConnect: boolean;
}

// Confirms the address is a Jellyfin server before asking anyone for a password.
export async function checkServer(input: string): Promise<Server> {
  const url = normalizeServer(input);
  const unreachable = `No Jellyfin server at ${url}. Check the address, and start it with http:// if your server has no HTTPS.`;
  let info: { ServerName?: string; Version?: string };
  try {
    info = await request(url, "/System/Info/Public");
  } catch {
    throw new Error(unreachable);
  }
  if (!info?.Version) throw new Error(unreachable);
  const quickConnect = await request<boolean>(url, "/QuickConnect/Enabled").catch(() => false);
  return { url, name: info.ServerName || url, quickConnect: quickConnect === true };
}

export const loadServer = () => LocalStorage.getItem<string>("server");
export const saveServer = (url: string) => LocalStorage.setItem("server", url);

async function deviceId(): Promise<string> {
  let id = await LocalStorage.getItem<string>("deviceId");
  if (!id) {
    id = randomUUID();
    await LocalStorage.setItem("deviceId", id);
  }
  return id;
}

type Query = Record<string, string | number | boolean | undefined>;

export async function request<T>(
  server: string,
  path: string,
  options: { token?: string; method?: string; query?: Query; body?: unknown } = {},
): Promise<T> {
  const url = new URL(server + path);
  for (const [key, value] of Object.entries(options.query ?? {})) {
    if (value !== undefined && value !== "") url.searchParams.set(key, String(value));
  }
  const clean = hostname().replace(/"/g, "");
  let authorization = `MediaBrowser Client="Vicinae", Device="${clean}", DeviceId="${await deviceId()}", Version="1.0.0"`;
  if (options.token) authorization += `, Token="${options.token}"`;
  const response = await fetch(url, {
    method: options.method ?? "GET",
    headers: { Authorization: authorization, "Content-Type": "application/json" },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  if (!response.ok) {
    if (response.status === 401) throw new Error("Jellyfin refused the sign-in. Run Sign Out, then sign in again.");
    if (response.status === 403) throw new Error("Your Jellyfin account is not allowed to do this.");
    throw new Error(`Jellyfin returned ${response.status}`);
  }
  const text = await response.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

export async function loadAuth(): Promise<Auth | undefined> {
  const saved = await LocalStorage.getItem<string>("auth");
  if (!saved) return undefined;
  return JSON.parse(saved) as Auth;
}

export const saveAuth = (auth: Auth) => LocalStorage.setItem("auth", JSON.stringify(auth));

interface SignIn {
  AccessToken: string;
  User: { Id: string };
}

export async function signInWithPassword(server: string, username: string, password: string): Promise<Auth> {
  const result = await request<SignIn>(server, "/Users/AuthenticateByName", {
    method: "POST",
    body: { Username: username, Pw: password },
  });
  return { server, token: result.AccessToken, userId: result.User.Id };
}

export async function startQuickConnect(server: string): Promise<{ Code: string; Secret: string }> {
  return request(server, "/QuickConnect/Initiate", { method: "POST" });
}

export async function finishQuickConnect(server: string, secret: string): Promise<Auth | undefined> {
  const state = await request<{ Authenticated: boolean }>(server, "/QuickConnect/Connect", { query: { secret } });
  if (!state.Authenticated) return undefined;
  const result = await request<SignIn>(server, "/Users/AuthenticateWithQuickConnect", {
    method: "POST",
    body: { Secret: secret },
  });
  return { server, token: result.AccessToken, userId: result.User.Id };
}

export function api(auth: Auth) {
  const call = <T>(path: string, query?: Query, method?: string) =>
    request<T>(auth.server, path, { token: auth.token, query, method });
  const userId = auth.userId;
  const list = async (path: string, query: Query = {}) =>
    (await call<{ Items: Item[] }>(path, { userId, ...query })).Items;
  return {
    libraries: () => list("/UserViews"),
    libraryItems(library: Item) {
      if (library.CollectionType === "livetv") return list("/LiveTv/Channels");
      const types: Record<string, string> = {
        movies: "Movie",
        tvshows: "Series",
        music: "MusicAlbum",
        musicvideos: "MusicVideo",
        homevideos: "Video",
        books: "Book,AudioBook",
        boxsets: "BoxSet",
        playlists: "Playlist",
      };
      const type = types[library.CollectionType ?? ""];
      return list("/Items", {
        parentId: library.Id,
        sortBy: "SortName",
        includeItemTypes: type,
        recursive: type ? true : undefined,
        limit: 1000,
      });
    },
    search: (searchTerm: string, parentId?: string) =>
      list("/Items", {
        searchTerm,
        parentId,
        recursive: true,
        includeItemTypes: "Movie,Series,Episode,MusicAlbum,Audio,BoxSet,MusicVideo,Video,Book,AudioBook",
        limit: 100,
      }),
    children: (parent: Item) =>
      list(parent.Type === "Playlist" ? `/Playlists/${parent.Id}/Items` : "/Items", {
        parentId: parent.Type === "Playlist" ? undefined : parent.Id,
        sortBy: parent.Type === "MusicAlbum" ? "ParentIndexNumber,IndexNumber" : undefined,
      }),
    seasons: (seriesId: string) => list(`/Shows/${seriesId}/Seasons`),
    episodes: (seriesId: string, seasonId: string) => list(`/Shows/${seriesId}/Episodes`, { seasonId }),
    resume: () => list("/UserItems/Resume", { mediaTypes: "Video", limit: 24 }),
    nextUp: () => list("/Shows/NextUp", { limit: 24 }),
    latest: (parentId?: string) => call<Item[]>("/Items/Latest", { userId, parentId, limit: 24 }),
    setPlayed: (id: string, value: boolean) => call(`/UserPlayedItems/${id}`, { userId }, value ? "POST" : "DELETE"),
    setFavorite: (id: string, value: boolean) => call(`/UserFavoriteItems/${id}`, { userId }, value ? "POST" : "DELETE"),
    sessions: () => call<Session[]>("/Sessions", { activeWithinSeconds: 960 }),
    show: (sessionId: string, item: Item) =>
      call(`/Sessions/${sessionId}/Viewing`, { itemType: item.Type, itemId: item.Id, itemName: item.Name }, "POST"),
    play: (sessionId: string, item: Item, resume: boolean) =>
      call(
        `/Sessions/${sessionId}/Playing`,
        {
          playCommand: "PlayNow",
          itemIds: item.Id,
          startPositionTicks: resume ? item.UserData?.PlaybackPositionTicks : undefined,
        },
        "POST",
      ),
    control: (sessionId: string, command: string) => call(`/Sessions/${sessionId}/Playing/${command}`, {}, "POST"),
    tasks: () => call<Task[]>("/ScheduledTasks", { isHidden: false }),
    setTask: (id: string, run: boolean) => call(`/ScheduledTasks/Running/${id}`, {}, run ? "POST" : "DELETE"),
    // Jellyfin serves artwork without a token, so no secret ends up in image or page links
    image: (item: Item) => {
      if (item.Type === "Episode" && item.SeriesId && item.SeriesPrimaryImageTag) {
        return `${auth.server}/Items/${item.SeriesId}/Images/Primary?fillHeight=600&fillWidth=400&tag=${item.SeriesPrimaryImageTag}`;
      }
      const tag = item.ImageTags?.Primary;
      return tag ? `${auth.server}/Items/${item.Id}/Images/Primary?fillHeight=600&fillWidth=400&tag=${tag}` : undefined;
    },
    page: (item: Item) =>
      `${auth.server}/web/index.html#/details?id=${item.Id}${item.ServerId ? `&serverId=${item.ServerId}` : ""}`,
  };
}

export type Api = ReturnType<typeof api>;

export const message = (error: unknown) => (error instanceof Error ? error.message : "Could not reach Jellyfin");
