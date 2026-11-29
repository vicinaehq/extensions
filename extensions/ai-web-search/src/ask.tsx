import { Action, ActionPanel, Color, Icon, type LaunchProps, List, Toast, showToast } from "@vicinae/api";
import { useEffect, useRef, useState } from "react";
import { prefersLocalOnly, warmOllamaModel } from "./api";
import {
	ChatHistoryView,
	ConversationDetailView,
	EditDraftForm,
	HistoryThreadItem,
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
		: history.slice(0, 3);

	const docs = unified?.docs ?? [];
	const messages = unified?.messages ?? [];
	const drafts = unified?.drafts ?? [];
	const filteredDrafts = needle
		? drafts.filter(
				(d) =>
					d.subject.toLowerCase().includes(needle) ||
					d.to.some((addr) => addr.toLowerCase().includes(needle)),
			)
		: [];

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
			isShowingDetail={false}
			navigationTitle="omafind"
			searchText={directQuery}
			onSearchTextChange={setDirectQuery}
			searchBarPlaceholder="Ask AI or navigate..."
		>
			<List.Item
				id="submit-initial"
				title="Ask AI"
				subtitle={trimmed ? "Press Enter to answer" : undefined}
				icon={{ source: Icon.Stars, tintColor: Color.Purple }}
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
									target={<SearchPersonalContextCommand />}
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

			{filteredHistory.length > 0 && (
				<List.Section title="Recent">
					{filteredHistory.map((item) => (
						<HistoryThreadItem
							key={item.id}
							thread={item}
							showDetail={false}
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
