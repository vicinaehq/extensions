/**
 * Video downloads run as detached yt-dlp processes, so they keep going (and get
 * merged) after the launcher window closes. Each job is a JSON file plus a log.
 */
import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
	closeSync,
	renameSync,
	realpathSync,
	mkdirSync,
	openSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { open, readFile, readdir, stat } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import type { Download, DownloadState } from "./model";
import { acquireMutation } from "./mutation";
import { findBinary, PATH_ENV } from "./system";

export type Quality = "best" | "1080p" | "720p" | "audio";

interface Job {
	id: string;
	url: string;
	dir: string;
	quality: Quality;
	pid: number;
	paused: boolean;
	/** New jobs have their own output namespace; old jobs keep their filenames. */
	outputId?: string;
}

// Arguments arrive as "$@", so nothing from the URL is interpreted by the shell.
const WRAPPER = 'yt-dlp "$@"; echo "VXEXIT|$?"';

const jobFile = (stateDir: string, id: string) => join(stateDir, `${id}.json`);
const logFile = (stateDir: string, id: string) => join(stateDir, `${id}.log`);

function saveJob(stateDir: string, job: Job): void {
	const target = jobFile(stateDir, job.id);
	const temp = `${target}.${randomUUID()}.tmp`;
	try {
		writeFileSync(temp, JSON.stringify(job), { mode: 0o600 });
		renameSync(temp, target);
	} finally {
		rmSync(temp, { force: true });
	}
}

/** Recognize the common aliases of a YouTube video; preserve other URL queries. */
export function videoKey(link: string): string {
	const url = new URL(link);
	const host = url.hostname.toLowerCase();
	if (
		host === "youtu.be" ||
		host === "youtube.com" ||
		host.endsWith(".youtube.com")
	) {
		const parts = url.pathname.split("/").filter(Boolean);
		const id =
			host === "youtu.be"
				? parts[0]
				: (url.searchParams.get("v") ??
					(["shorts", "live", "embed", "v"].includes(parts[0])
						? parts[1]
						: undefined));
		if (id) return `youtube:${id}`;
	}
	url.hash = "";
	return url.href;
}

function jobs(stateDir: string): Job[] {
	return readdirSync(stateDir)
		.filter((n) => n.endsWith(".json"))
		.map((name) => readJob(stateDir, basename(name, ".json")));
}

function sameDirectory(a: string, b: string): boolean {
	try {
		return realpathSync(a) === realpathSync(b);
	} catch {
		return resolve(a) === resolve(b);
	}
}

function outputToken(job: Job): string {
	return `[${job.quality}-${job.outputId}].`;
}

function belongsToJob(job: Job, file: string): boolean {
	return !job.outputId || basename(file).includes(outputToken(job));
}

function loggedPaths(job: Job, files: Set<string>): string[] {
	return [...files]
		.filter((file) => belongsToJob(job, file))
		.flatMap((file) => [file, `${file}.part`, `${file}.ytdl`]);
}

function jobPaths(stateDir: string, job: Job): string[] {
	// New jobs have unique names. Include fragments even if yt-dlp stopped
	// before logging its destination. Legacy jobs only have the log.
	if (!job.outputId)
		return loggedPaths(job, parseLog(readLog(stateDir, job.id)).files);
	try {
		return readdirSync(job.dir)
			.filter((name) => belongsToJob(job, name))
			.map((name) => join(job.dir, name));
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
		throw error;
	}
}

export function formatArgs(quality: Quality, hasFfmpeg: boolean): string[] {
	if (quality === "audio") {
		return hasFfmpeg
			? ["-f", "ba/b", "-x", "--audio-format", "m4a"]
			: ["-f", "ba[ext=m4a]/ba"];
	}
	const limit = quality === "best" ? "" : `[height<=${quality.slice(0, -1)}]`;
	// Without ffmpeg only pre-merged formats are usable, which guarantees sound.
	if (!hasFfmpeg) return ["-f", `b${limit}`];
	return ["-f", `bv*${limit}+ba/b${limit}`, "--merge-output-format", "mp4/mkv"];
}

