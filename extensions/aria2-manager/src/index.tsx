import {
	Action,
	ActionPanel,
	Alert,
	Color,
	confirmAlert,
	Icon,
	Keyboard,
	List,
	openExtensionPreferences,
	showToast,
	Toast,
} from "@vicinae/api";
import { isDeepStrictEqual } from "node:util";
import { existsSync } from "node:fs";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getConfig } from "./lib/config";
import {
	addDownload,
	listDownloads,
	pauseDownload,
	removeDownload,
	resumeDownload,
	retryDownload,
} from "./lib/downloads";
import { formatBytes, formatDuration } from "./lib/format";
import type { Download, DownloadState } from "./lib/model";
import { errorMessage } from "./lib/system";
import { classifyLink, magnetName } from "./lib/url";
import { fetchTitle, type Quality } from "./lib/ytdlp";
import { SelectFiles } from "./select-files";

const SECTIONS: { title: string; states: DownloadState[] }[] = [
	{ title: "Downloading", states: ["active"] },
	{ title: "Waiting and Paused", states: ["queued", "paused"] },
	{ title: "Failed", states: ["error"] },
	{ title: "Completed", states: ["complete"] },
];

const ICONS: Record<DownloadState, { source: Icon; tintColor: Color }> = {
	active: { source: Icon.Download, tintColor: Color.Blue },
	queued: { source: Icon.Clock, tintColor: Color.SecondaryText },
	paused: { source: Icon.Pause, tintColor: Color.Orange },
	complete: { source: Icon.CheckCircle, tintColor: Color.Green },
	error: { source: Icon.XMarkCircle, tintColor: Color.Red },
};

function useDownloads(config: ReturnType<typeof getConfig>) {
	const [downloads, setDownloads] = useState<Download[]>();
	const [aria2Error, setAria2Error] = useState<string>();
	const busy = useRef<Promise<void> | undefined>(undefined);

	const refresh = useCallback(
		async (afterAction = false) => {
			while (busy.current) {
				if (!afterAction) return;
				await busy.current;
			}
			const request = (async () => {
				const result = await listDownloads(config);
				setDownloads((old) =>
					isDeepStrictEqual(old, result.downloads) ? old : result.downloads,
				);
				setAria2Error(result.aria2Error?.message);
			})().catch((error) => {
				console.error("Download refresh failed", error);
			});
			busy.current = request;
			try {
				await request;
			} finally {
				if (busy.current === request) busy.current = undefined;
			}
		},
		[config],
	);

	useEffect(() => {
		refresh();
		const timer = setInterval(() => refresh(), 1000);
		return () => clearInterval(timer);
	}, [refresh]);

	return { downloads, aria2Error, refresh };
}

function useVideoTitle(url: string | undefined) {
	const [result, setResult] = useState<{ url: string; title: string }>();

	useEffect(() => {
		if (!url) return;
		const controller = new AbortController();
		const timer = setTimeout(async () => {
			const title = await fetchTitle(url, controller.signal);
			if (!controller.signal.aborted) setResult({ url, title });
		}, 400);
		return () => {
			clearTimeout(timer);
			controller.abort();
		};
	}, [url]);

	// undefined while loading
	return result && result.url === url ? result.title : undefined;
}

function accessories(d: Download): List.Item.Accessory[] {
	const items: List.Item.Accessory[] = [];
	const percent =
		d.total > 0 ? `${Math.floor((d.completed / d.total) * 100)}%` : undefined;

	if (d.state === "active") {
		const busy = d.phase === "Merging" || d.phase === "Converting";
		if (busy)
			return [
				{ text: `${d.phase}…` },
				{ tag: { value: "Video", color: Color.Red } },
			];
		const parts = [percent ?? "Starting", `${formatBytes(d.speed)}/s`];
		if (d.phase) parts.unshift(d.phase);
		if (d.speed > 0 && d.total > d.completed) {
			parts.push(`${formatDuration((d.total - d.completed) / d.speed)} left`);
		}
		items.push({ text: parts.join(" · ") });
	} else if (d.state === "paused" && percent) {
		items.push({ text: percent });
	} else if (d.state === "complete" && d.total > 0 && d.engine === "aria2") {
		items.push({ text: formatBytes(d.total) });
	}

	if (d.isTorrent)
		items.push({ tag: { value: "Torrent", color: Color.Purple } });
	if (d.engine === "ytdlp")
		items.push({ tag: { value: "Video", color: Color.Red } });
	return items;
}

