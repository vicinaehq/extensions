import { execFile } from "node:child_process";
import { chmodSync, unlinkSync, writeFileSync } from "node:fs";
import net from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { Toast, closeMainWindow, showToast } from "@vicinae/api";
import type {
	ArtifactHitRef,
	ChatThread,
	DocumentHitRef,
	DraftRecordRef,
	MessageHitRef,
	ScreenContext,
} from "./types";

const execFileAsync = promisify(execFile);

export type DocumentHit = DocumentHitRef;
export type MessageHit = MessageHitRef;
export type DraftRecord = DraftRecordRef;
export type ArtifactHit = ArtifactHitRef;

export interface MessageRecord {
	id: string;
	connector: string;
	chat_or_folder: string;
	thread_id: string;
	sender: string;
	recipients: string[];
	subject: string;
	sent_at: number;
	sensitivity: string;
	body_text: string;
	attachments: string[];
	archived?: boolean;
}

export interface OllamaHealth {
	enabled: boolean;
	url: string;
	reachable: boolean;
	chat_model: string;
	embed_model: string;
	has_chat_model: boolean;
	has_embed_model: boolean;
	available_models: string[];
}

export interface PendingApprovalEntry {
	draft: DraftRecord;
	challenge?: string | null;
}

export interface SendOutcomePayload {
	draft_id: string;
	outcome: string;
	sent_message_id?: string | null;
}

export interface DaemonStatus {
	daemonRunning: boolean;
	pid?: number;
	emailEnabled?: boolean;
	emailAddress?: string | null;
	whatsappEnabled?: boolean;
	ollama?: OllamaHealth;
	stats: {
		document_count: number;
		chunk_count: number;
		message_count: number;
		email_count: number;
		whatsapp_count: number;
		pending_drafts_count: number;
		embedded_chunks_count: number;
		artifact_count?: number;
		db_size_bytes: number;
	};
	roots?: string[];
}

export interface UnifiedQueryResponse {
	docs: DocumentHit[];
	messages: MessageHit[];
	drafts: DraftRecord[];
	artifacts: ArtifactHit[];
	max_sensitivity: string;
	ollama: OllamaHealth;
}

function getSocketPath(): string {
	const runtime = process.env.XDG_RUNTIME_DIR || join(homedir(), ".cache");
	return join(runtime, "omafind.sock");
}

function sendIpcRequest<T>(
	payload: Record<string, unknown>,
	timeoutMs = 2000,
	signal?: AbortSignal,
): Promise<T> {
	return new Promise((resolve, reject) => {
		if (signal?.aborted) {
			reject(new Error("aborted"));
			return;
		}
		const sock = net.createConnection(getSocketPath());
		let buf = "";
		let settled = false;

		const cleanup = () => {
			signal?.removeEventListener("abort", onAbort);
		};
		const onAbort = () => {
			if (!settled) {
				settled = true;
				clearTimeout(timer);
				sock.destroy();
				reject(new Error("aborted"));
			}
		};
		signal?.addEventListener("abort", onAbort, { once: true });

		const timer = setTimeout(() => {
			if (!settled) {
				settled = true;
				cleanup();
				sock.destroy();
				reject(new Error("omafind-d IPC timeout"));
			}
		}, timeoutMs);

		sock.on("connect", () => {
			sock.write(`${JSON.stringify(payload)}\n`);
		});

		sock.on("data", (chunk) => {
			buf += chunk.toString("utf8");
			const nl = buf.indexOf("\n");
			if (nl !== -1 && !settled) {
				settled = true;
				clearTimeout(timer);
				cleanup();
				sock.end();
				try {
					resolve(JSON.parse(buf.slice(0, nl)) as T);
				} catch (err) {
					reject(err);
				}
			}
		});

		sock.on("error", (err) => {
			if (!settled) {
				settled = true;
				clearTimeout(timer);
				cleanup();
				reject(err);
			}
		});
	});
}

export async function unifiedQuery(
	query: string,
	limit = 8,
): Promise<UnifiedQueryResponse | null> {
	try {
		const resp = await sendIpcRequest<{
			status: string;
			docs?: DocumentHit[];
			messages?: MessageHit[];
			drafts?: DraftRecord[];
			artifacts?: ArtifactHit[];
			max_sensitivity?: string;
			ollama?: OllamaHealth;
		}>({ op: "unified_query", query, limit }, 4000);
		if (resp.status === "unified_results" && resp.ollama) {
			return {
				docs: resp.docs ?? [],
				messages: resp.messages ?? [],
				drafts: resp.drafts ?? [],
				artifacts: resp.artifacts ?? [],
				max_sensitivity: resp.max_sensitivity ?? "workspace",
				ollama: resp.ollama,
			};
		}
	} catch {
		// Fallback silently if daemon offline
	}
	return null;
}