function launch(stateDir: string, job: Omit<Job, "pid" | "paused">): void {
	if (!findBinary("yt-dlp"))
		throw new Error(
			"Install yt-dlp with your package manager to download videos.",
		);
	mkdirSync(job.dir, { recursive: true });

	const args = [
		"--ignore-config",
		"--no-playlist",
		"--newline",
		"--no-quiet",
		"--no-simulate",
		"--progress",
		"--continue",
		"--progress-template",
		"download:VXPROG|%(progress.downloaded_bytes)s|%(progress.total_bytes,progress.total_bytes_estimate)s|%(progress.speed)s|%(info.vcodec)s|%(info.acodec)s",
		"--print",
		"before_dl:VXTITLE|%(title)s",
		"--print",
		"after_move:VXFILE|%(filepath)s",
		"-P",
		job.dir,
		"-o",
		job.outputId
			? `%(title).120B [%(id)s] [${job.quality}-${job.outputId}].%(ext)s`
			: "%(title).150B [%(id)s].%(ext)s",
		...formatArgs(job.quality, findBinary("ffmpeg") !== null),
		"--",
		job.url,
	];

	const log = openSync(logFile(stateDir, job.id), "a", 0o600);
	try {
		const child = spawn("/bin/sh", ["-c", WRAPPER, `vx-${job.id}`, ...args], {
			detached: true,
			stdio: ["ignore", log, log],
			env: { ...process.env, PATH: PATH_ENV, PYTHONIOENCODING: "utf-8" },
		});
		child.on("error", () => {});
		child.unref();
		if (!child.pid) throw new Error("Could not start yt-dlp.");
		const saved: Job = { ...job, pid: child.pid, paused: false };
		try {
			saveJob(stateDir, saved);
		} catch (error) {
			try {
				process.kill(-child.pid, "SIGTERM");
			} catch {
				/* already gone */
			}
			throw error;
		}
	} finally {
		closeSync(log);
	}
}

export function addVideo(
	stateDir: string,
	url: string,
	dir: string,
	quality: Quality,
): void {
	mkdirSync(stateDir, { recursive: true, mode: 0o700 });
	const unlock = acquireMutation(stateDir, "videos");
	try {
		for (const existing of jobs(stateDir)) {
			if (
				sameDirectory(existing.dir, dir) &&
				videoKey(existing.url) === videoKey(url) &&
				existing.quality === quality &&
				parseLog(readLog(stateDir, existing.id)).exitCode !== 0
			) {
				throw new Error(
					"This video and quality are already in Downloads. Resume or retry the existing item.",
				);
			}
		}
		const id = randomUUID();
		launch(stateDir, { id, url, dir, quality, outputId: id });
	} finally {
		unlock();
	}
}

type ProcessMember = { pid: number; pgid: number; args: string };

/** Take one asynchronous snapshot, shared by all jobs in a polling round. */
function processSnapshot(): Promise<ProcessMember[]> {
	return new Promise((resolve, reject) => {
		execFile(
			"ps",
			["-axww", "-o", "pid=", "-o", "pgid=", "-o", "stat=", "-o", "command="],
			{
				encoding: "utf8",
				timeout: 2000,
				maxBuffer: 8 * 1024 * 1024,
			},
			(error, output) => {
				if (error) {
					reject(error);
					return;
				}
				resolve(
					output.split("\n").flatMap((line) => {
						const match = line.match(/^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/);
						if (!match || match[3].startsWith("Z")) return [];
						return [
							{ pid: Number(match[1]), pgid: Number(match[2]), args: match[4] },
						];
					}),
				);
			},
		);
	});
}

async function groupMembers(job: Job): Promise<ProcessMember[]> {
	if (!Number.isSafeInteger(job.pid) || job.pid <= 1) return [];
	try {
		process.kill(-job.pid, 0);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ESRCH") return [];
		throw error;
	}
	return (await processSnapshot()).filter((member) => member.pgid === job.pid);
}

function ownsGroup(job: Job, members: ProcessMember[]): boolean {
	return members.some(
		(member) =>
			(member.pid === job.pid && member.args.includes(`vx-${job.id}`)) ||
			(Boolean(job.outputId) &&
				member.args.includes(`[${job.quality}-${job.outputId}]`)),
	);
}

async function isRunning(job: Job): Promise<boolean> {
	return ownsGroup(job, await groupMembers(job));
}

