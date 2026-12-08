import * as fsp from "node:fs/promises";
import * as path from "node:path";
import { appWindowClass, type InstalledBrowser } from "./browsers";
import type { DesktopIcon } from "./images";
import { applicationsDir, DESKTOP_PREFIX, dataHome, iconsDir } from "./paths";

/** Theme icon used when no icon could be found for a site. */
export const FALLBACK_ICON = "web-browser";

export type WebApp = {
	/** Desktop file ID without ".desktop", e.g. "webapp-gmail". */
	id: string;
	file: string;
	name: string;
	url: string;
	/** Absolute icon path, or a theme icon name. */
	icon: string;
	/** Browser ID from BROWSERS, if known. */
	browserId?: string;
	profile: string;
	/** Executable from the Exec line. */
	executable?: string;
	/** Open links to the app's site in the app, when link handling is on. */
	handleLinks: boolean;
	/** Raw file contents, used to keep unknown keys when updating. */
	contents: string;
};

// ---------- Desktop Entry encoding ----------

/** Escape a value for a desktop file string key. */
const escapeValue = (s: string) =>
	s
		.replace(/\\/g, "\\\\")
		.replace(/\n/g, "\\n")
		.replace(/\r/g, "\\r")
		.replace(/\t/g, "\\t");

const unescapeValue = (s: string) =>
	s.replace(
		/\\(.)/g,
		(_, c) =>
			({ s: " ", n: "\n", t: "\t", r: "\r", "\\": "\\" })[c as string] ??
			`\\${c}`,
	);

/** Quote one Exec argument per the Desktop Entry spec (before value escaping). */
export const quoteExecArg = (arg: string) => {
	const escaped = arg.replace(/%/g, "%%");
	if (!/[\s"'\\><~|&;$*?#()`]/.test(escaped)) return escaped;
	return `"${escaped.replace(/(["`$\\])/g, "\\$1")}"`;
};

