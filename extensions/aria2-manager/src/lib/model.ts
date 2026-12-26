export type DownloadState =
	| "active"
	| "queued"
	| "paused"
	| "complete"
	| "error";

export interface Download {
	/** Stable identifier, unique across both engines. */
	id: string;
	/** Keep the same list row when aria2 replaces metadata with its torrent. */
	rowId?: string;
	resolvingTorrent?: boolean;
	awaitingFirstStart?: boolean;
	engine: "aria2" | "ytdlp";
	name: string;
	state: DownloadState;
	completed: number;
	total: number;
	speed: number;
	dir: string;
	url?: string;
	/** Main file, or the top-level folder of a multi-file torrent. */
	path?: string;
	/** Everything that should be trashed together with this download. */
	files: string[];
	isTorrent: boolean;
	error?: string;
	/** Untranslated error text, for copying into bug reports. */
	errorDetail?: string;
	/** What a video download is doing right now. */
	phase?: string;
	fileCount?: number;
}
