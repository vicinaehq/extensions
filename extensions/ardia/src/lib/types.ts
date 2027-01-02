export type Preferences = {
  ardiaPath?: string;
  searchEngine?: string;
  debugLogging?: boolean;
};

export type Profile = {
  id: string;
  name: string;
  default?: boolean;
  color?: string | null;
  icon?: string | null;
};

export type Tab = {
  id: string;
  window: string;
  profile: string;
  url: string;
  title: string;
  customTitle: string | null;
  pinned: string | null;
  group: string | null;
  active: boolean;
  muted: boolean;
  page: string;
  playingAudio: boolean;
};

export type WindowInfo = {
  id: string;
  kind?: string;
  focused?: boolean;
  profile?: string;
  profileName?: string;
  activeTab?: string;
  tabs?: unknown[];
};

export type Group = {
  id: string;
  name: string;
  icon: string | null;
  color: string;
  collapsed: boolean;
  pinned: boolean;
  parent: string | null;
  window: string;
  profile: string;
  depth: number;
  tabs: string[];
};

export type Container = {
  id: string;
  name: string;
  color: string;
  icon?: string | null;
};

export type Device = {
  id: string;
  name: string;
  kind: string;
};

export type HistoryItem = {
  id: string;
  url: string;
  title: string;
  visits: number;
  lastVisit: number;
  clipped?: boolean;
};

export type BookmarkItem = {
  id: string;
  kind: "url" | "folder" | string;
  parent?: string;
  title?: string;
  url?: string;
  addedAt?: number;
  folderPath?: string[];
  children?: number;
};

export type DownloadItem = {
  id: string;
  url: string;
  filename: string;
  path?: string;
  state: string;
  paused: boolean;
  dangerous?: boolean;
  awaitsKeep?: boolean;
  received?: number;
  total?: number;
  speed?: number;
  mimeType?: string;
  profile?: string;
  startTime?: number;
};

export type ExtensionInfo = {
  id: string;
  name: string;
  version: string;
  description: string;
  enabled: boolean;
  pinned: boolean;
  state?: string;
  permissions?: string[];
  sites?: string[];
  incognito?: boolean;
  fileAccess?: boolean;
  mayModify?: boolean;
  blockedByPolicy?: boolean;
  optionsUrl?: string;
  errors?: string[];
};

export type AirTrafficFrom = { name: string; bundleId?: string };

export type AirTrafficWhen = {
  kind: string;
  host?: string;
  pattern?: string;
  text?: string;
};

export type AirTrafficRule = {
  id: string;
  enabled: boolean;
  from?: AirTrafficFrom | null;
  when?: AirTrafficWhen;
  profileId?: string | null;
  groupKey?: string | null;
  open?: string;
};

export type AirTrafficFallback = {
  profileId?: string | null;
  open: string;
  groupKey?: string | null;
} | null;

export type AirTrafficRules = {
  rules: AirTrafficRule[];
  fallback?: AirTrafficFallback;
  fallbackChosen?: boolean;
  profiles: { id: string; name: string; groups: { key: string; name: string }[] }[];
};

export type AirTrafficTestResult = {
  ok?: boolean;
  url?: string;
  dropped?: boolean;
  profileName?: string;
  groupName?: string;
  usedLast?: boolean;
  open?: string;
};
