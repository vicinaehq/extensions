import { execFile } from "node:child_process";
import * as fsp from "node:fs/promises";
import * as path from "node:path";
import { promisify } from "node:util";
import { findOnPath } from "./browsers";
import {
	atomicWrite,
	listWebApps,
	parseEntry,
	quoteExecArg,
	splitExec,
	type WebApp,
} from "./desktop";
import { applicationsDir, dataHome } from "./paths";

/**
 * Link handling: a small generated shell script becomes the default handler
 * for http and https links. It opens links to a web app's site in that web
 * app, and passes every other link on to the browser that was the default
 * before. The script runs on its own, so links keep working without Vicinae.
 */

const ROUTER_ID = "web-apps-link-router.desktop";
const routerDesktop = path.join(applicationsDir, ROUTER_ID);
const routerScript = path.join(dataHome, "web-apps", "open-link");
const SCHEMES = ["x-scheme-handler/http", "x-scheme-handler/https"];

const run = promisify(execFile);

const xdgMime = async (...args: string[]) => {
	try {
		return (await run("xdg-mime", args)).stdout.trim();
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT")
			throw new Error("xdg-mime not found. Install xdg-utils.");
		throw error;
	}
};

const readRouterKeys = async () => {
	try {
		return parseEntry(await fsp.readFile(routerDesktop, "utf8"));
	} catch {
		return undefined;
	}
};

const defaultFor = (scheme: string) => xdgMime("query", "default", scheme);

/** The schemes whose default handler isn't `id`. */
const schemesNotHandledBy = async (id: string) => {
	const defaults = await Promise.all(SCHEMES.map(defaultFor));
	return SCHEMES.filter((_, i) => defaults[i] !== id);
};

/** True when the router is installed and is the default handler for http and https links. */
export const isLinkHandlingOn = async () =>
	Boolean(await readRouterKeys()) &&
	(await schemesNotHandledBy(ROUTER_ID)).length === 0;

/** Single-quote a string for sh. */
const sh = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/** Where a desktop file ID is installed, searching the XDG data dirs in order. */
const findDesktopFile = async (id: string) => {
	const dirs = [
		dataHome,
		...(process.env.XDG_DATA_DIRS || "/usr/local/share:/usr/share").split(":"),
	].filter(Boolean);
	for (const dir of dirs) {
		const file = path.join(dir, "applications", id);
		try {
			await fsp.access(file);
			return file;
		} catch {
			// Try the next one.
		}
	}
	return undefined;
};

/** The fallback browser's command as sh words, with "$@" where the link goes. */
const fallbackCommand = async (id: string) => {
	const file = await findDesktopFile(id);
	if (!file)
		throw new Error(`Couldn't find ${id}, the browser to fall back to`);
	const exec = parseEntry(await fsp.readFile(file, "utf8")).Exec;
	if (!exec) throw new Error(`${id} has no Exec line`);
	let placed = false;
	const words: string[] = [];
	const args = splitExec(exec);
	// A Nix store path disappears after an update. The bare name on PATH is
	// stable, also when the package moves between user and system profiles.
	if (args[0]?.startsWith("/nix/store/")) {
		const name = path.basename(args[0]);
		if (await findOnPath([name])) args[0] = name;
	}
	for (const arg of args) {
		if (/^%[uUfF]$/.test(arg)) {
			if (!placed) words.push('"$@"');
			placed = true;
		} else if (!/^%[a-zA-Z]$/.test(arg)) words.push(sh(arg));
	}
	if (!placed) words.push('"$@"');
	return words.join(" ");
};

/** Hosts are compared without a leading "www.", so links to either form match. */
const bareHost = (host: string) => host.toLowerCase().replace(/^www\./, "");

type Route = { app: WebApp; host: string; path: string; words: string };

const routeFor = (app: WebApp): Route | undefined => {
	const args = splitExec(parseEntry(app.contents).Exec || "");
	const appArg = args.findIndex((a) => a.startsWith("--app="));
	if (appArg < 1) return undefined;
	const url = new URL(app.url);
	const words = args.map((a, i) => (i === appArg ? '"--app=$url"' : sh(a)));
	return {
		app,
		host: bareHost(url.hostname),
		path: url.pathname || "/",
		words: words.join(" "),
	};
};

/**
 * The case patterns for each route. A link matches its app by host. When
 * several apps share a host, the ones with longer paths only match links
 * under their path, and the shortest takes the rest of the host.
 */
