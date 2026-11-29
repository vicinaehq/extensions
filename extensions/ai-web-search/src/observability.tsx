import {
	Action,
	ActionPanel,
	Color,
	Icon,
	List,
	Toast,
	openExtensionPreferences,
	showToast,
} from "@vicinae/api";
import type React from "react";
import { useCallback, useEffect, useState } from "react";
import {
	type DaemonStatus,
	type DraftRecord,
	type PendingApprovalEntry,
	type UnifiedQueryResponse,
	getDaemonStatus,
	launchAgyHandoff,
	openAppLauncher,
	triggerEmailSync,
	triggerReindex,
} from "./daemon";
import type {
	ChatThread,
	ConversationTurn,
	DocumentHitRef,
	MessageHitRef,
	ScreenContext,
	TavilyResult,
} from "./types";

function formatBytes(bytes: number): string {
	if (!bytes) return "0 B";
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatMs(ms?: number): string {
	return ms === undefined ? "—" : `${ms} ms`;
}

function buildTurnTraceMarkdown(turn: ConversationTurn, index: number): string {
	const t = turn.trace;
	const lines = [
		`### Turn ${index + 1}: ${turn.query}`,
		`**Phase:** \`${turn.phase}\`${turn.routeMode ? ` · **Route:** \`${turn.routeMode}\`` : ""}${turn.statusNote ? ` · ${turn.statusNote}` : ""}`,
	];

	if (t) {
		lines.push(
			"#### Execution & Privacy Routing",
			`- **Provider:** \`${t.provider}\` · **Model:** \`${t.model}\``,
			`- **Max Sensitivity:** \`${t.maxSensitivity}\` · **Web Search:** \`${t.usedWeb ? "enabled" : "skipped"}\``,
		);
		if (t.deidentifiedQuery) {
			lines.push(`- **De-identified Web Query:** \`${t.deidentifiedQuery}\``);
		}
		lines.push(
			"#### Latency Waterfall",
			`- **Local Retrieval:** ${formatMs(t.retrievalMs)}`,
			`- **Web / Split-Synthesis:** ${formatMs(t.webSearchMs)}`,
			`- **Time to First Token (TTFT):** ${formatMs(t.ttftMs)}`,
			`- **Synthesis Duration:** ${formatMs(t.synthesisMs)}`,
			`- **Total Turn Time:** ${formatMs(t.totalMs)}`,
			"#### Context Counts",
			`- **Documents:** ${t.docHits} · **Messages:** ${t.msgHits} · **Web Sources:** ${t.webHits}`,
		);
		if (t.draftId) {
			lines.push(`- **Draft ID:** \`${t.draftId}\` · **Draft Status:** \`${t.draftStatus ?? "pending"}\``);
		}
	} else {
		lines.push("_Detailed trace not recorded for this historical turn._");
	}

	if (turn.errorMsg) {
		lines.push("#### Error", `\`\`\`\n${turn.errorMsg}\n\`\`\``);
	}
	return lines.join("\n\n");
}

function buildScreenTelemetryMarkdown(ctx: ScreenContext): string {
	const ocrLines = ctx.ocrText ? ctx.ocrText.split("\n").length : 0;
	const lines = [
		"### Screen Capture Telemetry",
		`- **Blocked:** \`${ctx.blocked ? "yes" : "no"}\`${ctx.reason ? ` (${ctx.reason})` : ""}`,
		`- **Captured At:** ${new Date(ctx.capturedAt).toLocaleString()}`,
		ctx.window
			? `- **Focused Window:** \`${ctx.window.className}\` — ${ctx.window.title}${ctx.window.workspace ? ` *(workspace ${ctx.window.workspace})*` : ""}`
			: "- **Focused Window:** none",
	];
	if (ctx.visibleWindows && ctx.visibleWindows.length > 0) {
		lines.push(
			`- **Visible Windows (${ctx.visibleWindows.length}):** ${ctx.visibleWindows.map((w) => `\`${w.className}\``).join(", ")}`,
		);
	}
	if (ctx.terminal) {
		lines.push(
			`- **Terminal:** \`${ctx.terminal.command ?? "shell"}\` · \`${ctx.terminal.cwd ?? "unknown"}\``,
		);
	}
	if (ctx.activeTab) {
		lines.push(`- **Active Browser Tab:** ${ctx.activeTab.url}`);
	}
	lines.push(
		`- **Payload Sizes:** Selection ${ctx.selection?.length ?? 0} chars · Clipboard ${ctx.clipboard?.length ?? 0} chars · OCR ${ctx.ocrText?.length ?? 0} chars (${ocrLines} lines)`,
	);
	return lines.join("\n\n");
}

