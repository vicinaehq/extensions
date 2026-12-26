import { environment, getPreferenceValues } from "@vicinae/api";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type { Quality } from "./ytdlp";

interface Preferences {
	downloadDir?: string;
	quality?: Quality;
	maxConcurrent?: string;
	rpcPort?: string;
	chooseFiles?: boolean;
}

const positive = (value: string | undefined, fallback: number) => {
	const n = Number(value);
	return Number.isInteger(n) && n > 0 ? n : fallback;
};

export function getConfig() {
	const prefs = getPreferenceValues<Preferences>();
	const dir = prefs.downloadDir?.trim() || "~/Downloads";
	return {
		downloadDir: resolve(dir.replace(/^~(?=$|\/)/, homedir())),
		quality: prefs.quality ?? "best",
		chooseFiles: prefs.chooseFiles ?? true,
		maxConcurrent: positive(prefs.maxConcurrent, 5),
		port: Number(prefs.rpcPort?.trim() || 16800),
		stateDir: environment.supportPath,
		videoDir: join(environment.supportPath, "videos"),
	};
}

export type Config = ReturnType<typeof getConfig>;
