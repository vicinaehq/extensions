// Generate src/keycodes.json: QMK keycode names by numeric value.
//
// Source: QMK's keycode specification (data/constants/keycodes/*.hjson) at a pinned commit.
// Only the interface facts are taken -- each code's value, its QMK name and its shortest alias --
// so the keyboard's numbers can be named. The specification's label text is not used; the
// legends drawn on keys are written in src/legends.ts.
//
// The spec is versioned in increments (keycodes_0.0.1*.hjson, 0.0.2*, ...), each adding,
// replacing or deleting codes. They are merged in order. A code a later version deletes keeps
// its old name, since a keyboard on older firmware can still send it.
//
// Usage: npm run gen-keycodes   (needs network access to GitHub)

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Hjson from "hjson";

const QMK_COMMIT = "8994cbebf5784968a835ca128e154bf2ea82a5c5";
const DIR = "data/constants/keycodes";
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src", "keycodes.json");

async function get(url) {
	const r = await fetch(url, { headers: { "User-Agent": "vicinae-vial-gen-keycodes" } });
	if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
	return r;
}

const listing = await (await get(`https://api.github.com/repos/qmk/qmk_firmware/contents/${DIR}?ref=${QMK_COMMIT}`)).json();
const files = listing
	.map((f) => f.name)
	.filter((n) => /^keycodes_\d+\.\d+\.\d+(_[a-z_]+)?\.hjson$/.test(n))
	.map((n) => {
		const [, v, part] = n.match(/^keycodes_(\d+\.\d+\.\d+)(_[a-z_]+)?\.hjson$/);
		return { n, v: v.split(".").map(Number), part: part ?? "" };
	})
	// Ascending version; within a version the base file first, then its parts.
	.sort((a, b) => a.v[0] - b.v[0] || a.v[1] - b.v[1] || a.v[2] - b.v[2] || a.part.localeCompare(b.part));

// Merged as QMK's own tooling does: each fragment type (the base file, "_basic", "_magic", ...)
// across versions in order, where "!delete!" removes a code and a "!reset!" key clears that
// fragment's earlier codes; then the fragments are combined, base first.
const entryOf = (entry) => {
	const names = [entry.key, ...(entry.aliases ?? []).filter((a) => !a.startsWith("!"))]; // "!reset!" marks a list reset
	const short = names.reduce((a, b) => (b.length < a.length ? b : a));
	return short === entry.key ? { key: entry.key } : { key: entry.key, short };
};
const fragments = new Map(); // fragment -> Map(value -> entry)
const everSeen = new Map(); // value -> last entry, for codes later deleted
for (const f of files) {
	const text = await (await get(`https://raw.githubusercontent.com/qmk/qmk_firmware/${QMK_COMMIT}/${DIR}/${f.n}`)).text();
	const spec = Hjson.parse(text);
	const kc = spec.keycodes ?? {};
	if (!fragments.has(f.part) || "!reset!" in kc) fragments.set(f.part, new Map());
	const frag = fragments.get(f.part);
	for (const [hex, entry] of Object.entries(kc)) {
		if (hex === "!reset!") continue;
		const value = parseInt(hex, 16);
		if (entry === "!delete!") {
			frag.delete(value);
			continue;
		}
		frag.set(value, entryOf(entry));
		everSeen.set(value, entryOf(entry));
	}
}
const codes = new Map();
for (const part of ["", ...[...fragments.keys()].filter((p) => p !== "")]) for (const [v, e] of fragments.get(part) ?? []) codes.set(v, e);
let fallbacks = 0;
for (const [v, e] of everSeen) if (!codes.has(v)) (codes.set(v, e), fallbacks++);

const out = {
	source: `QMK keycode specification, qmk/qmk_firmware ${QMK_COMMIT} (names and values only)`,
	codes: Object.fromEntries([...codes].sort((a, b) => a[0] - b[0]).map(([v, e]) => [`0x${v.toString(16).toUpperCase().padStart(4, "0")}`, e])),
};
fs.writeFileSync(OUT, JSON.stringify(out, null, 0) + "\n");
console.log(`${codes.size} keycodes (${fallbacks} kept from older spec versions) from ${files.length} spec files -> ${path.relative(process.cwd(), OUT)}`);
