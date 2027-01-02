import {
	Action,
	ActionPanel,
	Color,
	LaunchProps,
	List,
	showToast,
	Toast,
} from "@vicinae/api";
import { useEffect, useState } from "react";
import { fetchCache, fetchImageDataUri } from "./fetch-data";

const WORDS_URL = "https://api.linku.la/v2/words";

type Arguments = { word?: string };

type Translation = { commentary?: string; definition?: string };

type WordEntry = {
	id?: string;
	word: string;
	image: string;
	see_also?: string[] | string;
	ku_data?: Record<string, number>;
	pu_verbatim?: Record<string, string>;
	translations?: Record<string, Translation> & Translation;
	resources?: { sona_pona?: string; lipamanka_semantic?: string };
	usage?: Record<string, number>;
};

type Dictionary = Record<string, WordEntry>;

type Token = { text: string; quoted: boolean };

export default function Command(props: LaunchProps<{ arguments: Arguments }>) {
	const [searchText, setSearchText] = useState(
		props.arguments?.word ?? props.fallbackText ?? "",
	);
	const [selectedKey, setSelectedKey] = useState<string | null>(null);
	const { data, isLoading } = useDictionary();
	const images = useImageCache(
		selectedKey ? data[selectedKey]?.image : undefined,
	);

	return (
		<List
			isLoading={isLoading}
			isShowingDetail
			searchText={searchText}
			onSearchTextChange={setSearchText}
			onSelectionChange={setSelectedKey}
		>
			{searchEntries(data, searchText).map(([key, item]) => (
				<WordItem
					key={key}
					id={key}
					item={item}
					imageSrc={images[item.image]}
				/>
			))}
		</List>
	);
}

// hooks
function useDictionary() {
	const [data, setData] = useState<Dictionary>({});
	const [isLoading, setIsLoading] = useState(true);

	useEffect(() => {
		let cancelled = false;

		fetchCache<Dictionary>(WORDS_URL)
			.then((res) => {
				if (cancelled) return;
				showToast({ title: "fetched dictionary", style: Toast.Style.Success });
				setData(res);
			})
			.catch(() => {
				if (cancelled) return;
				showToast({
					title: "unable to fetch dictionary",
					style: Toast.Style.Failure,
				});
			})
			.finally(() => {
				if (!cancelled) setIsLoading(false);
			});

		return () => {
			cancelled = true;
		};
	}, []);

	return { data, isLoading };
}

function useImageCache(url?: string) {
	const [images, setImages] = useState<Record<string, string>>({});

	useEffect(() => {
		if (!url || images[url]) return;
		let cancelled = false;

		fetchImageDataUri(url)
			.then((uri) => {
				if (!cancelled) setImages((prev) => ({ ...prev, [url]: uri }));
			})
			.catch(() => {}); // the image is optional

		return () => {
			cancelled = true;
		};
	}, [url, images]);

	return images;
}

// components
function WordItem({
	id,
	item,
	imageSrc,
}: {
	id: string;
	item: WordEntry;
	imageSrc?: string;
}) {
	const title = item.word ?? id;
	const score = getUsageScore(item);
	const usage = describeUsage(score);
	const sonaPona = item.resources?.sona_pona;
	const lipamanka = item.resources?.lipamanka_semantic;

	const metadata = (
		<List.Item.Detail.Metadata>
			<List.Item.Detail.Metadata.TagList title="usage">
				<List.Item.Detail.Metadata.TagList.Item
					text={usage.value}
					color={usage.color}
				/>
				<List.Item.Detail.Metadata.TagList.Item text={`${score}%`} />
			</List.Item.Detail.Metadata.TagList>
			{sonaPona && (
				<List.Item.Detail.Metadata.Link
					title="view in sona pona"
					target={sonaPona}
					text={sonaPona}
				/>
			)}
			{lipamanka && (
				<List.Item.Detail.Metadata.Link
					title="view lsd"
					target={lipamanka}
					text={lipamanka}
				/>
			)}
		</List.Item.Detail.Metadata>
	);

	return (
		<List.Item
			id={id}
			title={title}
			icon={item.image}
			accessories={[{ tag: usage }]}
			detail={
				<List.Item.Detail
					markdown={buildMarkdown(title, item, imageSrc)}
					metadata={metadata}
				/>
			}
			actions={
				<ActionPanel>
					<Action.OpenInBrowser title="open in nimi.li" url={nimiUrl(id)} />
					{sonaPona && (
						<Action.OpenInBrowser title="open in sona pona" url={sonaPona} />
					)}
					{lipamanka && (
						<Action.OpenInBrowser title="view lsd" url={lipamanka} />
					)}
				</ActionPanel>
			}
		/>
	);
}