const casePatterns = (routes: Route[]) => {
	const sorted = [...routes].sort(
		(a, b) =>
			a.host.localeCompare(b.host) ||
			b.path.length - a.path.length ||
			a.app.name.localeCompare(b.app.name),
	);
	return sorted.map((route, i) => {
		const lastForHost = sorted[i + 1]?.host !== route.host;
		if (lastForHost) return { route, pattern: `${sh(`${route.host}/`)}*` };
		const base = route.path.replace(/\/$/, "");
		return {
			route,
			pattern: `${sh(`${route.host}${base}`)}|${sh(`${route.host}${base}/`)}*`,
		};
	});
};

const writeRouter = async (apps: WebApp[], fallback: string) => {
	const routes = apps
		.filter((a) => a.handleLinks)
		.map(routeFor)
		.filter((r): r is Route => r !== undefined);
	const cases = casePatterns(routes).map(
		({ route, pattern }) =>
			`\t${pattern}) # ${route.app.name.replace(/\n/g, " ")}\n\t\texec ${route.words} ;;`,
	);
	const script = `#!/bin/sh
# Generated by the Vicinae Web Apps extension; rewritten whenever web apps change.
# Opens links to web apps' sites in those web apps, and other links in ${fallback}.

fallback() { exec ${await fallbackCommand(fallback)}; }

url=$1
case $url in
[hH][tT][tT][pP]://* | [hH][tT][tT][pP][sS]://*) ;;
*) fallback "$@" ;;
esac

rest=\${url#*://}
hostpath=\${rest%%[?#]*}
host=\${hostpath%%/*}
case $hostpath in
*/*) path=/\${hostpath#*/} ;;
*) path=/ ;;
esac
host=\${host##*@}
host=\${host%%:*}
host=$(printf '%s' "$host" | tr '[:upper:]' '[:lower:]')
host=\${host#www.}

case $host$path in
${cases.join("\n")}
esac
fallback "$@"
`;
	await atomicWrite(routerScript, script);
	await fsp.chmod(routerScript, 0o755);
	const desktop = [
		"[Desktop Entry]",
		"Version=1.0",
		"Type=Application",
		"Name=Web Apps Link Router",
		"Comment=Opens links in the matching web app, or else in your browser",
		`Exec=${quoteExecArg(routerScript).replace(/\\/g, "\\\\")} %u`,
		"Icon=web-browser",
		"Terminal=false",
		"NoDisplay=true",
		`MimeType=${SCHEMES.join(";")};`,
		`X-WebApp-Fallback=${fallback}`,
		"",
	];
	await atomicWrite(routerDesktop, desktop.join("\n"));
};

/** Make the router the default link handler, remembering the current one. */
export const turnOnLinkHandling = async () => {
	const current = await defaultFor("x-scheme-handler/https");
	const fallback =
		current && current !== ROUTER_ID
			? current
			: (await readRouterKeys())?.["X-WebApp-Fallback"];
	if (!fallback)
		throw new Error("No default browser is set to send other links to");
	await writeRouter(await listWebApps([]), fallback);
	// mimeapps.list can be read-only (Home Manager) and already list the router,
	// so only set the schemes that don't resolve to it yet.
	const unset = await schemesNotHandledBy(ROUTER_ID);
	if (unset.length) await xdgMime("default", ROUTER_ID, ...unset);
	return fallback;
};

/** Give links back to the browser that had them before, and remove the router. */
export const turnOffLinkHandling = async () => {
	const fallback = (await readRouterKeys())?.["X-WebApp-Fallback"];
	const notRouted = await schemesNotHandledBy(ROUTER_ID);
	const routed = SCHEMES.filter((s) => !notRouted.includes(s));
	await fsp.rm(routerDesktop, { force: true });
	await fsp.rm(routerScript, { force: true });
	if (!fallback || !routed.length) return fallback;
	// Without the router, a read-only list of defaults (Home Manager) can
	// already resolve to the browser. Set each scheme that the router had
	// and that doesn't resolve to the browser now, including any that still
	// name the removed router.
	const notFallback = await schemesNotHandledBy(fallback);
	const restore = routed.filter((s) => notFallback.includes(s));
	if (restore.length) await xdgMime("default", fallback, ...restore);
	return fallback;
};

/** Rewrite the router after web apps change. Does nothing while it's off. */
export const syncLinkRouter = async () => {
	const fallback = (await readRouterKeys())?.["X-WebApp-Fallback"];
	if (fallback) await writeRouter(await listWebApps([]), fallback);
};
