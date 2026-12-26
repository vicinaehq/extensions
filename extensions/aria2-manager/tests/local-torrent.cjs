const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const net = require("node:net");
const { once } = require("node:events");
const { spawn } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const { setTimeout: sleep } = require("node:timers/promises");
const { Aria2 } = require(path.join(process.env.ARIA_TEST_BUILD, "aria2.js"));
const { trashOwnedFiles } = require(
	path.join(process.env.ARIA_TEST_BUILD, "safe-files.js"),
);

test("local aria2 torrent with no peers, trackers or DHT", async (t) => {
	const dir = fs.mkdtempSync(
		path.join(require("node:os").tmpdir(), "local-torrent-"),
	);
	t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
	const server = net.createServer().listen(0, "127.0.0.1");
	await once(server, "listening");
	const port = server.address().port;
	await new Promise((resolve) => server.close(resolve));
	const secret = randomUUID();
	const rpc = new Aria2(port, secret, dir);
	const daemon = spawn(
		"aria2c",
		[
			"--no-conf",
			"--enable-rpc",
			"--rpc-listen-port=" + port,
			"--rpc-secret=" + secret,
			"--dir=" + dir,
			"--enable-dht=false",
			"--enable-dht6=false",
			"--enable-peer-exchange=false",
			"--bt-enable-lpd=false",
			"--interface=127.0.0.1",
			"--file-allocation=none",
		],
		{ cwd: dir },
	);
	t.after(async () => {
		if (daemon.exitCode === null) {
			daemon.kill("SIGKILL");
			await once(daemon, "exit");
		}
	});
	for (let i = 0; i < 50; i++) {
		try {
			await rpc.call("getVersion");
			break;
		} catch {
			await sleep(100);
		}
	}
	const magnet = await rpc.call(
		"addUri",
		["magnet:?xt=urn:btih:0123456789012345678901234567890123456789"],
		{ pause: "true" },
	);
	const [metadata] = await rpc.list();
	assert.equal(metadata.id, magnet);
	assert.equal(metadata.resolvingTorrent, true);
	assert.equal(metadata.rowId, "bt:0123456789012345678901234567890123456789");
	await rpc.remove(magnet);
	const torrent =
		"d4:infod5:filesld6:lengthi100e4:pathl3:oneeed6:lengthi100e4:pathl3:twoeee4:name4:pack12:piece lengthi16384e6:pieces20:012345678901234567897:privatei1eee";
	const addTorrent = () =>
		rpc.call("addTorrent", Buffer.from(torrent).toString("base64"), [], {
			pause: "true",
			"rpc-save-upload-metadata": "false",
		});
	const gid = await addTorrent();
	const [paused] = await rpc.list();
	assert.equal(paused.id, gid);
	assert.match(paused.rowId, /^bt:/);
	assert.equal(paused.state, "paused");
	assert.equal(paused.fileCount, 2);
	assert.equal(!!paused.resolvingTorrent, false);
	await rpc.applySelection(gid, ["1"]);
	assert.deepEqual(
		(await rpc.files(gid)).map((f) => f.selected),
		[true, false],
	);
	await rpc.pause(gid);
	await rpc.resume(gid);
	await rpc.applySelection(gid, ["1", "2"]);
	fs.mkdirSync(path.join(dir, "pack"), { recursive: true });
	fs.appendFileSync(path.join(dir, "pack", "one"), "abc");
	await rpc.pause(gid);
	const reopened = new Aria2(port, secret, dir);
	assert.equal((await reopened.list())[0].state, "paused");
	const control = path.join(dir, "pack.aria2");
	if (!fs.existsSync(control)) fs.writeFileSync(control, "control");
	await assert.rejects(
		reopened.remove(gid, async () => {
			throw Error("Trash full");
		}),
		/Trash full/,
	);
	assert.equal((await reopened.list())[0].state, "paused");
	assert.ok(fs.existsSync(control));
	assert.ok(fs.existsSync(path.join(dir, "pack", "one")));
	await reopened.remove(gid, async (d) => {
		assert.equal(d.path, path.join(dir, "pack"));
		await trashOwnedFiles(
			dir,
			d.files,
			[],
			async (files) => {
				for (const f of files)
					fs.renameSync(f, path.join(dir, "trash-" + path.basename(f)));
			},
			d.path,
		);
	});
	assert(!fs.existsSync(path.join(dir, "pack")));
	assert(!fs.existsSync(path.join(dir, "pack.aria2")));
	assert.equal((await rpc.list()).length, 0);
	// A running transfer must also pause before the files are moved.
	const active = await addTorrent();
	await rpc.resume(active);
	const payload = path.join(dir, "pack", "two");
	fs.mkdirSync(path.dirname(payload), { recursive: true });
	fs.appendFileSync(payload, "partial");
	await rpc.remove(active, async (d) => {
		assert.equal((await rpc.list())[0].state, "paused");
		await trashOwnedFiles(
			dir,
			d.files,
			[],
			async (files) => {
				for (const f of files)
					fs.renameSync(f, path.join(dir, "second-trash-" + path.basename(f)));
			},
			d.path,
		);
	});
	assert(!fs.existsSync(payload));
	assert(!fs.existsSync(control));
	const keep = await addTorrent();
	fs.mkdirSync(path.dirname(payload), { recursive: true });
	fs.writeFileSync(payload, "keep");
	await reopened.remove(keep);
	assert.equal(fs.readFileSync(payload, "utf8"), "keep");
	assert.equal((await rpc.list()).length, 0);

	// Hold the metadata response open to observe both sides of the HTTP handoff.
	const http = require("node:http").createServer().listen(0, "127.0.0.1");
	await once(http, "listening");
	t.after(() => http.close());
	const request = once(http, "request", { signal: AbortSignal.timeout(5000) });
	const url = `http://127.0.0.1:${http.address().port}/demo.torrent?download=1`;
	const parent = await rpc.add(url, path.join(dir, "http-test"), true);
	const [, response] = await request;
	const [before] = await rpc.list();
	response.writeHead(200, { "Content-Type": "application/x-bittorrent" });
	response.end(torrent);
	for (let i = 0; i < 60; i++) {
		const [after] = await rpc.list();
		if (after?.state === "paused") {
			assert.equal(before.id, parent);
			assert.equal(before.resolvingTorrent, true);
			assert.notEqual(after.id, parent);
			assert.equal(after.fileCount, 2);
			assert.equal((await rpc.files(after.id)).length, 2);
			assert.equal(before.rowId ?? before.id, after.rowId ?? after.id);
			assert.equal(after.awaitingFirstStart, true);
			await reopened.resume(after.id);
			await reopened.pause(after.id);
			const [again] = await new Aria2(port, secret, dir).list();
			assert.equal(again.completed, 0);
			assert.ok(!again.awaitingFirstStart);
			return;
		}
		await sleep(50);
	}
	assert.fail("No paused HTTP torrent");
});
