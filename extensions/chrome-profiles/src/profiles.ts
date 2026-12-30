import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";

type Browser = { name: string; dataDir: string; command: string[] };

export type ChromeProfile = { browser: Browser; directory: string; name: string; accountName: string };

type ProfileInfo = { name: string; gaia_name?: string; active_time?: number };

// Data locations: https://chromium.googlesource.com/chromium/src/+/main/docs/user_data_dir.md
const BROWSERS = [
  {
    name: "Chrome",
    linux: { data: "google-chrome", commands: ["google-chrome-stable", "google-chrome"] },
    mac: { data: "Google/Chrome", app: "Google Chrome.app" },
    windows: "Google/Chrome",
  },
  {
    name: "Chrome Beta",
    linux: { data: "google-chrome-beta", commands: ["google-chrome-beta"] },
    mac: { data: "Google/Chrome Beta", app: "Google Chrome Beta.app" },
    windows: "Google/Chrome Beta",
  },
  {
    name: "Chrome Dev",
    linux: { data: "google-chrome-unstable", commands: ["google-chrome-unstable"] },
    mac: { data: "Google/Chrome Dev", app: "Google Chrome Dev.app" },
    windows: "Google/Chrome Dev",
  },
  {
    name: "Chrome Canary",
    linux: { data: "google-chrome-canary", commands: ["google-chrome-canary"] },
    mac: { data: "Google/Chrome Canary", app: "Google Chrome Canary.app" },
    windows: "Google/Chrome SxS",
  },
  {
    name: "Chromium",
    linux: { data: "chromium", commands: ["chromium", "chromium-browser"] },
    mac: { data: "Chromium", app: "Chromium.app" },
    windows: "Chromium",
  },
];

function findFile(directories: (string | undefined)[], names: string[]): string | undefined {
  return names
    .flatMap((name) => directories.flatMap((directory) => (directory ? [join(directory, name)] : [])))
    .find((path) => existsSync(path));
}

// Data directories outlive an uninstall, so only browsers that can be launched count.
function installedBrowsers(): Browser[] {
  const { env, platform } = process;
  const home = homedir();

  return BROWSERS.flatMap(({ name, linux, mac, windows }) => {
    if (platform === "darwin") {
      const app = findFile(["/Applications", join(home, "Applications")], [mac.app]);
      const dataDir = join(home, "Library", "Application Support", mac.data);
      return app ? [{ name, dataDir, command: ["open", "-na", app, "--args"] }] : [];
    }
    if (platform === "win32") {
      const localAppData = env.LOCALAPPDATA || join(home, "AppData", "Local");
      const exe = findFile(
        [env.ProgramFiles, env["ProgramFiles(x86)"], localAppData],
        [join(windows, "Application", "chrome.exe")],
      );
      return exe ? [{ name, dataDir: join(localAppData, windows, "User Data"), command: [exe] }] : [];
    }
    const command = findFile((env.PATH ?? "").split(delimiter), linux.commands);
    const configHome = env.CHROME_CONFIG_HOME || env.XDG_CONFIG_HOME || join(home, ".config");
    return command ? [{ name, dataDir: join(configHome, linux.data), command: [command] }] : [];
  });
}

async function readProfiles(browser: Browser): Promise<[string, ProfileInfo][]> {
  try {
    const localState = JSON.parse(await readFile(join(browser.dataDir, "Local State"), "utf8"));
    return Object.entries(localState.profile?.info_cache ?? {});
  } catch (error) {
    // Installed but never started.
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

export async function listProfiles(): Promise<ChromeProfile[]> {
  const profiles = await Promise.all(
    installedBrowsers().map(async (browser) =>
      (await readProfiles(browser)).map(([directory, info]) => ({ browser, directory, info })),
    ),
  );

  return profiles
    .flat()
    .sort((a, b) => (b.info.active_time ?? 0) - (a.info.active_time ?? 0))
    .map(({ browser, directory, info }) => ({
      browser,
      directory,
      name: info.name,
      accountName: info.gaia_name ?? "",
    }));
}

export async function openProfile({ browser, directory }: ChromeProfile): Promise<void> {
  const [program, ...args] = browser.command;
  // Detached so the browser survives a Vicinae restart.
  const child = spawn(program, [...args, `--profile-directory=${directory}`], {
    detached: true,
    stdio: "ignore",
  });
  await once(child, "spawn");
  child.unref();
}
