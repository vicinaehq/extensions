import { describe, expect, test } from "bun:test";
import { spawn } from "node:child_process";
import { isProtected, isUserExcluded } from "../src/exclusions";
import { parseMacApps } from "../src/platforms/darwin";
import {
  nameFromUnit,
  parseHyprlandClients,
  parseNiriWindows,
  parseSwayTree,
  parseUnitList,
  parseUnitShow,
  parseWmctrl,
} from "../src/platforms/linux";
import { parseWindowsApps } from "../src/platforms/win32";
import { planQuit, quitApps } from "../src/quit";
import type { AppTarget, Driver } from "../src/types";
import { isAlive, parseList, signalApps } from "../src/utils";

describe("linux parsers", () => {
  test("hyprland: groups windows by pid and drops unmapped ones", () => {
    const apps = parseHyprlandClients(
      JSON.stringify([
        { address: "0x1", pid: 10, class: "firefox", initialClass: "firefox", mapped: true },
        { address: "0x2", pid: 10, class: "firefox", mapped: true },
        { address: "0x3", pid: 11, class: "kitty", mapped: false },
        { address: "bad id", pid: 12, class: "evil" },
      ]),
    );
    expect(apps).toHaveLength(1);
    expect(apps[0]).toMatchObject({ name: "firefox", pids: [10], windows: ["0x1", "0x2"] });
  });

  test("sway: finds leaf windows with a pid, X11 class as fallback", () => {
    const tree = {
      id: 1,
      nodes: [
        {
          id: 2,
          nodes: [
            { id: 5, pid: 100, app_id: "foot", name: "term", nodes: [] },
            { id: 6, pid: 101, app_id: null, window_properties: { class: "Steam" }, nodes: [] },
          ],
          floating_nodes: [{ id: 7, pid: 102, app_id: "mpv", nodes: [] }],
        },
      ],
    };
    const apps = parseSwayTree(JSON.stringify(tree));
    expect(apps.map((a) => a.name).sort()).toEqual(["Steam", "foot", "mpv"]);
    expect(apps.find((a) => a.name === "Steam")?.windows).toEqual(["6"]);
  });

  test("niri: parses windows", () => {
    const apps = parseNiriWindows(
      JSON.stringify([
        { id: 3, pid: 50, app_id: "org.gnome.Nautilus", title: "Files" },
        { id: 4, pid: null, app_id: "x" },
      ]),
    );
    expect(apps).toEqual([
      { name: "org.gnome.Nautilus", pids: [50], windows: ["3"], aliases: ["org.gnome.Nautilus"] },
    ]);
  });

  test("wmctrl: skips sticky windows and windows without a pid", () => {
    const out = [
      "0x01a00003 -1 900  xfce4-panel.Xfce4-panel host Panel",
      "0x02000004  0 1234 Navigator.firefox host Mozilla Firefox",
      "0x02000005  1 1234 Navigator.firefox host Second window",
      "0x02000006  0 0    unknown.Unknown host mystery",
    ].join("\n");
    const apps = parseWmctrl(out);
    expect(apps).toHaveLength(1);
    expect(apps[0]).toMatchObject({ name: "firefox", pids: [1234], windows: ["0x02000004", "0x02000005"] });
  });

  test("systemd: unit names, listing and show blocks", () => {
    expect(nameFromUnit("app-gnome-org.mozilla.firefox-4242.scope")).toBe("org.mozilla.firefox");
    expect(nameFromUnit("app-flatpak-com.spotify.Client-99.scope")).toBe("com.spotify.Client");
    expect(nameFromUnit("app-Hyprland-firefox@abc123.service")).toBe("firefox");

    const listing = [
      "app-gnome-firefox-1.scope loaded active running Application launched by gnome-shell",
      "app-dbus-:1.2-org.gnome.Foo@0.service loaded active running Foo",
      "dbus.service loaded active running D-Bus",
    ].join("\n");
    expect(parseUnitList(listing)).toEqual([
      "app-gnome-firefox-1.scope",
      "app-dbus-:1.2-org.gnome.Foo@0.service",
    ]);

    const shown = "ControlGroup=/user.slice/a.scope\nId=a.scope\n\nControlGroup=/user.slice/b.scope\nId=b.scope\n";
    expect(parseUnitShow(shown)).toEqual([
      { unit: "a.scope", cgroup: "/user.slice/a.scope" },
      { unit: "b.scope", cgroup: "/user.slice/b.scope" },
    ]);
  });
});

describe("macOS / Windows parsers", () => {
  test("macOS JSON", () => {
    const apps = parseMacApps(
      JSON.stringify([
        { name: "Safari", bundleId: "com.apple.Safari", pid: 321 },
        { name: "Weird, Name", bundleId: null, pid: 322 },
      ]),
    );
    expect(apps).toEqual([
      { name: "Safari", pids: [321], bundleId: "com.apple.Safari" },
      { name: "Weird, Name", pids: [322], bundleId: undefined },
    ]);
  });

  test("Windows: single object, array and empty output", () => {
    expect(parseWindowsApps("")).toEqual([]);
    expect(parseWindowsApps(JSON.stringify([]))).toEqual([]);
    const one = parseWindowsApps(JSON.stringify({ Id: 7, Name: "notepad", Path: "C:\\Windows\\notepad.exe" }));
    expect(one).toEqual([{ name: "notepad", pids: [7], aliases: ["C:\\Windows\\notepad.exe"] }]);
    const many = parseWindowsApps(
      JSON.stringify([
        { Id: 1, Name: "chrome", Path: null },
        { Id: 2, Name: "Chrome", Path: null },
      ]),
    );
    expect(many).toHaveLength(1);
    expect(many[0]?.pids).toEqual([1, 2]);
  });
});

