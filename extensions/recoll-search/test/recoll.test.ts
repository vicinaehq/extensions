import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { after, before, describe, test } from "node:test";
import { searchedWords, snippetsToMarkdown } from "../src/preview.ts";
import { parseResults, parseSnippets, prepareQuery, RecollError, search, snippets } from "../src/recoll.ts";

const signal = new AbortController().signal;

test("completes only an unfinished last word", () => {
	assert.equal(prepareQuery("school coun", true), "school coun*");
	assert.equal(prepareQuery("school coun", false), "school coun");
	assert.equal(prepareQuery("school ", true), "school ");
	assert.equal(prepareQuery("report ext:pdf", true), "report ext:pdf");
	assert.equal(prepareQuery("a AND", true), "a AND");
	assert.equal(prepareQuery('"annual rep', true), '"annual rep"');
	assert.equal(prepareQuery('"annual report"', true), '"annual report"');
});

test("parses results with missing fields and skips other URL schemes", () => {
	const encode = (...fields: string[]) => fields.map((f) => Buffer.from(f).toString("base64")).join(" ");
	const page = parseResults(
		["Recoll query: Query(x)", "3 results", encode("file:///a b/č.pdf", "01700000000", "10"), encode("http://x", "1", "1"), `${encode("file:///c")}  `].join("\n"),
		50,
	);
	assert.deepEqual(
		page.documents.map((d) => [d.path, d.modified?.getTime() ?? null, d.size, d.position]),
		[["/a b/č.pdf", 1_700_000_000_000, 10, 50], ["/c", null, 0, 52]],
	);
	assert.equal(page.next, null);
});

test("parses snippets", () => {
	assert.deepEqual(parseSnippets("x\nSNIPPETS\n2 : one : two\n0 : three\n/SNIPPETS\n"), [
		{ page: 2, text: "one : two" },
		{ page: 0, text: "three" },
	]);
	assert.deepEqual(parseSnippets("nothing"), []);
});

test("highlights regardless of case and accents, and escapes document text", () => {
	assert.deepEqual(searchedWords('Škola -budget ext:pdf "two words" date:2024'), ["skola", "two", "words"]);
	assert.equal(snippetsToMarkdown([{ page: 3, text: "ŠKOLA #1 *x*" }], "skola"), "*Page 3*\n\n**ŠKOLA** \\#1 \\*x\\*");
});

describe("with Recoll", { skip: spawnSync("recollq", ["-h"]).error && "recollq is not installed" }, () => {
	const root = mkdtempSync(join(tmpdir(), "recoll-search-"));
	const options = { configDir: join(root, "config"), completeLastWord: true, stemming: true };
	const find = async (query: string) => (await search(query, 0, options, signal)).documents.map((d) => basename(d.path)).sort();

	before(() => {
		mkdirSync(join(root, "docs"));
		mkdirSync(join(root, "config"));
		mkdirSync(join(root, "empty"));
		writeFileSync(join(root, "docs", "minutes.txt"), "Minutes of the garden committee. Café budget approved.");
		writeFileSync(join(root, "docs", "plan č. 2.md"), "Garden plan without the word for money.");
		for (let i = 0; i < 60; i++) writeFileSync(join(root, "docs", `bulk${i}.txt`), `Filler number ${i}`);
		writeFileSync(join(root, "config", "recoll.conf"), `topdirs = ${join(root, "docs")}\n`);
		execFileSync("recollindex", ["-c", join(root, "config")], { stdio: "ignore" });
	});
	after(() => rmSync(root, { recursive: true, force: true }));

	test("finds words, prefixes, phrases, accents and exclusions", async () => {
		assert.deepEqual(await find("gard"), ["minutes.txt", "plan č. 2.md"]);
		assert.deepEqual(await find("cafe"), ["minutes.txt"]);
		assert.deepEqual(await find('"garden committee"'), ["minutes.txt"]);
		assert.deepEqual(await find("-budget garden"), ["plan č. 2.md"]);
		assert.deepEqual(await find("nonexistentword"), []);
	});

	test("reports the size and date of the file", async () => {
		const { documents } = await search("committee", 0, options, signal);
		const file = statSync(documents[0].path);
		assert.equal(documents[0].size, file.size);
		assert.equal(documents[0].modified?.getTime(), Math.floor(file.mtimeMs / 1000) * 1000);
	});

	test("loads every page once", async () => {
		const first = await search("filler", 0, options, signal);
		assert.equal(first.documents.length, 50);
		const second = await search("filler", first.next ?? -1, options, signal);
		assert.equal(second.next, null);
		assert.equal(new Set([...first.documents, ...second.documents].map((d) => d.path)).size, 60);
	});

	test("returns the snippets of the requested document", async () => {
		const { documents } = await search("garden", 0, options, signal);
		for (const document of documents) {
			const [snippet] = await snippets(document, "garden", options, signal);
			assert.match(snippet.text, document.path.endsWith(".txt") ? /committee/ : /plan/);
		}
	});

	test("explains a missing index and an unfinished query", async () => {
		const kind = (expected: string) => (e: unknown) => e instanceof RecollError && e.kind === expected;
		await assert.rejects(search("x", 0, { ...options, configDir: join(root, "empty") }, signal), kind("no-index"));
		await assert.rejects(search("x", 0, { ...options, configDir: join(root, "missing") }, signal), kind("no-index"));
		await assert.rejects(search("garden AND", 0, options, signal), kind("bad-query"));
	});

	test("explains that Recoll is not installed", async () => {
		const path = process.env.PATH;
		process.env.PATH = join(root, "empty");
		try {
			await assert.rejects(search("x", 0, options, signal), (e: unknown) => e instanceof RecollError && e.kind === "not-installed");
		} finally {
			process.env.PATH = path;
		}
	});
});
