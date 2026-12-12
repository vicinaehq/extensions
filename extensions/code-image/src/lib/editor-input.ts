import { fmt, MAX_CODE_CHARS } from "./limits";

type EditorSource = "selection" | "clipboard" | "empty";

interface EditorInput {
	code: string;
	notice?: string;
}

export async function readEditorInput(
	source: EditorSource,
	readSelection: () => Promise<string>,
	readClipboard: () => Promise<string>,
): Promise<EditorInput> {
	if (source === "empty") return { code: "" };
	const selected = source === "selection";
	const read = selected ? readSelection : readClipboard;
	try {
		const code = await read();
		if (code.length > MAX_CODE_CHARS) {
			return { code: "", notice: selected ? `Select at most ${fmt(MAX_CODE_CHARS)} characters and try again.` : undefined };
		}
		if (code.trim()) return { code };
		return { code: "", notice: selected ? "Select some code and try again, or paste it here." : undefined };
	} catch {
		return { code: "", notice: selected ? "Vicinae couldn't read the selection. Paste your code here." : undefined };
	}
}
