import {
	mkdirSync,
	readFileSync,
	renameSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { environment } from "@vicinae/api";
import type { ChatThread, ConversationTurn } from "./types";

const HISTORY_FILE = "chats.json";
const MAX_THREADS = 50;

interface StoredHistory {
	version: 1;
	threads: ChatThread[];
}

export function getHistoryFilePath(): string {
	return join(environment.supportPath, HISTORY_FILE);
}

function normalizeLoadedTurn(raw: ConversationTurn): ConversationTurn {
	const phase =
		raw.phase === "searching" || raw.phase === "synthesizing"
			? raw.answer
				? "done"
				: "error"
			: raw.phase;
	return {
		...raw,
		phase,
		errorMsg:
			phase === "error" && !raw.errorMsg
				? "Interrupted before completion."
				: raw.errorMsg,
	};
}

function isErrnoWithCode(err: unknown, code: string): boolean {
	return (
		typeof err === "object" &&
		err !== null &&
		"code" in err &&
		(err as { code?: unknown }).code === code
	);
}

export function loadChatThreads(): ChatThread[] {
	const filePath = getHistoryFilePath();

	let raw: string;
	try {
		raw = readFileSync(filePath, "utf8");
	} catch (err) {
		if (isErrnoWithCode(err, "ENOENT")) {
			return [];
		}
		const reason = err instanceof Error ? err.message : String(err);
		throw new Error(
			`Could not read chat history at ${filePath} (${reason}). The existing file was left untouched.`,
		);
	}

	let parsed: Partial<StoredHistory> | null;
	try {
		parsed = JSON.parse(raw) as Partial<StoredHistory> | null;
	} catch (err) {
		const reason = err instanceof Error ? err.message : String(err);
		throw new Error(
			`Chat history at ${filePath} is corrupted (${reason}). Refusing to overwrite it; fix or remove the file to recover.`,
		);
	}

	if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.threads)) {
		throw new Error(
			`Chat history at ${filePath} has an unexpected format. Refusing to overwrite it; fix or remove the file to recover.`,
		);
	}

	return parsed.threads
		.filter(
			(t): t is ChatThread =>
				Boolean(
					t &&
						typeof t.id === "string" &&
						Array.isArray(t.turns) &&
						t.turns.length > 0,
				),
		)
		.map((t) => ({
			...t,
			turns: t.turns.map(normalizeLoadedTurn),
		}))
		.sort((a, b) => b.updatedAt - a.updatedAt)
		.slice(0, MAX_THREADS);
}

function writeChatThreads(threads: ChatThread[]): void {
	const dir = environment.supportPath;
	mkdirSync(dir, { recursive: true });
	const target = join(dir, HISTORY_FILE);
	const tmp = join(dir, `${HISTORY_FILE}.${process.pid}.tmp`);

	const payload: StoredHistory = {
		version: 1,
		threads: threads.slice(0, MAX_THREADS),
	};

	writeFileSync(tmp, JSON.stringify(payload), "utf8");
	renameSync(tmp, target);
}

export function upsertChatThread(thread: ChatThread): ChatThread[] {
	const existing = loadChatThreads().filter((t) => t.id !== thread.id);
	const next = [thread, ...existing]
		.sort((a, b) => b.updatedAt - a.updatedAt)
		.slice(0, MAX_THREADS);
	writeChatThreads(next);
	return next;
}

export function deleteChatThread(threadId: string): ChatThread[] {
	const next = loadChatThreads().filter((t) => t.id !== threadId);
	writeChatThreads(next);
	return next;
}

export function clearChatThreads(): ChatThread[] {
	writeChatThreads([]);
	return [];
}
