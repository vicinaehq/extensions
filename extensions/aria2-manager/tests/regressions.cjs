const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "aria2-manager-tests-"));
const bin = path.join(tmp, "bin");
fs.mkdirSync(bin);
fs.writeFileSync(
	path.join(bin, "yt-dlp"),
	`#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
const name = args[args.indexOf('-o')+1].replace('%(title).120B','Example').replace('%(title).150B','Example').replace('%(id)s','abc').replace('%(ext)s','mp4');
const file = path.join(args[args.indexOf('-P')+1], name);
fs.appendFileSync(file+'.part', 'data');
process.stdout.write('VXTITLE|Example\\n[download] Destination: '+file+'\\n');
process.on('SIGTERM', () => setTimeout(() => process.exit(143), 350));
setInterval(() => process.stdout.write('VXPROG|1|100|1|av1|none\\n'), 100);
`,
	{ mode: 0o755 },
);
process.env.PATH = bin + path.delimiter + process.env.PATH;
const build = process.env.ARIA_TEST_BUILD;
const video = require(path.join(build, "ytdlp.js"));
const { Aria2 } = require(path.join(build, "aria2.js"));
const { acquireMutation } = require(path.join(build, "mutation.js"));
const { safeTrashPaths, pruneEmptyParents, trashOwnedFiles } = require(
	path.join(build, "safe-files.js"),
);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn) {
	for (let i = 0; i < 100; i++) {
		if (await fn()) return;
		await sleep(30);
	}
	throw Error("Timed out");
}
const state = path.join(tmp, "state"),
	dest = path.join(tmp, "downloads");
const link = "https://www.youtube.com/watch?v=abc";
function list() {
	return video.listVideos(state);
}
function pid(id) {
	return JSON.parse(fs.readFileSync(path.join(state, id + ".json"), "utf8"))
		.pid;
}
test("duplicate URL aliases, separate quality outputs, quick pause/resume, and delete isolation", async () => {
	try {
		video.addVideo(state, link, dest, "best");
		assert.throws(
			() => video.addVideo(state, "https://youtu.be/abc?si=xyz", dest, "best"),
			/already/,
		);
		const first = (await list())[0].id;
		video.addVideo(state, link, dest, "720p");
		const second = (await list()).find((d) => d.id !== first).id;
		await until(
			async () =>
				fs.readdirSync(dest).filter((f) => f.endsWith(".part")).length === 2 &&
				(await list()).every((d) => d.files.length),
		);
		const oldPid = pid(first);
		const stopping = video.pauseVideo(state, first);
		await assert.rejects(video.resumeVideo(state, first), /in progress/);
		await stopping;
		assert.equal((await list()).find((d) => d.id === first).state, "paused");
		await video.resumeVideo(state, first);
		assert.notEqual(pid(first), oldPid);
		await until(
			async () =>
				(await list()).find((d) => d.id === first)?.state === "active",
		);
		await video.removeVideo(state, first, async (paths) => {
			assert.ok(paths.some((p) => p.includes(first)));
			assert.ok(paths.every((p) => !p.includes(second)));
			for (const p of paths) fs.rmSync(p, { force: true });
		});
		assert.equal((await list()).length, 1);
		assert.ok(
			fs
				.readdirSync(dest)
				.some((p) => p.includes(second) && p.endsWith(".part")),
		);
		assert.equal((await list())[0].state, "active");
	} finally {
		for (const d of await list()) await video.removeVideo(state, d.id);
	}
});

test("legacy shared file cannot be trashed; remove from list still works", async () => {
	const shared = path.join(dest, "legacy.mp4");
	fs.writeFileSync(shared, "keep");
	for (const id of ["old1", "old2"]) {
		fs.writeFileSync(
			path.join(state, id + ".json"),
			JSON.stringify({
				id,
				url: link,
				dir: dest,
				quality: "best",
				pid: 0,
				paused: true,
			}),
		);
		fs.writeFileSync(
			path.join(state, id + ".log"),
			`[download] Destination: ${shared}\n`,
		);
	}
	await assert.rejects(
		video.removeVideo(state, "old1", async () => assert.fail("must not trash")),
		/share|use these files/,
	);
	await video.removeVideo(state, "old1");
	assert.ok(fs.existsSync(shared));
	await video.removeVideo(state, "old2", async (paths) => {
		assert.ok(paths.includes(shared));
	});
});

