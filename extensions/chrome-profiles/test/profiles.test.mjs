import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { listProfiles } from "../src/profiles.ts";

const profile = (name, active_time) => ({ profile: { info_cache: { Default: { name, active_time } } } });

function write(path, content = "") {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

// Per platform: an old Chrome profile, a newer Beta one, and Chromium data left by an uninstall.
const LAYOUTS = {
  linux: {
    programs: ["bin/google-chrome-stable", "bin/google-chrome-beta"],
    data: [".config/google-chrome", ".config/google-chrome-beta", ".config/chromium"],
    command: (home) => [join(home, "bin/google-chrome-beta")],
  },
  darwin: {
    programs: ["Applications/Google Chrome.app/x", "Applications/Google Chrome Beta.app/x"],
    data: ["Google/Chrome", "Google/Chrome Beta", "Chromium"].map((d) => `Library/Application Support/${d}`),
    command: (home) => ["open", "-na", join(home, "Applications/Google Chrome Beta.app"), "--args"],
  },
  win32: {
    programs: ["Programs/Google/Chrome/Application/chrome.exe", "Local/Google/Chrome Beta/Application/chrome.exe"],
    data: ["Google/Chrome", "Google/Chrome Beta", "Chromium"].map((d) => `Local/${d}/User Data`),
    command: (home) => [join(home, "Local/Google/Chrome Beta/Application/chrome.exe")],
  },
};

for (const [platform, layout] of Object.entries(LAYOUTS)) {
  // /Applications is absolute, so a real Chrome on a Mac would leak into the fake install.
  test(`lists installed browsers on ${platform}`, { skip: process.platform === "darwin" }, async (t) => {
    const home = mkdtempSync(join(tmpdir(), "chrome-profiles-"));
    const realPlatform = Object.getOwnPropertyDescriptor(process, "platform");
    t.after(() => {
      Object.defineProperty(process, "platform", realPlatform);
      rmSync(home, { recursive: true });
    });

    delete process.env.CHROME_CONFIG_HOME;
    delete process.env.XDG_CONFIG_HOME;
    // Assigned in place: homedir() ignores a replaced process.env object.
    Object.assign(process.env, {
      HOME: home,
      USERPROFILE: home,
      PATH: join(home, "bin"),
      LOCALAPPDATA: join(home, "Local"),
      ProgramFiles: join(home, "Programs"),
    });
    Object.defineProperty(process, "platform", { value: platform });
    layout.programs.forEach((path) => write(join(home, path)));
    layout.data.forEach((path, i) =>
      write(join(home, path, "Local State"), JSON.stringify(profile(["Old", "New", "Gone"][i], i))),
    );

    const profiles = await listProfiles();
    assert.deepEqual(profiles.map((p) => [p.browser.name, p.name]), [["Chrome Beta", "New"], ["Chrome", "Old"]]);
    assert.deepEqual(profiles[0].browser.command, layout.command(home));
  });
}
