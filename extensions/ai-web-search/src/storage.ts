import { existsSync, readFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { environment } from "@vicinae/api";
import {
	clearChatThreadsRpc,
	deleteChatThreadRpc,
	listChatThreadsRpc,
	removeChatArtifact,
	syncChatArtifact,
	upsertChatThreadRpc,
} from "./daemon";
import type { ChatThread, ConversationTurn } from "./types";

const LEGACY_HISTORY_FILE = "chats.json";
const MAX_THREADS = 50;
const MAX_STORED_SNIPPET_CHARS = 1500;
const MAX_STORED_OCR_CHARS = 3000;

interface StoredHistory {
	version: 1;
	threads: ChatThread[];
}

// Keep recent threads only in RAM; durable persistence goes strictly into SQLCipher index.db via omafind-d.
let memoryThreads: ChatThread[] = [];

export function getHistoryFilePath(): string {
	return join(environment.supportPath, LEGACY_HISTORY_FILE);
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

function compactThreadForStorage(thread: ChatThread): ChatThread {
	return {
		...thread,
		turns: thread.turns.map((turn) => ({
			...turn,
			results: turn.results.map((r) => ({
				...r,
				content:
					r.content.length > MAX_STORED_SNIPPET_CHARS
						? `${r.content.slice(0, MAX_STORED_SNIPPET_CHARS)}...`
						: r.content,
			})),
			screenContext: turn.screenContext
				? {
						...turn.screenContext,
						ocrText: turn.screenContext.ocrText?.slice(0, MAX_STORED_OCR_CHARS),
					}
				: undefined,
		})),
	};
}

function sanitizeThreads(rawThreads: ChatThread[]): ChatThread[] {
	return rawThreads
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

function consumeLegacyPlaintextThreads(): ChatThread[] {
	const filePath = getHistoryFilePath();
	if (!existsSync(filePath)) return [];
	try {
		const raw = readFileSync(filePath, "utf8");
		const parsed = JSON.parse(raw) as Partial<StoredHistory>;
		if (!Array.isArray(parsed.threads)) return [];
		return sanitizeThreads(parsed.threads);
	} catch {
		return [];
	}
}

export function loadChatThreads(): ChatThread[] {
	return memoryThreads;
}

export async function loadChatThreadsAsync(): Promise<ChatThread[]> {
	const legacy = consumeLegacyPlaintextThreads();
	const daemonThreads = await listChatThreadsRpc(MAX_THREADS);

	if (daemonThreads !== null) {
		const byId = new Map<string, ChatThread>();
		for (const t of sanitizeThreads(daemonThreads)) {
			byId.set(t.id, t);
		}
		if (legacy.length > 0) {
			let allMigrated = true;
			for (const lt of legacy) {
				if (!byId.has(lt.id)) {
					const compacted = compactThreadForStorage(lt);
					const ok = await upsertChatThreadRpc(compacted);
					if (ok) {
						byId.set(lt.id, compacted);
						syncChatArtifact(compacted);
					} else {
						allMigrated = false;
					}
				}
			}
			if (allMigrated) {
				try {
					unlinkSync(getHistoryFilePath());
				} catch {
					// Ignore unlink error if removed by daemon scan
				}
			}
		} else if (existsSync(getHistoryFilePath())) {
			try {
				unlinkSync(getHistoryFilePath());
			} catch {
				// Ignore cleanup failure
			}
		}
		memoryThreads = sanitizeThreads([...byId.values()]);
		return memoryThreads;
	}

	memoryThreads = legacy.length > 0 ? legacy : memoryThreads;
	return memoryThreads;
}

export function upsertChatThread(thread: ChatThread): ChatThread[] {
	const compacted = compactThreadForStorage(thread);
	const existing = memoryThreads.filter((t) => t.id !== thread.id);
	const next = [compacted, ...existing]
		.sort((a, b) => b.updatedAt - a.updatedAt)
		.slice(0, MAX_THREADS);
	memoryThreads = next;
	void upsertChatThreadRpc(compacted);
	syncChatArtifact(compacted);
	return next;
}

export function deleteChatThread(threadId: string): ChatThread[] {
	const next = memoryThreads.filter((t) => t.id !== threadId);
	memoryThreads = next;
	void deleteChatThreadRpc(threadId);
	removeChatArtifact(threadId);
	return next;
}

export function clearChatThreads(): ChatThread[] {
	const existing = memoryThreads;
	memoryThreads = [];
	void clearChatThreadsRpc();
	for (const t of existing) {
		removeChatArtifact(t.id);
	}
	return [];
}
