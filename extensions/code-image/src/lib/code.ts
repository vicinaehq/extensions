/** Snippet normalisation: line endings, tabs, control characters and size limits. */
import { CodeImageError, fmt, MAX_CODE_CHARS, MAX_CODE_LINES } from "./limits";

// C0/C1 controls (except tab and newline), U+FFFE/U+FFFF and lone surrogates would produce invalid XML.
const CONTROL_CHARS =
	/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;

export interface NormalizeOptions {
	tabSize: number;
}

/**
 * Prepare raw clipboard / editor text for highlighting and layout:
 *  - CRLF/CR → LF, BOM removed,
 *  - tabs expanded to the next tab stop (images have no tab rendering),
 *  - invalid characters replaced with U+FFFD so they stay visible,
 *  - trailing whitespace dropped (invisible, but would inflate auto-fit width),
 *  - blank lines at the very start/end trimmed.
 * Indentation and every visible character are preserved.
 */
export function normalizeCode(raw: string, { tabSize }: NormalizeOptions): string {
	let text = raw.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
	text = text.replace(CONTROL_CHARS, "�");
	const lines = text.split("\n").map((line) => expandTabs(line, tabSize).replace(/\s+$/u, ""));
	let start = 0;
	let end = lines.length;
	while (start < end && lines[start] === "") start++;
	while (end > start && lines[end - 1] === "") end--;
	return lines.slice(start, end).join("\n");
}

/** Window title: one line, trimmed, with characters invalid in XML replaced by U+FFFD. */
export function normalizeTitle(raw: string): string {
	return raw.replace(/[\t\n\r]+/g, " ").replace(CONTROL_CHARS, "\ufffd").trim();
}

export function expandTabs(line: string, tabSize: number): string {
	if (!line.includes("\t")) return line;
	let out = "";
	let column = 0;
	for (const ch of line) {
		if (ch === "\t") {
			const spaces = tabSize - (column % tabSize);
			out += " ".repeat(spaces);
			column += spaces;
		} else {
			out += ch;
			column += 1;
		}
	}
	return out;
}

/** Throws a user-facing error when the snippet is too large to render safely. */
export function assertCodeSize(code: string): void {
	if (code.length > MAX_CODE_CHARS) {
		throw new CodeImageError(
			`The snippet has ${fmt(code.length)} characters; the limit is ${fmt(MAX_CODE_CHARS)}. Split it into smaller images.`,
		);
	}
	let lines = 1;
	for (let i = code.indexOf("\n"); i !== -1; i = code.indexOf("\n", i + 1)) lines++;
	if (lines > MAX_CODE_LINES) {
		throw new CodeImageError(
			`The snippet has ${fmt(lines)} lines; the limit is ${fmt(MAX_CODE_LINES)}. Split it into smaller images.`,
		);
	}
}
