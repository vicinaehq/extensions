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
	searchTavily,
	streamSynthesis,
} from "./api";
import {
	clearChatThreads,
	deleteChatThread,
	loadChatThreads,
	upsertChatThread,
} from "./storage";
import type {
	ChatThread,
	ConversationTurn,
	Preferences,
	TurnRunMode,
} from "./types";

function makeId(prefix: string): string {
	return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

export function createTurn(query: string): ConversationTurn {
	return {
		id: makeId("turn"),
		query,
		answer: "",
		results: [],
		images: [],
		phase: "searching",
		errorMsg: null,
		createdAt: Date.now(),
	};
}

export function createThread(query: string): ChatThread {
	const now = Date.now();
	return {
		id: makeId("chat"),
		title: query,
		createdAt: now,
		updatedAt: now,
		turns: [createTurn(query)],
	};
}

function loadInitialHistory(): { threads: ChatThread[]; error: string | null } {
	try {
		return { threads: loadChatThreads(), error: null };
	} catch (err) {
		return {
			threads: [],
			error: err instanceof Error ? err.message : String(err),
		};
	}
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
	const [initialHistoryState] = useState(() => loadInitialHistory());
	const [history, setHistory] = useState<ChatThread[]>(
		initialHistoryState.threads,
	);

	const threadRef = useRef<ChatThread | null>(thread);
	threadRef.current = thread;

	const abortRef = useRef<AbortController | null>(null);
	const mountedRef = useRef(true);
	const didAutoLaunchRef = useRef(false);
	const didShowLoadErrorRef = useRef(false);

	const persistThread = useCallback((nextThread: ChatThread) => {
		const updated = upsertChatThread(nextThread);
		if (mountedRef.current) {
			setHistory(updated);
		}
	}, []);

	const updateLatestTurn = useCallback(
		(
			turnId: string,
			updater: (prev: ConversationTurn) => ConversationTurn,
		): ChatThread | null => {
			const prev = threadRef.current;
			if (!prev) return null;
			const nextThread: ChatThread = {
				...prev,
				updatedAt: Date.now(),
				turns: prev.turns.map((t) => (t.id === turnId ? updater(t) : t)),
			};
			threadRef.current = nextThread;
			if (mountedRef.current) {
				setThread(nextThread);
			}
			return nextThread;
		},
		[],
	);

	const runTurn = useCallback(
		async (rawQuery: string, mode: TurnRunMode) => {
			const query = rawQuery.trim();
			if (!query) return;

			abortRef.current?.abort();
			const controller = new AbortController();
			abortRef.current = controller;

			const current = threadRef.current;
			let activeThread: ChatThread;
			let priorChronological: ConversationTurn[] = [];
			let turnId: string;

			if (mode === "initial" && current && current.turns.length > 0) {
				activeThread = current;
				turnId = current.turns[0].id;
			} else if (mode === "regenerate" && current && current.turns.length > 0) {
				turnId = current.turns[0].id;
				priorChronological = current.turns.slice(1).reverse();
				activeThread = {
					...current,
					updatedAt: Date.now(),
					turns: [{ ...createTurn(query), id: turnId }, ...current.turns.slice(1)],
				};
			} else if (mode === "followup" && current) {
				priorChronological = [...current.turns].reverse();
				const nextTurn = createTurn(query);
				turnId = nextTurn.id;
				activeThread = {
					...current,
					updatedAt: Date.now(),
					turns: [nextTurn, ...current.turns],
				};
			} else {
				activeThread = createThread(query);
				turnId = activeThread.turns[0].id;
			}

			threadRef.current = activeThread;
			if (mountedRef.current) {
				setThread(activeThread);
			}

			let initialPersistFailed = false;
			try {
				try {
					persistThread(activeThread);
				} catch (persistErr) {
					initialPersistFailed = true;
					throw persistErr;
				}

				const prefs = getPreferenceValues<Preferences>();
				const tavilyQuery = buildTavilyQuery(query, priorChronological);
				const { results, images } = await searchTavily(
					tavilyQuery,
					prefs,
					controller.signal,
				);
				if (controller.signal.aborted || !mountedRef.current) return;

				updateLatestTurn(turnId, (t) => ({
					...t,
					results,
					images,
					phase: "synthesizing",
				}));

				const prompt = buildSynthesisPrompt(query, priorChronological, results);
				await streamSynthesis(
					prompt,
					prefs,
					(batch) => {
						if (!controller.signal.aborted && mountedRef.current) {
							updateLatestTurn(turnId, (t) => ({
								...t,
								answer: t.answer + batch,
							}));
						}
					},
					controller.signal,
				);

				if (!controller.signal.aborted && mountedRef.current) {
					const doneThread = updateLatestTurn(turnId, (t) => ({
						...t,
						phase: "done",
					}));
					if (doneThread) {
						try {
							persistThread(doneThread);
						} catch (persistErr) {
							const persistMessage =
								persistErr instanceof Error
									? persistErr.message
									: String(persistErr);
							await showToast({
								style: Toast.Style.Failure,
								title: "Failed to Save History",
								message: persistMessage,
							});
						}
					}
				}
			} catch (err) {
				if (controller.signal.aborted || !mountedRef.current) return;
				const message = err instanceof Error ? err.message : String(err);
				const failedThread = updateLatestTurn(turnId, (t) => ({
					...t,
					phase: "error",
					errorMsg: message,
				}));
				if (failedThread && !initialPersistFailed) {
					try {
						persistThread(failedThread);
					} catch {
						// Preserve the primary failure toast below.
					}
				}
				await showToast({
					style: Toast.Style.Failure,
					title: initialPersistFailed
						? "Failed to Save History"
						: "Search Failed",
					message,
				});
			} finally {
				if (abortRef.current === controller) {
					abortRef.current = null;
				}
			}
		},
		[persistThread, updateLatestTurn],
	);

	const openThread = useCallback((selected: ChatThread) => {
		abortRef.current?.abort();
		threadRef.current = selected;
		setThread(selected);
	}, []);

	const removeThread = useCallback(async (target: ChatThread) => {
		const confirmed = await confirmAlert({
			title: "Delete chat?",
			message: `Remove "${target.title}" from search history.`,
			primaryAction: {
				title: "Delete",
				style: Alert.ActionStyle.Destructive,
			},
		});
		if (!confirmed) return false;

		try {
			const updated = deleteChatThread(target.id);
			if (mountedRef.current) {
				setHistory(updated);
				if (threadRef.current?.id === target.id) {
					threadRef.current = null;
					setThread(null);
				}
			}
			return true;
		} catch (err) {
			await showToast({
				style: Toast.Style.Failure,
				title: "Failed to Delete Chat",
				message: err instanceof Error ? err.message : String(err),
			});
			return false;
		}
	}, []);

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

		try {
			const updated = clearChatThreads();
			if (mountedRef.current) {
				setHistory(updated);
			}
			return true;
		} catch (err) {
			await showToast({
				style: Toast.Style.Failure,
				title: "Failed to Clear History",
				message: err instanceof Error ? err.message : String(err),
			});
			return false;
		}
	}, []);

	const stopStreaming = useCallback(() => {
		abortRef.current?.abort();
		const current = threadRef.current;
		if (!current || current.turns.length === 0) return;
		const latest = current.turns[0];
		if (latest.phase === "searching" || latest.phase === "synthesizing") {
			const stoppedThread = updateLatestTurn(latest.id, (t) => ({
				...t,
				phase: t.answer ? "done" : "error",
				errorMsg: t.answer ? null : "Stopped.",
			}));
			if (stoppedThread) {
				try {
					persistThread(stoppedThread);
				} catch (err) {
					void showToast({
						style: Toast.Style.Failure,
						title: "Failed to Save History",
						message: err instanceof Error ? err.message : String(err),
					});
				}
			}
		}
	}, [persistThread, updateLatestTurn]);

	useEffect(() => {
		mountedRef.current = true;
		if (initialHistoryState.error && !didShowLoadErrorRef.current) {
			didShowLoadErrorRef.current = true;
			void showToast({
				style: Toast.Style.Failure,
				title: "Failed to Load History",
				message: initialHistoryState.error,
			});
		}
		if (initialQuery && !didAutoLaunchRef.current) {
			didAutoLaunchRef.current = true;
			void runTurn(initialQuery, "initial");
		}
		return () => {
			mountedRef.current = false;
			abortRef.current?.abort();
		};
	}, [initialHistoryState.error, initialQuery, runTurn]);

	return {
		thread,
		history,
		runTurn,
		openThread,
		removeThread,
		clearAllThreads,
		stopStreaming,
	};
}