describe("exclusions", () => {
  const app = (name: string, extra: Partial<AppTarget> = {}): AppTarget => ({ name, pids: [999], ...extra });

  test("Vicinae and core processes are protected on every platform", () => {
    expect(isProtected(app("Vicinae"), "linux")).toBe(true);
    expect(isProtected(app("vicinae-server"), "darwin")).toBe(true);
    expect(isProtected(app("Finder", { bundleId: "com.apple.finder" }), "darwin")).toBe(true);
    expect(isProtected(app("Safari"), "darwin")).toBe(false);
    expect(isProtected(app("explorer"), "win32")).toBe(true);
    expect(isProtected(app("notepad"), "win32")).toBe(false);
    expect(isProtected(app("x", { aliases: ["C:\\Windows\\SystemApps\\Shell\\a.exe"] }), "win32")).toBe(true);
    expect(isProtected(app("gnome-shell"), "linux")).toBe(true);
    expect(isProtected(app("waybar"), "linux")).toBe(true);
    expect(isProtected(app("firefox"), "linux")).toBe(false);
  });

  test("user exclusions match names, bundle ids and ignore .app/.exe", () => {
    const excluded = parseList("Slack, spotify.exe\ncom.apple.Safari");
    expect(isUserExcluded(app("slack"), excluded)).toBe(true);
    expect(isUserExcluded(app("Spotify"), excluded)).toBe(true);
    expect(isUserExcluded(app("Safari", { bundleId: "com.apple.Safari" }), excluded)).toBe(true);
    expect(isUserExcluded(app("firefox"), excluded)).toBe(false);
    expect(isUserExcluded(app("anything"), [])).toBe(false);
  });

  test("planQuit drops protected pids and sorts out skipped apps", () => {
    const apps = [
      app("firefox", { pids: [1] }),
      app("slack", { pids: [2] }),
      app("terminal-running-vicinae", { pids: [3] }),
      app("Vicinae", { pids: [4] }),
      app("gnome-shell", { pids: [5] }),
    ];
    const plan = planQuit(apps, { excludedApps: ["slack"] }, "linux", new Set([3]));
    expect(plan.targets.map((a) => a.name)).toEqual(["firefox"]);
    expect(plan.skipped.map((a) => a.name)).toEqual(["slack"]);
  });
});

/** Real child processes let us exercise polling, zombie handling and force quit. */
describe("quitApps", () => {
  const spawnSleeper = (ignoreSigterm = false): { app: AppTarget; kill: () => void } => {
    const child = spawn(
      process.execPath,
      ["-e", ignoreSigterm ? "process.on('SIGTERM',()=>{});setInterval(()=>{},1000)" : "setInterval(()=>{},1000)"],
      { stdio: "ignore" },
    );
    const app: AppTarget = { name: ignoreSigterm ? "stubborn" : "polite", pids: [child.pid as number] };
    return { app, kill: () => child.kill("SIGKILL") };
  };

  const driver: Driver = {
    label: "test",
    listApps: async () => [],
    closeApps: async (apps) => signalApps(apps, "SIGTERM"),
    forceApps: async (apps) => signalApps(apps, "SIGKILL"),
  };

  test("returns as soon as everything exited, without waiting for the grace period", async () => {
    const polite = [spawnSleeper(), spawnSleeper(), spawnSleeper()];
    await Bun.sleep(300); // let the children install their handlers
    const started = Date.now();
    const result = await quitApps(
      { targets: polite.map((p) => p.app), skipped: [] },
      { excludedApps: [], gracePeriodMs: 10_000, forceQuit: false },
      driver,
    );
    expect(result.closed).toHaveLength(3);
    expect(result.remaining).toHaveLength(0);
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  test("reports stragglers when force quit is off", async () => {
    const stubborn = spawnSleeper(true);
    await Bun.sleep(300);
    try {
      const result = await quitApps(
        { targets: [stubborn.app], skipped: [] },
        { excludedApps: [], gracePeriodMs: 600, forceQuit: false },
        driver,
      );
      expect(result.remaining.map((a) => a.name)).toEqual(["stubborn"]);
      expect(isAlive(stubborn.app.pids[0] as number)).toBe(true);
    } finally {
      stubborn.kill();
    }
  });

  test("force quits stragglers after the grace period", async () => {
    const stubborn = spawnSleeper(true);
    await Bun.sleep(300);
    const result = await quitApps(
      { targets: [stubborn.app], skipped: [] },
      { excludedApps: [], gracePeriodMs: 600, forceQuit: true },
      driver,
    );
    expect(result.forced.map((a) => a.name)).toEqual(["stubborn"]);
    expect(result.remaining).toHaveLength(0);
  });

  test("does nothing when there are no targets", async () => {
    const result = await quitApps({ targets: [], skipped: [] }, { excludedApps: [], gracePeriodMs: 100, forceQuit: false }, driver);
    expect(result).toEqual({ closed: [], forced: [], remaining: [], skipped: [] });
  });
});
