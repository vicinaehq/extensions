import { LocalStorage, environment } from "@vicinae/api";
import { writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { run, which } from "./exec";

/** All our keybinding entries are named with this prefix, so we never touch anyone else's. */
const PREFIX = "vsb-";
const STORE_KEY = "hotkeys";

export type HotkeyTarget = { kind: "sound"; id: string; name: string } | { kind: "stop" };
export type SavedHotkey = { accel: string; name: string; entry: string };

type Desktop = {
  kind: "cinnamon" | "gnome";
  listSchema: string;
  listKey: string;
  entrySchema: string;
  entryPath: (entry: string) => string;
  /** custom-list holds bare names on Cinnamon, full dconf paths on GNOME */
  listItem: (entry: string) => string;
  bindingIsArray: boolean;
  builtinSchemas: string[];
};

const CINNAMON: Desktop = {
  kind: "cinnamon",
  listSchema: "org.cinnamon.desktop.keybindings",
  listKey: "custom-list",
  entrySchema: "org.cinnamon.desktop.keybindings.custom-keybinding",
  entryPath: (e) => `/org/cinnamon/desktop/keybindings/custom-keybindings/${e}/`,
  listItem: (e) => e,
  bindingIsArray: true,
  builtinSchemas: ["org.cinnamon.desktop.keybindings.wm", "org.cinnamon.desktop.keybindings.media-keys"],
};

const GNOME: Desktop = {
  kind: "gnome",
  listSchema: "org.gnome.settings-daemon.plugins.media-keys",
  listKey: "custom-keybindings",
  entrySchema: "org.gnome.settings-daemon.plugins.media-keys.custom-keybinding",
  entryPath: (e) => `/org/gnome/settings-daemon/plugins/media-keys/custom-keybindings/${e}/`,
  listItem: (e) => `/org/gnome/settings-daemon/plugins/media-keys/custom-keybindings/${e}/`,
  bindingIsArray: false,
  builtinSchemas: ["org.gnome.desktop.wm.keybindings", "org.gnome.shell.keybindings", "org.gnome.settings-daemon.plugins.media-keys"],
};

export class UnsupportedDesktopError extends Error {}

function gsettings() {
  const bin = which("gsettings");
  if (!bin) throw new UnsupportedDesktopError("gsettings not found");
  return bin;
}

async function schemaExists(bin: string, schema: string) {
  try {
    await run(bin, ["list-keys", schema]);
    return true;
  } catch {
    return false;
  }
}

export async function detectDesktop(): Promise<Desktop> {
  const bin = gsettings();
  // The launcher often runs as a service without XDG_CURRENT_DESKTOP, so fall back to which schema exists.
  const de = (process.env.XDG_CURRENT_DESKTOP ?? "").toLowerCase();
  const candidates = de.includes("cinnamon") ? [CINNAMON] : de.includes("gnome") ? [GNOME] : de ? [] : [CINNAMON, GNOME];
  for (const d of candidates) {
    if (await schemaExists(bin, d.listSchema)) return d;
  }
  throw new UnsupportedDesktopError(
    `Global hotkeys are supported on Cinnamon and GNOME. On ${process.env.XDG_CURRENT_DESKTOP || "this desktop"}, bind the copied command to a key in your desktop's keyboard settings.`,
  );
}

// ---------- GVariant string helpers ----------

export function parseStrv(out: string): string[] {
  const items: string[] = [];
  const re = /'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"/g;
  for (const m of out.matchAll(re)) items.push((m[1] ?? m[2]).replace(/\\(.)/g, "$1"));
  return items;
}

const quote = (s: string) => `'${s.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
const strv = (items: string[]) => (items.length ? `[${items.map(quote).join(", ")}]` : "@as []");

// ---------- accelerators ----------

const MODS: Record<string, string> = {
  ctrl: "<Primary>",
  control: "<Primary>",
  primary: "<Primary>",
  alt: "<Alt>",
  shift: "<Shift>",
  super: "<Super>",
  win: "<Super>",
  meta: "<Super>",
};
const NAMED_KEYS: Record<string, string> = {
  space: "space",
  enter: "Return",
  return: "Return",
  tab: "Tab",
  backspace: "BackSpace",
  delete: "Delete",
  insert: "Insert",
  home: "Home",
  end: "End",
  pageup: "Page_Up",
  pagedown: "Page_Down",
  up: "Up",
  down: "Down",
  left: "Left",
  right: "Right",
  minus: "minus",
  "-": "minus",
  equal: "equal",
  "=": "equal",
  comma: "comma",
  ",": "comma",
  period: "period",
  ".": "period",
  slash: "slash",
  "/": "slash",
  semicolon: "semicolon",
  ";": "semicolon",
  grave: "grave",
  "`": "grave",
};

