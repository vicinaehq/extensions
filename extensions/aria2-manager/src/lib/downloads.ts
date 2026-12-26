/** One API over both engines, shared by every command. */
import { trash } from "@vicinae/api";
import type { Config } from "./config";
import { connect } from "./daemon";
import { acquireMutation } from "./mutation";
import type { Download } from "./model";
import { trashOwnedFiles } from "./safe-files";
import { classifyLink } from "./url";
import {
	addVideo,
	listVideos,
	pauseVideo,
	type Quality,
	removeVideo,
	resumeVideo,
} from "./ytdlp";

async function mutate<T>(config: Config, task: () => Promise<T>): Promise<T> {
	const unlock = acquireMutation(config.stateDir, "downloads");
	try {
		return await task();
	} finally {
		unlock();
	}
}

export async function addDownload(
	config: Config,
	input: string,
	options: { quality?: Quality; asVideo?: boolean } = {},
): Promise<"video" | "file"> {
	return mutate(config, async () => {
		const url = input.trim();
		const kind = classifyLink(url);
		if (!kind) throw new Error("Not a valid URL or magnet link");

		if (kind === "video" || (options.asVideo && kind === "file")) {
			addVideo(
				config.videoDir,
				url,
				config.downloadDir,
				options.quality ?? config.quality,
			);
			return "video";
		}
		const aria2 = await connect(config);
		await aria2.add(url, config.downloadDir, config.chooseFiles);
		return "file";
	});
}

/** Video jobs are listed even when aria2 is unavailable. */
export async function listDownloads(config: Config) {
	const videos = await listVideos(config.videoDir);
	try {
		const aria2 = await connect(config);
		return {
			downloads: [...videos, ...(await aria2.list())],
			aria2Error: undefined,
		};
	} catch (error) {
		return { downloads: videos, aria2Error: error as Error };
	}
}

export async function pauseDownload(config: Config, d: Download) {
	return mutate(config, async () => {
		if (d.engine === "ytdlp") return pauseVideo(config.videoDir, d.id);
		await (await connect(config)).pause(d.id);
	});
}

export async function resumeDownload(config: Config, d: Download) {
	return mutate(config, async () => {
		if (d.engine === "ytdlp") return resumeVideo(config.videoDir, d.id);
		await (await connect(config)).resume(d.id);
	});
}

export async function removeDownload(
	config: Config,
	d: Download,
	trashFiles: boolean,
) {
	return mutate(config, async () => {
		if (d.engine === "ytdlp") {
			await removeVideo(
				config.videoDir,
				d.id,
				trashFiles
					? async (files) => {
							if (!files.length) return;
							// Fail closed if the other engine cannot be checked.
							const aria2 = await connect(config);
							await trashOwnedFiles(
								d.dir,
								files,
								(await aria2.list()).flatMap((other) => other.files),
								trash,
							);
						}
					: undefined,
			);
		} else {
			const aria2 = await connect(config);
			await aria2.remove(
				d.id,
				trashFiles
					? async (stopped) => {
							const others = [
								...(await aria2.list()),
								...(await listVideos(config.videoDir)),
							].filter(
								(other) => other.engine !== d.engine || other.id !== d.id,
							);
							await trashOwnedFiles(
								stopped.dir,
								stopped.files,
								others.flatMap((other) => other.files),
								trash,
								stopped.isTorrent && (stopped.fileCount ?? 0) > 1
									? stopped.path
									: undefined,
							);
						}
					: undefined,
			);
		}
	});
}

export async function retryDownload(config: Config, d: Download) {
	return mutate(config, async () => {
		if (d.engine === "ytdlp") return resumeVideo(config.videoDir, d.id);
		if (!d.url) throw new Error("The original link is no longer known");
		const aria2 = await connect(config);
		await aria2.add(d.url, d.dir, config.chooseFiles);
		await aria2.remove(d.id);
	});
}