test("torrent stop before trash for active, waiting, paused and complete", async () => {
	for (const initial of ["active", "waiting", "paused", "complete"]) {
		const a = new Aria2(0, "");
		let status = initial,
			polls = 0;
		const calls = [];
		const task = () => ({
			gid: "torrent",
			status,
			dir: dest,
			totalLength: "1",
			completedLength: "0",
			downloadSpeed: "0",
			bittorrent: { info: { name: "pack" } },
			files: [
				{ path: path.join(dest, "pack", "one"), uris: [] },
				{ path: path.join(dest, "pack", "two"), uris: [] },
			],
		});
		a.call = async (method, ...args) => {
			calls.push(method);
			if (method === "forcePause") {
				status = "paused";
				return "torrent";
			}
			if (method === "forceRemove") {
				polls = 2;
				return "torrent";
			}
			if (method === "tellStatus") {
				if (polls && --polls === 0) status = "removed";
				return task();
			}
			if (method === "removeDownloadResult") return "OK";
			throw Error(method);
		};
		await a.remove("torrent", async (d) => {
			calls.push("trash");
			assert.ok(["paused", "complete"].includes(status));
			assert.ok(d.files.includes(path.join(dest, "pack", "one")));
			assert.ok(!d.files.includes(path.join(dest, "pack")));
		});
		assert.ok(calls.indexOf("trash") < calls.indexOf("removeDownloadResult"));
		assert.equal(calls.includes("forceRemove"), initial !== "complete");
		if (initial !== "complete")
			assert.ok(calls.indexOf("trash") < calls.indexOf("forceRemove"));
	}
});

test("RPC failure and metadata replacement never call trash", async () => {
	const a = new Aria2(0, "");
	a.call = async (method) => {
		if (method === "tellStatus") return { status: "active" };
		throw Error("RPC unavailable");
	};
	await assert.rejects(
		a.remove("gid", async () => assert.fail("must not trash")),
		/RPC unavailable/,
	);
	a.call = async () => ({ status: "complete", followedBy: ["actual"] });
	await assert.rejects(
		a.remove("gid", async () => assert.fail("must not trash")),
		/metadata/,
	);
});

test("trash path guard excludes directory, sibling, symlink and duplicate", () => {
	const root = path.join(tmp, "guard");
	fs.mkdirSync(root);
	const file = path.join(root, "file");
	fs.writeFileSync(file, "x");
	const outside = path.join(tmp, "outside");
	fs.writeFileSync(outside, "x");
	fs.symlinkSync(outside, path.join(root, "symlink"));
	assert.deepEqual(
		safeTrashPaths(root, [
			root,
			file,
			file,
			outside,
			path.join(root, "symlink"),
		]),
		[file],
	);
});

test("cross-process exclusion and dead-owner recovery", () => {
	const dir = path.join(tmp, "locks");
	const release = acquireMutation(dir, "test");
	const code = `const {acquireMutation}=require(${JSON.stringify(path.join(build, "mutation.js"))});try{acquireMutation(${JSON.stringify(dir)},'test');process.exit(0)}catch{process.exit(3)}`;
	assert.equal(spawnSync(process.execPath, ["-e", code]).status, 3);
	release();
	assert.equal(spawnSync(process.execPath, ["-e", code]).status, 0);
	const recovered = acquireMutation(dir, "test");
	recovered();
});