/** Split an (already value-unescaped) Exec line into arguments. */
export const splitExec = (exec: string) => {
	const args: string[] = [];
	for (const m of exec.matchAll(/"((?:[^"\\]|\\.)*)"|(\S+)/g)) {
		args.push(m[1] !== undefined ? m[1].replace(/\\(["`$\\])/g, "$1") : m[2]);
	}
	return args.map((a) => a.replace(/%%/g, "%"));
};

/** Keys of the [Desktop Entry] group. */
export const parseEntry = (contents: string) => {
	const keys: Record<string, string> = {};
	let inEntry = false;
	for (const line of contents.split(/\r?\n/)) {
		const group = line.match(/^\s*\[(.*)\]\s*$/);
		if (group) {
			inEntry = group[1] === "Desktop Entry";
			continue;
		}
		if (!inEntry || /^\s*(#|$)/.test(line)) continue;
		const eq = line.indexOf("=");
		if (eq > 0)
			keys[line.slice(0, eq).trim()] = unescapeValue(line.slice(eq + 1).trim());
	}
	return keys;
};

// ---------- Reading ----------

const readWebApp = async (
	file: string,
	browsers: InstalledBrowser[],
): Promise<WebApp | undefined> => {
	const contents = await fsp.readFile(file, "utf8");
	const keys = parseEntry(contents);
	const url = keys["X-WebApp-URL"];
	if (!url || !keys.Name) return undefined;
	const args = splitExec(keys.Exec || "");
	const executable = args[0];
	const profile: string =
		keys["X-WebApp-Profile"] ||
		args
			.find((a) => a.startsWith("--profile-directory="))
			?.slice("--profile-directory=".length) ||
		"Default";
	// Launchers made by other tools may not record the browser; recognise it from the Exec line.
	let browserId: string | undefined = keys["X-WebApp-Browser"];
	if (!browserId && executable) {
		const base = path.basename(executable);
		browserId = browsers.find(
			(b) => b.executable === executable || b.executables.includes(base),
		)?.id;
	}
	return {
		id: path.basename(file, ".desktop"),
		file,
		name: keys.Name,
		url,
		icon: keys.Icon || FALLBACK_ICON,
		browserId,
		profile,
		executable,
		handleLinks: keys["X-WebApp-HandleLinks"] === "true",
		contents,
	};
};

export const listWebApps = async (
	browsers: InstalledBrowser[],
): Promise<WebApp[]> => {
	let names: string[];
	try {
		names = await fsp.readdir(applicationsDir);
	} catch (error) {
		// No applications directory just means nothing is installed yet.
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
		throw new Error(
			`Couldn't read ${applicationsDir} (${(error as NodeJS.ErrnoException).code ?? (error as Error).message})`,
		);
	}
	const apps = await Promise.all(
		names
			.filter((n) => n.startsWith(DESKTOP_PREFIX) && n.endsWith(".desktop"))
			.map((n) =>
				readWebApp(path.join(applicationsDir, n), browsers).catch(
					() => undefined,
				),
			),
	);
	return apps
		.filter((a): a is WebApp => a !== undefined)
		.sort((a, b) => a.name.localeCompare(b.name));
};

// ---------- Writing ----------

const slugify = (s: string) =>
	s
		.normalize("NFKD")
		.replace(/[\u0300-\u036f]/g, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "") || "app";

const exists = (file: string) =>
	fsp.access(file).then(
		() => true,
		() => false,
	);

/** A desktop file ID based on the app name that isn't already taken. */
export const newWebAppId = async (name: string) => {
	const base = `${DESKTOP_PREFIX}${slugify(name)}`;
	for (let i = 1; ; i++) {
		const id = i === 1 ? base : `${base}-${i}`;
		if (!(await exists(path.join(applicationsDir, `${id}.desktop`)))) return id;
	}
};

export type WebAppSpec = {
	id: string;
	name: string;
	url: string;
	browser: InstalledBrowser;
	profile: string;
	icon: string;
	handleLinks: boolean;
};

export const atomicWrite = async (file: string, data: string | Buffer) => {
	await fsp.mkdir(path.dirname(file), { recursive: true });
	const tmp = `${file}.${process.pid}.tmp`;
	await fsp.writeFile(tmp, data);
	await fsp.rename(tmp, file);
};

export const writeWebApp = async (spec: WebAppSpec) => {
	const host = new URL(spec.url).hostname;
	const exec = [
		spec.browser.executable,
		`--profile-directory=${spec.profile}`,
		`--app=${spec.url}`,
	]
		.map(quoteExecArg)
		.join(" ");
	const lines = [
		"[Desktop Entry]",
		"Version=1.0",
		"Type=Application",
		`Name=${escapeValue(spec.name)}`,
		`Comment=${escapeValue(`Web app for ${host}`)}`,
		`Exec=${escapeValue(exec)}`,
		`Icon=${escapeValue(spec.icon)}`,
		"Terminal=false",
		`StartupWMClass=${appWindowClass(spec.browser, spec.url, spec.profile)}`,
		"Categories=Network;",
		`X-WebApp-URL=${escapeValue(spec.url)}`,
		`X-WebApp-Browser=${spec.browser.id}`,
		`X-WebApp-Profile=${escapeValue(spec.profile)}`,
		`X-WebApp-HandleLinks=${spec.handleLinks}`,
		"",
	];
	const file = path.join(applicationsDir, `${spec.id}.desktop`);
	await atomicWrite(file, lines.join("\n"));
	return file;
};

/** Replace one key, keeping everything else in the file as it is. */
const setEntryKey = async (app: WebApp, key: string, raw: string) => {
	const value = `${key}=${escapeValue(raw)}`;
	const pattern = new RegExp(`^\\s*${key}\\s*=`);
	let replaced = false;
	let inEntry = false;
	const lines = app.contents.split("\n").map((line) => {
		const group = line.match(/^\s*\[(.*)\]\s*$/);
		if (group) inEntry = group[1] === "Desktop Entry";
		else if (inEntry && !replaced && pattern.test(line)) {
			replaced = true;
			return value;
		}
		return line;
	});
	if (!replaced) lines.splice(lines.indexOf("[Desktop Entry]") + 1, 0, value);
	await atomicWrite(app.file, lines.join("\n"));
};

export const setWebAppIcon = (app: WebApp, icon: string) =>
	setEntryKey(app, "Icon", icon);

export const setWebAppHandleLinks = (app: WebApp, handleLinks: boolean) =>
	setEntryKey(app, "X-WebApp-HandleLinks", String(handleLinks));

// ---------- Icons ----------

/** Icon files belonging to an app that we may safely delete. */
const ownedIconFile = (id: string, icon: string) =>
	path.isAbsolute(icon) &&
	icon.startsWith(dataHome + path.sep) &&
	path.basename(icon).startsWith(`${id}.`)
		? icon
		: undefined;

/** Save an icon for an app and return its path. Replaces the app's previous icon file. */
export const saveIcon = async (
	id: string,
	icon: DesktopIcon,
	previous?: string,
) => {
	const file = path.join(iconsDir, `${id}.${icon.ext}`);
	await atomicWrite(file, icon.data);
	const old = previous && ownedIconFile(id, previous);
	if (old && old !== file) await fsp.rm(old, { force: true });
	return file;
};

export const removeWebApp = async (app: WebApp) => {
	await fsp.rm(app.file, { force: true });
	const icon = ownedIconFile(app.id, app.icon);
	if (icon) await fsp.rm(icon, { force: true });
};