async function stopAndWait(job: Job): Promise<void> {
	const members = await groupMembers(job);
	if (!members.length) return;
	if (!ownsGroup(job, members)) {
		// A different leader means the old PID was reused. A leaderless group
		// could still contain an old worker; refuse to touch its files.
		if (members.some((member) => member.pid === job.pid)) return;
		throw new Error(
			"Cannot verify that the previous video process has stopped. Try again shortly.",
		);
	}
	try {
		process.kill(-job.pid, "SIGTERM");
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
	}
	const deadline = Date.now() + 15_000;
	while ((await groupMembers(job)).length) {
		if (Date.now() >= deadline)
			throw new Error(
				"Video process has not stopped yet. No files were changed; try again.",
			);
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
}

function emptyProgress() {
	return {
		title: "",
		file: "",
		completed: 0,
		total: 0,
		speed: 0,
		exitCode: null as number | null,
		error: "",
		phase: "",
		/** Intermediate and final paths yt-dlp reported writing to. */
		files: new Set<string>(),
	};
}

export function parseLog(log: string, result = emptyProgress()) {
	for (const line of log.split("\n")) {
		const [tag, ...rest] = line.split("|");
		if (tag === "VXPROG") {
			const [completed, total, speed] = rest.map((v) => Number(v) || 0);
			Object.assign(result, { completed, total, speed });
			const [vcodec, acodec] = rest.slice(3);
			result.phase =
				acodec === "none" ? "Video" : vcodec === "none" ? "Audio" : "";
		} else if (tag === "VXTITLE") result.title = rest.join("|");
		else if (tag === "VXFILE") {
			result.file = rest.join("|");
			result.files.add(result.file);
		} else if (tag === "VXEXIT") result.exitCode = Number(rest[0]);
		else if (line.startsWith("ERROR:")) result.error = line.slice(6).trim();
		else {
			const destination =
				line.match(/^\[\w+\] Destination: (.+)$/) ??
				line.match(/^\[Merger\] Merging formats into "(.+)"$/);
			if (destination) result.files.add(destination[1]);
			if (line.startsWith("[Merger]")) result.phase = "Merging";
			if (line.startsWith("[ExtractAudio]")) result.phase = "Converting";
		}
	}
	return result;
}

const KNOWN_ERRORS: [RegExp, string][] = [
	[/members[- ]only|join this channel/i, "Members-only video"],
	[/private video/i, "Private video"],
	[
		/confirm your age|age[- ]restricted/i,
		"Age-restricted video, sign-in required",
	],
	[/not a bot/i, "The site asks for sign-in (bot check)"],
	[/video unavailable|has been removed/i, "Video is unavailable"],
	[/unsupported url/i, "This link is not supported"],
];

export function friendlyError(raw: string): string {
	return KNOWN_ERRORS.find(([pattern]) => pattern.test(raw))?.[1] ?? raw;
}

/** "youtube.com/watch?v=abc", used until the real title is known. */
function shortLink(link: string): string {
	try {
		const url = new URL(link);
		const id = url.searchParams.get("v");
		return `${url.hostname.replace(/^www\./, "")}${url.pathname}${id ? `?v=${id}` : ""}`;
	} catch {
		return link;
	}
}

/** Title for the preview row; empty when it cannot be determined. */
export function fetchTitle(url: string, signal: AbortSignal): Promise<string> {
	return new Promise((resolve) => {
		execFile(
			"yt-dlp",
			[
				"--ignore-config",
				"--no-playlist",
				"--flat-playlist",
				"--print",
				"title",
				"--",
				url,
			],
			{
				signal,
				timeout: 20000,
				env: { ...process.env, PATH: PATH_ENV, PYTHONIOENCODING: "utf-8" },
			},
			(error, stdout) => resolve(error ? "" : (stdout.split("\n")[0] ?? "")),
		);
	});
}

function readLog(stateDir: string, id: string): string {
	try {
		return readFileSync(logFile(stateDir, id), "utf8");
	} catch {
		return "";
	}
}

function readJob(stateDir: string, id: string): Job {
	return JSON.parse(readFileSync(jobFile(stateDir, id), "utf8")) as Job;
}

// yt-dlp appends to the log. Resume rewrites it and starts a new process.
const progressLogs = new Map<
	string,
	{
		pid: number;
		inode: number;
		mtime: number;
		size: number;
		offset: number;
		log: ReturnType<typeof parseLog>;
	}
>();

async function loadProgress(path: string, pid: number) {
	const info = await stat(path);
	const cached = progressLogs.get(path);
	const sameWorker = cached && cached.pid === pid && cached.inode === info.ino;
	if (sameWorker && cached.size === info.size && cached.mtime === info.mtimeMs)
		return cached.log;

	const previous = sameWorker && info.size > cached.size ? cached : undefined;
	const offset = previous?.offset ?? 0;
	const file = await open(path, "r");
	try {
		const bytes = Buffer.alloc(info.size - offset);
		const { bytesRead } = await file.read(bytes, 0, bytes.length, offset);
		// Resume at a complete line so a split progress record or UTF-8 character is read again.
		const end = bytes.subarray(0, bytesRead).lastIndexOf(10) + 1;
		const log = parseLog(
			bytes.toString("utf8", 0, end),
			previous && { ...previous.log, files: new Set(previous.log.files) },
		);
		progressLogs.set(path, {
			pid,
			inode: info.ino,
			mtime: info.mtimeMs,
			size: offset + bytesRead,
			offset: offset + end,
			log,
		});
		return log;
	} finally {
		await file.close();
	}
}

export async function listVideos(stateDir: string): Promise<Download[]> {
	let names: string[];
	try {
		names = (await readdir(stateDir)).filter((n) => n.endsWith(".json"));
	} catch {
		return [];
	}

	const records = await Promise.all(
		names.map(async (name) => {
			try {
				const job = JSON.parse(
					await readFile(join(stateDir, name), "utf8"),
				) as Job;
				const log = await loadProgress(
					logFile(stateDir, job.id),
					job.pid,
				).catch(() => parseLog(""));
				return { job, log };
			} catch {
				return undefined;
			}
		}),
	);
	let snapshot: ProcessMember[] = [];
	if (records.some((r) => r && !r.job.paused && r.log.exitCode === null)) {
		try {
			snapshot = await processSnapshot();
		} catch (error) {
			console.error("Cannot check video workers", error);
		}
	}
	return records.flatMap((record) => {
		try {
			if (!record) return [];
			const { job, log } = record;

			let state: DownloadState;
			if (log.exitCode === 0) state = "complete";
			else if (job.paused) state = "paused";
			else if (
				log.exitCode === null &&
				ownsGroup(
					job,
					snapshot.filter((member) => member.pgid === job.pid),
				)
			)
				state = "active";
			else state = "error";

			const files = loggedPaths(job, log.files);
			return [
				{
					id: job.id,
					engine: "ytdlp" as const,
					name: log.title || shortLink(job.url),
					state,
					completed: log.completed,
					total: log.total,
					speed: state === "active" ? log.speed : 0,
					dir: job.dir,
					url: job.url,
					path: log.file && belongsToJob(job, log.file) ? log.file : undefined,
					files,
					isTorrent: false,
					error:
						state === "error"
							? friendlyError(log.error || "Download was interrupted")
							: undefined,
					errorDetail: state === "error" ? log.error || undefined : undefined,
					phase: state === "active" ? log.phase : undefined,
				},
			];
		} catch {
			return [];
		}
	});
}

export async function pauseVideo(stateDir: string, id: string): Promise<void> {
	const unlock = acquireMutation(stateDir, "videos");
	try {
		const job = readJob(stateDir, id);
		if (parseLog(readLog(stateDir, id)).exitCode === 0) return;
		// Keep paused false until the entire group has exited.
		await stopAndWait(job);
		saveJob(stateDir, { ...job, paused: true });
	} finally {
		unlock();
	}
}

/** Also used to retry a failed job; yt-dlp continues from its partial files. */
export async function resumeVideo(stateDir: string, id: string): Promise<void> {
	const unlock = acquireMutation(stateDir, "videos");
	try {
		const job = readJob(stateDir, id);
		if (
			parseLog(readLog(stateDir, id)).exitCode === 0 ||
			(!job.paused && (await isRunning(job)))
		)
			return;
		await stopAndWait(job);
		// Legacy jobs can already share filenames. Do not restart into another job's files.
		if (
			!job.outputId &&
			jobs(stateDir).some(
				(other) =>
					other.id !== id &&
					!other.outputId &&
					sameDirectory(other.dir, job.dir) &&
					(videoKey(other.url) === videoKey(job.url) ||
						jobPaths(stateDir, other).some((path) =>
							jobPaths(stateDir, job).includes(path),
						)),
			)
		) {
			throw new Error(
				"Another legacy video job may share these files. Remove its list entry first.",
			);
		}
		const kept = readLog(stateDir, id)
			.split("\n")
			.filter((line) => !/^(VXEXIT|ERROR:)/.test(line))
			.join("\n");
		progressLogs.delete(logFile(stateDir, id));
		writeFileSync(logFile(stateDir, id), `${kept}\n`);
		launch(stateDir, job);
	} finally {
		unlock();
	}
}

/** Stop first, then use the final log. Never return paths owned by another job. */
export async function removeVideo(
	stateDir: string,
	id: string,
	deleteFiles?: (files: string[]) => Promise<void>,
): Promise<void> {
	const unlock = acquireMutation(stateDir, "videos");
	try {
		const job = readJob(stateDir, id);
		await stopAndWait(job);
		saveJob(stateDir, { ...job, paused: true });
		if (deleteFiles) {
			// Only legacy jobs lack an output ID. Other new jobs have disjoint names.
			const others = jobs(stateDir).filter(
				(other) =>
					other.id !== id &&
					sameDirectory(other.dir, job.dir) &&
					(!other.outputId || other.outputId === job.outputId),
			);
			const shared = new Set(
				others.flatMap((other) =>
					jobPaths(stateDir, other).map((p) => resolve(p)),
				),
			);
			const legacyConflict =
				!job.outputId &&
				others.some((other) => videoKey(other.url) === videoKey(job.url));
			const paths = jobPaths(stateDir, job);
			if (legacyConflict || paths.some((p) => shared.has(resolve(p))))
				throw new Error(
					"Another video job may use these files. Use Remove from List to keep them safe.",
				);
			await deleteFiles(paths);
		}
		rmSync(jobFile(stateDir, id), { force: true });
		progressLogs.delete(logFile(stateDir, id));
		rmSync(logFile(stateDir, id), { force: true });
	} finally {
		unlock();
	}
}