test("torrent pause and resume await actual transitions; repeat requests are idempotent", async () => {
	const a = new Aria2(0, "");
	let status = "active",
		next,
		polls = 0;
	const calls = [];
	a.call = async (method, ...args) => {
		calls.push(method);
		if (method === "tellStatus") {
			if (polls && --polls === 0) status = next;
			return { status };
		}
		if (method === "forcePause") {
			next = "paused";
			polls = 3;
			return "gid";
		}
		if (method === "unpause") {
			next = "waiting";
			polls = 3;
			return "gid";
		}
		if (method === "changeOption") {
			assert.equal(status, "paused");
			return "OK";
		}
		throw Error(method);
	};
	await a.pause("gid");
	assert.equal(status, "paused");
	await a.pause("gid");
	assert.equal(calls.filter((x) => x === "forcePause").length, 1);
	await a.resume("gid");
	assert.equal(status, "waiting");
	await a.resume("gid");
	assert.equal(calls.filter((x) => x === "unpause").length, 1);
	status = "active";
	await a.applySelection("gid", ["1"]);
	assert.equal(status, "waiting");
	assert.ok(
		calls.lastIndexOf("forcePause") < calls.lastIndexOf("changeOption"),
	);
	assert.ok(calls.lastIndexOf("changeOption") < calls.lastIndexOf("unpause"));
});

test("remove only empty torrent directories and retain unrelated files, root and symlinks", () => {
	const root = path.join(tmp, "prune");
	fs.mkdirSync(path.join(root, "empty", "nested"), { recursive: true });
	fs.mkdirSync(path.join(root, "keep", "nested"), { recursive: true });
	fs.writeFileSync(path.join(root, "keep", "unrelated.txt"), "keep");
	const outside = path.join(tmp, "outside-empty");
	fs.mkdirSync(outside);
	fs.symlinkSync(outside, path.join(root, "link"));
	pruneEmptyParents(root, [
		path.join(root, "empty", "nested", "file"),
		path.join(root, "keep", "nested", "file"),
		path.join(root, "link", "file"),
		path.join(outside, "file"),
	]);
	assert.ok(!fs.existsSync(path.join(root, "empty")));
	assert.ok(!fs.existsSync(path.join(root, "keep", "nested")));
	assert.ok(fs.existsSync(path.join(root, "keep", "unrelated.txt")));
	assert.ok(fs.existsSync(root));
	assert.ok(fs.existsSync(outside));
	assert.ok(fs.lstatSync(path.join(root, "link")).isSymbolicLink());
});

test("trash failures keep the record and never remove unrelated files; successful cleanup removes empty root", async () => {
	const root = path.join(tmp, "trash"),
		folder = path.join(root, "torrent"),
		file = path.join(folder, "payload"),
		unrelated = path.join(folder, "other");
	fs.mkdirSync(folder, { recursive: true });
	fs.writeFileSync(file, "payload");
	await assert.rejects(
		trashOwnedFiles(root, [file], [], async () => {}, folder),
		/could not be moved/,
	);
	assert.ok(fs.existsSync(file));
	fs.writeFileSync(unrelated, "keep");
	const fakeTrash = async (paths) => {
		for (const p of paths) fs.unlinkSync(p);
	};
	await assert.rejects(
		trashOwnedFiles(root, [file], [], fakeTrash, folder),
		/remaining or unrelated/,
	);
	assert.ok(fs.existsSync(unrelated));
	assert.ok(!fs.existsSync(file));
	fs.unlinkSync(unrelated);
	await trashOwnedFiles(root, [file], [], fakeTrash, folder);
	assert.ok(!fs.existsSync(folder));
	assert.ok(fs.existsSync(root));
});

test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test("all video fallback formats respect the selected resolution", () => {
	for (const quality of ["720p", "1080p"]) {
		const limit = "[height<=" + quality.slice(0, -1) + "]";
		assert.equal(
			video.formatArgs(quality, true)[1],
			"bv*" + limit + "+ba/b" + limit,
		);
		assert.equal(video.formatArgs(quality, false)[1], "b" + limit);
	}
});

test("failed Trash keeps the stopped torrent and only targets the root control file", async () => {
	const a = new Aria2(0, "");
	const root = path.join(dest, "folder");
	const task = {
		gid: "gid",
		dir: dest,
		status: "removed",
		bittorrent: {},
		files: ["a", "b"].map((name) => ({
			path: path.join(root, name),
			uris: [],
		})),
	};
	a.call = async (method) => {
		assert.equal(method, "tellStatus");
		return task;
	};
	await assert.rejects(
		a.remove("gid", async (d) => {
			assert.deepEqual(d.files, [
				path.join(root, "a"),
				path.join(root, "b"),
				root + ".aria2",
			]);
			throw Error("Trash full");
		}),
		/Trash full/,
	);
});

