import { existsSync, rmSync, writeFileSync } from "node:fs";
import { basename, join, relative, sep } from "node:path";
import type { Download, DownloadState } from "./model";

interface Task {
	gid: string;
	status: "active" | "waiting" | "paused" | "error" | "complete" | "removed";
	totalLength: string;
	completedLength: string;
	downloadSpeed: string;
	dir: string;
	files: { selected?: string; path: string; uris: { uri: string }[] }[];
	bittorrent?: { info?: { name: string } };
	followedBy?: string[];
	following?: string;
	infoHash?: string;
	errorMessage?: string;
}

export interface TorrentFile {
	index: string;
	name: string;
	size: number;
	selected: boolean;
}

export class Aria2 {
	constructor(
		private readonly port: number,
		private readonly secret: string,
		private readonly stateDir?: string,
	) {}

	// A metadata GID identifies one add, even if the same torrent is added again.
	private firstStartMarker(gid?: string) {
		return this.stateDir && gid && /^[a-f0-9]{16}$/i.test(gid)
			? join(this.stateDir, `pending-torrent-${gid}`)
			: undefined;
	}

	private clearFirstStart(gid?: string) {
		const marker = this.firstStartMarker(gid);
		if (marker) rmSync(marker, { force: true });
	}

	call<T>(method: string, ...params: unknown[]): Promise<T> {
		return this.rpc(`aria2.${method}`, [`token:${this.secret}`, ...params]);
	}

