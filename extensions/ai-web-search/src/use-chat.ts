import {
	Alert,
	Toast,
	confirmAlert,
	getPreferenceValues,
	showToast,
} from "@vicinae/api";
import { useCallback, useEffect, useRef, useState } from "react";
import {
	buildSynthesisPrompt,
	buildTavilyQuery,
	buildUserContextPrompt,
	extractInlineDraftSuggestion,
	highestSensitivity,
	prefersLocalOnly,
	searchTavily,
	streamOllamaSynthesis,
	streamSynthesis,
	tryZeroLlmLookupAnswer,
} from "./api";
import {
	type OllamaHealth,
	createInlineDraft,
	deidentifyForWeb,
	getDaemonStatus,
	unifiedQuery,
	updateDraft,
} from "./daemon";
import {
	clearChatThreads,
	deleteChatThread,
	loadChatThreads,
	upsertChatThread,
} from "./storage";
import type {
	ChatThread,
	ConversationTurn,
	DocumentHitRef,
	DraftRecordRef,
	MessageHitRef,
	Preferences,
	RouteMode,
	ScreenContext,
	TavilyImage,
	TavilyResult,
	TurnObservabilityTrace,
	TurnRunMode,
} from "./types";

function makeId(prefix: string): string {
	return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

export function createTurn(
	query: string,
	screenContext?: ScreenContext,
	localDocs?: DocumentHitRef[],
	localMessages?: MessageHitRef[],
): ConversationTurn {
	return {
		id: makeId("turn"),
		query,
		answer: "",
		results: [],
		images: [],
		screenContext,
		localDocs,
		localMessages,
		phase: screenContext ? "synthesizing" : "searching",
		errorMsg: null,
		createdAt: Date.now(),
	};
}

export function createThread(
	query: string,
	kind: "web" | "screen" | "personal" = "web",
	screenContext?: ScreenContext,
	localDocs?: DocumentHitRef[],
	localMessages?: MessageHitRef[],
): ChatThread {
	const now = Date.now();
	return {
		id: makeId("chat"),
		title: query,
		kind,
		createdAt: now,
		updatedAt: now,
		turns: [createTurn(query, screenContext, localDocs, localMessages)],
	};
}

export function useChatController(options: {
	initialQuery?: string;
	initialThread?: ChatThread | null;
}) {
	const initialQuery = options.initialQuery?.trim() ?? "";

	const [thread, setThread] = useState<ChatThread | null>(() => {
		if (options.initialThread) return options.initialThread;
		return initialQuery ? createThread(initialQuery) : null;
	});
	const [history, setHistory] = useState<ChatThread[]>(() => loadChatThreads());

	const threadRef = useRef<ChatThread | null>(thread);
	threadRef.current = thread;

	const abortRef = useRef<AbortController | null>(null);
	const mountedRef = useRef(true);
	const didAutoLaunchRef = useRef(false);

	const commitThread = useCallback(
		(nextThread: ChatThread | null, persist = false) => {
			threadRef.current = nextThread;
			if (mountedRef.current) {
				setThread(nextThread);
			}
			if (persist && nextThread) {
				const updated = upsertChatThread(nextThread);
				if (mountedRef.current) {
					setHistory(updated);
				}
			}
		},
		[],
	);

	const updateTurnById = useCallback(
		(
			turnId: string,
			updater: (prev: ConversationTurn) => ConversationTurn,
			persist = false,
		) => {
			const current = threadRef.current;
			if (!current) return;
			const nextThread: ChatThread = {
				...current,
				updatedAt: Date.now(),
				turns: current.turns.map((t) => (t.id === turnId ? updater(t) : t)),
			};
			commitThread(nextThread, persist);
		},
		[commitThread],
	);

	const runTurn = useCallback(
		async (
			rawQuery: string,
			mode: TurnRunMode,
			turnOptions?: {
				screenContext?: ScreenContext;
				useWeb?: boolean;
				localDocs?: DocumentHitRef[];
				localMessages?: MessageHitRef[];
				ollama?: OllamaHealth;
				forceCloudConsent?: boolean;
			},
		) => {
			const query = rawQuery.trim();
			if (!query) return;

			abortRef.current?.abort();
			const controller = new AbortController();
			abortRef.current = controller;

			const current = threadRef.current;
			const prevLatest = current?.turns[0];
			const screenContext =
				turnOptions?.screenContext ??
				(mode === "regenerate" ? prevLatest?.screenContext : undefined);
			let localDocs =
				turnOptions?.localDocs ??
				(mode === "regenerate" || mode === "followup" ? prevLatest?.localDocs : undefined);
			let localMessages =
				turnOptions?.localMessages ??
				(mode === "regenerate" || mode === "followup" ? prevLatest?.localMessages : undefined);

			const useWeb =
				turnOptions?.useWeb ?? (screenContext === undefined && !prefersLocalOnly(query));
			let activeThread: ChatThread;
			let priorChronological: ConversationTurn[] = [];
			let turnId: string;

			if (mode === "initial" && current && current.turns.length > 0) {
				activeThread = current;
				turnId = current.turns[0].id;
			} else if (mode === "regenerate" && current && current.turns.length > 0) {
				turnId = current.turns[0].id;
				priorChronological = current.turns.slice(1).reverse();
				const regenerated = {
					...createTurn(query, screenContext, localDocs, localMessages),
					id: turnId,
				};
				regenerated.phase = useWeb ? "searching" : "synthesizing";
				activeThread = {
					...current,
					updatedAt: Date.now(),
					turns: [regenerated, ...current.turns.slice(1)],
				};
			} else if (mode === "followup" && current) {
				priorChronological = [...current.turns].reverse();
				const nextTurn = createTurn(query, screenContext, localDocs, localMessages);
				nextTurn.phase = useWeb ? "searching" : "synthesizing";
				turnId = nextTurn.id;
				activeThread = {
					...current,
					updatedAt: Date.now(),
					turns: [nextTurn, ...current.turns],
				};
			} else {
				const kind = screenContext
					? "screen"
					: (localDocs?.length || localMessages?.length)
						? "personal"
						: "web";
				activeThread = createThread(query, kind, screenContext, localDocs, localMessages);
				activeThread.turns[0].phase = useWeb ? "searching" : "synthesizing";
				turnId = activeThread.turns[0].id;
			}

			commitThread(activeThread, true);
			const prefs = getPreferenceValues<Preferences>();

			try {
				const turnT0 = performance.now();
				let retrievalMs: number | undefined;
				let webSearchMs: number | undefined;
				let deidentifiedQuery: string | undefined;
				let ollamaHealth = turnOptions?.ollama;
				if (!screenContext && !localDocs && !localMessages && mode !== "followup") {
					const uqT0 = performance.now();
					const unified = await unifiedQuery(query, 6);
					retrievalMs = Math.round(performance.now() - uqT0);
					if (controller.signal.aborted || !mountedRef.current) return;
					if (unified) {
						if (unified.docs.length > 0) localDocs = unified.docs;
						if (unified.messages.length > 0) localMessages = unified.messages;
						ollamaHealth = ollamaHealth ?? unified.ollama;
						if (localDocs?.length || localMessages?.length) {
							updateTurnById(
								turnId,
								(t) => ({
									...t,
									localDocs,
									localMessages,
								}),
								false,
							);
						}
					}
				}

				const sensitivity = highestSensitivity(localDocs ?? [], localMessages ?? []);
				const hasPrivateData = sensitivity === "private_local";

				if (hasPrivateData && !ollamaHealth) {
					ollamaHealth = (await getDaemonStatus())?.ollama;
				}

				// Fail closed cleanly if private_local context is active while Ollama is offline
				if (
					hasPrivateData &&
					!turnOptions?.forceCloudConsent &&
					(!ollamaHealth?.reachable || !ollamaHealth?.has_chat_model)
				) {
					updateTurnById(
						turnId,
						(t) => ({
							...t,
							routeMode: "local",
							phase: "error",
							needsOllamaFallback: true,
							statusNote: ollamaHealth?.reachable
								? `Pull local model first: ollama pull ${ollamaHealth.chat_model}`
								: "Local Ollama is not running — private context stayed offline",
							errorMsg: null,
						}),
						true,
					);
					return;
				}

				const routeMode: RouteMode =
					hasPrivateData && !turnOptions?.forceCloudConsent
						? useWeb
							? "hybrid"
							: "local"
						: "cloud";

				updateTurnById(turnId, (t) => ({
					...t,
					routeMode,
					needsOllamaFallback: false,
					statusNote:
						routeMode === "hybrid"
							? "Hybrid Split-Synthesis (Local De-identify + Anon Web)"
							: routeMode === "local"
								? `Private · Local Ollama (${ollamaHealth?.chat_model ?? "local"})`
								: "Cloud AI",
				}));

				let results: TavilyResult[] = [];
				let images: TavilyImage[] = [];

				if (useWeb) {
					const webT0 = performance.now();
					let tavilyQuery = buildTavilyQuery(query, priorChronological);
					if (routeMode === "hybrid") {
						const snippets = [
							...(localDocs ?? []).slice(0, 3).map((d) => `${d.title}: ${d.snippet}`),
							...(localMessages ?? []).slice(0, 3).map((m) => `${m.subject}: ${m.snippet}`),
						];
						const cleanPublic = await deidentifyForWeb(query, snippets);
						if (cleanPublic) {
							tavilyQuery = cleanPublic;
							deidentifiedQuery = cleanPublic;
						}
					}

					const fetched = await searchTavily(
						tavilyQuery,
						prefs,
						controller.signal,
					);
					webSearchMs = Math.round(performance.now() - webT0);
					if (controller.signal.aborted || !mountedRef.current) return;
					results = fetched.results;
					images = fetched.images;

					updateTurnById(turnId, (t) => ({
						...t,
						results,
						images,
						phase: "synthesizing",
					}));
				}

				if (!useWeb && !screenContext && mode !== "regenerate" && mode !== "followup") {
					const instantLookup = tryZeroLlmLookupAnswer(
						query,
						localDocs ?? [],
						localMessages ?? [],
					);
					if (instantLookup) {
						const totalMs = Math.round(performance.now() - turnT0);
						const trace: TurnObservabilityTrace = {
							provider: "zero-llm",
							model: "none (0ms lookup)",
							routeMode: hasPrivateData ? "local" : routeMode,
							maxSensitivity: sensitivity,
							usedWeb: false,
							retrievalMs,
							synthesisMs: 0,
							totalMs,
							docHits: localDocs?.length ?? 0,
							msgHits: localMessages?.length ?? 0,
							webHits: 0,
						};
						updateTurnById(
							turnId,
							(t) => ({
								...t,
								routeMode: hasPrivateData ? "local" : routeMode,
								statusNote: "Instant Local Recall · 0ms LLM (Ctrl+R for Ollama)",
								answer: instantLookup,
								trace,
								phase: "done",
							}),
							true,
						);
						return;
					}
				}

				const isOllamaRoute =
					(routeMode === "local" || routeMode === "hybrid") && Boolean(ollamaHealth);
				const provider: TurnObservabilityTrace["provider"] =
					isOllamaRoute && ollamaHealth
						? "ollama"
						: prefs.groqApiKey?.trim()
							? "groq"
							: "vicinae-ai";
				const model =
					isOllamaRoute && ollamaHealth
						? ollamaHealth.chat_model
						: prefs.groqApiKey?.trim()
							? prefs.groqModel?.trim() || "llama-3.3-70b-versatile"
							: "Vicinae AI";

				let fullRawAnswer = "";
				const synthT0 = performance.now();
				let ttftMs: number | undefined;
				const handleDelta = (batch: string) => {
					if (ttftMs === undefined && batch.length > 0) {
						ttftMs = Math.round(performance.now() - synthT0);
					}
					fullRawAnswer += batch;
					if (!controller.signal.aborted && mountedRef.current) {
						updateTurnById(turnId, (t) => ({
							...t,
							answer: t.answer + batch,
						}));
					}
				};

				if (isOllamaRoute && ollamaHealth) {
					const userPrompt = buildUserContextPrompt(
						query,
						priorChronological,
						results,
						screenContext,
						localDocs,
						localMessages,
						true,
					);
					await streamOllamaSynthesis(
						userPrompt,
						ollamaHealth.url,
						ollamaHealth.chat_model,
						handleDelta,
						controller.signal,
					);
				} else {
					const prompt = buildSynthesisPrompt(
						query,
						priorChronological,
						results,
						screenContext,
						localDocs,
						localMessages,
						false,
					);
					await streamSynthesis(prompt, prefs, handleDelta, controller.signal);
				}
				const synthesisMs = Math.round(performance.now() - synthT0);

				if (!controller.signal.aborted && mountedRef.current) {
					const parsedDraft = extractInlineDraftSuggestion(fullRawAnswer);
					let createdDraft = undefined;
					if (parsedDraft.draft) {
						const safeCreate = async () => {
							try {
								return await createInlineDraft(parsedDraft.draft!);
							} catch (err) {
								if (parsedDraft.draft?.attachments && parsedDraft.draft.attachments.length > 0) {
									return await createInlineDraft({ ...parsedDraft.draft, attachments: [] });
								}
								throw err;
							}
						};
						try {
							const priorDraft =
								mode === "followup" || mode === "regenerate"
									? prevLatest?.inlineDraft
									: undefined;
							if (priorDraft && priorDraft.status === "pending") {
								try {
									createdDraft = await updateDraft({
										draft_id: priorDraft.draft_id,
										to: parsedDraft.draft.to,
										cc: parsedDraft.draft.cc,
										subject: parsedDraft.draft.subject,
										body: parsedDraft.draft.body,
										...(parsedDraft.draft.attachments &&
										parsedDraft.draft.attachments.length > 0
											? { attachments: parsedDraft.draft.attachments }
											: {}),
									});
								} catch {
									createdDraft = await safeCreate();
								}
							} else {
								createdDraft = await safeCreate();
							}
						} catch {
							// Keep clean answer text even if draft store fails
						}
					}
					const trace: TurnObservabilityTrace = {
						provider,
						model,
						routeMode,
						maxSensitivity: sensitivity,
						usedWeb: useWeb,
						deidentifiedQuery,
						retrievalMs,
						webSearchMs,
						ttftMs,
						synthesisMs,
						totalMs: Math.round(performance.now() - turnT0),
						docHits: localDocs?.length ?? 0,
						msgHits: localMessages?.length ?? 0,
						webHits: results.length,
						draftId: createdDraft?.draft_id,
						draftStatus: createdDraft?.status,
					};
					updateTurnById(
						turnId,
						(t) => ({
							...t,
							answer: parsedDraft.cleanAnswer,
							inlineDraft: createdDraft,
							trace,
							phase: "done",
						}),
						true,
					);
				}
			} catch (err) {
				if (controller.signal.aborted || !mountedRef.current) return;
				const message = err instanceof Error ? err.message : String(err);
				updateTurnById(
					turnId,
					(t) => ({ ...t, phase: "error", errorMsg: message }),
					true,
				);
				await showToast({
					style: Toast.Style.Failure,
					title: "Search Failed",
					message,
				});
			} finally {
				if (abortRef.current === controller) {
					abortRef.current = null;
				}
			}
		},
		[commitThread, updateTurnById],
	);

	const openThread = useCallback(
		(selected: ChatThread) => {
			abortRef.current?.abort();
			commitThread(selected, false);
		},
		[commitThread],
	);

	const removeThread = useCallback(
		async (target: ChatThread) => {
			const confirmed = await confirmAlert({
				title: "Delete chat?",
				message: `Remove "${target.title}" from search history.`,
				primaryAction: {
					title: "Delete",
					style: Alert.ActionStyle.Destructive,
				},
			});
			if (!confirmed) return false;

			const updated = deleteChatThread(target.id);
			if (mountedRef.current) {
				setHistory(updated);
				if (threadRef.current?.id === target.id) {
					commitThread(null, false);
				}
			}
			return true;
		},
		[commitThread],
	);

	const clearAllThreads = useCallback(async () => {
		const confirmed = await confirmAlert({
			title: "Clear all search history?",
			message: "This deletes all saved AI web search chats.",
			primaryAction: {
				title: "Clear All",
				style: Alert.ActionStyle.Destructive,
			},
		});
		if (!confirmed) return false;

		const updated = clearChatThreads();
		if (mountedRef.current) {
			setHistory(updated);
		}
		return true;
	}, []);

	const stopStreaming = useCallback(() => {
		abortRef.current?.abort();
		const current = threadRef.current;
		if (!current || current.turns.length === 0) return;
		const latest = current.turns[0];
		if (latest.phase === "searching" || latest.phase === "synthesizing") {
			updateTurnById(
				latest.id,
				(t) => ({
					...t,
					phase: t.answer ? "done" : "error",
					errorMsg: t.answer ? null : "Stopped.",
				}),
				true,
			);
		}
	}, [updateTurnById]);

	useEffect(() => {
		mountedRef.current = true;
		if (initialQuery && !didAutoLaunchRef.current) {
			didAutoLaunchRef.current = true;
			void runTurn(initialQuery, "initial");
		}
		return () => {
			mountedRef.current = false;
			abortRef.current?.abort();
		};
	}, [initialQuery, runTurn]);

	const updateTurnDraft = useCallback(
		(turnId: string, draft: DraftRecordRef) => {
			updateTurnById(
				turnId,
				(t) => ({
					...t,
					inlineDraft: draft,
					trace: t.trace
						? { ...t.trace, draftId: draft.draft_id, draftStatus: draft.status }
						: undefined,
				}),
				true,
			);
		},
		[updateTurnById],
	);

	return {
		thread,
		history,
		runTurn,
		openThread,
		removeThread,
		clearAllThreads,
		stopStreaming,
		updateTurnDraft,
	};
}
