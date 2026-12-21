import { homedir } from "node:os";
import * as path from "node:path";

export const dataHome =
	process.env.XDG_DATA_HOME || path.join(homedir(), ".local/share");
export const configHome =
	process.env.XDG_CONFIG_HOME || path.join(homedir(), ".config");

/** Where launcher (.desktop) files are written. */
export const applicationsDir = path.join(dataHome, "applications");

/** Where downloaded app icons are stored. Kept outside the extension's own
 * support directory so launchers keep their icons if the extension is removed. */
export const iconsDir = path.join(dataHome, "web-apps", "icons");

/** File name prefix for every launcher this extension manages. */
export const DESKTOP_PREFIX = "webapp-";