function buildDaemonHealthMarkdown(status: DaemonStatus | null): string {
	if (!status) return "_Loading daemon diagnostics..._";
	const coverage =
		status.stats.chunk_count > 0
			? Math.round((status.stats.embedded_chunks_count / status.stats.chunk_count) * 100)
			: 100;
	const ollama = status.ollama;
	return [
		"### Knowledge Daemon & Index Health",
		`- **Daemon:** ${status.daemonRunning ? "Running" : "Offline"}${status.pid ? ` (PID ${status.pid})` : ""}`,
		`- **Documents:** ${status.stats.document_count} · **Chunks:** ${status.stats.chunk_count}`,
		`- **Vector Embeddings:** ${status.stats.embedded_chunks_count}/${status.stats.chunk_count} (${coverage}%)`,
		`- **Messages:** ${status.stats.message_count} (Email: ${status.stats.email_count}, WhatsApp: ${status.stats.whatsapp_count})`,
		`- **Pending Drafts:** ${status.stats.pending_drafts_count} · **SQLite Size:** ${formatBytes(status.stats.db_size_bytes)}`,
		status.roots && status.roots.length > 0
			? `- **Indexed Roots:** ${status.roots.map((r) => `\`${r}\``).join(", ")}`
			: "- **Indexed Roots:** default",
		"#### Connectors & Local LLM",
		`- **Email IMAP/SMTP:** ${status.emailEnabled ? `Enabled (${status.emailAddress ?? "configured"})` : "Disabled"}`,
		`- **WhatsApp:** ${status.whatsappEnabled ? "Enabled" : "Disabled"}`,
		ollama
			? [
					`- **Ollama:** ${ollama.reachable ? "Reachable" : "Offline"} (\`${ollama.url}\`)`,
					`- **Chat Model:** \`${ollama.chat_model}\` (${ollama.has_chat_model ? "installed" : "missing"})`,
					`- **Embed Model:** \`${ollama.embed_model}\` (${ollama.has_embed_model ? "installed" : "missing"})`,
					ollama.available_models.length > 0
						? `- **Available Models:** ${ollama.available_models.map((m) => `\`${m}\``).join(", ")}`
						: "- **Available Models:** none",
				].join("\n\n")
			: "- **Ollama:** Unavailable",
	].join("\n\n");
}

export interface ObservabilityViewProps {
	title?: string;
	thread?: ChatThread;
	turn?: ConversationTurn;
	unified?: UnifiedQueryResponse | null;
	docs?: DocumentHitRef[];
	messages?: MessageHitRef[];
	webResults?: TavilyResult[];
	screenContext?: ScreenContext | null;
	pendingDrafts?: Array<DraftRecord | PendingApprovalEntry>;
	onRefreshParent?: () => void;
}

export function ObservabilityView(props: ObservabilityViewProps) {
	const [status, setStatus] = useState<DaemonStatus | null>(null);
	const [loading, setLoading] = useState(true);
	const [errorMsg, setErrorMsg] = useState<string | null>(null);

	const refresh = useCallback(async () => {
		setLoading(true);
		setErrorMsg(null);
		try {
			const res = await getDaemonStatus();
			setStatus(res);
		} catch (err) {
			setErrorMsg(err instanceof Error ? err.message : String(err));
		} finally {
			setLoading(false);
		}
	}, []);

	useEffect(() => {
		void refresh();
	}, [refresh]);

	const handleReindex = async () => {
		const toast = await showToast({
			style: Toast.Style.Animated,
			title: "Reindexing local files...",
		});
		try {
			const msg = await triggerReindex();
			toast.style = Toast.Style.Success;
			toast.title = "Reindex Complete";
			toast.message = msg;
			await refresh();
			props.onRefreshParent?.();
		} catch (err) {
			toast.style = Toast.Style.Failure;
			toast.title = "Reindex Failed";
			toast.message = err instanceof Error ? err.message : String(err);
		}
	};

	const handleSyncEmail = async () => {
		const toast = await showToast({
			style: Toast.Style.Animated,
			title: "Syncing email (IMAP)...",
		});
		try {
			const msg = await triggerEmailSync();
			toast.style = Toast.Style.Success;
			toast.title = "Email Sync Complete";
			toast.message = msg;
			await refresh();
			props.onRefreshParent?.();
		} catch (err) {
			toast.style = Toast.Style.Failure;
			toast.title = "Email Sync Failed";
			toast.message = err instanceof Error ? err.message : String(err);
		}
	};

	const turns = props.thread?.turns ?? (props.turn ? [props.turn] : []);
	const latestTurn = props.turn ?? turns[0];
	const docHits = props.docs ?? latestTurn?.localDocs ?? props.unified?.docs ?? [];
	const msgHits = props.messages ?? latestTurn?.localMessages ?? props.unified?.messages ?? [];
	const webHits = props.webResults ?? latestTurn?.results ?? [];
	const screenCtx = props.screenContext ?? latestTurn?.screenContext ?? null;
	const normalizedDrafts: PendingApprovalEntry[] = (props.pendingDrafts ?? []).map((item) =>
		"draft" in item ? item : { draft: item, challenge: null },
	);
	if (normalizedDrafts.length === 0 && props.unified?.drafts) {
		for (const d of props.unified.drafts) {
			normalizedDrafts.push({ draft: d, challenge: null });
		}
	}

	const diagnosticsJson = JSON.stringify(
		{
			capturedAt: new Date().toISOString(),
			daemon: status,
			turns: turns.map((t) => ({
				id: t.id,
				query: t.query,
				phase: t.phase,
				trace: t.trace,
				docs: t.localDocs?.map((d) => ({
					title: d.title,
					path: d.path,
					sensitivity: d.sensitivity,
					score: d.score,
					lines: [d.start_line, d.end_line],
				})),
				messages: t.localMessages?.map((m) => ({
					id: m.id,
					connector: m.connector,
					sensitivity: m.sensitivity,
					score: m.score,
				})),
				web: t.results.map((r) => ({ title: r.title, url: r.url, score: r.score })),
			})),
			screenContext: screenCtx
				? {
						blocked: screenCtx.blocked,
						reason: screenCtx.reason,
						window: screenCtx.window,
						terminal: screenCtx.terminal,
						activeTab: screenCtx.activeTab,
						ocrChars: screenCtx.ocrText?.length ?? 0,
					}
				: undefined,
		},
		null,
		2,
	);

	const sharedActions = (
		<ActionPanel>
			<Action
				title="Refresh Telemetry"
				icon={Icon.ArrowClockwise}
				shortcut={{ modifiers: ["ctrl"], key: "r" }}
				onAction={() => void refresh()}
			/>
			<Action.CopyToClipboard
				title="Copy Diagnostics JSON"
				content={diagnosticsJson}
			/>
			<Action
				title="Reindex Local Files"
				icon={Icon.ArrowClockwise}
				onAction={() => void handleReindex()}
			/>
			<Action
				title="Sync Email Now"
				icon={Icon.Envelope}
				onAction={() => void handleSyncEmail()}
			/>
			<Action title="Preferences" onAction={openExtensionPreferences} />
		</ActionPanel>
	);

	return (
		<List
			isShowingDetail
			isLoading={loading}
			navigationTitle={props.title ?? "Observability Inspector"}
			searchBarPlaceholder="Inspect pipeline traces, scores, and daemon health..."
		>
			{turns.length > 0 && (
				<List.Section title="Pipeline Traces">
					{turns.map((turn, idx) => (
						<List.Item
							key={turn.id}
							id={`trace-${turn.id}`}
							title={turn.query}
							subtitle={turn.trace ? `${turn.trace.provider} · ${turn.trace.model}` : turn.phase}
							icon={{ source: Icon.Gauge, tintColor: Color.Purple }}
							accessories={[
								...(turn.trace?.totalMs !== undefined
									? [{ text: `${turn.trace.totalMs} ms` }]
									: []),
								{
									tag: {
										value: turn.trace?.routeMode ?? turn.routeMode ?? turn.phase,
										color:
											turn.trace?.maxSensitivity === "private_local"
												? Color.Orange
												: Color.Blue,
									},
								},
							]}
							detail={<List.Item.Detail markdown={buildTurnTraceMarkdown(turn, idx)} />}
							actions={sharedActions}
						/>
					))}
				</List.Section>
			)}

			{screenCtx && (
				<List.Section title="Screen Capture Telemetry">
					<List.Item
						id="obs-screen"
						title={screenCtx.window?.className ?? "Active Window"}
						subtitle={screenCtx.blocked ? "Blocked" : `${screenCtx.ocrText?.length ?? 0} OCR chars`}
						icon={{ source: Icon.Desktop, tintColor: Color.Blue }}
						accessories={[
							{
								tag: {
									value: screenCtx.blocked ? "Blocked" : "Captured",
									color: screenCtx.blocked ? Color.Orange : Color.Green,
								},
							},
						]}
						detail={<List.Item.Detail markdown={buildScreenTelemetryMarkdown(screenCtx)} />}
						actions={sharedActions}
					/>
				</List.Section>
			)}

			<List.Section title="System & Index Health">
				<List.Item
					id="obs-daemon"
					title="omafind Daemon & Vector Index"
					subtitle={
						status
							? `${status.stats.document_count} docs · ${status.stats.message_count} msgs`
							: errorMsg ?? "Loading..."
					}
					icon={{
						source: Icon.BarChart,
						tintColor: status?.daemonRunning ? Color.Green : Color.Red,
					}}
					accessories={[
						{
							tag: {
								value: status?.daemonRunning ? "Running" : "Offline",
								color: status?.daemonRunning ? Color.Green : Color.Red,
							},
						},
					]}
					detail={<List.Item.Detail markdown={buildDaemonHealthMarkdown(status)} />}
					actions={sharedActions}
				/>
			</List.Section>

			{(docHits.length > 0 || msgHits.length > 0 || webHits.length > 0) && (
				<List.Section title="Retrieval Hits & Relevance Scores">
					{docHits.map((doc) => (
						<List.Item
							key={`obs-doc-${doc.path}`}
							id={`obs-doc-${doc.path}`}
							title={doc.title}
							subtitle={`${doc.source_type} · L${doc.start_line}–${doc.end_line}`}
							icon={{ source: Icon.BlankDocument, tintColor: Color.Blue }}
							accessories={[
								{ text: `score ${doc.score.toFixed(3)}` },
								{
									tag: {
										value: doc.sensitivity,
										color:
											doc.sensitivity === "private_local"
												? Color.Orange
												: Color.SecondaryText,
									},
								},
							]}
							detail={
								<List.Item.Detail
									markdown={`### ${doc.title}\n- **Path:** \`${doc.path}\`\n- **Lines:** ${doc.start_line}–${doc.end_line} · **Score:** \`${doc.score.toFixed(4)}\`\n- **Sensitivity:** \`${doc.sensitivity}\` · **Type:** \`${doc.source_type}\`\n\n---\n\n${doc.snippet}`}
								/>
							}
							actions={
								<ActionPanel>
									<Action.CopyToClipboard title="Copy File Path" content={doc.path} />
									<Action.CopyToClipboard title="Copy Diagnostics JSON" content={diagnosticsJson} />
									<Action title="Refresh Telemetry" icon={Icon.ArrowClockwise} onAction={() => void refresh()} />
								</ActionPanel>
							}
						/>
					))}
					{msgHits.map((msg) => (
						<List.Item
							key={`obs-msg-${msg.id}`}
							id={`obs-msg-${msg.id}`}
							title={msg.subject || msg.chat_or_folder}
							subtitle={`${msg.connector}:${msg.chat_or_folder}`}
							icon={{ source: Icon.Envelope, tintColor: Color.Green }}
							accessories={[
								{ text: `score ${msg.score.toFixed(3)}` },
								{
									tag: {
										value: msg.sensitivity,
										color:
											msg.sensitivity === "private_local"
												? Color.Orange
												: Color.SecondaryText,
									},
								},
							]}
							detail={
								<List.Item.Detail
									markdown={`### ${msg.subject || "(No Subject)"}\n- **Message ID:** \`${msg.id}\`\n- **Thread ID:** \`${msg.thread_id}\`\n- **Connector:** \`${msg.connector}:${msg.chat_or_folder}\` · **Score:** \`${msg.score.toFixed(4)}\`\n- **Sensitivity:** \`${msg.sensitivity}\`\n\n---\n\n${msg.snippet}`}
								/>
							}
							actions={sharedActions}
						/>
					))}
					{webHits.map((res, idx) => (
						<List.Item
							key={`obs-web-${res.url}`}
							id={`obs-web-${idx}`}
							title={res.title}
							subtitle={res.url}
							icon={{ source: Icon.Globe01, tintColor: Color.Purple }}
							accessories={[
								...(res.score !== undefined ? [{ text: `score ${res.score.toFixed(3)}` }] : []),
							]}
							detail={
								<List.Item.Detail
									markdown={`### ${res.title}\n- **URL:** ${res.url}\n- **Score:** \`${res.score?.toFixed(4) ?? "—"}\`\n\n---\n\n${res.content}`}
								/>
							}
							actions={sharedActions}
						/>
					))}
				</List.Section>
			)}

			{normalizedDrafts.length > 0 && (
				<List.Section title="Draft Queue Internals">
					{normalizedDrafts.map(({ draft, challenge }) => (
						<List.Item
							key={`obs-draft-${draft.draft_id}`}
							id={`obs-draft-${draft.draft_id}`}
							title={draft.subject || "(No Subject)"}
							subtitle={draft.draft_id}
							icon={{ source: Icon.Envelope, tintColor: Color.Orange }}
							accessories={[
								{ tag: { value: draft.status, color: Color.Orange } },
								...(challenge ? [{ text: "challenge active" }] : []),
							]}
							detail={
								<List.Item.Detail
									markdown={`### ${draft.subject}\n- **Draft ID:** \`${draft.draft_id}\`\n- **Status:** \`${draft.status}\` · **Challenge:** \`${challenge ? "present" : "none"}\`\n- **Expires At:** ${new Date(draft.expires_at * 1000).toLocaleString()}\n- **Attachments:** ${draft.attachments.length}\n\n---\n\n${draft.body}`}
								/>
							}
							actions={sharedActions}
						/>
					))}
				</List.Section>
			)}
		</List>
	);
}