/** "ctrl+alt+1" -> "<Primary><Alt>1"; throws with a readable message when invalid. */
export function toAccelerator(input: string): string {
  const parts = input
    .toLowerCase()
    .split("+")
    .map((p) => p.trim())
    .filter(Boolean);
  if (!parts.length) throw new Error("Type a shortcut such as ctrl+alt+1");
  const keyPart = parts.pop() as string;
  const mods = new Set<string>();
  for (const p of parts) {
    const m = MODS[p];
    if (!m) throw new Error(`Unknown modifier "${p}". Use ctrl, alt, shift or super.`);
    mods.add(m);
  }
  let key: string | undefined;
  if (/^[a-z0-9]$/.test(keyPart)) key = keyPart;
  else if (/^f([1-9]|1[0-9]|2[0-4])$/.test(keyPart)) key = keyPart.toUpperCase();
  else if (/^(kp|numpad)[0-9]$/.test(keyPart)) key = `KP_${keyPart.slice(-1)}`;
  else key = NAMED_KEYS[keyPart];
  if (!key) throw new Error(`Unknown key "${keyPart}"`);
  const bareAllowed = /^F(1[3-9]|2[0-4])$/.test(key);
  if (!mods.size && !bareAllowed) throw new Error("Add at least one modifier (ctrl, alt, shift or super)");
  if (mods.size === 1 && mods.has("<Shift>") && key.length === 1)
    throw new Error("Shift + a letter or digit would block normal typing; add ctrl, alt or super");
  const order = ["<Primary>", "<Shift>", "<Alt>", "<Super>"];
  return order.filter((m) => mods.has(m)).join("") + key;
}

export function displayAccelerator(accel: string): string {
  const names: Record<string, string> = { Primary: "Ctrl", Control: "Ctrl", Ctrl: "Ctrl", Alt: "Alt", Shift: "Shift", Super: "Super" };
  const mods = [...accel.matchAll(/<(\w+)>/g)].map((m) => names[m[1]] ?? m[1]);
  const key = accel.replace(/<\w+>/g, "").replace(/^KP_/, "Num ");
  return [...mods, key.length === 1 ? key.toUpperCase() : key].join("+");
}

function normalize(accel: string) {
  const mods = [...accel.matchAll(/<(\w+)>/g)]
    .map((m) => m[1].toLowerCase())
    .map((m) => (m === "control" || m === "ctrl" ? "primary" : m))
    .sort();
  return `${mods.join("+")}|${accel.replace(/<\w+>/g, "").toLowerCase()}`;
}

// ---------- storage ----------

