import { homedir } from "node:os";
import { basename, dirname, extname } from "node:path";
import { useEffect, useRef, useState } from "react";
import {
	Action,
	ActionPanel,
	getPreferenceValues,
	Icon,
	Keyboard,
	type LaunchProps,
	List,
	openExtensionPreferences,
} from "@vicinae/api";
import { snippetsToMarkdown } from "./preview";
import { configArgs, type RecollDocument, RecollError, type SearchOptions, search, snippets } from "./recoll";

const RECOLL_WEBSITE = "https://www.recoll.org";
const SEARCH_DELAY_MS = 120;
const PREVIEW_DELAY_MS = 60;

type Results = {
	query: string;
	documents: RecollDocument[];
	next: number | null;
	error?: RecollError;
};

const NO_RESULTS: Results = { query: "", documents: [], next: null };

const tildify = (path: string) => (path.startsWith(`${homedir()}/`) ? `~${path.slice(homedir().length)}` : path);

const formatSize = (bytes: number) =>
	bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} kB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

const asRecollError = (error: unknown) =>
	error instanceof RecollError ? error : new RecollError("failed", String(error));

/** Several results can come from one file, such as an email and its attachments. */
function mergeByPath(documents: RecollDocument[]): RecollDocument[] {
	const byPath = new Map<string, RecollDocument>();
	for (const document of documents) if (!byPath.has(document.path)) byPath.set(document.path, document);
	return [...byPath.values()];
}

function UpdateIndexAction({ options, title = "Update Index" }: { options: SearchOptions; title?: string }) {
	return (
		<Action.RunInTerminal title={title} icon={Icon.ArrowClockwise} args={["recollindex", ...configArgs(options)]} />
	);
}

function EmptyView({ results, isSearching, options }: { results: Results; isSearching: boolean; options: SearchOptions }) {
	switch (results.error?.kind) {
		case "not-installed":
			return (
				<List.EmptyView
					icon={Icon.Warning}
					title="Recoll is not installed"
					description="Install Recoll with your package manager. On Debian, Ubuntu and Mint the package is recollcmd."
					actions={
						<ActionPanel>
							<Action.OpenInBrowser title="Open Recoll Website" url={RECOLL_WEBSITE} />
						</ActionPanel>
					}
				/>
			);
		case "no-index":
			return (
				<List.EmptyView
					icon={Icon.Warning}
					title="No Recoll index found"
					description="Choose the folders to index in Recoll first. By default it indexes your whole home folder."
					actions={
						<ActionPanel>
							<UpdateIndexAction options={options} title="Create Index" />
							<Action title="Open Extension Preferences" icon={Icon.Cog} onAction={openExtensionPreferences} />
						</ActionPanel>
					}
				/>
			);
		case "bad-query":
			return <List.EmptyView icon={Icon.MagnifyingGlass} title="Unfinished query" description={results.error.message} />;
		case "failed":
			return <List.EmptyView icon={Icon.Warning} title="Search failed" description={results.error.message} />;
	}
	return (
		<List.EmptyView
			icon={Icon.MagnifyingGlass}
			title={results.query && !isSearching ? "No documents found" : "Search inside your documents"}
			description={'Try "exact phrase", ext:pdf, dir:projects or -excluded'}
		/>
	);
}

function Preview({ document, markdown }: { document: RecollDocument; markdown?: string }) {
	const { Metadata } = List.Item.Detail;
	return (
		<List.Item.Detail
			isLoading={markdown === undefined}
			markdown={markdown ?? ""}
			metadata={
				<Metadata>
					<Metadata.Label title="Folder" text={tildify(dirname(document.path))} />
					{document.modified && <Metadata.Label title="Modified" text={document.modified.toLocaleString()} />}
					<Metadata.Label title="Size" text={formatSize(document.size)} />
				</Metadata>
			}
		/>
	);
}