export default function Command() {
	const config = useMemo(getConfig, []);
	const { downloads, aria2Error, refresh } = useDownloads(config);
	const [searchText, setSearchText] = useState("");
	const [quality, setQuality] = useState<Quality>(config.quality);
	const actionBusy = useRef(false);
	const [pending, setPending] = useState<{ id?: string; title: string }>();

	const query = searchText.trim();
	const kind = classifyLink(query);
	const videoTitle = useVideoTitle(kind === "video" ? query : undefined);

	/** Runs an action and reports the outcome in a toast. */
	const run = async (
		title: string,
		task: () => Promise<unknown>,
		id?: string,
	) => {
		// Set synchronously, before even showing the toast, to catch repeated shortcuts.
		if (actionBusy.current) return;
		actionBusy.current = true;
		setPending({ id, title });
		try {
			const toast = await showToast({
				style: Toast.Style.Animated,
				title: `${title}…`,
			});
			try {
				await task();
				toast.style = Toast.Style.Success;
				toast.title = `${title}: done`;
			} catch (error) {
				toast.style = Toast.Style.Failure;
				toast.title = `${title} failed`;
				toast.message = errorMessage(error);
			}
			await refresh(true);
		} finally {
			actionBusy.current = false;
			setPending(undefined);
		}
	};

	const add = (asVideo = false) =>
		run("Add download", async () => {
			await addDownload(config, query, { quality, asVideo });
			setSearchText("");
		});

	const remove = async (d: Download, trashFiles: boolean) => {
		if (actionBusy.current) return;
		const confirmed = await confirmAlert({
			title: trashFiles ? "Move files to Trash?" : "Remove from list?",
			message: trashFiles
				? `"${d.name}" and its files`
				: `"${d.name}" (files stay on disk)`,
			primaryAction: {
				title: trashFiles ? "Move to Trash" : "Remove",
				style: Alert.ActionStyle.Destructive,
			},
		});
		if (confirmed)
			await run("Remove", () => removeDownload(config, d, trashFiles), d.id);
	};

	const addActions = kind && !pending && (
		<ActionPanel.Section>
			<Action title="Add Download" icon={Icon.Plus} onAction={() => add()} />
			{kind === "file" && (
				<Action
					title="Add as Video (yt-dlp)"
					icon={Icon.Video}
					onAction={() => add(true)}
				/>
			)}
		</ActionPanel.Section>
	);

	const preferences = (
		<Action
			title="Open Preferences"
			icon={Icon.Cog}
			onAction={openExtensionPreferences}
		/>
	);

	const itemActions = (d: Download) => {
		if (pending)
			return (
				<ActionPanel>
					<Action title={`${pending.title}…`} onAction={() => {}} />
				</ActionPanel>
			);
		const startTitle = d.awaitingFirstStart ? "Download All Files" : "Resume";
		const hasFile =
			d.state === "complete" && d.path !== undefined && existsSync(d.path);
		return (
			<ActionPanel>
				{addActions}
				<ActionPanel.Section>
					{/* Vicinae assigns Enter and Shift+Enter by position. */}
					{(d.state === "active" ||
						d.state === "queued" ||
						d.state === "paused") && (
						<Action
							title={d.state === "paused" ? startTitle : "Pause"}
							icon={
								d.state === "paused"
									? d.awaitingFirstStart
										? Icon.Download
										: Icon.Play
									: Icon.Pause
							}
							onAction={() =>
								d.state === "paused"
									? run(startTitle, () => resumeDownload(config, d), d.id)
									: run("Pause", () => pauseDownload(config, d), d.id)
							}
						/>
					)}
					{d.isTorrent &&
						d.state !== "complete" &&
						d.state !== "error" &&
						(d.fileCount ?? 0) > 1 && (
							<Action.Push
								title="Select Files"
								icon={Icon.CheckList}
								target={
									<SelectFiles
										config={config}
										gid={d.id}
										name={d.name}
										active={d.state !== "paused"}
										onApplied={() => refresh(true)}
									/>
								}
							/>
						)}
					{d.state === "complete" && hasFile && d.path && (
						<>
							<Action.Open title="Open File" target={d.path} />
							<Action.ShowInFinder title="Show in Folder" path={d.path} />
						</>
					)}
					{d.state === "error" && (d.engine === "ytdlp" || d.url) && (
						<Action
							title="Retry"
							icon={Icon.ArrowClockwise}
							shortcut={Keyboard.Shortcut.Common.Refresh}
							onAction={() =>
								run("Retry", () => retryDownload(config, d), d.id)
							}
						/>
					)}
					{d.url && (
						<Action.CopyToClipboard
							title="Copy Link"
							content={d.url}
							shortcut={Keyboard.Shortcut.Common.Copy}
						/>
					)}
					{d.errorDetail && (
						<Action.CopyToClipboard
							title="Copy Error"
							content={d.errorDetail}
						/>
					)}
					{d.path && (
						<Action.CopyToClipboard
							title="Copy File Path"
							content={d.path}
							shortcut={Keyboard.Shortcut.Common.CopyPath}
						/>
					)}
				</ActionPanel.Section>
				<ActionPanel.Section>
					<Action
						title="Remove from List"
						icon={Icon.XMarkCircle}
						style="destructive"
						shortcut={Keyboard.Shortcut.Common.Remove}
						onAction={() => remove(d, false)}
					/>
					<Action
						title="Move Files to Trash"
						icon={Icon.Trash}
						style="destructive"
						shortcut={Keyboard.Shortcut.Common.RemoveAll}
						onAction={() => remove(d, true)}
					/>
					{preferences}
				</ActionPanel.Section>
			</ActionPanel>
		);
	};

	// A pasted link is not a search query, so the list stays complete then.
	const visible = (downloads ?? []).filter(
		(d) => kind || d.name.toLowerCase().includes(query.toLowerCase()),
	);

	return (
		<List
			isLoading={downloads === undefined}
			filtering={false}
			searchText={searchText}
			onSearchTextChange={setSearchText}
			searchBarPlaceholder="Paste a link to download, or search your downloads"
			searchBarAccessory={
				kind === "magnet" ? undefined : (
					<List.Dropdown
						tooltip="Video quality"
						value={quality}
						onChange={(value) => setQuality(value as Quality)}
					>
						<List.Dropdown.Item title="Best quality" value="best" />
						<List.Dropdown.Item title="Up to 1080p" value="1080p" />
						<List.Dropdown.Item title="Up to 720p" value="720p" />
						<List.Dropdown.Item title="Audio only" value="audio" />
					</List.Dropdown>
				)
			}
			actions={
				<ActionPanel>
					{addActions}
					{preferences}
				</ActionPanel>
			}
		>
			{kind && (
				<List.Section title="New">
					<List.Item
						id="new-link"
						title={
							kind !== "video"
								? (kind === "magnet" && magnetName(query)) || "Download"
								: videoTitle === undefined
									? "Fetching title…"
									: videoTitle || "Download video"
						}
						subtitle={
							videoTitle ? "Video" : kind === "magnet" ? "Torrent" : query
						}
						icon={Icon.Plus}
						actions={<ActionPanel>{addActions}</ActionPanel>}
					/>
				</List.Section>
			)}
			{aria2Error && (
				<List.Section title="Problem">
					<List.Item
						id="aria2-error"
						title="aria2 is unavailable"
						subtitle={aria2Error}
						icon={ICONS.error}
						actions={<ActionPanel>{preferences}</ActionPanel>}
					/>
				</List.Section>
			)}
			{SECTIONS.map(({ title, states }) => {
				// Keep the deferred action panel mounted while a torrent waits for file selection.
				const items = visible.filter((d) =>
					states.includes(
						config.chooseFiles && d.resolvingTorrent && d.state === "active"
							? "queued"
							: d.state,
					),
				);
				if (items.length === 0) return null;
				return (
					<List.Section
						key={title}
						title={title}
						subtitle={String(items.length)}
					>
						{items.map((d) => (
							<List.Item
								// Must stay stable between refreshes, or selection and actions are lost.
								key={d.rowId ?? d.id}
								id={d.rowId ?? d.id}
								title={d.name}
								subtitle={
									pending?.id === d.id
										? `${pending.title}…`
										: d.resolvingTorrent && d.state === "active"
											? "Fetching metadata…"
											: d.error
								}
								icon={ICONS[d.state]}
								accessories={accessories(d)}
								actions={itemActions(d)}
							/>
						))}
					</List.Section>
				);
			})}
			<List.EmptyView
				icon={Icon.Download}
				title="No downloads"
				description="Paste a URL, magnet link or video link into the search bar"
			/>
		</List>
	);
}