	private async rpc<T>(method: string, params: unknown[]): Promise<T> {
		const response = await fetch(`http://127.0.0.1:${this.port}/jsonrpc`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				jsonrpc: "2.0",
				id: "vicinae",
				method,
				params,
			}),
			signal: AbortSignal.timeout(5000),
		});
		// aria2 reports RPC errors with a non-2xx status and a JSON body.
		const data = (await response.json()) as {
			result?: T;
			error?: { message: string };
		};
		if (data.error) throw new Error(data.error.message);
		return data.result as T;
	}

	async list(): Promise<Download[]> {
		// Read all queues in one daemon request so a moving task cannot fall between polls.
		const keys: (keyof Task)[] = [
			"gid",
			"status",
			"dir",
			"totalLength",
			"completedLength",
			"downloadSpeed",
			"files",
			"bittorrent",
			"following",
			"infoHash",
			"followedBy",
			"errorMessage",
		];
		const requests = ["tellActive", "tellWaiting", "tellStopped"].map(
			(method) => ({
				methodName: `aria2.${method}`,
				params: [
					`token:${this.secret}`,
					...(method === "tellActive" ? [] : [0, 1000]),
					keys,
				],
			}),
		);
		const results = await this.rpc<([Task[]] | { message: string })[]>(
			"system.multicall",
			[requests],
		);
		if (results.length !== requests.length)
			throw new Error("Incomplete aria2 queue response");
		const tasks = results.flatMap((result) => {
			if (!Array.isArray(result)) throw new Error(result.message);
			return result[0];
		});
		// A direct .torrent download has no info hash until aria2 parses it.
		// Reuse the HTTP row for a single successor. Magnets share an info hash.
		const parentRows = new Map<string, string>();
		for (const task of tasks) {
			if (
				!task.infoHash &&
				task.followedBy?.length === 1 &&
				isTorrentFile(task)
			)
				parentRows.set(task.followedBy[0], task.gid);
		}
		// Keep separate rows for repeated downloads of the same torrent.
		const visible = tasks.filter((task) => !task.followedBy?.length);
		const counts = new Map<string, number>();
		for (const { infoHash } of visible)
			if (infoHash) counts.set(infoHash, (counts.get(infoHash) ?? 0) + 1);
		return visible.map((task) => {
			const download = toDownload(task);
			const marker = this.firstStartMarker(task.following);
			if (
				marker &&
				download.state === "paused" &&
				download.isTorrent &&
				task.files.length > 1 &&
				download.completed === 0 &&
				task.files.every((file) => file.selected === "true") &&
				existsSync(marker)
			) {
				download.awaitingFirstStart = true;
			}
			const parentRow = parentRows.get(task.gid);
			if (parentRow) download.rowId = parentRow;
			else if (task.infoHash && counts.get(task.infoHash) === 1)
				download.rowId = `bt:${task.infoHash}`;
			else if (!task.infoHash && task.bittorrent)
				download.rowId = task.following;
			return download;
		});
	}

	/** With chooseFiles, torrents wait in a paused state once their file list is known. */
	async add(url: string, dir: string, chooseFiles = false): Promise<string> {
		const gid = await this.call<string>("addUri", [url], {
			dir,
			"pause-metadata": String(chooseFiles),
		});
		const marker = this.firstStartMarker(gid);
		if (
			marker &&
			chooseFiles &&
			(/^magnet:/i.test(url) || /\.torrent$/i.test(url.split(/[?#]/, 1)[0]))
		) {
			try {
				writeFileSync(marker, "", { mode: 0o600 });
			} catch (error) {
				console.warn("Could not record torrent start state", error);
			}
		}
		return gid;
	}

	async files(gid: string): Promise<TorrentFile[]> {
		const task = await this.call<{
			dir: string;
			files: {
				index: string;
				path: string;
				length: string;
				selected: string;
			}[];
		}>("tellStatus", gid, ["dir", "files"]);
		return task.files.map((f) => ({
			index: f.index,
			name: displayName(task.dir, f.path, task.files.length > 1),
			size: Number(f.length),
			selected: f.selected === "true",
		}));
	}

	selectFiles(gid: string, indexes: string[]) {
		return this.call("changeOption", gid, { "select-file": indexes.join(",") });
	}

	private async status(gid: string): Promise<Task["status"]> {
		return (await this.call<Task>("tellStatus", gid, ["status"])).status;
	}

	private async waitFor(
		gid: string,
		ready: (status: Task["status"]) => boolean,
		message: string,
	) {
		const deadline = Date.now() + 30_000;
		for (;;) {
			const status = await this.status(gid);
			if (ready(status)) return;
			if (["complete", "error", "removed"].includes(status))
				throw new Error(`Download is ${status}; ${message}`);
			if (Date.now() >= deadline) throw new Error(message);
			await new Promise((resolve) => setTimeout(resolve, 200));
		}
	}

	async pause(gid: string): Promise<void> {
		const status = await this.status(gid);
		if (status === "paused") return;
		if (status !== "active" && status !== "waiting")
			throw new Error(`Cannot pause a ${status} download`);
		try {
			await this.call("forcePause", gid);
		} catch (error) {
			if ((await this.status(gid)) !== "paused") throw error;
		}
		await this.waitFor(
			gid,
			(s) => s === "paused",
			"aria2 has not paused the download yet",
		);
	}

	async resume(gid: string): Promise<void> {
		const { status, following } = await this.call<Task>("tellStatus", gid, [
			"status",
			"following",
		]);
		if (status === "active" || status === "waiting") return;
		if (status !== "paused")
			throw new Error(`Cannot resume a ${status} download`);
		try {
			await this.call("unpause", gid);
		} catch (error) {
			if (!["active", "waiting", "complete"].includes(await this.status(gid)))
				throw error;
		}
		this.clearFirstStart(following);
		await this.waitFor(
			gid,
			(s) => ["active", "waiting", "complete"].includes(s),
			"aria2 has not resumed the download yet",
		);
	}

	/** Changing an active torrent's selection restarts it in aria2; make that transition explicit. */
	async applySelection(gid: string, indexes: string[]): Promise<void> {
		if (!indexes.length) throw new Error("Select at least one file");
		const status = await this.status(gid);
		if (!["active", "waiting", "paused"].includes(status))
			throw new Error(`Cannot select files for a ${status} download`);
		if (status === "active" || status === "waiting") await this.pause(gid);
		await this.selectFiles(gid, indexes);
		await this.resume(gid);
	}

	async remove(
		gid: string,
		beforeForget?: (download: Download) => Promise<void>,
	): Promise<void> {
		let task = await this.call<Task>("tellStatus", gid);
		if (beforeForget) {
			// Removing a paused task can discard its GID immediately. Keep it
			// paused and retryable until Trash has confirmed the files are gone.
			if (task.status === "active" || task.status === "waiting") {
				await this.pause(gid);
				task = await this.call<Task>("tellStatus", gid);
			}
			if (task.status === "active" || task.status === "waiting")
				throw new Error("Download is still running. No files were moved.");
			if (task.followedBy?.length)
				throw new Error(
					"The torrent metadata has been replaced by the actual download. Select the new torrent entry.",
				);
			await beforeForget(toDownload(task));
		}

		this.clearFirstStart(task.following ?? gid);
		if (["active", "waiting", "paused"].includes(task.status)) {
			await this.call("forceRemove", gid);
			const deadline = Date.now() + 30_000;
			for (;;) {
				let status: Task["status"];
				try {
					status = await this.status(gid);
				} catch (error) {
					// Only accept a missing GID after a successful forceRemove.
					if (
						error instanceof Error &&
						error.message === `GID ${gid} is not found`
					)
						return;
					throw error;
				}
				if (!["active", "waiting", "paused"].includes(status)) break;
				if (Date.now() >= deadline)
					throw new Error("aria2 did not remove the download in time");
				await new Promise((resolve) => setTimeout(resolve, 200));
			}
		}
		await this.call("removeDownloadResult", gid);
	}
}

/** Path inside the torrent, without the folder every file shares. */
function displayName(dir: string, path: string, inFolder: boolean): string {
	const parts = relative(dir, path).split(sep);
	return (
		(inFolder && parts.length > 1 ? parts.slice(1) : parts).join(sep) || path
	);
}

const STATES: Record<Task["status"], DownloadState> = {
	active: "active",
	waiting: "queued",
	paused: "paused",
	complete: "complete",
	error: "error",
	removed: "error",
};

function isTorrentFile(task: Task): boolean {
	const file = task.files[0];
	return (
		!task.bittorrent &&
		(file?.path.toLowerCase().endsWith(".torrent") ||
			!!file?.uris.some(({ uri }) =>
				uri.split(/[?#]/, 1)[0].toLowerCase().endsWith(".torrent"),
			))
	);
}

function toDownload(task: Task): Download {
	const paths = task.files
		.map((f) => f.path)
		.filter((p) => p && !p.startsWith("[METADATA]"));
	const url = task.files[0]?.uris[0]?.uri;
	const torrentName = task.bittorrent?.info?.name;

	// For multi-file torrents the unit is the folder directly inside the download dir.
	let path: string | undefined = paths[0];
	if (path && task.files.length > 1) {
		const top = relative(task.dir, path).split(sep)[0];
		if (
			top &&
			top !== ".." &&
			paths.every((p) => {
				const parts = relative(task.dir, p).split(sep);
				return parts.length > 1 && parts[0] === top;
			})
		)
			path = join(task.dir, top);
	}

	let name = torrentName ?? (path ? basename(path) : undefined);
	// While a magnet link is resolving, aria2 only has this placeholder path.
	name ??= task.files[0]?.path.replace(/^\[METADATA\]/, "") || undefined;
	if (!name && url) name = basename(url.split("?")[0]);

	// A torrent uses a single control file beside the payload or its root folder.
	const targets = [...paths];
	if (path && (task.files.length === 1 || path !== paths[0]))
		targets.push(`${path}.aria2`);

	return {
		id: task.gid,
		resolvingTorrent:
			isTorrentFile(task) ||
			task.files[0]?.path.startsWith("[METADATA]") ||
			(url?.startsWith("magnet:") && !torrentName),
		engine: "aria2",
		name: name || `Download ${task.gid.slice(-6)}`,
		state: STATES[task.status],
		completed: Number(task.completedLength),
		total: Number(task.totalLength),
		speed: Number(task.downloadSpeed),
		dir: task.dir,
		url,
		path,
		files: targets,
		isTorrent: Boolean(task.bittorrent),
		error:
			task.errorMessage ||
			(task.status === "removed"
				? "Stopped; remove the entry or its files"
				: undefined),
		errorDetail: task.errorMessage || undefined,
		fileCount: task.files.length,
	};
}
