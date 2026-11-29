import {
	Action,
	ActionPanel,
	Color,
	Detail,
	Form,
	Grid,
	Icon,
	List,
	Toast,
	openExtensionPreferences,
	showToast,
	useNavigation,
} from "@vicinae/api";
import type React from "react";
import { useEffect, useState } from "react";
import { extractDomain } from "./api";
import {
	type MessageHit,
	type MessageRecord,
	getThreadPage,
	resolveDraft,
	subscribeDaemonUpdates,
	updateDraft,
} from "./daemon";
import { AdvancedMenu, handoffQuery } from "./observability";
import { getHistoryFilePath } from "./storage";
import type {
	ChatThread,
	ConversationTurn,
	DraftRecordRef,
	TavilyImage,
	TavilyResult,
	TurnPhase,
	TurnRunMode,
} from "./types";

const MAX_INLINE_IMAGES = 2;

export function formatRelativeTime(timestamp: number): string {
	const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
	if (diffSec < 60) return "just now";
	const diffMin = Math.floor(diffSec / 60);
	if (diffMin < 60) return `${diffMin}m ago`;
	const diffHr = Math.floor(diffMin / 60);
	if (diffHr < 24) return `${diffHr}h ago`;
	const diffDay = Math.floor(diffHr / 24);
	return `${diffDay}d ago`;
}

export function isMessageArchived(msg: Pick<MessageHit, "connector" | "chat_or_folder" | "archived">): boolean {
	if (msg.archived) return true;
	if (msg.connector === "email") {
		const lower = msg.chat_or_folder.trim().toLowerCase();
		return (
			lower === "archive" ||
			lower === "archives" ||
			lower.endsWith("/archive") ||
			lower === "[gmail]/all mail"
		);
	}
	return false;
}

export function getMessageIcon(msg: Pick<MessageHit, "connector" | "thread_id" | "chat_or_folder" | "archived">): {
	source: Icon;
	tintColor: Color;
} {
	const archived = isMessageArchived(msg);
	if (msg.connector === "whatsapp") {
		const isGroup = msg.thread_id.endsWith("@g.us");
		return {
			source: isGroup ? Icon.TwoPeople : Icon.SpeechBubble,
			tintColor: archived ? Color.Orange : Color.Green,
		};
	}
	return {
		source: archived ? Icon.Box : Icon.Envelope,
		tintColor: archived ? Color.Orange : Color.Blue,
	};
}

export function getMessageAccessories(
	msg: Pick<MessageHit, "connector" | "chat_or_folder" | "thread_id" | "sent_at" | "attachments" | "archived">,
	compact = false,
): List.Item.Accessory[] {
	const out: List.Item.Accessory[] = [];
	const archived = isMessageArchived(msg);

	if (msg.connector === "whatsapp") {
		if (!compact && msg.thread_id.endsWith("@g.us")) {
			out.push({ tag: { value: "Group", color: Color.Blue } });
		}
		out.push({
			tag: {
				value: archived ? "Archived" : "Active",
				color: archived ? Color.Orange : Color.Green,
			},
		});
	} else {
		const lower = msg.chat_or_folder.trim().toLowerCase();
		const folderTag =
			archived
				? { value: "Archived", color: Color.Orange }
				: lower === "inbox"
					? { value: "Inbox", color: Color.Blue }
					: lower.startsWith("sent")
						? { value: "Sent", color: Color.Green }
						: { value: msg.chat_or_folder || "Email", color: Color.SecondaryText };
		out.push({ tag: folderTag });
	}

	if (!compact && msg.attachments.length > 0) {
		out.push({ icon: Icon.Paperclip, text: String(msg.attachments.length) });
	}
	if (msg.sent_at) {
		out.push({ text: formatRelativeTime(msg.sent_at * 1000) });
	}
	return out;
}

function buildMailtoHref(draft: DraftRecordRef): string {
	const params = new URLSearchParams();
	params.set("subject", draft.subject);
	params.set("body", draft.body);
	if (draft.cc.length > 0) params.set("cc", draft.cc.join(","));
	return `mailto:${draft.to.join(",")}?${params.toString()}`;
}