// search
function tokenize(query: string): Token[] {
	return [...query.matchAll(/"([^"]*)"?|([^\s"]+)/g)]
		.map((m) => ({ text: (m[1] ?? m[2]).trim(), quoted: m[1] !== undefined }))
		.filter((token) => token.text);
}

function searchEntries(
	data: Dictionary,
	searchText: string,
): [string, WordEntry][] {
	const query = searchText.trim().toLowerCase();
	const tokens = tokenize(query);
	const stillTyping = !searchText.endsWith(" ");

	const rankEntry = (key: string, item: WordEntry): number | null => {
		if (!tokens.length) return 0;

		const word = (item.word ?? key).toLowerCase();
		const parts = word.split(/\s+/);
		const definition = (getDefinition(item) ?? "").toLowerCase();

		const matched = tokens.some(({ text, quoted }, i) => {
			if (quoted) return definition.includes(text);
			const isPrefix = stillTyping && i === tokens.length - 1;
			return parts.some((part) =>
				isPrefix ? part.startsWith(text) : part === text,
			);
		});
		if (!matched) return null;

		if (word === query || tokens.some((t) => word === t.text)) return 0;
		if (tokens.some((t) => parts.some((part) => part.startsWith(t.text))))
			return 1;
		if (tokens.some((t) => word.includes(t.text))) return 2;
		return 3;
	};

	return Object.entries(data)
		.flatMap(([key, item]) => {
			const rank = rankEntry(key, item);
			return rank === null
				? []
				: [{ key, item, rank, score: getUsageScore(item) }];
		})
		.sort((a, b) => a.rank - b.rank || b.score - a.score)
		.map(({ key, item }) => [key, item]);
}

// formatting
function getDefinition(item: WordEntry): string | undefined {
	return item.translations?.en?.definition ?? item.translations?.definition;
}

function getUsageScore({ usage = {} }: WordEntry): number {
	const latest = Object.entries(usage)
		.filter(([, score]) => Number.isFinite(score))
		.sort(([a], [b]) => a.localeCompare(b))
		.at(-1);

	return latest?.[1] ?? 0;
}

function describeUsage(score: number): { value: string; color: Color } {
	if (score > 85) return { value: "core", color: Color.Green };
	if (score > 65) return { value: "common", color: Color.Blue };
	if (score > 30) return { value: "uncommon", color: Color.Yellow };
	return { value: "obscure", color: Color.Purple };
}

function nimiUrl(word: string): string {
	return `https://nimi.li/${word}`;
}

function buildMarkdown(
	title: string,
	item: WordEntry,
	imageSrc?: string,
): string {
	const image = imageSrc
		? `<img align="right" src="${imageSrc}" width="48" />`
		: "";

	return [
		`# ${title} ${image}`,
		getDefinition(item) ?? "no definition found",
		seeAlsoSection(item),
		puSection(item),
		kuSection(item),
	]
		.filter(Boolean)
		.join("\n\n");
}

function seeAlsoSection({ see_also = [] }: WordEntry): string {
	const links = [see_also]
		.flat()
		.filter(Boolean)
		.map((word) => `[${word}](${nimiUrl(word)})`);

	return links.length ? `see also: ${links.join(", ")}` : "";
}

function puSection({ pu_verbatim }: WordEntry): string {
	const raw = pu_verbatim?.en;
	if (!raw) return "";

	const lines = raw
		.split("\n")
		.map((line) => line.replace(/^([A-Z]+)\s+/, "> ***($1)*** "))
		.join("  \n");

	return `### pu definition\n\n${lines}`;
}

function kuSection({ ku_data = {} }: WordEntry): string {
	const words = Object.entries(ku_data)
		.sort(([, a], [, b]) => b - a)
		.map(([word, score]) => `${word}<sup>${score}</sup>`);

	return words.length ? `### ku translations\n\n${words.join(" ")}` : "";
}
