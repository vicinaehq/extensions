import {
	Action,
	ActionPanel,
	Color,
	Icon,
	type LaunchProps,
	List,
	Toast,
	showToast,
	useNavigation,
} from "@vicinae/api";
import { homedir } from "node:os";
import { useCallback, useEffect, useRef, useState } from "react";
import {
	MessageThreadView,
	formatRelativeTime,
	getMessageAccessories,
	getMessageIcon,
	isMessageArchived,
} from "./components";
import {
	type DocumentHit,
	type MessageHit,
	searchPersonalDocuments,
	searchPersonalMessages,
	subscribeDaemonUpdates,
	triggerEmailSync,
	triggerReindex,
} from "./daemon";
import { AdvancedMenu, handoffQuery } from "./observability";

const SCOPE_FILTERS = [
	{ id: "all", title: "All Sources (Files + Email + WhatsApp)" },
	{ id: "whatsapp", title: "WhatsApp — All Chats" },
	{ id: "whatsapp_active", title: "WhatsApp — Active Only" },
	{ id: "whatsapp_archived", title: "WhatsApp — Archived Only" },
	{ id: "email", title: "Email — All Folders" },
	{ id: "email_archived", title: "Email — Archived Only" },
	{ id: "desktop", title: "Desktop Only (~/Desktop)" },
	{ id: "documents", title: "Documents Only (~/Documents)" },
	{ id: "markdown", title: "Markdown Notes Only" },
	{ id: "pdf", title: "PDF Documents Only" },
];

function shortenHome(fullPath: string): string {
	const home = homedir();
	return fullPath.startsWith(home) ? `~${fullPath.slice(home.length)}` : fullPath;
}

function sourceIcon(sourceType: string): Icon {
	switch (sourceType) {
		case "pdf":
			return Icon.Book;
		case "markdown":
			return Icon.Text;
		case "code":
			return Icon.Code;
		default:
			return Icon.BlankDocument;
	}
}

function formatSentTime(epochSec: number): string {
	if (!epochSec) return "";
	return new Date(epochSec * 1000).toLocaleDateString();
}

function buildDocDetailMarkdown(hit: DocumentHit): string {
	const displayPath = shortenHome(hit.path);
	return [
		`**${hit.title}**  \n\`${displayPath}\``,
		"---",
		hit.snippet || "_No preview snippet available._",
	].join("\n\n");
}

function buildMsgDetailMarkdown(msg: MessageHit): string {
	const archived = isMessageArchived(msg);
	const sourceLabel = msg.connector === "whatsapp" ? "WhatsApp" : "Email";
	const badge =
		msg.connector === "whatsapp"
			? archived
				? "`Archived`"
				: "`Active`"
			: archived
				? "`Archived`"
				: `\`${msg.chat_or_folder || "Inbox"}\``;
	const groupBadge =
		msg.connector === "whatsapp" && msg.thread_id.endsWith("@g.us") ? " · `Group`" : "";
	const heading = msg.subject || msg.chat_or_folder || "(Message)";
	const parts = [
		`**${heading}**`,
		`${sourceLabel} · ${badge}${groupBadge} · *${formatRelativeTime(msg.sent_at * 1000)} (${formatSentTime(msg.sent_at)})*`,
		`From: **${msg.sender}** · Chat/Folder: \`${msg.chat_or_folder}\``,
	];
	if (msg.attachments.length > 0) {
		parts.push(`Attachments: ${msg.attachments.join(", ")}`);
	}
	parts.push("---", msg.snippet || "_Empty body._");
	return parts.join("\n\n");
}