function renderOllamaFallbackMarkdown(turn: ConversationTurn): string {
	const lines = [
		`> **Protected Offline (${turn.statusNote ?? "Ollama unavailable"}):** Private email, WhatsApp, or document context matched this query and was kept on your machine.`,
	];
	if (turn.localDocs && turn.localDocs.length > 0) {
		lines.push("### Matched Local Documents");
		for (const d of turn.localDocs.slice(0, 4)) {
			lines.push(`* **${d.title}** (\`${d.path}\` L${d.start_line}–${d.end_line})\n  > ${d.snippet.replace(/\n/g, " ")}`);
		}
	}
	if (turn.localMessages && turn.localMessages.length > 0) {
		lines.push("### Matched Personal Messages");
		for (const m of turn.localMessages.slice(0, 4)) {
			lines.push(`* **${m.subject || m.chat_or_folder}** — *${m.sender}*\n  > ${m.snippet.replace(/\n/g, " ")}`);
		}
	}
	lines.push(
		"\nChoose **Copy Ollama Setup Command** or **Use Cloud Once** in Actions (`Cmd/Ctrl + K`).",
	);
	return lines.join("\n\n");
}

function renderTurnBody(turn: ConversationTurn, draftStateOverride?: string): string {
	if (turn.needsOllamaFallback) return renderOllamaFallbackMarkdown(turn);
	if (turn.phase === "searching") return "_Gathering local context & web sources..._";
	if (turn.errorMsg && !turn.answer) return `> **Error:** ${turn.errorMsg}`;
	const text =
		turn.answer || (turn.phase === "synthesizing" ? "_Thinking..._" : "");
	const base =
		turn.errorMsg && turn.answer
			? `${text}\n\n> **Note:** ${turn.errorMsg}`
			: text;

	if (turn.inlineDraft) {
		const d = turn.inlineDraft;
		const st = draftStateOverride ?? d.status;
		const statusLabel =
			st === "sent"
				? "Sent"
				: st === "discarded"
					? "Discarded"
					: "Ready to Review";
		const attLine =
			d.attachments.length > 0
				? `  \n**Attachments:** ${d.attachments.join(", ")}`
				: "";
		return `${base}\n\n---\n\n**Email Draft · ${statusLabel}**\n\n**To:** ${d.to.join(", ")}${d.cc.length > 0 ? `  \n**Cc:** ${d.cc.join(", ")}` : ""}${attLine}  \n**Subject:** ${d.subject}\n\n> ${d.body.split("\n").join("\n> ")}`;
	}
	return base;
}

function parseAddressList(raw: string): string[] {
	return raw
		.split(",")
		.map((s) => s.trim())
		.filter((s) => s.length > 0);
}

export function EditDraftForm(props: {
	draft: DraftRecordRef;
	challenge?: string | null;
	onSaved: (updated: DraftRecordRef) => void;
	onSent?: (outcome: { outcome: string; sent_message_id?: string | null }) => void;
}) {
	const { pop } = useNavigation();
	const [toText, setToText] = useState(props.draft.to.join(", "));
	const [ccText, setCcText] = useState(props.draft.cc.join(", "));
	const [subject, setSubject] = useState(props.draft.subject);
	const [body, setBody] = useState(props.draft.body);
	const [attachments, setAttachments] = useState<string[]>(props.draft.attachments);
	const [busy, setBusy] = useState(false);

	const submit = async (sendNow: boolean) => {
		const to = parseAddressList(toText);
		const cc = parseAddressList(ccText);
		if (to.length === 0) {
			await showToast({
				style: Toast.Style.Failure,
				title: "Missing Recipient",
				message: "Enter at least one address in To.",
			});
			return;
		}
		if (!subject.trim()) {
			await showToast({
				style: Toast.Style.Failure,
				title: "Missing Subject",
				message: "Subject cannot be empty.",
			});
			return;
		}
		setBusy(true);
		const toast = await showToast({
			style: Toast.Style.Animated,
			title: sendNow ? "Saving & sending email..." : "Saving draft...",
		});
		try {
			const updated = await updateDraft({
				draft_id: props.draft.draft_id,
				to,
				cc,
				subject: subject.trim(),
				body,
				attachments,
			});
			props.onSaved(updated);
			if (sendNow) {
				const outcome = await resolveDraft(updated.draft_id, true, props.challenge);
				props.onSent?.(outcome);
				toast.style = Toast.Style.Success;
				toast.title = "Email Sent";
				toast.message = outcome.sent_message_id ?? updated.to.join(", ");
			} else {
				toast.style = Toast.Style.Success;
				toast.title = "Draft Saved";
			}
			pop();
		} catch (err) {
			toast.style = Toast.Style.Failure;
			toast.title = sendNow ? "Send Failed" : "Save Failed";
			toast.message = err instanceof Error ? err.message : String(err);
		} finally {
			setBusy(false);
		}
	};

	return (
		<Form
			isLoading={busy}
			navigationTitle="Edit Email Draft"
			actions={
				<ActionPanel>
					<Action.SubmitForm
						title="Save & Send Email"
						icon={Icon.Envelope}
						onSubmit={() => void submit(true)}
					/>
					<Action.SubmitForm
						title="Save Draft (Keep Pending)"
						icon={Icon.Check}
						shortcut={{ modifiers: ["ctrl"], key: "s" }}
						onSubmit={() => void submit(false)}
					/>
				</ActionPanel>
			}
		>
			<Form.Description
				title="Controls"
				text="Ctrl+Enter to Save & Send Email · Ctrl+S to Save Draft · Esc to return"
			/>
			<Form.TextField
				id="to"
				title="To"
				placeholder="recipient@example.com, ..."
				value={toText}
				onChange={setToText}
			/>
			<Form.TextField
				id="cc"
				title="Cc"
				placeholder="Optional comma-separated addresses"
				value={ccText}
				onChange={setCcText}
			/>
			<Form.TextField
				id="subject"
				title="Subject"
				placeholder="Subject line"
				value={subject}
				onChange={setSubject}
			/>
			<Form.TextArea
				id="body"
				title="Body"
				placeholder="Email message body..."
				value={body}
				onChange={setBody}
			/>
			<Form.FilePicker
				id="attachments"
				title="Attachments"
				allowMultipleSelection
				canChooseFiles
				value={attachments}
				onChange={setAttachments}
			/>
		</Form>
	);
}

