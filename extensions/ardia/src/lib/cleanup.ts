import { host } from "./url";

export type CleanupTab = {
  id: string;
  profile: string;
  url: string;
  title: string;
  pinned: string | null;
  active: boolean;
  page: string;
};

export type CleanupProfile = { id: string; name: string };

export type DuplicateGroup = { keep: CleanupTab; extra: CleanupTab[] };
export type DomainGroup = { host: string; tabs: CleanupTab[] };
export type SleepGroup = { profile: CleanupProfile; ids: string[] };

export type CleanupPlan = {
  duplicates: DuplicateGroup[];
  duplicateIds: string[];
  domains: DomainGroup[];
  sleep: SleepGroup[];
};

export function isClosable(tab: Pick<CleanupTab, "pinned" | "active">): boolean {
  return !tab.pinned && !tab.active;
}

/**
 * Pure planning used by the Clean up Tabs command:
 * - duplicates per profile (pinned & active never closed; keep pinned > active > first)
 * - hosts with two or more closable tabs
 * - sleep-by-profile: every non-active, non-asleep tab
 */
export function planCleanup(tabs: CleanupTab[], profiles: CleanupProfile[]): CleanupPlan {
  const byUrl = new Map<string, CleanupTab[]>();
  for (const t of tabs) {
    const key = `${t.url}|${t.profile}`;
    const list = byUrl.get(key);
    if (list) list.push(t);
    else byUrl.set(key, [t]);
  }

  const duplicates: DuplicateGroup[] = [];
  for (const group of byUrl.values()) {
    if (group.length < 2) continue;
    const keep = group.find((t) => t.pinned) ?? group.find((t) => t.active) ?? group[0];
    const extra = group.filter((t) => t !== keep && isClosable(t));
    if (extra.length > 0) duplicates.push({ keep, extra });
  }
  const duplicateIds = duplicates.flatMap((d) => d.extra.map((t) => t.id));

  const byHost = new Map<string, CleanupTab[]>();
  for (const t of tabs.filter(isClosable)) {
    const h = host(t.url);
    const list = byHost.get(h);
    if (list) list.push(t);
    else byHost.set(h, [t]);
  }
  const domains: DomainGroup[] = [...byHost.entries()]
    .filter(([, group]) => group.length > 1)
    .map(([h, group]) => ({ host: h, tabs: group }))
    .sort((a, b) => b.tabs.length - a.tabs.length);

  const sleep: SleepGroup[] = profiles
    .map((p) => ({
      profile: p,
      ids: tabs
        .filter((t) => t.profile === p.id && !t.active && t.page !== "asleep")
        .map((t) => t.id),
    }))
    .filter((s) => s.ids.length > 0);

  return { duplicates, duplicateIds, domains, sleep };
}