export default function SearchDocuments({ fallbackText }: LaunchProps) {
	const options = getPreferenceValues<SearchOptions>();
	const [query, setQuery] = useState(fallbackText ?? "");
	const [results, setResults] = useState<Results>(NO_RESULTS);
	const [selectedPath, setSelectedPath] = useState<string>();
	const [preview, setPreview] = useState<{ key: string; markdown: string }>();
	const currentSearch = useRef<AbortController>(undefined);

	useEffect(() => {
		const controller = new AbortController();
		currentSearch.current = controller;
		if (!query.trim()) {
			setResults(NO_RESULTS);
			return;
		}
		const timer = setTimeout(async () => {
			let found: Results;
			try {
				found = { query, ...(await search(query, 0, options, controller.signal)) };
			} catch (error) {
				found = { ...NO_RESULTS, query, error: asRecollError(error) };
			}
			if (!controller.signal.aborted) setResults(found);
		}, SEARCH_DELAY_MS);
		return () => {
			clearTimeout(timer);
			controller.abort();
		};
	}, [query]);

	const loadMore = async () => {
		const signal = currentSearch.current?.signal;
		if (results.next === null || results.query !== query || !signal) return;
		try {
			const page = await search(results.query, results.next, options, signal);
			if (signal.aborted) return;
			setResults((shown) =>
				shown.next === results.next
					? { ...shown, documents: [...shown.documents, ...page.documents], next: page.next }
					: shown,
			);
		} catch {
			if (!signal.aborted) setResults((shown) => ({ ...shown, next: null }));
		}
	};

	const documents = mergeByPath(results.documents);
	const selected = documents.find((document) => document.path === selectedPath) ?? documents[0];
	const previewKey = selected ? `${results.query}\0${selected.path}` : "";

	useEffect(() => {
		if (!selected) return;
		const controller = new AbortController();
		const timer = setTimeout(async () => {
			let markdown: string;
			try {
				const found = await snippets(selected, results.query, options, controller.signal);
				markdown = snippetsToMarkdown(found, results.query) || "No excerpt available for this result.";
			} catch {
				markdown = "The excerpt could not be loaded.";
			}
			if (!controller.signal.aborted) setPreview({ key: previewKey, markdown });
		}, PREVIEW_DELAY_MS);
		return () => {
			clearTimeout(timer);
			controller.abort();
		};
	}, [previewKey]);

	const isSearching = query.trim() !== "" && results.query !== query;

	return (
		<List
			filtering={false}
			isLoading={isSearching}
			isShowingDetail={documents.length > 0}
			searchText={query}
			onSearchTextChange={setQuery}
			onSelectionChange={setSelectedPath}
			searchBarPlaceholder="Search inside your documents…"
			pagination={{ hasMore: results.next !== null, onLoadMore: loadMore }}
		>
			{documents.length === 0 && <EmptyView results={results} isSearching={isSearching} options={options} />}
			{documents.map((document) => (
				<List.Item
					key={document.path}
					id={document.path}
					title={basename(document.path)}
					icon={{ fileIcon: document.path }}
					accessories={[{ text: extname(document.path).slice(1).toLowerCase() }]}
					detail={
						<Preview
							document={document}
							markdown={document === selected && preview?.key === previewKey ? preview.markdown : undefined}
						/>
					}
					actions={
						<ActionPanel>
							<ActionPanel.Section>
								<Action.Open title="Open" target={document.path} />
								<Action.OpenWith title="Open With…" path={document.path} shortcut={Keyboard.Shortcut.Common.OpenWith} />
								<Action.ShowInFinder
									title="Show in File Browser"
									path={document.path}
									shortcut={{ modifiers: ["ctrl", "shift"], key: "f" }}
								/>
								<Action.CopyToClipboard
									title="Copy Path"
									content={document.path}
									shortcut={{ modifiers: ["ctrl", "shift"], key: "c" }}
								/>
							</ActionPanel.Section>
							<ActionPanel.Section>
								<UpdateIndexAction options={options} />
							</ActionPanel.Section>
						</ActionPanel>
					}
				/>
			))}
		</List>
	);
}