test("magnet handoff preserves the list row and targets the new RPC task", async () => {
	const client = new Aria2(0, "");
	const metadata = {
		gid: "meta",
		status: "active",
		infoHash: "same",
		dir: dest,
		files: [{ path: "[METADATA]demo", uris: [] }],
	};
	const torrent = {
		...metadata,
		gid: "payload",
		status: "paused",
		bittorrent: { info: { name: "demo" } },
		files: ["a", "b"].map((name) => ({
			path: path.join(dest, "demo", name),
			uris: [],
		})),
	};
	let queues = [[[metadata]], [[]], [[]]];
	client.rpc = async (method) => {
		assert.equal(method, "system.multicall");
		return queues;
	};
	const [before] = await client.list();
	assert.equal(before.resolvingTorrent, true);
	queues = [[[]], [[torrent]], [[{ ...metadata, followedBy: ["payload"] }]]];
	const rows = await client.list();
	assert.equal(rows.length, 1);
	assert.equal(rows[0].id, "payload");
	assert.equal(rows[0].rowId, before.rowId);
	assert.ok(before.rowId);
	assert.equal(rows[0].fileCount, 2);
	assert.equal(rows[0].path, path.join(dest, "demo"));
	queues = [
		[[]],
		[[torrent]],
		[[{ ...torrent, gid: "old", status: "complete" }]],
	];
	const both = await client.list();
	assert.equal(new Set(both.map((d) => d.rowId ?? d.id)).size, 2);
});

test("video progress preserves split lines and resets when the worker changes", async () => {
	const dir = fs.mkdtempSync(path.join(tmp, "log-"));
	const file = path.join(dir, "test.log");
	const save = (pid) =>
		fs.writeFileSync(
			path.join(dir, "test.json"),
			JSON.stringify({
				id: "test",
				dir,
				url: link,
				quality: "best",
				paused: true,
				pid,
			}),
		);
	save(1);
	fs.writeFileSync(file, "VXTITLE|Example\nVXPROG|1|50|1|av1|none\nVXPROG|2");
	const read = async () => (await video.listVideos(dir))[0];
	assert.equal((await read()).completed, 1);
	fs.appendFileSync(file, "0|50|1|av1|none\n");
	assert.equal((await read()).completed, 20);
	assert.equal((await read()).name, "Example");
	save(2);
	fs.writeFileSync(file, "VXTITLE|Second\nVXEXIT|0\n");
	assert.equal((await read()).completed, 0);
	assert.equal((await read()).state, "complete");
});

test("audio without ffmpeg never falls back to a combined video", () => {
	assert.deepEqual(video.formatArgs("audio", false), ["-f", "ba[ext=m4a]/ba"]);
	assert.ok(video.formatArgs("audio", true).includes("-x"));
});

test("video cleanup ignores unrelated paths in progress output", async () => {
	const dir = fs.mkdtempSync(path.join(tmp, "owned-"));
	const job = {
		id: "owned",
		outputId: "owned",
		dir,
		url: link,
		quality: "720p",
		pid: 0,
		paused: true,
	};
	const other = path.join(dir, "other.mp4");
	const own = path.join(dir, "title [720p-owned].mp4.part");
	fs.writeFileSync(other, "keep");
	fs.writeFileSync(own, "partial");
	fs.writeFileSync(path.join(dir, "owned.json"), JSON.stringify(job));
	fs.writeFileSync(path.join(dir, "owned.log"), `VXFILE|${other}\n`);
	const [row] = await video.listVideos(dir);
	assert.equal(row.path, undefined);
	assert.deepEqual(row.files, []);
	await video.removeVideo(dir, job.id, async (paths) =>
		assert.deepEqual(paths, [own]),
	);
});