export function formatThreadMarkdown(
	turns: ConversationTurn[],
	draftStateOverride?: string,
	omitTopHeading = false,
): string {
	if (turns.length === 0) return "";
	const [latest, ...previous] = turns;
	const sections: string[] = [];
	if (!omitTopHeading) {
		const compactQuery = latest.query.replace(/\s+/g, " ").trim().replace(/\*/g, "\\*");
		sections.push(`*${compactQuery}*`, "---");
	}
	sections.push(renderTurnBody(latest, draftStateOverride));

	if (latest.phase === "done" && latest.images.length > 0) {
		const thumbs = latest.images
			.slice(0, MAX_INLINE_IMAGES)
			.map((img) => `![](${img.url}?raycast-height=88)`)
			.join(" ");
		sections.push(thumbs);
	}

	if (latest.results.length > 0) {
		const links = latest.results
			.map((r, idx) => `[[${idx + 1}] ${extractDomain(r.url)}](${r.url})`)
			.join(" · ");
		sections.push(`**Sources:** ${links}`);
	}

	if (previous.length > 0) {
		sections.push("---");
		for (const turn of previous) {
			const prevQuery = turn.query.replace(/\s+/g, " ").trim().replace(/\*/g, "\\*");
			sections.push(`*${prevQuery}*\n\n${renderTurnBody(turn)}`);
		}
	}

	return sections.join("\n\n");
}

function phaseStatus(phase: TurnPhase): { value: string; color: Color } {
	switch (phase) {
		case "searching":
			return { value: "Searching", color: Color.Blue };
		case "synthesizing":
			return { value: "Thinking", color: Color.Purple };
		case "done":
			return { value: "Ready", color: Color.Green };
		case "error":
			return { value: "Error", color: Color.Red };
	}
}

export function ImagesGallery(props: { query: string; images: TavilyImage[] }) {
	return (
		<Grid
			columns={3}
			fit={Grid.Fit.Contain}
			aspectRatio="16/9"
			navigationTitle={`Images · ${props.query}`}
			searchBarPlaceholder="Filter by domain..."
		>
			{props.images.map((img) => {
				const domain = extractDomain(img.url);
				return (
					<Grid.Item
						key={img.url}
						title={domain}
						keywords={[domain]}
						content={{ source: img.url, fallback: Icon.Image }}
						actions={
							<ActionPanel>
								<Action.OpenInBrowser title="Open Image" url={img.url} />
								<Action.CopyToClipboard
									title="Copy Image URL"
									content={img.url}
								/>
							</ActionPanel>
						}
					/>
				);
			})}
		</Grid>
	);
}

export function SourcesList(props: { query: string; results: TavilyResult[] }) {
	return (
		<List
			isShowingDetail
			navigationTitle={`Sources · ${props.query}`}
			searchBarPlaceholder="Filter sources..."
		>
			{props.results.map((item, idx) => {
				const domain = extractDomain(item.url);
				const md = `**${item.title}** · [${domain}](${item.url})\n\n${item.content || "_No snippet._"}`;
				return (
					<List.Item
						key={item.url}
						id={`src-${idx}`}
						title={`${idx + 1}. ${item.title}`}
						icon={Icon.Globe01}
						detail={<List.Item.Detail markdown={md} />}
						actions={
							<ActionPanel>
								<Action.OpenInBrowser
									title="Open in Browser"
									url={item.url}
								/>
								<Action.CopyToClipboard title="Copy URL" content={item.url} />
							</ActionPanel>
						}
					/>
				);
			})}
		</List>
	);
}

