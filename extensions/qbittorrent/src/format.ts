import { Color } from "@vicinae/api";
import { Torrent } from "./qbt";

export function bytes(value = 0): string {
  const units = ["B", "KiB", "MiB", "GiB", "TiB"];
  let unit = 0;
  while (unit < units.length - 1 && Number(value.toFixed(1)) >= 1024) {
    value /= 1024;
    unit++;
  }
  return `${unit ? value.toFixed(unit > 2 ? 2 : 1) : value} ${units[unit]}`;
}
export const speed = (value = 0) => `${bytes(value)}/s`;
export const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// qBittorrent sends 8640000 when it can't tell how long is left.
export function duration(seconds: number): string {
  if (!seconds || seconds >= 8_640_000) return "";
  if (seconds < 60) return `${Math.max(1, Math.round(seconds))}s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return hours < 48 ? `${hours}h ${minutes % 60}m` : `${Math.round(hours / 24)} days`;
}

export const percent = (t: Torrent) => Math.min(100, Math.floor((t.progress || 0) * 100));

export const groups = ["Downloading", "Seeding", "Waiting", "Paused", "Failed", "Finished"] as const;
export type Group = (typeof groups)[number];

export function look(t: Torrent): { group: Group; label: string; icon: string; color: Color; paused: boolean } {
  const of = (group: Group, label: string, icon: string, color = Color.SecondaryText, paused = false) => ({ group, label, icon: `icons/${icon}.svg`, color, paused });
  switch (t.state) {
    case "downloading":
    case "forcedDL":
      return of("Downloading", "Downloading", "start", Color.PrimaryText);
    case "metaDL":
    case "forcedMetaDL":
      return of("Downloading", "Getting details", "magnet", Color.PrimaryText);
    case "stalledDL":
      return of("Downloading", "Stalled", "waiting");
    case "uploading":
    case "forcedUP":
    case "stalledUP":
      return of("Seeding", t.upspeed ? "Seeding" : "Seeding, idle", "done", Color.PrimaryText);
    case "queuedDL":
    case "queuedUP":
      return of("Waiting", "Queued", "waiting");
    case "checkingDL":
    case "checkingUP":
    case "checkingResumeData":
      return of("Waiting", "Checking", "waiting");
    case "allocating":
      return of("Waiting", "Allocating", "waiting");
    case "moving":
      return of("Waiting", "Moving", "folder");
    case "pausedDL":
    case "stoppedDL":
      return of("Paused", "Paused", "pause", Color.SecondaryText, true);
    case "pausedUP":
    case "stoppedUP":
      return of("Finished", "Finished", "done", Color.SecondaryText, true);
    case "missingFiles":
      return of("Failed", "Files missing", "failed", Color.Red);
    case "error":
      return of("Failed", "Error", "failed", Color.Red);
    default:
      return of("Waiting", "Unknown", "waiting");
  }
}
