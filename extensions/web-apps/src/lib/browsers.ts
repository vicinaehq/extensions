import * as fsp from "node:fs/promises";
import * as path from "node:path";
import { configHome } from "./paths";

/**
 * A Chromium-based browser that supports `--app=<url>` windows.
 *
 * `wmPrefix` is the browser's internal executable name. Chromium names an
 * `--app` window `<wmPrefix>-<host>__<path>-<profile directory>` (see
 * GetXdgAppIdForWebApp in chrome/browser/shell_integration_linux.cc), and the
 * launcher's StartupWMClass must match it so docks and taskbars show the
 * app's icon instead of the browser's.
 */
export type BrowserDefinition = {
	id: string;
	name: string;
	/** Executable names to look for on PATH, in order of preference. */
	executables: string[];
	/**
	 * Absolute paths to use instead of PATH when present. Launchers must not
	 * run the same file as $BROWSER: xdg-settings would then report the
	 * launcher as the default browser, and the browser would think it isn't.
	 */
	preferredPaths?: string[];
	/** Profile data directory, relative to $XDG_CONFIG_HOME. */
	configDir: string;
	wmPrefix: string;
};

export const BROWSERS: BrowserDefinition[] = [
	{
		id: "chrome",
		name: "Google Chrome",
		executables: ["google-chrome-stable", "google-chrome"],
		configDir: "google-chrome",
		wmPrefix: "chrome",
	},
	{
		id: "chromium",
		name: "Chromium",
		executables: ["chromium", "chromium-browser"],
		configDir: "chromium",
		wmPrefix: "chrome",
	},
	{
		id: "brave",
		name: "Brave",
		executables: ["brave", "brave-browser", "brave-browser-stable"],
		configDir: "BraveSoftware/Brave-Browser",
		wmPrefix: "brave",
	},
	{
		id: "brave-origin",
		name: "Brave Origin",
		executables: ["brave-origin"],
		// The AUR package's /usr/bin wrapper also adds the flags from
		// brave-origin-flags.conf, which can override the app's profile.
		preferredPaths: ["/opt/brave-origin-bin/brave-origin"],
		configDir: "BraveSoftware/Brave-Origin",
		wmPrefix: "brave",
	},
	{
		id: "edge",
		name: "Microsoft Edge",
		executables: ["microsoft-edge-stable", "microsoft-edge"],
		configDir: "microsoft-edge",
		wmPrefix: "msedge",
	},
	{
		id: "vivaldi",
		name: "Vivaldi",
		executables: ["vivaldi-stable", "vivaldi"],
		configDir: "vivaldi",
		wmPrefix: "vivaldi",
	},
];

export type Profile = { directory: string; name: string };

export type InstalledBrowser = BrowserDefinition & {
	/** Absolute path of the executable: a preferred path, or else the one found on PATH. */
	executable: string;
	/**
	 * What launchers run: the preferred path, or else the bare name found on
	 * PATH. A bare name keeps working when the browser moves to another PATH
	 * directory, as it does on NixOS between user and system packages.
	 */
	command: string;
	profiles: Profile[];
};

const isExecutable = async (file: string) => {
	try {
		await fsp.access(file, fsp.constants.X_OK);
		return (await fsp.stat(file)).isFile();
	} catch {
		return false;
	}
};

const findFirstExecutable = async (files: string[]) => {
	for (const file of files) if (await isExecutable(file)) return file;
	return undefined;
};

export const findOnPath = async (names: string[]) => {
	const dirs = (process.env.PATH || "/usr/local/bin:/usr/bin:/bin")
		.split(":")
		.filter(Boolean);
	for (const name of names) {
		for (const dir of dirs) {
			const candidate = path.join(dir, name);
			if (await isExecutable(candidate)) return candidate;
		}
	}
	return undefined;
};

/** Profiles listed in the browser's "Local State" file, or just "Default". */
const readProfiles = async (browser: BrowserDefinition): Promise<Profile[]> => {
	try {
		const raw = await fsp.readFile(
			path.join(configHome, browser.configDir, "Local State"),
			"utf8",
		);
		const cache = JSON.parse(raw)?.profile?.info_cache ?? {};
		const profiles = Object.entries(cache).map(([directory, info]) => ({
			directory,
			name: (info as { name?: string })?.name || directory,
		}));
		if (profiles.length) {
			// Default first, then the others in directory order ("Profile 1", "Profile 2", ...).
			return profiles.sort((a, b) =>
				a.directory === "Default"
					? -1
					: b.directory === "Default"
						? 1
						: a.directory.localeCompare(b.directory, undefined, {
								numeric: true,
							}),
			);
		}
	} catch {
		// Never launched yet: Chromium creates "Default" on first run.
	}
	return [{ directory: "Default", name: "Default" }];
};

export const findInstalledBrowsers = async (): Promise<InstalledBrowser[]> => {
	const found = await Promise.all(
		BROWSERS.map(async (browser) => {
			const preferred = await findFirstExecutable(browser.preferredPaths ?? []);
			const executable = preferred ?? (await findOnPath(browser.executables));
			if (!executable) return undefined;
			const command = preferred ?? path.basename(executable);
			return {
				...browser,
				executable,
				command,
				profiles: await readProfiles(browser),
			};
		}),
	);
	return found.filter((b): b is InstalledBrowser => b !== undefined);
};

/** Characters Chromium's ReplaceIllegalCharactersInPath turns into "_" on Linux, plus spaces. */
const ILLEGAL = /[\s/\\:*?"<>|\u0000-\u001f\u007f]/g;

/** The window class (Wayland app ID) Chromium gives an `--app=<url>` window. */
export const appWindowClass = (
	browser: BrowserDefinition,
	url: string,
	profileDirectory: string,
) => {
	const u = new URL(url);
	// GenerateApplicationNameFromURL: host + "_" + path
	const appName = `${u.hostname}_${u.pathname || "/"}`;
	return `${browser.wmPrefix}-${appName}-${profileDirectory}`.replace(
		ILLEGAL,
		"_",
	);
};

export const faviconDatabasePath = (
	browser: BrowserDefinition,
	profileDirectory: string,
) => path.join(configHome, browser.configDir, profileDirectory, "Favicons");
