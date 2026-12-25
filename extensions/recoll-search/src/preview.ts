import type { Snippet } from "./recoll";

/** Recoll ignores case and accents by default, so highlighting has to do the same. */
const fold = (word: string) => word.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const escapeMarkdown = (text: string) => text.replace(/[\\`*_{}[\]()#+\-.!|<>~&$]/g, "\\$&");

/** The words to highlight: no exclusions (-word), fields (ext:pdf) or operators. */
export function searchedWords(query: string): string[] {
	return query
		.replace(/(^|\s)-("[^"]*"?|\S+)/g, " ")
		.replace(/\b\w+(?::|[<>]=?)("[^"]*"?|\S+)/g, " ")
		.split(/[^\p{L}\p{M}\p{N}]+/u)
		.filter((word) => word.length > 1 && word !== "AND" && word !== "OR")
		.map(fold);
}

export function snippetsToMarkdown(snippets: Snippet[], query: string): string {
	const words = searchedWords(query);
	return snippets
		.map(({ page, text }) => {
			const highlighted = text
				.split(/([\p{L}\p{M}\p{N}]+)/u)
				.map((part, index) => {
					const isWord = index % 2 === 1;
					return isWord && words.some((word) => fold(part).startsWith(word)) ? `**${part}**` : escapeMarkdown(part);
				})
				.join("");
			return page > 0 ? `*Page ${page}*\n\n${highlighted}` : highlighted;
		})
		.join("\n\n---\n\n");
}