export function syncChatArtifact(thread: ChatThread): void {
	const parts: string[] = [];
	for (const t of thread.turns) {
		if (t.query.trim()) parts.push(t.query.trim());
		if (t.answer.trim()) parts.push(t.answer.trim());
	}
	if (parts.length === 0) return;
	void sendIpcRequest<{ status: string }>(
		{
			op: "upsert_artifact",
			id: `chat:${thread.id}`,
			kind: "chat",
			title: thread.title,
			body_text: parts.join("\n\n").slice(0, 12_000),
			updated_at: Math.floor(thread.updatedAt / 1000),
			sensitivity: "workspace",
		},
		1200,
	).catch(() => {
		// Best-effort local index sync
	});
}

export function removeChatArtifact(threadId: string): void {
	void sendIpcRequest<{ status: string }>(
		{
			op: "delete_artifact",
			id: `chat:${threadId}`,
		},
		1200,
	).catch(() => {
		// Best-effort cleanup
	});
}

export async function deidentifyForWeb(
	query: string,
	snippets: string[],
): Promise<string | null> {
	try {
		const resp = await sendIpcRequest<{
			status: string;
			public_query?: string;
		}>({ op: "deidentify_for_web", query, snippets }, 20_000);
		if (resp.status === "deidentified_query" && resp.public_query) {
			return resp.public_query;
		}
	} catch {
		// Fall back if de-identification fails
	}
	return null;
}

export async function createInlineDraft(params: {
	to: string[];
	cc?: string[];
	subject: string;
	body: string;
	attachments?: string[];
}): Promise<DraftRecord> {
	const resp = await sendIpcRequest<{
		status: string;
		draft?: DraftRecord;
		message?: string;
	}>({
		op: "create_draft",
		to: params.to,
		cc: params.cc ?? [],
		subject: params.subject,
		body: params.body,
		attachments: params.attachments ?? [],
		reply_to_message_id: null,
	});
	if (resp.status === "draft_created" && resp.draft) {
		return resp.draft;
	}
	throw new Error(resp.message || "Failed creating draft");
}

export async function updateDraft(params: {
	draft_id: string;
	to: string[];
	cc?: string[];
	subject: string;
	body: string;
	attachments?: string[];
}): Promise<DraftRecord> {
	const resp = await sendIpcRequest<{
		status: string;
		draft?: DraftRecord;
		message?: string;
	}>({
		op: "update_draft",
		draft_id: params.draft_id,
		to: params.to,
		cc: params.cc ?? [],
		subject: params.subject,
		body: params.body,
		...(params.attachments !== undefined ? { attachments: params.attachments } : {}),
	});
	if (resp.status === "draft_updated" && resp.draft) {
		return resp.draft;
	}
	throw new Error(resp.message || "Failed updating draft");
}

export async function searchPersonalDocuments(
	query: string,
	options?: {
		pathPrefix?: string;
		fileTypes?: string[];
		limit?: number;
	},
): Promise<DocumentHit[]> {
	try {
		const resp = await sendIpcRequest<{
			status: string;
			hits?: DocumentHit[];
			message?: string;
		}>({
			op: "search_documents",
			query,
			path_prefix: options?.pathPrefix ?? null,
			file_types: options?.fileTypes ?? null,
			allow_private: true,
			limit: options?.limit ?? 25,
		});
		if (resp.status === "search_results" && Array.isArray(resp.hits)) {
			return resp.hits;
		}
	} catch {
		// Fall through to CLI FTS5 lookup
	}

	const args = [
		"search",
		query,
		"--json",
		"--include-private",
		"--limit",
		String(options?.limit ?? 25),
	];
	if (options?.pathPrefix) {
		args.push("--path-prefix", options.pathPrefix);
	}
	const { stdout } = await execFileAsync("omafind", args, { timeout: 4000 });
	const parsed = JSON.parse(stdout) as { hits?: DocumentHit[] };
	return Array.isArray(parsed.hits) ? parsed.hits : [];
}

export async function searchPersonalMessages(
	query: string,
	options?: { connector?: string; archived?: boolean; limit?: number },
): Promise<MessageHit[]> {
	try {
		const resp = await sendIpcRequest<{
			status: string;
			hits?: MessageHit[];
		}>({
			op: "search_messages",
			query,
			connector: options?.connector ?? null,
			sender: null,
			since_ts: null,
			archived: options?.archived ?? null,
			allow_private: true,
			limit: options?.limit ?? 20,
		});
		if (resp.status === "message_results" && Array.isArray(resp.hits)) {
			return resp.hits;
		}
	} catch {
		// Ignore when daemon offline
	}
	return [];
}

export interface ThreadPage {
	messages: MessageRecord[];
	totalCount: number | null;
}

