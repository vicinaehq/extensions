import {
	Action,
	ActionPanel,
	Color,
	Icon,
	type LaunchProps,
	List,
	Toast,
	showToast,
} from "@vicinae/api";
import { homedir } from "node:os";
import { useEffect, useRef, useState } from "react";
import { prefersLocalOnly, warmOllamaModel } from "./api";
import {
	ConversationDetailView,
	EditDraftForm,
	HistoryThreadItem,
	formatRelativeTime,
} from "./components";
import {
	type DraftRecord,
	type UnifiedQueryResponse,
	resolveDraft,
	unifiedQuery,
} from "./daemon";
import { AdvancedMenu, handoffQuery } from "./observability";
import { useChatController } from "./use-chat";

function shortenHome(fullPath: string): string {
	const home = homedir();
	return fullPath.startsWith(home) ? `~${fullPath.slice(home.length)}` : fullPath;
}

function buildMailtoHref(draft: DraftRecord): string {
	const params = new URLSearchParams();
	params.set("subject", draft.subject);
	params.set("body", draft.body);
	if (draft.cc.length > 0) params.set("cc", draft.cc.join(","));
	return `mailto:${draft.to.join(",")}?${params.toString()}`;
}

export default function AskWebCommand(props: LaunchProps) {
	const initialQuery = props.fallbackText?.trim() ?? "";
	const {
		thread,
		history,
		runTurn,
		openThread,
		removeThread,
		clearAllThreads,
		stopStreaming,
		updateTurnDraft,
	} = useChatController({ initialQuery });

	const [directQuery, setDirectQuery] = useState("");
	const [unified, setUnified] = useState<UnifiedQueryResponse | null>(null);
	const didWarmRef = useRef(false);

	useEffect(() => {
		if (thread) return;
		let active = true;
		const timer = setTimeout(() => {
			void unifiedQuery(directQuery.trim(), 6).then((res) => {
				if (active && res) {
					setUnified(res);
					if (!didWarmRef.current && res.ollama.reachable && res.ollama.has_chat_model) {
						didWarmRef.current = true;
						warmOllamaModel(res.ollama.url, res.ollama.chat_model);
					}
				}
			});
		}, directQuery.trim() ? 75 : 0);
		return () => {
			active = false;
			clearTimeout(timer);
		};
	}, [directQuery, thread]);

	if (thread) {
		return (
			<ConversationDetailView
				thread={thread}
				history={history}
				onRunTurn={(q, mode, opts) => void runTurn(q, mode, opts)}
				onStop={stopStreaming}
				onSelectThread={openThread}
				onDeleteThread={removeThread}
				onClearHistory={clearAllThreads}
				onDraftUpdated={updateTurnDraft}
			/>
		);
	}

	const trimmed = directQuery.trim();
	const needle = trimmed.toLowerCase();
	const filteredHistory = needle
		? history.filter(
				(item) =>
					item.title.toLowerCase().includes(needle) ||
					item.turns.some((t) => t.query.toLowerCase().includes(needle)),
			)
		: history;

	const docs = unified?.docs ?? [];
	const messages = unified?.messages ?? [];
	const drafts = unified?.drafts ?? [];

	const handleDraftDecision = async (draft: DraftRecord, approve: boolean) => {
		const toast = await showToast({
			style: Toast.Style.Animated,
			title: approve ? "Sending email..." : "Discarding draft...",
		});
		try {
			const res = await resolveDraft(draft.draft_id, approve, null);
			toast.style = Toast.Style.Success;
			toast.title = approve ? "Email Sent" : "Draft Discarded";
			toast.message = res.sent_message_id ?? res.outcome;
			const refreshed = await unifiedQuery(trimmed, 6);
			if (refreshed) setUnified(refreshed);
		} catch (err) {
			toast.style = Toast.Style.Failure;
			toast.title = "Action Failed";
			toast.message = err instanceof Error ? err.message : String(err);
		}
	};

	const submitUnified = (useWeb: boolean) => {
		if (!trimmed) return;
		setDirectQuery("");
		void runTurn(trimmed, "new", {
			useWeb,
			localDocs: docs.length > 0 ? docs : undefined,
			localMessages: messages.length > 0 ? messages : undefined,
			ollama: unified?.ollama,
		});
	};

	const hasItemsBelow =
		drafts.length > 0 || docs.length > 0 || messages.length > 0 || filteredHistory.length > 0;

	const submitTitle = trimmed ? "Ask AI" : "Ask a question or search below...";

	const contextNames: string[] = [
		...docs.slice(0, 3).map((d) => d.title),
		...messages.slice(0, 2).map((m) => m.subject || m.sender),
	].filter(Boolean);

	const submitPreview = trimmed
		? contextNames.length > 0
			? `### Ask AI\n\nWill include matching context: ${contextNames.map((n) => `**${n}**`).join(", ")}.`
			: `### Ask AI\n\nPress \`Enter\` to answer **${trimmed}**.`
		: "### omafind\n\nType a question above, or choose a draft, file, message, or past chat below.";

	const advancedObsProps = {
		unified,
		docs,
		messages,
		pendingDrafts: drafts,
		onRefreshParent: () => {
			void unifiedQuery(trimmed, 6).then((r) => {
				if (r) setUnified(r);
			});
		},
	};

	return (
		<List
			filtering={false}
			isShowingDetail={hasItemsBelow}
			navigationTitle="omafind"
			searchText={directQuery}
			onSearchTextChange={setDirectQuery}
			searchBarPlaceholder="Ask anything or search files, emails & chats..."
		>
			<List.Item
				id="submit-initial"
				title={submitTitle}
				icon={{ source: Icon.Stars, tintColor: Color.Purple }}
				detail={hasItemsBelow ? <List.Item.Detail markdown={submitPreview} /> : undefined}
				actions={
					<ActionPanel>
						<Action
							title="Ask AI"
							icon={Icon.ArrowRight}
							onAction={() => submitUnified(!prefersLocalOnly(trimmed))}
						/>
						<Action
							title={prefersLocalOnly(trimmed) ? "Include Web Results" : "Use Local Context Only"}
							icon={prefersLocalOnly(trimmed) ? Icon.Globe01 : Icon.Lock}
							shortcut={{ modifiers: ["ctrl"], key: "return" }}
							onAction={() => submitUnified(prefersLocalOnly(trimmed))}
						/>
						{trimmed && (
							<Action.OpenInBrowser
								title="Open in Google"
								url={`https://www.google.com/search?q=${encodeURIComponent(trimmed)}`}
							/>
						)}
						<AdvancedMenu
							observabilityProps={advancedObsProps}
							showAppLauncher
							onAskHandoff={
								trimmed
									? () =>
											void handoffQuery(trimmed, {
												docs,
												messages,
											})
									: undefined
							}
						/>
					</ActionPanel>
				}
			/>

			{drafts.length > 0 && (
				<List.Section title="Pending Email Drafts">
					{drafts.map((d) => (
						<List.Item
							key={d.draft_id}
							id={`draft:${d.draft_id}`}
							title={d.subject || "(No Subject)"}
							subtitle={`To: ${d.to.join(", ")}`}
							icon={{ source: Icon.Envelope, tintColor: Color.Orange }}
							accessories={
								d.status === "awaiting_ui"
									? [{ tag: { value: "Confirm Send", color: Color.Orange } }]
									: []
							}
							detail={
								<List.Item.Detail
									markdown={`### ${d.subject}\n**To:** ${d.to.join(", ")}${d.cc.length > 0 ? `  \n**Cc:** ${d.cc.join(", ")}` : ""}\n\n---\n\n${d.body}`}
								/>
							}
							actions={
								<ActionPanel>
									<Action.Push
										title="Review & Edit Draft"
										icon={Icon.Pencil}
										target={
											<EditDraftForm
												draft={d}
												onSaved={() => {
													void unifiedQuery(trimmed, 6).then((r) => {
														if (r) setUnified(r);
													});
												}}
												onSent={() => {
													void unifiedQuery(trimmed, 6).then((r) => {
														if (r) setUnified(r);
													});
												}}
											/>
										}
									/>
									<Action
										title="Send Draft As-Is"
										icon={Icon.Envelope}
										shortcut={{ modifiers: ["ctrl", "shift"], key: "return" }}
										onAction={() => void handleDraftDecision(d, true)}
									/>
									<Action.OpenInBrowser
										title="Open in Mail Client"
										url={buildMailtoHref(d)}
									/>
									<Action
										title="Discard Draft"
										icon={Icon.Trash}
										style={Action.Style.Destructive}
										shortcut={{ modifiers: ["ctrl"], key: "x" }}
										onAction={() => void handleDraftDecision(d, false)}
									/>
									<AdvancedMenu observabilityProps={advancedObsProps} showAppLauncher />
								</ActionPanel>
							}
						/>
					))}
				</List.Section>
			)}

			{docs.length > 0 && (
				<List.Section title="Documents & Notes">
					{docs.slice(0, 5).map((doc) => {
						const shortPath = shortenHome(doc.path);
						return (
							<List.Item
								key={doc.path}
								id={`doc:${doc.path}`}
								title={doc.title}
								subtitle={shortPath}
								icon={{
									source: doc.source_type === "pdf" ? Icon.Book : Icon.Text,
									tintColor: Color.Blue,
								}}
								detail={
									<List.Item.Detail
										markdown={`### ${doc.title}\n\`${shortPath}\`\n\n---\n\n${doc.snippet}`}
									/>
								}
								actions={
									<ActionPanel>
										<Action.Open title="Open File" target={doc.path} />
										<Action
											title="Ask AI About File"
											icon={Icon.Stars}
											shortcut={{ modifiers: ["ctrl"], key: "return" }}
											onAction={() => {
												const q = trimmed || `Summarize ${doc.title}`;
												setDirectQuery("");
												void runTurn(q, "new", {
													useWeb: false,
													localDocs: [doc],
													ollama: unified?.ollama,
												});
											}}
										/>
										<Action.CopyToClipboard title="Copy Path" content={doc.path} />
										<AdvancedMenu
											observabilityProps={{ ...advancedObsProps, docs: [doc] }}
											showAppLauncher
											onAskHandoff={() =>
												void handoffQuery(trimmed || `Analyze ${shortPath}`, {
													docs: [doc],
												})
											}
										/>
									</ActionPanel>
								}
							/>
						);
					})}
				</List.Section>
			)}

			{messages.length > 0 && (
				<List.Section title="Emails & WhatsApp">
					{messages.slice(0, 5).map((msg) => (
						<List.Item
							key={msg.id}
							id={`msg:${msg.id}`}
							title={msg.subject || msg.chat_or_folder}
							subtitle={msg.sender}
							icon={{
								source: msg.connector === "whatsapp" ? Icon.SpeechBubble : Icon.Envelope,
								tintColor: Color.Green,
							}}
							accessories={
								msg.sent_at
									? [{ text: formatRelativeTime(msg.sent_at * 1000) }]
									: []
							}
							detail={
								<List.Item.Detail
									markdown={`### ${msg.subject || msg.chat_or_folder}\n**From:** ${msg.sender}\n\n---\n\n${msg.snippet}`}
								/>
							}
							actions={
								<ActionPanel>
									<Action
										title="Ask AI About Message"
										icon={Icon.Stars}
										onAction={() => {
											const q = trimmed || `Summarize this message from ${msg.sender}`;
											setDirectQuery("");
											void runTurn(q, "new", {
												useWeb: false,
												localMessages: [msg],
												ollama: unified?.ollama,
											});
										}}
									/>
									<Action.CopyToClipboard title="Copy Snippet" content={msg.snippet} />
									<AdvancedMenu
										observabilityProps={{ ...advancedObsProps, messages: [msg] }}
										showAppLauncher
										onAskHandoff={() =>
											void handoffQuery(
												trimmed || `Inspect message "${msg.subject}"`,
												{ messages: [msg] },
											)
										}
									/>
								</ActionPanel>
							}
						/>
					))}
				</List.Section>
			)}

			{filteredHistory.length > 0 && (
				<List.Section title="Recent Chats">
					{filteredHistory.map((item) => (
						<HistoryThreadItem
							key={item.id}
							thread={item}
							onResume={() => openThread(item)}
							onDelete={removeThread}
							onClearAll={clearAllThreads}
							extraActions={
								<AdvancedMenu
									observabilityProps={{ ...advancedObsProps, thread: item }}
									showAppLauncher
								/>
							}
						/>
					))}
				</List.Section>
			)}
		</List>
	);
}
