import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

export type ChromeProfile = { directory: string; name: string; accountName: string };

type ProfileInfo = { name: string; gaia_name?: string; active_time?: number };

export async function listProfiles(): Promise<ChromeProfile[]> {
  const configHome = process.env.XDG_CONFIG_HOME || join(homedir(), ".config");
  const localState = JSON.parse(await readFile(join(configHome, "google-chrome", "Local State"), "utf8"));
  const profiles: Record<string, ProfileInfo> = localState.profile?.info_cache ?? {};

  return Object.entries(profiles)
    .sort(([, a], [, b]) => (b.active_time ?? 0) - (a.active_time ?? 0))
    .map(([directory, info]) => ({ directory, name: info.name, accountName: info.gaia_name ?? "" }));
}

export async function openProfile(directory: string): Promise<void> {
  // Detached so the browser survives a Vicinae restart.
  const child = spawn("google-chrome-stable", [`--profile-directory=${directory}`], {
    detached: true,
    stdio: "ignore",
  });
  await once(child, "spawn");
  child.unref();
}
