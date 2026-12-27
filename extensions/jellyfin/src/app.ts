import { getApplications, getPreferenceValues, launchCommand, LaunchType, showHUD, WindowManagement } from "@vicinae/api";
import { spawn } from "node:child_process";
import { homedir, hostname } from "node:os";
import { Api, Item, message, Session } from "./api";

const isDesktopApp = (session: Session) => /jellyfin (desktop|media player)/i.test(session.Client);
const short = (name: string) => name.toLowerCase().replace(/\.local$/, "");

// The desktop app registers twice: its shell (no remote control) and the web player inside it, which
// reports as "Jellyfin Web" under the same device name and is the one that takes commands.
async function localApp(jellyfin: Api): Promise<Session | undefined> {
  const sessions = await jellyfin.sessions();
  const remote = sessions.filter((s) => s.SupportsRemoteControl);
  const shells = sessions.filter(isDesktopApp).map((s) => short(s.DeviceName));
  const here = short(hostname());
  const device = shells.includes(here) || shells.length === 0 ? here : shells.length === 1 ? shells[0] : here;
  const mine = remote.filter((s) => short(s.DeviceName) === device);
  return mine.find(isDesktopApp) ?? mine[0];
}

// True once the program is up. Flatpak and macOS open start fine and then exit with an error when the app
// is missing, and explorer.exe exits with 1 even when it worked.
// One that is still running after two seconds is the app itself, which only exits when the user closes it.
const run = ([program, ...args]: string[]) =>
  new Promise<boolean>((resolve) => {
    const child = spawn(program, args, { detached: true, stdio: "ignore" });
    child.on("error", () => resolve(false));
    child.on("exit", (code) => resolve(code === 0 || program === "explorer.exe"));
    child.unref();
    setTimeout(() => resolve(true), 2000);
  });

// Starts the first launcher that works. Nothing from the server is part of the command.
async function start(commands: string[][]) {
  for (const command of commands) if (await run(command)) return;
  throw new Error("Jellyfin app not found. Install Jellyfin Desktop, or set its path in the extension settings.");
}

async function focusApp() {
  try {
    const windows = await WindowManagement.getWindows();
    const window = windows.find((w) => /jellyfin ?(desktop|media ?player)|org\.jellyfin/i.test(w.application?.id ?? ""));
    if (window) await WindowManagement.focusWindow(window);
  } catch {
    // not every desktop can focus windows
  }
}

const appName = /jellyfin[ .-]?(desktop|media ?player)/i;

// The usual ways to start the app on each system, tried in order.
async function launchers(): Promise<string[][]> {
  if (process.platform === "darwin")
    return [
      ["open", "-a", "Jellyfin Desktop"],
      ["open", "-a", "Jellyfin Media Player"],
    ];
  if (process.platform === "win32") {
    const found = (await getApplications()).find((app) => appName.test(app.name));
    return found ? [["explorer.exe", found.path]] : [];
  }
  return [
    ["jellyfin-desktop"],
    ["flatpak", "run", "org.jellyfin.JellyfinDesktop"],
    ["jellyfinmediaplayer"],
    ["flatpak", "run", "com.github.iwalton3.jellyfin-media-player"],
  ];
}

async function launch(running: boolean) {
  const { appCommand } = getPreferenceValues<{ appCommand?: string }>();
  const custom = appCommand?.trim();
  if (custom) return start([[custom.replace(/^~(?=[\\/])/, homedir())]]);
  if (running) return focusApp();
  await start(await launchers());
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
// No tokens or server addresses in here.
const note = (text: string) => console.log(`${new Date().toISOString()} ${text}`);

// A freshly started app can accept a command before its player is ready, so check that it took.
async function playAndCheck(jellyfin: Api, session: Session, item: Item, resume: boolean) {
  if (!["Movie", "Episode", "Audio", "MusicVideo", "Video"].includes(item.Type)) {
    await jellyfin.play(session.Id, item, resume);
    return note(`play sent, type ${item.Type}`);
  }
  for (let attempt = 1; attempt <= 2; attempt++) {
    await jellyfin.play(session.Id, item, resume);
    note(`play sent, attempt ${attempt}, type ${item.Type}`);
    for (let i = 0; i < 20; i++) {
      await wait(1000);
      // commands go to the web player, but the app's own session is the one that reports playback
      const playing = (await jellyfin.sessions()).some(
        (s) => short(s.DeviceName) === short(session.DeviceName) && s.NowPlayingItem?.Id === item.Id,
      );
      if (playing) return note("playing");
    }
    note("nothing playing yet");
  }
  await showHUD("The Jellyfin app did not start playing");
}

export type DesktopAction = "show" | "play" | "resume";

// Closing the launcher can unload the view that was open, so the work runs in the Open Jellyfin command.
export const onDesktop = (item: Item, action: DesktopAction) =>
  launchCommand({
    name: "open-app",
    type: LaunchType.UserInitiated,
    context: {
      action,
      id: item.Id,
      name: item.Name,
      type: item.Type,
      position: String(item.UserData?.PlaybackPositionTicks ?? 0),
    },
  });

export async function openApp(jellyfin?: Api) {
  try {
    const session = jellyfin && (await localApp(jellyfin).catch(() => undefined));
    await launch(Boolean(session));
  } catch (error) {
    await showHUD(message(error));
  }
}

export async function openInApp(jellyfin: Api, item: Item, action: DesktopAction) {
  note(`${action} requested`);
  try {
    let session = await localApp(jellyfin);
    note(session ? `app connected: ${session.Client}` : "app not connected yet");
    await launch(Boolean(session));
    for (let i = 0; i < 60 && !session; i++) {
      await wait(500);
      session = await localApp(jellyfin);
    }
    if (!session) {
      note("gave up, the app never connected");
      return await showHUD("Jellyfin app not connected. Sign in to it, or open in the browser.");
    }
    if (action === "show") await jellyfin.show(session.Id, item);
    else await playAndCheck(jellyfin, session, item, action === "resume");
  } catch (error) {
    note(`failed: ${message(error)}`);
    await showHUD(message(error));
  }
}
