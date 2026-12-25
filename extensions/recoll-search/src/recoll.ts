import { execFile } from "node:child_process";
import { homedir } from "node:os";

export type SearchOptions = {
	configDir?: string;
	completeLastWord: boolean;
	stemming: boolean;
};

export type RecollDocument = {
	path: string;
	modified: Date | null;
	size: number;
	/** Position in Recoll's result list, needed to ask for this result's snippets. */
	position: number;
};

export type SearchPage = {
	documents: RecollDocument[];
	/** Position of the next page, or null after the last one. */
	next: number | null;
};

export type Snippet = { page: number; text: string };

export type RecollErrorKind = "not-installed" | "no-index" | "bad-query" | "failed";

export class RecollError extends Error {
	readonly kind: RecollErrorKind;

	constructor(kind: RecollErrorKind, message: string) {
		super(message);
		this.kind = kind;
	}
}

export const PAGE_SIZE = 50;
const SNIPPET_COUNT = 12;

/** recollq prints "12 results" for the first page and "Printing at most 2 results from first 10" after it. */
const RESULTS_HEADER = /^(\d+ results|Printing at most -?\d+ results)/m;

const expandHome = (path: string) => path.replace(/^~(?=\/|$)/, homedir());

export function configArgs({ configDir }: SearchOptions): string[] {
	const dir = configDir?.trim();
	return dir ? ["-c", expandHome(dir)] : [];
}

/**
 * Vicinae may run from an AppImage, whose bundled libraries must not leak into
 * programs installed on the system.
 */
function systemEnvironment(): NodeJS.ProcessEnv {
	const env = { ...process.env };
	delete env.LD_LIBRARY_PATH;
	delete env.LD_PRELOAD;
	return env;
}

/** Lets an unfinished last word match, without touching phrases or fields such as ext:pdf. */
export function prepareQuery(text: string, completeLastWord: boolean): string {
	const insidePhrase = (text.match(/"/g)?.length ?? 0) % 2 === 1;
	if (insidePhrase) return `${text}"`;
	if (!completeLastWord) return text;
	const lastWord = /(?:^|\s)([\p{L}\p{N}]{3,})$/u.exec(text)?.[1];
	return lastWord && lastWord !== "AND" ? `${text}*` : text;
}

function toRecollError(output: string): RecollError {
	if (/Query string interpretation failed/.test(output)) {
		return new RecollError("bad-query", "Recoll could not understand the query.");
	}
	if (/Cant open database|xapiandb|must exist/.test(output)) {
		return new RecollError("no-index", "Recoll has no index yet.");
	}
	const messages = output.split("\n").filter((line) => line.trim() && !/^:\d:/.test(line));
	return new RecollError("failed", messages.at(-1) ?? "recollq failed.");
}

function recollq(args: string[], query: string, options: SearchOptions, signal: AbortSignal): Promise<string> {
	const stemming = options.stemming ? [] : ["-s", ""];
	const allArgs = [
		...configArgs(options),
		...stemming,
		...args,
		"--",
		prepareQuery(query, options.completeLastWord),
	];
	return new Promise((resolve, reject) => {
		execFile(
			"recollq",
			allArgs,
			{ env: systemEnvironment(), signal, timeout: 20_000, maxBuffer: 16 * 1024 * 1024 },
			(error, stdout, stderr) => {
				if (error?.code === "ENOENT") {
					reject(new RecollError("not-installed", "The recollq command was not found."));
				} else if (RESULTS_HEADER.test(stdout)) {
					resolve(stdout);
				} else {
					reject(toRecollError(`${stdout}\n${stderr}`));
				}
			},
		);
	});
}

/** Parses `recollq -F "url fmtime fbytes"`: one line per result, base64 fields, empty when missing. */
export function parseResults(output: string, offset: number): SearchPage {
	const lines = output.split("\n");
	const header = lines.findIndex((line) => RESULTS_HEADER.test(line));
	const rows = lines.slice(header + 1).filter((line) => line.trim());
	const documents = rows.flatMap((row, index) => {
		const [url, modified, size] = row.split(" ").map((field) => Buffer.from(field, "base64").toString("utf8"));
		if (!url.startsWith("file://")) return [];
		return {
			path: url.slice("file://".length),
			modified: Number(modified) ? new Date(Number(modified) * 1000) : null,
			size: Number(size) || 0,
			position: offset + index,
		};
	});
	return { documents, next: rows.length === PAGE_SIZE ? offset + rows.length : null };
}

/** Parses `recollq -A -p N`, where each snippet is printed as "page : text". */
export function parseSnippets(output: string): Snippet[] {
	const lines = output.split("\n");
	const start = lines.indexOf("SNIPPETS");
	const end = lines.lastIndexOf("/SNIPPETS");
	if (start < 0 || end < start) return [];
	return lines.slice(start + 1, end).flatMap((line) => {
		const match = /^(-?\d+) : (.*)$/.exec(line);
		return match ? { page: Math.max(Number(match[1]), 0), text: match[2].trim() } : [];
	});
}

export async function search(query: string, offset: number, options: SearchOptions, signal: AbortSignal) {
	// fmtime is the date of the file itself; mtime may be a date stored inside the document.
	const output = await recollq(["-n", `${offset}-${PAGE_SIZE}`, "-F", "url fmtime fbytes"], query, options, signal);
	return parseResults(output, offset);
}

export async function snippets(
	document: RecollDocument,
	query: string,
	options: SearchOptions,
	signal: AbortSignal,
): Promise<Snippet[]> {
	const output = await recollq(
		["-n", `${document.position}-1`, "-A", "-p", String(SNIPPET_COUNT)],
		query,
		options,
		signal,
	);
	// The index may have been updated since the search, which can shift positions.
	return output.includes(`[file://${document.path}]`) ? parseSnippets(output) : [];
}