export function PromptInputView(props: {
	title: string;
	placeholder: string;
	priorTurns?: ConversationTurn[];
	onSubmit: (query: string, useWeb: boolean) => void;
}) {
	const [text, setText] = useState("");
	const { pop } = useNavigation();
	const trimmed = text.trim();

	const submit = (useWeb: boolean) => {
		if (!trimmed) return;
		pop();
		props.onSubmit(trimmed, useWeb);
	};

	return (
		<List
			filtering={false}
			navigationTitle={props.title}
			searchText={text}
			onSearchTextChange={setText}
			searchBarPlaceholder={props.placeholder}
		>
			{trimmed ? (
				<List.Item
					id="submit-prompt"
					title={props.title === "Follow-up" ? "Send Follow-up" : "Ask AI"}
					icon={{ source: Icon.Stars, tintColor: Color.Purple }}
					actions={
						<ActionPanel>
							<Action
								title="Ask with Web Search"
								icon={Icon.ArrowRight}
								onAction={() => submit(true)}
							/>
							<Action
								title="Ask Using Existing Context Only"
								icon={Icon.SpeechBubble}
								shortcut={{ modifiers: ["ctrl"], key: "return" }}
								onAction={() => submit(false)}
							/>
							<Action
								title="Preferences"
								onAction={openExtensionPreferences}
							/>
						</ActionPanel>
					}
				/>
			) : !props.priorTurns || props.priorTurns.length === 0 ? (
				<List.EmptyView
					title={props.placeholder}
					icon={{ source: Icon.Stars, tintColor: Color.Purple }}
				/>
			) : null}
			{props.priorTurns && props.priorTurns.length > 0 && (
				<List.Section title="Context">
					{props.priorTurns.slice(0, 3).map((turn) => (
						<List.Item
							key={turn.id}
							title={turn.query}
							icon={Icon.SpeechBubble}
						/>
					))}
				</List.Section>
			)}
		</List>
	);
}

export function HistoryThreadItem(props: {
	thread: ChatThread;
	showDetail?: boolean;
	onResume: () => void;
	onDelete: (thread: ChatThread) => Promise<boolean>;
	onClearAll: () => Promise<boolean>;
	extraActions?: React.ReactNode;
}) {
	const { thread } = props;
	const kindPrefix = thread.kind === "screen" ? "Screen · " : "";
	const label = `${kindPrefix}${formatRelativeTime(thread.updatedAt)}`;

	return (
		<List.Item
			key={thread.id}
			id={thread.id}
			title={thread.title}
			accessories={[{ text: label }]}
			keywords={[thread.title, ...thread.turns.map((t) => t.query)]}
			icon={thread.kind === "screen" ? Icon.Stars : Icon.SpeechBubble}
			detail={
				props.showDetail === false ? undefined : (
					<List.Item.Detail markdown={formatThreadMarkdown(thread.turns, undefined, true)} />
				)
			}
			actions={
				<ActionPanel>
					<Action
						title="Resume Chat"
						icon={Icon.ArrowRight}
						onAction={props.onResume}
					/>
					<Action.CopyToClipboard
						title="Copy Latest Answer"
						content={thread.turns[0]?.answer ?? ""}
					/>
					<Action
						title="Delete Chat"
						icon={Icon.Trash}
						style={Action.Style.Destructive}
						shortcut={{ modifiers: ["ctrl"], key: "x" }}
						onAction={() => void props.onDelete(thread)}
					/>
					<Action
						title="Clear All History"
						icon={Icon.Trash}
						style={Action.Style.Destructive}
						shortcut={{ modifiers: ["ctrl", "shift"], key: "x" }}
						onAction={() => void props.onClearAll()}
					/>
					<Action.CopyToClipboard
						title="Copy History File Path"
						content={getHistoryFilePath()}
					/>
					{props.extraActions}
				</ActionPanel>
			}
		/>
	);
}