export async function savedHotkeys(): Promise<Record<string, SavedHotkey>> {
  const raw = await LocalStorage.getItem<string>(STORE_KEY);
  try {
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

async function saveHotkeys(map: Record<string, SavedHotkey>) {
  await LocalStorage.setItem(STORE_KEY, JSON.stringify(map));
}

const targetKey = (t: HotkeyTarget) => (t.kind === "stop" ? "stop" : t.id);

// ---------- command to bind ----------

/** The Vicinae entrypoint for a command of this extension, as `vicinae cmd ls` prints it. */
async function entrypoint(command: string): Promise<{ vicinae: string; id: string }> {
  const vicinae = which("vicinae");
  if (!vicinae) throw new Error("The vicinae CLI was not found on PATH");
  const lines = (await run(vicinae, ["cmd", "ls"])).split("\n").map((l) => l.trim());
  const id =
    lines.find((l) => l.endsWith(`:${command}`) && l.includes(environment.extensionName)) ??
    lines.find((l) => l.endsWith(`:${command}`) && l.includes("soundboard"));
  if (!id) throw new Error(`Couldn't find the ${command} command in "vicinae cmd ls"`);
  return { vicinae, id };
}

/** argv for the key binding. Only our own ids go in: never file names or other user text. */
export async function bindingArgv(target: HotkeyTarget): Promise<string[]> {
  if (target.kind === "stop") {
    const { vicinae, id } = await entrypoint("stop-sounds");
    return [vicinae, "cmd", "launch", id];
  }
  if (!/^[0-9a-f]{12}$/.test(target.id)) throw new Error("Invalid sound id");
  const { vicinae, id } = await entrypoint("play-sound");
  return [vicinae, "cmd", "launch", id, target.id];
}

export const argvToCommand = (argv: string[]) => argv.map((a) => (/^[\w@/.:+-]+$/.test(a) ? a : quote(a))).join(" ");

// ---------- desktop keybindings ----------

async function allBindings(bin: string, d: Desktop, excludeEntry?: string): Promise<Map<string, string>> {
  const used = new Map<string, string>();
  for (const schema of d.builtinSchemas) {
    let out = "";
    try {
      out = await run(bin, ["list-recursively", schema]);
    } catch {
      continue;
    }
    for (const line of out.split("\n")) {
      const [, key, value] = line.match(/^\S+\s+(\S+)\s+(.*)$/) ?? [];
      if (!key || !value) continue;
      for (const a of parseStrv(value)) if (a.includes("<") || /^F\d+$/.test(a)) used.set(normalize(a), `${schema} ${key}`);
    }
  }
  const list = parseStrv(await run(bin, ["get", d.listSchema, d.listKey]));
  for (const item of list) {
    const entry = item.replace(/\/$/, "").split("/").pop() as string;
    if (entry === excludeEntry) continue;
    const path = d.kind === "gnome" ? item : d.entryPath(entry);
    try {
      const raw = await run(bin, ["get", `${d.entrySchema}:${path}`, "binding"]);
      const name = parseStrv(await run(bin, ["get", `${d.entrySchema}:${path}`, "name"]))[0] ?? entry;
      for (const a of parseStrv(raw)) used.set(normalize(a), `custom shortcut "${name}"`);
    } catch {
      /* stale list entry */
    }
  }
  return used;
}

async function backupOnce(bin: string, d: Desktop) {
  if (await LocalStorage.getItem("backup-done")) return;
  const list = await run(bin, ["get", d.listSchema, d.listKey]);
  await mkdir(environment.supportPath, { recursive: true });
  await writeFile(
    join(environment.supportPath, `keybindings-backup-${Date.now()}.txt`),
    `${d.listSchema} ${d.listKey}\n${list}`,
  );
  await LocalStorage.setItem("backup-done", true);
}

export async function assignHotkey(target: HotkeyTarget, input: string): Promise<SavedHotkey> {
  const accel = toAccelerator(input);
  const d = await detectDesktop();
  const bin = gsettings();
  const key = targetKey(target);
  const entry = `${PREFIX}${key}`;

  const used = await allBindings(bin, d, entry);
  const clash = used.get(normalize(accel));
  if (clash) throw new Error(`${displayAccelerator(accel)} is already used by ${clash}`);

  const argv = await bindingArgv(target);
  const name = target.kind === "stop" ? "Soundboard: stop sounds" : `Soundboard: ${target.name}`;
  await backupOnce(bin, d);

  const path = `${d.entrySchema}:${d.entryPath(entry)}`;
  await run(bin, ["set", path, "name", quote(name)]);
  await run(bin, ["set", path, "command", quote(argvToCommand(argv))]);
  await run(bin, ["set", path, "binding", d.bindingIsArray ? strv([accel]) : quote(accel)]);

  const list = parseStrv(await run(bin, ["get", d.listSchema, d.listKey]));
  const item = d.listItem(entry);
  if (!list.includes(item)) await run(bin, ["set", d.listSchema, d.listKey, strv([...list, item])]);

  const saved = { accel, name, entry };
  const map = await savedHotkeys();
  map[key] = saved;
  await saveHotkeys(map);
  return saved;
}

export async function removeHotkey(target: HotkeyTarget | { kind: "key"; key: string }): Promise<void> {
  const key = target.kind === "key" ? target.key : targetKey(target);
  const entry = `${PREFIX}${key}`;

  // Remove the desktop shortcut first; only forget it once that succeeded, so a failure
  // never leaves an installed shortcut that the extension no longer shows.
  const d = await detectDesktop();
  const bin = gsettings();
  const list = parseStrv(await run(bin, ["get", d.listSchema, d.listKey]));
  const item = d.listItem(entry);
  if (list.includes(item)) await run(bin, ["set", d.listSchema, d.listKey, strv(list.filter((i) => i !== item))]);
  await run(bin, ["reset-recursively", `${d.entrySchema}:${d.entryPath(entry)}`]);

  const map = await savedHotkeys();
  delete map[key];
  await saveHotkeys(map);
}

/** Remove every soundboard keybinding, including ones whose sound no longer exists. */
export async function removeAllHotkeys(): Promise<number> {
  const d = await detectDesktop();
  const bin = gsettings();
  const list = parseStrv(await run(bin, ["get", d.listSchema, d.listKey]));
  const ours = list.filter((i) => (i.replace(/\/$/, "").split("/").pop() ?? "").startsWith(PREFIX));
  if (ours.length) await run(bin, ["set", d.listSchema, d.listKey, strv(list.filter((i) => !ours.includes(i)))]);
  for (const i of ours) {
    const entry = i.replace(/\/$/, "").split("/").pop() as string;
    await run(bin, ["reset-recursively", `${d.entrySchema}:${d.entryPath(entry)}`]).catch(() => undefined);
  }
  await saveHotkeys({});
  return ours.length;
}
