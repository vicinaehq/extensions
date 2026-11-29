import {
	Action,
	ActionPanel,
	Color,
	Detail,
	Icon,
	type LaunchProps,
	List,
	openExtensionPreferences,
} from "@vicinae/api";
import { useEffect, useState } from "react";
import { ConversationDetailView } from "./components";
import { captureScreenContext } from "./context";
import { AdvancedMenu, handoffQuery } from "./observability";
import type { ScreenContext } from "./types";
import { useChatController } from "./use-chat";

const QUICK_SCREEN_PROMPTS = [
	{
		id: "summarize",
		title: "Summarize what's on screen",
		query: "Summarize what is on my screen right now and highlight key points.",
	},
	{
		id: "explain-error",
		title: "Explain error or issue shown",
		query:
			"Explain any error, warning, or issue visible on screen and how to fix it.",
	},
	{
		id: "next-steps",
		title: "Suggest next steps",
		query:
			"Based on the active window and text on screen, what should I do next?",
	},
];

function buildContextPreviewMarkdown(ctx: ScreenContext | null): string {
	if (!ctx) return "_Capturing active window context..._";
	if (ctx.blocked) {
		return `> **Privacy protection active:** ${ctx.reason ?? "Sensitive window detected."}\n\nScreen and clipboard capture were blocked.`;
	}

	const blocks: string[] = [];
	if (ctx.window?.title) {
		blocks.push(`**Window:** ${ctx.window.title}`);
	}
	if (ctx.terminal?.cwd) {
		blocks.push(`**Directory:** \`${ctx.terminal.cwd}\``);
	}
	if (ctx.activeTab) {
		blocks.push(`**Active Tab:** [${ctx.activeTab.title || ctx.activeTab.url}](${ctx.activeTab.url})`);
	}
	if (ctx.selection) {
		blocks.push(
			`**Selected Text**\n\`\`\`\n${ctx.selection.slice(0, 450)}\n\`\`\``,
		);
	}
	if (ctx.clipboard) {
		blocks.push(
			`**Clipboard**\n\`\`\`\n${ctx.clipboard.slice(0, 450)}\n\`\`\``,
		);
	}
	if (ctx.ocrText) {
		blocks.push(
			`**Visible Text Excerpt**\n\`\`\`\n${ctx.ocrText.slice(0, 750)}\n\`\`\``,
		);
	}
	if (blocks.length === 0) {
		blocks.push("_No text captured from the active window._");
	}
	return blocks.join("\n\n");
}

export default function AskScreenCommand(props: Partial<LaunchProps>) {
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
	} = useChatController({});

	const [screenContext, setScreenContext] = useState<ScreenContext | null>(null);
	const [query, setQuery] = useState(initialQuery);

	useEffect(() => {
		let active = true;
		void captureScreenContext().then((ctx) => {
			if (active) setScreenContext(ctx);
		});
		return () => {
			active = false;
		};
	}, []);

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

	if (screenContext?.blocked) {
		return (
			<Detail
				navigationTitle="Ask Screen · Protected"
				markdown={buildContextPreviewMarkdown(screenContext)}
				actions={
					<ActionPanel>
						<Action
							title="Preferences"
							onAction={openExtensionPreferences}
						/>
					</ActionPanel>
				}
			/>
		);
	}

	const trimmed = query.trim();
	const previewMd = buildContextPreviewMarkdown(screenContext);
	const windowLabel = screenContext?.window?.className
		? `Ask about ${screenContext.window.className}...`
		: "Ask about what's on screen...";

	const submitPrompt = (promptText: string, useWeb: boolean) => {
		if (!promptText.trim() || !screenContext) return;
		setQuery("");
		void runTurn(promptText, "new", { screenContext, useWeb });
	};

	return (
		<List
			filtering={false}
			isShowingDetail
			isLoading={!screenContext}
			navigationTitle="Ask Screen"
			searchText={query}
			onSearchTextChange={setQuery}
			searchBarPlaceholder={windowLabel}
		>
			<List.Item
				id="ask-screen-custom"
				title={trimmed ? "Ask About Screen" : "Summarize What's on Screen"}
				icon={{ source: Icon.Stars, tintColor: Color.Purple }}
				detail={<List.Item.Detail markdown={previewMd} />}
				actions={
					<ActionPanel>
						<Action
							title="Ask Screen"
							icon={Icon.ArrowRight}
							onAction={() =>
								submitPrompt(trimmed || QUICK_SCREEN_PROMPTS[0].query, false)
							}
						/>
						<Action
							title="Ask Screen + Web Search"
							icon={Icon.Globe01}
							shortcut={{ modifiers: ["ctrl"], key: "return" }}
							onAction={() =>
								submitPrompt(trimmed || QUICK_SCREEN_PROMPTS[0].query, true)
							}
						/>
						<AdvancedMenu
							observabilityProps={{
								title: "Observability · Ask Screen",
								screenContext,
							}}
							onAskHandoff={() =>
								void handoffQuery(trimmed || QUICK_SCREEN_PROMPTS[0].query, {
									screenContext: screenContext ?? undefined,
								})
							}
						/>
					</ActionPanel>
				}
			/>

			<List.Section title="Quick Actions">
				{QUICK_SCREEN_PROMPTS.map((preset) => (
					<List.Item
						key={preset.id}
						id={preset.id}
						title={preset.title}
						icon={Icon.SpeechBubble}
						detail={<List.Item.Detail markdown={previewMd} />}
						actions={
							<ActionPanel>
								<Action
									title="Ask Screen"
									icon={Icon.ArrowRight}
									onAction={() => submitPrompt(preset.query, false)}
								/>
								<Action
									title="Ask Screen + Web Search"
									icon={Icon.Globe01}
									shortcut={{ modifiers: ["ctrl"], key: "return" }}
									onAction={() => submitPrompt(preset.query, true)}
								/>
								<AdvancedMenu
									observabilityProps={{
										title: "Observability · Ask Screen",
										screenContext,
									}}
									onAskHandoff={() =>
										void handoffQuery(preset.query, {
											screenContext: screenContext ?? undefined,
										})
									}
								/>
							</ActionPanel>
						}
					/>
				))}
			</List.Section>
		</List>
	);
}