export async function getThreadPage(
	threadId: string,
	maxMessages = 150,
): Promise<ThreadPage> {
	try {
		const resp = await sendIpcRequest<{
			status: string;
			messages?: MessageRecord[];
			total_count?: number | null;
		}>(
			{
				op: "get_thread",
				thread_id: threadId,
				allow_private: true,
				max_messages: maxMessages,
			},
			3000,
		);
		if (resp.status === "thread_messages" && Array.isArray(resp.messages)) {
			return {
				messages: resp.messages,
				totalCount: typeof resp.total_count === "number" ? resp.total_count : null,
			};
		}
	} catch {
		// Ignore when daemon offline
	}
	return { messages: [], totalCount: null };
}

export async function getThreadMessages(
	threadId: string,
	maxMessages = 150,
): Promise<MessageRecord[]> {
	const page = await getThreadPage(threadId, maxMessages);
	return page.messages;
}

/**
 * Long-polls `omafind-d`'s watch channel (`WaitForUpdate`) with zero busy-polling so open views
 * refresh the instant WhatsApp WebSocket or IMAP IDLE pushes new messages or archive updates.
 */
export function subscribeDaemonUpdates(onUpdate: (kind: string) => void): () => void {
	const ac = new AbortController();
	let active = true;

	void (async () => {
		let seq = 0;
		while (active && !ac.signal.aborted) {
			try {
				const timeoutMs = seq === 0 ? 1000 : 25_000;
				const resp = await sendIpcRequest<{
					status: string;
					seq?: number;
					changed?: boolean;
					kind?: string;
				}>(
					{
						op: "wait_for_update",
						since_seq: seq,
						timeout_ms: timeoutMs,
					},
					timeoutMs + 3000,
					ac.signal,
				);
				if (!active || ac.signal.aborted) break;
				if (resp.status === "update_notification" && typeof resp.seq === "number") {
					const prev = seq;
					seq = resp.seq;
					if (prev > 0 && resp.changed && resp.kind) {
						onUpdate(resp.kind);
					}
				} else {
					await new Promise((r) => setTimeout(r, 3000));
				}
			} catch {
				if (!active || ac.signal.aborted) break;
				await new Promise((r) => setTimeout(r, 3000));
			}
		}
	})();

	return () => {
		active = false;
		ac.abort();
	};
}

export async function listPendingApprovals(): Promise<PendingApprovalEntry[]> {
	try {
		const resp = await sendIpcRequest<{
			status: string;
			entries?: PendingApprovalEntry[];
			message?: string;
		}>({ op: "list_pending_approvals" }, 2000);
		if (resp.status === "pending_approvals" && Array.isArray(resp.entries)) {
			return resp.entries;
		}
		if (resp.status === "error" && resp.message) {
			throw new Error(resp.message);
		}
	} catch {
		const { stdout } = await execFileAsync("omafind", ["drafts", "list", "--json"], {
			timeout: 3000,
		});
		const parsed = JSON.parse(stdout) as { drafts?: DraftRecord[] };
		return (parsed.drafts ?? []).map((draft) => ({ draft, challenge: null }));
	}
	return [];
}

export async function resolveDraft(
	draftId: string,
	approve: boolean,
	challenge?: string | null,
): Promise<SendOutcomePayload> {
	const resp = await sendIpcRequest<{
		status: string;
		draft_id?: string;
		outcome?: string;
		sent_message_id?: string | null;
		message?: string;
	}>(
		{
			op: "resolve_draft",
			draft_id: draftId,
			approve,
			challenge: challenge ?? null,
		},
		25_000,
	);
	if (resp.status === "error") {
		throw new Error(resp.message || "Draft action failed");
	}
	return {
		draft_id: resp.draft_id ?? draftId,
		outcome: resp.outcome ?? (approve ? "sent" : "discarded"),
		sent_message_id: resp.sent_message_id ?? null,
	};
}

export async function getDaemonStatus(): Promise<DaemonStatus | null> {
	try {
		const resp = await sendIpcRequest<{
			status: string;
			pid?: number;
			email_enabled?: boolean;
			email_address?: string | null;
			whatsapp_enabled?: boolean;
			ollama?: OllamaHealth;
			stats?: DaemonStatus["stats"];
			roots?: string[];
		}>({ op: "status" }, 800);
		if (resp.status === "status" && resp.stats) {
			return {
				daemonRunning: true,
				pid: resp.pid,
				emailEnabled: resp.email_enabled,
				emailAddress: resp.email_address,
				whatsappEnabled: resp.whatsapp_enabled,
				ollama: resp.ollama,
				stats: resp.stats,
				roots: resp.roots,
			};
		}
	} catch {
		// Fallback to CLI status
	}

	try {
		const { stdout } = await execFileAsync("omafind", ["status", "--json"], {
			timeout: 3000,
		});
		return JSON.parse(stdout) as DaemonStatus;
	} catch {
		return null;
	}
}

