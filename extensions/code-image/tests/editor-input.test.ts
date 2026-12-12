import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { readEditorInput } from "../src/lib/editor-input";
import { MAX_CODE_CHARS } from "../src/lib/limits";

describe("editor input", () => {
	it("preserves the selection including indentation without reading clipboard text", async () => {
		const code = "\tconst value = 42;\n  log(value);\n";
		const clipboard = mock.fn(async () => "unrelated");
		assert.deepEqual(await readEditorInput("selection", async () => code, clipboard), { code });
		assert.equal(clipboard.mock.callCount(), 0);
	});

	it("opens blank with guidance for empty, inaccessible or oversized selections", async () => {
		const clipboard = mock.fn(async () => "unrelated");
		for (const read of [
			async () => "  \n",
			async () => Promise.reject(new Error("unsupported")),
			async () => "x".repeat(MAX_CODE_CHARS + 1),
		]) {
			const input = await readEditorInput("selection", read, clipboard);
			assert.equal(input.code, "");
			assert.ok(input.notice);
		}
		assert.equal(clipboard.mock.callCount(), 0);
	});

	it("honours clipboard prefill in the original editor without reading a selection", async () => {
		const selection = mock.fn(async () => "selected");
		const clipboard = mock.fn(async () => "copied");
		assert.deepEqual(await readEditorInput("empty", selection, clipboard), { code: "" });
		assert.equal(clipboard.mock.callCount(), 0);
		assert.deepEqual(await readEditorInput("clipboard", selection, clipboard), { code: "copied" });
		assert.equal(selection.mock.callCount(), 0);
	});
});
