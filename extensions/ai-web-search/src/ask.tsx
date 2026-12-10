import { Action, ActionPanel, Color, Icon, type LaunchProps, List, Toast, showToast } from "@vicinae/api";
import { homedir } from "node:os";
import { useEffect, useRef, useState } from "react";
import { warmOllamaModel } from "./api";
import {
	ChatHistoryView,
	ConversationDetailView,
	EditDraftForm,
	HistoryThreadItem,
	MessageThreadView,
	getMessageAccessories,
	getMessageIcon,
} from "./components";
import {
	type DraftRecord,
	type UnifiedQueryResponse,
	resolveDraft,
	unifiedQuery,
} from "./daemon";
import ReviewDraftsCommand from "./drafts";
import { AdvancedMenu, handoffQuery } from "./observability";
import SearchPersonalContextCommand from "./personal";
import AskScreenCommand from "./screen";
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
	const isSearchingLocal = trimmed.length >= 2;
	const needle = trimmed.toLowerCase();

	const docs = isSearchingLocal ? unified?.docs ?? [] : [];
	const messages = isSearchingLocal ? unified?.messages ?? [] : [];
	const artifacts = isSearchingLocal ? unified?.artifacts ?? [] : [];
	const drafts = unified?.drafts ?? [];

	const filteredDrafts = needle
		? drafts.filter(
				(d) =>
					d.subject.toLowerCase().includes(needle) ||
					d.body.toLowerCase().includes(needle) ||
					d.to.some((addr) => addr.toLowerCase().includes(needle)),
			)
		: [];

	const seenThreadIds = new Set<string>();
	const matchingThreads = [];
	for (const art of artifacts) {
		if (art.kind === "chat" && art.id.startsWith("chat:")) {
			const tid = art.id.slice("chat:".length);
			const matched = history.find((h) => h.id === tid);
			if (matched && !seenThreadIds.has(tid)) {
				seenThreadIds.add(tid);
				matchingThreads.push(matched);
			}
		}
	}
	if (needle) {
		for (const item of history) {
			if (seenThreadIds.has(item.id)) continue;
			const matchesText =
				item.title.toLowerCase().includes(needle) ||
				item.turns.some(
					(t) =>
						t.query.toLowerCase().includes(needle) ||
						t.answer.toLowerCase().includes(needle),
				);
			if (matchesText) {
				seenThreadIds.add(item.id);
				matchingThreads.push(item);
			}
		}
	}

	const idleRecentHistory = !trimmed ? history.slice(0, 3) : [];
	const visibleHistory = isSearchingLocal ? matchingThreads.slice(0, 5) : idleRecentHistory;
	const hasSearchMatches =
		filteredDrafts.length > 0 ||
		docs.length > 0 ||
		messages.length > 0 ||
		visibleHistory.length > 0;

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

	const submitUnified = (useWeb?: boolean) => {
		if (!trimmed) return;
		setDirectQuery("");
		void runTurn(trimmed, "new", {
			useWeb,
			localDocs: docs.length > 0 ? docs : undefined,
			localMessages: messages.length > 0 ? messages : undefined,
			ollama: unified?.ollama,
		});
	};

	const advancedObsProps = {
		unified,
		docs: unified?.docs ?? [],
		messages: unified?.messages ?? [],
		pendingDrafts: drafts,
		onRefreshParent: () => {
			void unifiedQuery(trimmed, 6).then((r) => {
				if (r) setUnified(r);
			});
		},
	};

	const askActions = (
		<ActionPanel>
			<Action
				title="Ask AI"
				icon={Icon.ArrowRight}
				onAction={() => submitUnified(undefined)}
			/>
			<Action
				title="Ask AI + Web Search"
				icon={Icon.Globe01}
				shortcut={{ modifiers: ["ctrl"], key: "return" }}
				onAction={() => submitUnified(true)}
			/>
			<Action
				title="Ask Local Context Only"
				icon={Icon.Lock}
				shortcut={{ modifiers: ["ctrl", "shift"], key: "return" }}
				onAction={() => submitUnified(false)}
			/>
			<Action.OpenInBrowser
				title="Open in Google"
				url={`https://www.google.com/search?q=${encodeURIComponent(trimmed)}`}
			/>
			<AdvancedMenu
				observabilityProps={advancedObsProps}
				showAppLauncher
				onAskHandoff={() =>
					void handoffQuery(trimmed, {
						docs,
						messages,
					})
				}
			/>
		</ActionPanel>
	);

	const askAiRow = trimmed ? (
		<List.Item
			id="submit-initial"
			title="Ask AI"
			subtitle="Answer or process command using AI"
			icon={{ source: Icon.Stars, tintColor: Color.Purple }}
			actions={askActions}
		/>
	) : null;

	return (
		<List
			filtering={false}
			isShowingDetail={false}
			navigationTitle="omafind"
			searchText={directQuery}
			onSearchTextChange={setDirectQuery}
			searchBarPlaceholder="Search local context or type a command & press Enter..."
			actions={trimmed ? askActions : undefined}
		>

			{!trimmed && (
				<List.Section title="Menu">
					<List.Item
						id="nav-drafts"
						title="Email Drafts"
						icon={Icon.Envelope}
						accessories={
							drafts.length > 0
								? [{ tag: { value: `${drafts.length} pending`, color: Color.Orange } }]
								: []
						}
						actions={
							<ActionPanel>
								<Action.Push
									title="Open Email Drafts"
									icon={Icon.Envelope}
									target={<ReviewDraftsCommand />}
								/>
								<AdvancedMenu observabilityProps={advancedObsProps} showAppLauncher />
							</ActionPanel>
						}
					/>
					<List.Item
						id="nav-screen"
						title="Ask Screen"
						icon={Icon.Desktop}
						actions={
							<ActionPanel>
								<Action.Push
									title="Ask Screen"
									icon={Icon.Desktop}
									target={<AskScreenCommand />}
								/>
								<AdvancedMenu observabilityProps={advancedObsProps} showAppLauncher />
							</ActionPanel>
						}
					/>
					<List.Item
						id="nav-personal"
						title="Personal Context"
						icon={Icon.MagnifyingGlass}
						actions={
							<ActionPanel>
								<Action.Push
									title="Search Personal Context"
									icon={Icon.MagnifyingGlass}
									target={
										<SearchPersonalContextCommand
											onAskAboutMessage={(msg, q) =>
												void runTurn(q, "new", {
													useWeb: false,
													localMessages: [msg],
													ollama: unified?.ollama,
												})
											}
										/>
									}
								/>
								<AdvancedMenu observabilityProps={advancedObsProps} showAppLauncher />
							</ActionPanel>
						}
					/>
					<List.Item
						id="nav-whatsapp"
						title="WhatsApp Chats"
						icon={{ source: Icon.SpeechBubble, tintColor: Color.Green }}
						actions={
							<ActionPanel>
								<Action.Push
									title="Browse WhatsApp Chats"
									icon={Icon.SpeechBubble}
									target={
										<SearchPersonalContextCommand
											initialScope="whatsapp"
											onAskAboutMessage={(msg, q) =>
												void runTurn(q, "new", {
													useWeb: false,
													localMessages: [msg],
													ollama: unified?.ollama,
												})
											}
										/>
									}
								/>
								<AdvancedMenu observabilityProps={advancedObsProps} showAppLauncher />
							</ActionPanel>
						}
					/>
					<List.Item
						id="nav-emails"
						title="Emails & Archive"
						icon={{ source: Icon.Envelope, tintColor: Color.Blue }}
						actions={
							<ActionPanel>
								<Action.Push
									title="Browse Emails & Archive"
									icon={Icon.Envelope}
									target={
										<SearchPersonalContextCommand
											initialScope="email"
											onAskAboutMessage={(msg, q) =>
												void runTurn(q, "new", {
													useWeb: false,
													localMessages: [msg],
													ollama: unified?.ollama,
												})
											}
										/>
									}
								/>
								<AdvancedMenu observabilityProps={advancedObsProps} showAppLauncher />
							</ActionPanel>
						}
					/>
					<List.Item
						id="nav-history"
						title="Chat History"
						icon={Icon.Clock}
						accessories={history.length > 0 ? [{ text: String(history.length) }] : []}
						actions={
							<ActionPanel>
								<Action.Push
									title="Open Chat History"
									icon={Icon.Clock}
									target={
										<ChatHistoryView
											history={history}
											onSelect={openThread}
											onDelete={removeThread}
											onClearAll={clearAllThreads}
										/>
									}
								/>
								<AdvancedMenu observabilityProps={advancedObsProps} showAppLauncher />
							</ActionPanel>
						}
					/>
				</List.Section>
			)}

			{filteredDrafts.length > 0 && (
				<List.Section title="Matching Drafts">
					{filteredDrafts.map((d) => (
						<List.Item
							key={d.draft_id}
							id={`draft:${d.draft_id}`}
							title={d.subject || "(No Subject)"}
							subtitle={`To: ${d.to.join(", ")}`}
							icon={{ source: Icon.Envelope, tintColor: Color.Orange }}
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
										title="Ask AI"
										icon={Icon.Stars}
										shortcut={{ modifiers: ["ctrl"], key: "return" }}
										onAction={() => submitUnified(undefined)}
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

			{isSearchingLocal && (docs.length > 0 || messages.length > 0) && (
				<List.Section title="Matching Personal Context">
					{docs.slice(0, 4).map((doc) => {
						const shortPath = shortenHome(doc.path);
						return (
							<List.Item
								key={doc.path}
								id={`doc:${doc.path}`}
								title={doc.title}
								subtitle={shortPath}
								icon={{
									source: doc.source_type === "pdf" ? Icon.Book : Icon.BlankDocument,
									tintColor: Color.Blue,
								}}
								actions={
									<ActionPanel>
										<Action.Open title="Open File" target={doc.path} />
										<Action
											title="Ask AI"
											icon={Icon.Stars}
											shortcut={{ modifiers: ["ctrl"], key: "return" }}
											onAction={() => submitUnified(undefined)}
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
					{messages.slice(0, 4).map((msg) => {
						const preview = msg.snippet.replace(/\s+/g, " ").trim().slice(0, 64);
						return (
							<List.Item
								key={msg.id}
								id={`msg:${msg.id}`}
								title={msg.subject || msg.chat_or_folder}
								subtitle={`${msg.sender}${preview ? ` · ${preview}` : ""}`}
								icon={getMessageIcon(msg)}
								accessories={getMessageAccessories(msg)}
								actions={
									<ActionPanel>
										<Action.Push
											title="Open Chat Thread"
											icon={msg.connector === "whatsapp" ? Icon.SpeechBubble : Icon.Envelope}
											target={
												<MessageThreadView
													message={msg}
													onAskAboutMessage={(targetMsg, q) => {
														setDirectQuery("");
														void runTurn(q, "new", {
															useWeb: false,
															localMessages: [targetMsg],
															ollama: unified?.ollama,
														});
													}}
												/>
											}
										/>
										<Action
											title="Ask AI About Message"
											icon={Icon.Stars}
											shortcut={{ modifiers: ["ctrl", "shift"], key: "a" }}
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
										<Action
											title="Ask AI"
											icon={Icon.ArrowRight}
											shortcut={{ modifiers: ["ctrl"], key: "return" }}
											onAction={() => submitUnified(undefined)}
										/>
										<Action.CopyToClipboard title="Copy Snippet" content={msg.snippet} />
										<AdvancedMenu
											observabilityProps={{ ...advancedObsProps, messages: [msg] }}
											showAppLauncher
											onAskHandoff={() =>
												void handoffQuery(
													trimmed || `Inspect message "${msg.subject || msg.chat_or_folder}"`,
													{ messages: [msg] },
												)
											}
										/>
									</ActionPanel>
								}
							/>
						);
					})}
				</List.Section>
			)}

			{visibleHistory.length > 0 && (
				<List.Section title={isSearchingLocal ? "Matching Past Chats & Artifacts" : "Recent"}>
					{visibleHistory.map((item) => (
						<HistoryThreadItem
							key={item.id}
							thread={item}
							showDetail={false}
							onResume={() => openThread(item)}
							onDelete={removeThread}
							onClearAll={clearAllThreads}
							extraActions={
								<>
									{trimmed ? (
										<Action
											title="Ask AI"
											icon={Icon.Stars}
											shortcut={{ modifiers: ["ctrl"], key: "return" }}
											onAction={() => submitUnified(undefined)}
										/>
									) : null}
									<AdvancedMenu
										observabilityProps={{ ...advancedObsProps, thread: item }}
										showAppLauncher
									/>
								</>
							}
						/>
					))}
				</List.Section>
			)}

			{trimmed && hasSearchMatches && (
				<List.Section title="AI">{askAiRow}</List.Section>
			)}

			{trimmed && !hasSearchMatches && (
				<List.EmptyView
					title="Press Enter to ask AI"
					description="No matching local context found"
					icon={{ source: Icon.Stars, tintColor: Color.Purple }}
					actions={askActions}
				/>
			)}
		</List>
	);
}