export function AdvancedMenu(props: {
	observabilityProps: ObservabilityViewProps;
	onToggleInlineTelemetry?: () => void;
	inlineTelemetryShown?: boolean;
	onAskHandoff?: () => void;
	onReindex?: () => void;
	onSyncEmail?: () => void;
	showAppLauncher?: boolean;
	extraItems?: React.ReactNode;
}) {
	return (
		<ActionPanel.Submenu
			title="Advanced"
			icon={Icon.WrenchScrewdriver}
			shortcut={{ modifiers: ["ctrl", "shift"], key: "a" }}
		>
			<Action.Push
				title="Observability Inspector"
				icon={Icon.Gauge}
				shortcut={{ modifiers: ["ctrl", "shift"], key: "o" }}
				target={<ObservabilityView {...props.observabilityProps} />}
			/>
			{props.onToggleInlineTelemetry && (
				<Action
					title={props.inlineTelemetryShown ? "Hide Inline Telemetry" : "Show Inline Telemetry"}
					icon={props.inlineTelemetryShown ? Icon.EyeDisabled : Icon.Eye}
					onAction={props.onToggleInlineTelemetry}
				/>
			)}
			{props.onReindex && (
				<Action
					title="Reindex Local Files"
					icon={Icon.ArrowClockwise}
					onAction={props.onReindex}
				/>
			)}
			{props.onSyncEmail && (
				<Action
					title="Sync Email Now"
					icon={Icon.Envelope}
					onAction={props.onSyncEmail}
				/>
			)}
			{props.onAskHandoff && (
				<Action
					title="Continue in Antigravity (agy)"
					icon={Icon.Terminal}
					shortcut={{ modifiers: ["ctrl", "shift"], key: "g" }}
					onAction={props.onAskHandoff}
				/>
			)}
			{props.showAppLauncher && (
				<Action
					title="Open App Launcher (SUPER+ALT+Q)"
					icon={Icon.AppWindowGrid3x3}
					shortcut={{ modifiers: ["ctrl"], key: "l" }}
					onAction={() => void openAppLauncher()}
				/>
			)}
			{props.extraItems}
			<Action title="Preferences" icon={Icon.Cog} onAction={openExtensionPreferences} />
		</ActionPanel.Submenu>
	);
}

export async function handoffQuery(
	query: string,
	opts?: {
		docs?: DocumentHitRef[];
		messages?: MessageHitRef[];
		screenContext?: ScreenContext;
		thread?: ChatThread;
	},
) {
	await launchAgyHandoff({
		query,
		documents: opts?.docs,
		messages: opts?.messages,
		screenContext: opts?.screenContext,
		thread: opts?.thread,
	});
}