export default function SearchPersonalContextCommand(
	props: Partial<LaunchProps> & {
		initialScope?: string;
		onAskAboutMessage?: (msg: MessageHit, prompt: string) => void;
	},
) {
	const { pop } = useNavigation();
	const [query, setQuery] = useState(props.fallbackText?.trim() ?? "");
	const [scope, setScope] = useState(props.initialScope ?? "all");
	const [docHits, setDocHits] = useState<DocumentHit[]>([]);
	const [msgHits, setMsgHits] = useState<MessageHit[]>([]);
	const [loading, setLoading] = useState(true);
	const [errorMsg, setErrorMsg] = useState<string | null>(null);

	const runSearch = useCallback(async (q: string, activeScope: string) => {
		setLoading(true);
		setErrorMsg(null);
		try {
			const isWaScope = activeScope.startsWith("whatsapp");
			const isEmailScope = activeScope.startsWith("email");
			const wantDocs = !isWaScope && !isEmailScope;
			const wantMsgs = activeScope === "all" || isWaScope || isEmailScope;
			const msgConnector = isWaScope ? "whatsapp" : isEmailScope ? "email" : undefined;

			const pathPrefix =
				activeScope === "desktop"
					? "~/Desktop"
					: activeScope === "documents"
						? "~/Documents"
						: undefined;
			const fileTypes =
				activeScope === "markdown"
					? ["markdown"]
					: activeScope === "pdf"
						? ["pdf"]
						: undefined;

			const archivedFilter =
				activeScope === "whatsapp_archived" || activeScope === "email_archived"
					? true
					: activeScope === "whatsapp_active"
						? false
						: undefined;
			const msgLimit = archivedFilter !== undefined ? 50 : isWaScope || isEmailScope ? 40 : 15;

			const [docsRes, msgsRes] = await Promise.all([
				wantDocs
					? searchPersonalDocuments(q, { pathPrefix, fileTypes, limit: 20 })
					: Promise.resolve([]),
				wantMsgs
					? searchPersonalMessages(q, {
							connector: msgConnector,
							archived: archivedFilter,
							limit: msgLimit,
						})
					: Promise.resolve([]),
			]);
			const filteredMsgs = msgsRes.filter((m) => {
				if (archivedFilter === true) {
					return isMessageArchived(m);
				}
				if (archivedFilter === false) {
					return !isMessageArchived(m);
				}
				return true;
			});
			setDocHits(docsRes);
			setMsgHits(filteredMsgs);
		} catch (err) {
			setErrorMsg(err instanceof Error ? err.message : String(err));
			setDocHits([]);
			setMsgHits([]);
		} finally {
			setLoading(false);
		}
	}, []);

	const latestSearchRef = useRef({ query, scope });
	latestSearchRef.current = { query, scope };

	useEffect(() => {
		const timer = setTimeout(() => {
			void runSearch(query, scope);
		}, 80);
		return () => clearTimeout(timer);
	}, [query, scope, runSearch]);

	useEffect(() => {
		return subscribeDaemonUpdates(() => {
			const { query: q, scope: s } = latestSearchRef.current;
			void runSearch(q, s);
		});
	}, [runSearch]);

	const handleReindex = async () => {
		const toast = await showToast({
			style: Toast.Style.Animated,
			title: "Reindexing local files...",
		});
		try {
			const msg = await triggerReindex();
			toast.style = Toast.Style.Success;
			toast.title = "Index Updated";
			toast.message = msg;
			void runSearch(query, scope);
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
			toast.title = "Email Synced";
			toast.message = msg;
			void runSearch(query, scope);
		} catch (err) {
			toast.style = Toast.Style.Failure;
			toast.title = "Email Sync Failed";
			toast.message = err instanceof Error ? err.message : String(err);
		}
	};

	const hasAny = docHits.length > 0 || msgHits.length > 0;
	const obsProps = {
		title: "Observability · Personal Context",
		docs: docHits,
		messages: msgHits,
		onRefreshParent: () => void runSearch(query, scope),
	};

	return (
		<List
			filtering={false}
			isShowingDetail={hasAny}
			isLoading={loading}
			searchText={query}
			onSearchTextChange={setQuery}
			searchBarPlaceholder={
				scope === "whatsapp"
					? "Search WhatsApp messages, contacts & groups..."
					: scope === "email"
						? "Search synced emails & archive..."
						: "Search files, PDFs, notes, emails & WhatsApp..."
			}
			searchBarAccessory={
				<List.Dropdown tooltip="Filter source" value={scope} onChange={setScope}>
					{SCOPE_FILTERS.map((f) => (
						<List.Dropdown.Item key={f.id} title={f.title} value={f.id} />
					))}
				</List.Dropdown>
			}
		>
			{docHits.length > 0 && (
				<List.Section title="Documents & Notes">
					{docHits.map((hit) => {
						const shortPath = shortenHome(hit.path);
						return (
							<List.Item
								key={hit.path}
								id={`doc:${hit.path}`}
								title={hit.title}
								icon={{
									source: sourceIcon(hit.source_type),
									tintColor: Color.Blue,
								}}
								detail={<List.Item.Detail markdown={buildDocDetailMarkdown(hit)} />}
								actions={
									<ActionPanel>
										<Action.Open title="Open File" target={hit.path} />
										<Action.CopyToClipboard title="Copy Path" content={hit.path} />
										<Action.CopyToClipboard title="Copy Snippet" content={hit.snippet} />
										<AdvancedMenu
											observabilityProps={{ ...obsProps, docs: [hit] }}
											onReindex={() => void handleReindex()}
											onSyncEmail={() => void handleSyncEmail()}
											onAskHandoff={() =>
												void handoffQuery(query.trim() || `Analyze ${shortPath}`, {
													docs: [hit],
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

			{msgHits.length > 0 && (
				<List.Section title="Email & WhatsApp">
					{msgHits.map((msg) => {
						const singleLinePreview = msg.snippet.replace(/\s+/g, " ").trim().slice(0, 72);
						return (
							<List.Item
								key={msg.id}
								id={`msg:${msg.id}`}
								title={msg.subject || msg.chat_or_folder || "(Message)"}
								subtitle={
									msg.connector === "whatsapp"
										? `${msg.sender}${singleLinePreview ? ` · ${singleLinePreview}` : ""}`
										: msg.sender
								}
								accessories={getMessageAccessories(msg, true)}
								icon={getMessageIcon(msg)}
								detail={<List.Item.Detail markdown={buildMsgDetailMarkdown(msg)} />}
								actions={
									<ActionPanel>
										<Action.Push
											title="Open Chat Thread"
											icon={msg.connector === "whatsapp" ? Icon.SpeechBubble : Icon.Envelope}
											target={
												<MessageThreadView
													message={msg}
													onAskAboutMessage={
														props.onAskAboutMessage
															? (targetMsg, prompt) => {
																	pop();
																	props.onAskAboutMessage?.(targetMsg, prompt);
																}
															: undefined
													}
												/>
											}
										/>
										{props.onAskAboutMessage && (
											<Action
												title="Ask AI About Message"
												icon={Icon.Stars}
												shortcut={{ modifiers: ["ctrl"], key: "return" }}
												onAction={() => {
													const q =
														query.trim() ||
														`Summarize this ${msg.connector === "whatsapp" ? "WhatsApp chat" : "email"} from ${msg.sender}`;
													pop();
													props.onAskAboutMessage?.(msg, q);
												}}
											/>
										)}
										<Action.CopyToClipboard title="Copy Snippet" content={msg.snippet} />
										<AdvancedMenu
											observabilityProps={{ ...obsProps, messages: [msg] }}
											onReindex={() => void handleReindex()}
											onSyncEmail={() => void handleSyncEmail()}
											onAskHandoff={() =>
												void handoffQuery(
													query.trim() ||
														`Inspect thread ${msg.thread_id} ("${msg.subject || msg.chat_or_folder}")`,
													{ messages: [msg] },
												)
											}
											extraItems={
												<Action.CopyToClipboard
													title="Copy Thread ID"
													content={msg.thread_id}
												/>
											}
										/>
									</ActionPanel>
								}
							/>
						);
					})}
				</List.Section>
			)}

			{!loading && !hasAny && (
				<List.EmptyView
					title={errorMsg ? "Index Unavailable" : "No Matching Context"}
					description={
						errorMsg ??
						"Try different keywords, or open Actions → Advanced to reindex or inspect status."
					}
					icon={Icon.MagnifyingGlass}
					actions={
						<ActionPanel>
							<Action
								title="Reindex Local Files"
								icon={Icon.ArrowClockwise}
								onAction={() => void handleReindex()}
							/>
							<Action
								title="Sync Email Now"
								icon={Icon.Envelope}
								shortcut={{ modifiers: ["ctrl"], key: "e" }}
								onAction={() => void handleSyncEmail()}
							/>
							<AdvancedMenu
								observabilityProps={obsProps}
								onAskHandoff={
									query.trim() ? () => void handoffQuery(query.trim()) : undefined
								}
							/>
						</ActionPanel>
					}
				/>
			)}
		</List>
	);
}