test("direct torrent URL keeps the same row without merging unrelated downloads", async () => {
	const rpc = new Aria2(0, "");
	const parent = {
		gid: "http",
		status: "active",
		dir: dest,
		files: [
			{
				path: "",
				uris: [{ uri: "https://example.org/Sintel.TORRENT?download=1" }],
			},
		],
	};
	const file = {
		...parent,
		gid: "archive",
		files: [
			{
				path: "",
				uris: [{ uri: "https://example.org/file.zip?src=demo.torrent" }],
			},
		],
	};
	const payload = {
		gid: "torrent",
		status: "paused",
		dir: dest,
		infoHash: "abc",
		following: "http",
		bittorrent: { info: { name: "demo" } },
		files: ["one", "two"].map((name) => ({
			path: path.join(dest, "demo", name),
			uris: [],
		})),
	};
	let queues = [[[parent, file]], [[]], [[]]];
	rpc.rpc = async () => queues;
	const [before, ordinary] = await rpc.list();
	assert.equal(before.resolvingTorrent, true);
	assert.ok(!ordinary.resolvingTorrent);
	queues = [
		[[file]],
		[[payload]],
		[[{ ...parent, status: "complete", followedBy: ["torrent"] }]],
	];
	const rows = await rpc.list();
	assert.equal(rows.length, 2);
	assert.equal(rows[1].rowId, before.id);
	assert.equal(rows[1].id, "torrent");
	assert.equal(rows[1].state, "paused");
	assert.equal(rows[1].fileCount, 2);
});

test("first-start label is per torrent and never resets a partial selection", async () => {
	const dir = fs.mkdtempSync(path.join(tmp, "first-start-"));
	const rpc = new Aria2(0, "", dir);
	const parent = "0123456789abcdef";
	const child = {
		gid: "abcdef0123456789",
		following: parent,
		status: "paused",
		dir,
		completedLength: "0",
		bittorrent: { info: { name: "demo" } },
		files: ["one", "two"].map((name) => ({
			path: path.join(dir, "demo", name),
			uris: [],
			selected: "true",
		})),
	};
	rpc.rpc = async (method, params) => {
		if (method === "aria2.addUri") return parent;
		if (method === "system.multicall") return [[[]], [[child]], [[]]];
		if (method === "aria2.tellStatus") return child;
		if (method === "aria2.changeOption") {
			child.files[1].selected = "false";
			return "OK";
		}
		if (method === "aria2.unpause") {
			child.status = "active";
			return child.gid;
		}
		if (method === "aria2.forcePause") {
			child.status = "paused";
			return child.gid;
		}
		throw Error(method);
	};
	const first = async () => Boolean((await rpc.list())[0].awaitingFirstStart);
	assert.equal(await first(), false);
	await rpc.add("magnet:?xt=urn:btih:" + "a".repeat(40), dir, true);
	assert.equal(await first(), true);
	child.files[1].selected = "false";
	assert.equal(await first(), false);
	await rpc.applySelection(child.gid, ["1"]);
	await rpc.pause(child.gid);
	assert.equal(await first(), false);
	await rpc.resume(child.gid);
	assert.equal(child.files[1].selected, "false");
	child.files[1].selected = "true";
	await rpc.pause(child.gid);
	assert.equal(await first(), false);
});

test(
	"a live worker owns its lock until termination even with an old mtime",
	{
		skip: process.platform !== "linux" || !fs.existsSync("/proc/thread-self"),
		timeout: 5000,
	},
	async (t) => {
		const { Worker } = require("node:worker_threads");
		const dir = path.join(tmp, "worker-lock");
		const worker = new Worker(
			`
 const {workerData, parentPort}=require("node:worker_threads");
 require(workerData.module).acquireMutation(workerData.dir,"downloads");
 parentPort.postMessage(process.pid);
 Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0);
 `,
			{
				eval: true,
				workerData: { dir, module: path.join(build, "mutation.js") },
			},
		);
		t.after(() => worker.terminate());
		const [pid] = await require("node:events").once(worker, "message");
		assert.equal(pid, process.pid);
		const lock = path.join(dir, ".downloads.lock");
		const [owner] = fs.readdirSync(lock);
		fs.utimesSync(path.join(lock, owner), 1, 1);
		assert.throws(() => acquireMutation(dir, "downloads"), /in progress/);
		await worker.terminate();
		await until(() => {
			try {
				const release = acquireMutation(dir, "downloads");
				release();
				return true;
			} catch (e) {
				if (!e.message.includes("in progress")) throw e;
				return false;
			}
		});
	},
);
