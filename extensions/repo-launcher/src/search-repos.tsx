import {
  Action,
  ActionPanel,
  Application,
  Icon,
  List,
  Toast,
  closeMainWindow,
  getPreferenceValues,
  open,
  runInTerminal,
  showToast,
} from "@vicinae/api";
import { spawn } from "node:child_process";
import { accessSync, constants } from "node:fs";
import { readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, delimiter, join, resolve } from "node:path";
import { useEffect, useState } from "react";

type Prefs = {
  roots?: string;
  maxDepth?: string;
  ignore?: string;
  editor?: Application;
  terminalCommand?: string;
  herdr?: boolean;
  herdrTarget?: "tab" | "space" | "right" | "down";
};

type Repo = { path: string; name: string; display: string };

const HOME = homedir();
const expand = (p: string) => resolve(p.replace(/^~(?=$|\/)/, HOME));
const list = (s: string | undefined) =>
  (s ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

async function findRepos(prefs: Prefs): Promise<Repo[]> {
  const roots = list(prefs.roots || "~/Projects").map(expand);
  const maxDepth = Math.max(1, parseInt(prefs.maxDepth || "5", 10) || 5);
  const ignore = new Set(list(prefs.ignore));
  const found = new Map<string, Repo>();

  async function walk(dir: string, depth: number) {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return; // missing or unreadable folder
    }
    if (entries.some((e) => e.name === ".git" && (e.isDirectory() || e.isFile()))) {
      found.set(dir, { path: dir, name: basename(dir), display: dir.replace(HOME, "~") });
    }
    if (depth >= maxDepth) return;
    await Promise.all(
      entries
        .filter((e) => e.isDirectory() && !e.isSymbolicLink() && e.name !== ".git" && !ignore.has(e.name))
        .map((e) => walk(join(dir, e.name), depth + 1)),
    );
  }

  await Promise.all(roots.map((r) => walk(r, 0)));
  return [...found.values()].sort((a, b) => a.display.localeCompare(b.display, undefined, { sensitivity: "base" }));
}

function which(bin: string): string | undefined {
  const dirs = [...(process.env.PATH ?? "").split(delimiter), join(HOME, ".local/bin")];
  for (const d of dirs) {
    const p = join(d, bin);
    try {
      accessSync(p, constants.X_OK);
      return p;
    } catch {
      /* keep looking */
    }
  }
}

async function fail(title: string, e: unknown) {
  await showToast({ style: Toast.Style.Failure, title, message: e instanceof Error ? e.message : String(e) });
}

async function openInEditor(repo: Repo, editor?: Application) {
  try {
    await open(repo.path, editor);
    await closeMainWindow();
  } catch (e) {
    await fail(`Couldn't open in ${editor?.name ?? "editor"}`, e);
  }
}

// Run a program without a shell; resolves to true on exit code 0, toasts otherwise.
// Long-running GUI apps (e.g. a terminal) count as success once they've stayed up briefly.
function spawnChecked(bin: string, args: string[], cwd?: string): Promise<boolean> {
  return new Promise((done) => {
    let stderr = "";
    let settled = false;
    const finish = (ok: boolean, msg?: string) => {
      if (settled) return;
      settled = true;
      if (!ok) fail(`Couldn't run ${basename(bin)}`, msg);
      done(ok);
    };
    const child = spawn(bin, args, { cwd, detached: true, stdio: ["ignore", "ignore", "pipe"] });
    child.stderr?.on("data", (d) => (stderr += d));
    child.on("error", (e) => finish(false, e.message));
    child.on("exit", (code) => finish(code === 0, stderr.trim() || `exit code ${code}`));
    setTimeout(() => {
      child.stderr?.destroy();
      child.unref();
      finish(true);
    }, 1500);
  });
}

async function openInTerminal(repo: Repo, command?: string) {
  const template = (command ?? "").trim();
  if (!template) {
    try {
      await runInTerminal([process.env.SHELL || "/bin/sh"], { workingDirectory: repo.path, title: repo.name });
      await closeMainWindow();
    } catch (e) {
      await fail("Couldn't open terminal", e);
    }
    return;
  }
  const [cmd, ...rest] = template.split(/\s+/);
  const bin = cmd.includes("/") ? expand(cmd) : which(cmd);
  if (!bin) return fail(`${cmd} not found`, "Check the Terminal Command preference.");
  const args = rest.map((a) => a.replaceAll("{path}", repo.path));
  if (await spawnChecked(bin, args, repo.path)) await closeMainWindow();
}

async function openInHerdr(repo: Repo, target: Prefs["herdrTarget"] = "tab") {
  const bin = which("herdr-app");
  if (!bin) return fail("herdr-app not found", "Install Herdr or add herdr-app to your PATH.");
  const args =
    target === "space"
      ? ["do", "space.new", "--name", repo.name, "--folder", repo.path]
      : target === "right" || target === "down"
        ? ["do", "terminal.open", "--place", target, "--name", repo.name, "--folder", repo.path]
        : ["do", "tab.new", "--name", repo.name, "--folder", repo.path];
  if (await spawnChecked(bin, args)) await closeMainWindow();
}

export default function Command() {
  const prefs = getPreferenceValues<Prefs>();
  const [repos, setRepos] = useState<Repo[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    findRepos(prefs)
      .then(setRepos)
      .catch((e) => fail("Couldn't list repos", e))
      .finally(() => setLoading(false));
  }, []);

  const editorName = prefs.editor?.name ?? "Default App";
  const terminalName = basename((prefs.terminalCommand ?? "").trim().split(/\s+/)[0] || "") || "Terminal";

  return (
    <List isLoading={loading} searchBarPlaceholder="Search repos..." navigationTitle="Open Repo">
      {!loading && repos.length === 0 && (
        <List.EmptyView
          icon={Icon.MagnifyingGlass}
          title="No git repos found"
          description="Change Search Folders or Max Depth in this extension's preferences."
        />
      )}
      <List.Section title="Repos" subtitle={String(repos.length)}>
        {repos.map((r) => (
          <List.Item
            key={r.path}
            title={r.name}
            subtitle={r.display}
            icon={Icon.Folder}
            keywords={[r.display]}
            actions={
              <ActionPanel>
                <Action title={`Open in ${editorName}`} icon={Icon.Code} onAction={() => openInEditor(r, prefs.editor)} />
                <Action
                  title={`Open in ${terminalName}`}
                  icon={Icon.Terminal}
                  shortcut={{ modifiers: ["ctrl"], key: "t" }}
                  onAction={() => openInTerminal(r, prefs.terminalCommand)}
                />
                {prefs.herdr && (
                  <Action
                    title="Open in Herdr"
                    icon={Icon.AppWindow}
                    shortcut={{ modifiers: ["ctrl"], key: "h" }}
                    onAction={() => openInHerdr(r, prefs.herdrTarget)}
                  />
                )}
                <Action.ShowInFinder title="Show in File Manager" path={r.path} shortcut={{ modifiers: ["ctrl"], key: "o" }} />
                <Action.CopyToClipboard
                  title="Copy Path"
                  content={r.path}
                  shortcut={{ modifiers: ["ctrl", "shift"], key: "c" }}
                />
              </ActionPanel>
            }
          />
        ))}
      </List.Section>
    </List>
  );
}