export function ChatHistoryView(props: {
	history: ChatThread[];
	onSelect: (thread: ChatThread) => void;
	onDelete: (thread: ChatThread) => Promise<boolean>;
	onClearAll: () => Promise<boolean>;
}) {
	const { pop } = useNavigation();

	return (
		<List
			isShowingDetail={props.history.length > 0}
			navigationTitle="AI Search History"
			searchBarPlaceholder="Filter previous chats..."
		>
			{props.history.map((item) => (
				<HistoryThreadItem
					key={item.id}
					thread={item}
					onResume={() => {
						props.onSelect(item);
						pop();
					}}
					onDelete={props.onDelete}
					onClearAll={props.onClearAll}
				/>
			))}
			{props.history.length === 0 && (
				<List.EmptyView
					title="No Saved Chats"
					description="Your AI web search conversations will appear here."
					icon={Icon.SpeechBubble}
				/>
			)}
		</List>
	);
}

export function ConversationDetailView(props: {
	thread: ChatThread;
	history: ChatThread[];
	onRunTurn: (
		query: string,
		mode: TurnRunMode,
		opts?: { useWeb?: boolean; forceCloudConsent?: boolean },
	) => void;
	onStop: () => void;
	onSelectThread: (thread: ChatThread) => void;
	onDeleteThread: (thread: ChatThread) => Promise<boolean>;
	onClearHistory: () => Promise<boolean>;
	onDraftUpdated?: (turnId: string, draft: DraftRecordRef) => void;
}) {
	const latest = props.thread.turns[0];
	const isLoading =
		latest.phase === "searching" || latest.phase === "synthesizing";
	const status = phaseStatus(latest.phase);
	const hadWebSearch = latest.results.length > 0;
	const [showInlineTelemetry, setShowInlineTelemetry] = useState(false);
	const [draftOverride, setDraftOverride] = useState<DraftRecordRef | undefined>(
		latest.inlineDraft,
	);
	const [draftStatus, setDraftStatus] = useState<string | undefined>(
		latest.inlineDraft?.status,
	);
	useEffect(() => {
		setDraftOverride(latest.inlineDraft);
		setDraftStatus(latest.inlineDraft?.status);
	}, [latest.id, latest.inlineDraft]);

	const inlineDraft = draftOverride ?? latest.inlineDraft;
	const draftActionable =
		inlineDraft && (draftStatus ?? inlineDraft.status) === "pending";

	const handleInlineDraftDecision = async (approve: boolean) => {
		if (!inlineDraft) return;
		const toast = await showToast({
			style: Toast.Style.Animated,
			title: approve ? "Sending email via SMTP..." : "Discarding draft...",
		});
		try {
			const res = await resolveDraft(inlineDraft.draft_id, approve, null);
			setDraftStatus(res.outcome);
			toast.style = Toast.Style.Success;
			toast.title = approve ? "Email Sent" : "Draft Discarded";
			toast.message = res.sent_message_id ?? res.outcome;
		} catch (err) {
			toast.style = Toast.Style.Failure;
			toast.title = approve ? "Send Failed" : "Discard Failed";
			toast.message = err instanceof Error ? err.message : String(err);
		}
	};

	const activeThreadTurns: ConversationTurn[] =
		inlineDraft && inlineDraft !== latest.inlineDraft
			? [{ ...latest, inlineDraft }, ...props.thread.turns.slice(1)]
			: props.thread.turns;

	const detailMetadata = showInlineTelemetry ? (
		<Detail.Metadata>
			<Detail.Metadata.Label title="Status" text={status} />
			{latest.statusNote && (
				<Detail.Metadata.Label title="Route" text={latest.statusNote} />
			)}
			{latest.trace && (
				<Detail.Metadata.Label
					title="Model & Time"
					text={`${latest.trace.model} · ${latest.trace.totalMs ?? "—"} ms`}
				/>
			)}
			<Detail.Metadata.Label
				title="Turns"
				text={String(props.thread.turns.length)}
			/>
			{latest.localDocs && latest.localDocs.length > 0 && (
				<Detail.Metadata.Label
					title="Local Files"
					text={latest.localDocs.slice(0, 2).map((d) => d.title).join(", ")}
				/>
			)}
			{latest.localMessages && latest.localMessages.length > 0 && (
				<Detail.Metadata.Label
					title="Messages"
					text={`${latest.localMessages.length} synced`}
				/>
			)}
			{latest.screenContext?.window && (
				<Detail.Metadata.Label
					title="Window"
					text={latest.screenContext.window.className}
				/>
			)}
			{latest.screenContext?.terminal?.cwd && (
				<Detail.Metadata.Label
					title="Directory"
					text={latest.screenContext.terminal.cwd}
				/>
			)}
			{latest.screenContext?.activeTab && (
				<Detail.Metadata.Link
					title="Tab"
					target={latest.screenContext.activeTab.url}
					text={extractDomain(latest.screenContext.activeTab.url)}
				/>
			)}
			{latest.images.length > 0 && (
				<Detail.Metadata.Label
					title="Images"
					text={`${latest.images.length} · Ctrl+I`}
				/>
			)}
			{inlineDraft && (
				<>
					<Detail.Metadata.Separator />
					<Detail.Metadata.Label
						title="Draft"
						text={draftStatus ?? inlineDraft.status}
					/>
					<Detail.Metadata.Label
						title="To"
						text={inlineDraft.to.join(", ")}
					/>
					{inlineDraft.cc.length > 0 && (
						<Detail.Metadata.Label
							title="Cc"
							text={inlineDraft.cc.join(", ")}
						/>
					)}
					<Detail.Metadata.Label
						title="Subject"
						text={inlineDraft.subject}
					/>
					{inlineDraft.attachments.length > 0 && (
						<Detail.Metadata.Label
							title="Attachments"
							text={`${inlineDraft.attachments.length} file(s)`}
						/>
					)}
				</>
			)}
			{latest.results.length > 0 && (
				<>
					<Detail.Metadata.Separator />
					{latest.results.map((r, idx) => (
						<Detail.Metadata.Link
							key={r.url}
							title={`[${idx + 1}]`}
							target={r.url}
							text={extractDomain(r.url)}
						/>
					))}
				</>
			)}
		</Detail.Metadata>
	) : undefined;

	return (
		<Detail
			isLoading={isLoading}
			navigationTitle={latest.screenContext ? "omafind · Ask Screen" : "omafind"}
			markdown={formatThreadMarkdown(activeThreadTurns, draftStatus)}
			metadata={detailMetadata}
			actions={
				<ActionPanel>
					{draftActionable && inlineDraft && (
						<>
							<Action.Push
								title="Review & Edit Draft"
								icon={Icon.Pencil}
								target={
									<EditDraftForm
										draft={inlineDraft}
										onSaved={(updated) => {
											setDraftOverride(updated);
											props.onDraftUpdated?.(latest.id, updated);
										}}
										onSent={(outcome) => {
											setDraftStatus(outcome.outcome);
											const sentDraft = {
												...inlineDraft,
												status: outcome.outcome,
												sent_message_id: outcome.sent_message_id,
											};
											setDraftOverride(sentDraft);
											props.onDraftUpdated?.(latest.id, sentDraft);
										}}
									/>
								}
							/>
							<Action.Push
								title="Revise Draft with AI"
								icon={Icon.Stars}
								shortcut={{ modifiers: ["ctrl"], key: "e" }}
								target={
									<PromptInputView
										title="Revise Draft"
										placeholder="e.g. Make it shorter, change rate to $68, add CC..."
										priorTurns={props.thread.turns}
										onSubmit={(q) => props.onRunTurn(q, "followup", { useWeb: false })}
									/>
								}
							/>
							<Action
								title="Send Draft As-Is"
								icon={Icon.Envelope}
								shortcut={{ modifiers: ["ctrl", "shift"], key: "return" }}
								onAction={() => void handleInlineDraftDecision(true)}
							/>
							<Action.OpenInBrowser
								title="Open in Mail Client"
								url={buildMailtoHref(inlineDraft)}
							/>
							<Action
								title="Discard Draft"
								icon={Icon.Trash}
								shortcut={{ modifiers: ["ctrl"], key: "x" }}
								style={Action.Style.Destructive}
								onAction={() => void handleInlineDraftDecision(false)}
							/>
						</>
					)}
					{latest.needsOllamaFallback && (
						<>
							<Action.CopyToClipboard
								title="Copy Ollama Setup Command"
								content="sudo systemctl enable --now ollama && ollama pull qwen2.5:3b && ollama pull nomic-embed-text"
							/>
							<Action
								title="Use Cloud Once (Consent)"
								icon={Icon.Globe01}
								onAction={() =>
									props.onRunTurn(latest.query, "regenerate", {
										useWeb: hadWebSearch,
										forceCloudConsent: true,
									})
								}
							/>
						</>
					)}
					<Action.Push
						title="Ask Follow-up"
						icon={Icon.SpeechBubble}
						target={
							<PromptInputView
								title="Follow-up"
								placeholder="Ask a follow-up question..."
								priorTurns={props.thread.turns}
								onSubmit={(q, useWeb) =>
									props.onRunTurn(q, "followup", { useWeb })
								}
							/>
						}
					/>
					{latest.answer ? (
						<Action.CopyToClipboard
							title="Copy Answer"
							content={latest.answer}
						/>
					) : null}
					{latest.images.length > 0 && (
						<Action.Push
							title={`Browse Images (${latest.images.length})`}
							icon={Icon.Image}
							shortcut={{ modifiers: ["ctrl"], key: "i" }}
							target={
								<ImagesGallery query={latest.query} images={latest.images} />
							}
						/>
					)}
					{latest.results.length > 0 && (
						<Action.Push
							title={`Browse Sources (${latest.results.length})`}
							icon={Icon.Globe01}
							shortcut={{ modifiers: ["ctrl"], key: "s" }}
							target={
								<SourcesList query={latest.query} results={latest.results} />
							}
						/>
					)}
					<Action.Push
						title={`Chat History (${props.history.length})`}
						icon={Icon.SpeechBubbleActive}
						shortcut={{ modifiers: ["ctrl"], key: "h" }}
						target={
							<ChatHistoryView
								history={props.history}
								onSelect={props.onSelectThread}
								onDelete={props.onDeleteThread}
								onClearAll={props.onClearHistory}
							/>
						}
					/>
					<Action
						title="Regenerate"
						icon={Icon.ArrowClockwise}
						shortcut={{ modifiers: ["ctrl"], key: "r" }}
						onAction={() =>
							props.onRunTurn(latest.query, "regenerate", {
								useWeb: hadWebSearch ? true : undefined,
							})
						}
					/>
					{!hadWebSearch && (
						<Action
							title="Search Web Too"
							icon={Icon.Globe01}
							shortcut={{ modifiers: ["ctrl", "shift"], key: "w" }}
							onAction={() =>
								props.onRunTurn(latest.query, "regenerate", {
									useWeb: true,
								})
							}
						/>
					)}
					{isLoading ? (
						<Action
							title="Stop"
							icon={Icon.Exclamationmark}
							onAction={props.onStop}
						/>
					) : (
						<Action.Push
							title="New Search"
							icon={Icon.Plus}
							shortcut={{ modifiers: ["ctrl"], key: "n" }}
							target={
								<PromptInputView
									title="New Search"
									placeholder="Ask a new question..."
									onSubmit={(q, useWeb) => props.onRunTurn(q, "new", { useWeb })}
								/>
							}
						/>
					)}
					<AdvancedMenu
						observabilityProps={{
							title: "Observability · Conversation",
							thread: props.thread,
							turn: { ...latest, inlineDraft },
						}}
						inlineTelemetryShown={showInlineTelemetry}
						onToggleInlineTelemetry={() => setShowInlineTelemetry((v) => !v)}
						onAskHandoff={() =>
							void handoffQuery(latest.query, {
								screenContext: latest.screenContext,
								thread: props.thread,
							})
						}
						extraItems={
							<Action.OpenInBrowser
								title="Open in Google"
								url={`https://www.google.com/search?q=${encodeURIComponent(latest.query)}`}
							/>
						}
					/>
				</ActionPanel>
			}
		/>
	);
}

