import { Color } from "@vicinae/api";
import { Download } from "./mdm";

// Sizes as MDM's list writes them: steps of 1024 and two decimals.
export function bytes(value: number): string {
  const units = ["Bytes", "KB", "MB", "GB"];
  let unit = 0;
  while (unit < units.length - 1 && Number(value.toFixed(2)) >= 1024) {
    value /= 1024;
    unit++;
  }
  return unit === 0 ? `${value} ${value === 1 ? "Byte" : "Bytes"}` : `${value.toFixed(2)} ${units[unit]}`;
}

export const speed = (value: number) => `${bytes(value)}/sec`;

export function duration(seconds: number): string {
  if (seconds < 60) return `${Math.max(1, Math.round(seconds))}s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h ${minutes % 60}m`;
  return `${Math.round(hours / 24)} days`;
}

export function longDuration(seconds: number): string {
  const [h, m, s] = [Math.floor(seconds / 3600), Math.floor((seconds % 3600) / 60), Math.floor(seconds % 60)];
  return h ? `${h} hour${h === 1 ? "" : "s"} ${m} min` : m ? `${m} min ${s} sec` : `${s} sec`;
}

export const percent = (d: Download) => (d.size ? Math.min(100, Math.floor((d.downloaded / d.size) * 100)) : undefined);

export const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function host(url: string): string {
  if (url.startsWith("magnet:")) return "Magnet link";
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export function look(d: Download): { label: string; icon: string; color: Color } {
  if (d.status === "Downloading") return { label: "Downloading", icon: "icons/start.svg", color: Color.PrimaryText };
  if (d.status === "Queued") return { label: "Waiting", icon: "icons/waiting.svg", color: Color.SecondaryText };
  if (d.status === "Stopped") return { label: "Paused", icon: "icons/pause.svg", color: Color.SecondaryText };
  if (d.status === "Error") return { label: "Failed", icon: "icons/failed.svg", color: Color.Red };
  if (d.exists === false) return { label: "Missing", icon: "icons/remove.svg", color: Color.SecondaryText };
  return { label: "Complete", icon: "icons/done.svg", color: Color.SecondaryText };
}

const kinds: [string, RegExp][] = [
  ["audio", /\.(mp3|flac|og[ga]|opus|wav|m4a|aac|wma|ape)$/i],
  ["video", /\.(mp4|mkv|webm|avi|mov|wmv|flv|m4v|mpe?g|ts)$/i],
  ["image", /\.(png|jpe?g|gif|webp|bmp|svg|tiff?|avif|heic|ico)$/i],
  ["archive", /\.(zip|rar|7z|gz|tgz|bz2|xz|zst|tar)$/i],
  ["disc", /\.(iso|img|dmg|vhdx?|vmdk)$/i],
  ["program", /\.(exe|msix?|appimage|run|bin|app|apk|deb|rpm|pkg|flatpak)$/i],
  ["sheet", /\.(xlsx?|ods|csv|tsv|numbers)$/i],
  ["slides", /\.(pptx?|odp|key)$/i],
  ["document", /\.(pdf|docx?|odt|rtf|epub|mobi|pages)$/i],
  ["web", /\.html?$/i],
  ["font", /\.(ttf|otf|woff2?)$/i],
];

// Which file picture in assets/files stands for a download.
export function kindOf(d: Download): string {
  const found = kinds.find(([, pattern]) => pattern.test(d.file))?.[0];
  if (found) return found;
  if (d.kind === "torrent" || d.url.startsWith("magnet:")) return "torrent";
  if (d.kind === "video") return "video";
  if (d.kind === "gallery") return "image";
  return "text";
}

export const sourceOf = (d: Download) =>
  d.kind === "torrent" || d.url.startsWith("magnet:") ? "Torrent" : d.kind === "video" ? "Video" : d.kind === "gallery" ? "Gallery" : "Web";