export async function listChatThreadsRpc(limit = 50): Promise<ChatThread[] | null> {
	try {
		const resp = await sendIpcRequest<{
			status: string;
			threads_json?: string[];
		}>({ op: "list_chat_threads", limit }, 1200);
		if (resp.status !== "chat_threads_list" || !Array.isArray(resp.threads_json)) {
			return null;
		}
		const out: ChatThread[] = [];
		for (const raw of resp.threads_json) {
			try {
				const parsed = JSON.parse(raw) as ChatThread;
				if (parsed && typeof parsed.id === "string" && Array.isArray(parsed.turns)) {
					out.push(parsed);
				}
			} catch {
				// Skip malformed encrypted thread row
			}
		}
		return out;
	} catch {
		return null;
	}
}

export async function upsertChatThreadRpc(thread: ChatThread): Promise<boolean> {
	try {
		const resp = await sendIpcRequest<{ status: string }>(
			{
				op: "upsert_chat_thread",
				id: thread.id,
				title: thread.title,
				updated_at: thread.updatedAt,
				payload_json: JSON.stringify(thread),
			},
			1500,
		);
		return resp.status === "ok";
	} catch {
		return false;
	}
}

export async function deleteChatThreadRpc(id: string): Promise<boolean> {
	try {
		const resp = await sendIpcRequest<{ status: string }>(
			{ op: "delete_chat_thread", id },
			1000,
		);
		return resp.status === "ok";
	} catch {
		return false;
	}
}

export async function clearChatThreadsRpc(): Promise<boolean> {
	try {
		const resp = await sendIpcRequest<{ status: string }>(
			{ op: "clear_chat_threads" },
			1000,
		);
		return resp.status === "ok";
	} catch {
		return false;
	}
}

export async function triggerReindex(): Promise<string> {
	const { stdout } = await execFileAsync("omafind", ["reindex"], {
		timeout: 15_000,
	});
	return stdout.trim() || "Index updated";
}

export async function triggerEmailSync(): Promise<string> {
	const { stdout } = await execFileAsync("omafind", ["sync"], {
		timeout: 30_000,
	});
	return stdout.trim() || "Email synced";
}

export async function launchAgyHandoff(params: {
	query?: string;
	cwd?: string;
	screenContext?: ScreenContext;
	thread?: ChatThread;
	documents?: DocumentHit[];
	messages?: MessageHit[];
}): Promise<void> {
	const runtime = process.env.XDG_RUNTIME_DIR || "/tmp";
	const tmpCtx = join(runtime, `omafind-vicinae-handoff-${Date.now()}.json`);

	const payload = {
		query: params.query ?? params.thread?.title ?? "",
		screenContext: params.screenContext,
		threadTurns: params.thread?.turns.slice(0, 3).map((t) => ({
			query: t.query,
			answer: t.answer,
			sources: t.results.map((r) => ({ title: r.title, url: r.url })),
		})),
		selectedDocuments: params.documents?.map((d) => ({
			path: d.path,
			title: d.title,
			lines: `${d.start_line}-${d.end_line}`,
			sensitivity: d.sensitivity,
		})),
		selectedMessages: params.messages?.map((m) => ({
			id: m.id,
			thread_id: m.thread_id,
			sender: m.sender,
			subject: m.subject,
			sent_at: m.sent_at,
		})),
	};

	writeFileSync(tmpCtx, JSON.stringify(payload, null, 2), { encoding: "utf8", mode: 0o600 });
	chmodSync(tmpCtx, 0o600);

	const cwd = params.cwd || params.screenContext?.terminal?.cwd || "";
	const args = ["handoff", "--context-file", tmpCtx];
	if (cwd) args.push("--cwd", cwd);
	if (payload.query) args.push("--query", payload.query);

	try {
		await execFileAsync("omafind", args, { timeout: 5000 });
		await showToast({
			style: Toast.Style.Success,
			title: "Opening in Antigravity (agy)",
		});
		await closeMainWindow();
	} catch (err) {
		try {
			unlinkSync(tmpCtx);
		} catch {
			// Ignore cleanup failure
		}
		await showToast({
			style: Toast.Style.Failure,
			title: "Handoff Failed",
			message: err instanceof Error ? err.message : String(err),
		});
	}
}

export async function openAppLauncher(): Promise<void> {
	try {
		await execFileAsync("vicinae", ["open"], { timeout: 3000 });
	} catch (err) {
		await showToast({
			style: Toast.Style.Failure,
			title: "Failed Opening Launcher",
			message: err instanceof Error ? err.message : String(err),
		});
	}
}