export function MessageThreadView(props: {
	message: MessageHit;
	onAskAboutMessage?: (msg: MessageHit, prompt: string) => void;
}) {
	const { pop } = useNavigation();
	const [records, setRecords] = useState<MessageRecord[] | null>(null);
	const [totalCount, setTotalCount] = useState<number | null>(null);
	const [maxMessages, setMaxMessages] = useState(150);
	const [loading, setLoading] = useState(true);
	const [newestFirst, setNewestFirst] = useState(true);

	const loadThread = async (limitOverride?: number) => {
		const limit = limitOverride ?? maxMessages;
		setLoading(true);
		const page = await getThreadPage(props.message.thread_id, limit);
		setRecords(page.messages);
		setTotalCount(page.totalCount);
		setLoading(false);
	};

	useEffect(() => {
		let active = true;
		setLoading(true);
		void getThreadPage(props.message.thread_id, maxMessages).then((page) => {
			if (active) {
				setRecords(page.messages);
				setTotalCount(page.totalCount);
				setLoading(false);
			}
		});
		return () => {
			active = false;
		};
	}, [props.message.thread_id, maxMessages]);

	useEffect(() => {
		return subscribeDaemonUpdates((kind) => {
			if (kind.startsWith("whatsapp") || kind === "email") {
				void getThreadPage(props.message.thread_id, maxMessages).then((page) => {
					setRecords(page.messages);
					setTotalCount(page.totalCount);
				});
			}
		});
	}, [props.message.thread_id, maxMessages]);

	const title =
		props.message.subject ||
		props.message.chat_or_folder ||
		(props.message.connector === "whatsapp" ? "WhatsApp Chat" : "Email Thread");
	const sourceLabel = props.message.connector === "whatsapp" ? "WhatsApp" : "Email";
	const archived =
		isMessageArchived(props.message) || Boolean(records?.some((r) => r.archived));
	const statusBadge =
		props.message.connector === "whatsapp"
			? archived
				? "`Archived`"
				: "`Active`"
			: archived
				? "`Archived`"
				: `\`${props.message.chat_or_folder || "Inbox"}\``;

	const orderedRecords = records
		? newestFirst
			? [...records].reverse()
			: records
		: null;

	const hasMore =
		orderedRecords !== null &&
		maxMessages < 2000 &&
		(totalCount !== null
			? totalCount > orderedRecords.length
			: orderedRecords.length >= maxMessages);
	const nextLimit = maxMessages < 500 ? 500 : 2000;

	const markdown = (() => {
		if (loading && !orderedRecords) {
			return `### ${title}\n${sourceLabel} · ${statusBadge}\n\n_Loading encrypted ${sourceLabel} messages..._`;
		}
		if (!orderedRecords || orderedRecords.length === 0) {
			return [
				`### ${title}`,
				`${sourceLabel} · ${statusBadge} · **${props.message.sender}**`,
				"---",
				props.message.snippet || "_No messages found in thread._",
			].join("\n\n");
		}
		const blocks = orderedRecords.map((m) => {
			const when = m.sent_at
				? `${formatRelativeTime(m.sent_at * 1000)} (${new Date(m.sent_at * 1000).toLocaleString()})`
				: "";
			const subj = m.subject && m.subject !== title ? `\n*Subject: ${m.subject}*` : "";
			const atts = m.attachments.length > 0 ? `\n*Attachments: ${m.attachments.join(", ")}*` : "";
			return `**${m.sender}**${when ? ` · *${when}*` : ""}${subj}${atts}\n\n${m.body_text || "_Empty message._"}`;
		});
		const orderHint = newestFirst ? "Newest first" : "Chronological";
		const countSummary =
			totalCount !== null && totalCount > orderedRecords.length
				? `${orderedRecords.length} of ${totalCount} messages`
				: `${orderedRecords.length} message${orderedRecords.length === 1 ? "" : "s"}`;
		return [
			`### ${title}\n${sourceLabel} · ${statusBadge} · *${countSummary} (${orderHint})*`,
			...blocks,
		].join("\n\n---\n\n");
	})();

	const transcript = (records ?? [])
		.map((m) => `[${m.sent_at ? new Date(m.sent_at * 1000).toLocaleString() : ""}] ${m.sender}: ${m.body_text}`)
		.join("\n\n");

	return (
		<Detail
			isLoading={loading}
			navigationTitle={title}
			markdown={markdown}
			actions={
				<ActionPanel>
					{props.onAskAboutMessage && (
						<Action
							title="Ask AI About Thread"
							icon={Icon.Stars}
							onAction={() => {
								const cb = props.onAskAboutMessage;
								pop();
								cb?.(props.message, `Summarize this ${sourceLabel} conversation with ${title}`);
							}}
						/>
					)}
					{hasMore && (
						<Action
							title={`Load Earlier Messages (Up to ${nextLimit})`}
							icon={Icon.ArrowDownCircle}
							shortcut={{ modifiers: ["ctrl"], key: "m" }}
							onAction={() => setMaxMessages(nextLimit)}
						/>
					)}
					<Action
						title={newestFirst ? "Show Oldest First" : "Show Newest First"}
						icon={Icon.ArrowUpCircle}
						shortcut={{ modifiers: ["ctrl"], key: "o" }}
						onAction={() => setNewestFirst((v) => !v)}
					/>
					<Action.CopyToClipboard
						title="Copy Thread Transcript"
						content={transcript || props.message.snippet}
					/>
					<Action
						title="Refresh Thread"
						icon={Icon.ArrowClockwise}
						shortcut={{ modifiers: ["ctrl"], key: "r" }}
						onAction={() => void loadThread()}
					/>
					<AdvancedMenu
						observabilityProps={{
							title: `Observability · ${sourceLabel} Thread`,
							messages: [props.message],
						}}
						onAskHandoff={() =>
							void handoffQuery(`Inspect ${sourceLabel} thread "${title}"`, {
								messages: [props.message],
							})
						}
					/>
				</ActionPanel>
			}
		/>
	);
}
