import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Aria2 } from "./aria2";
import { findBinary, PATH_ENV } from "./system";

export interface DaemonOptions {
	stateDir: string;
	downloadDir: string;
	port: number;
	maxConcurrent: number;
}

/** The secret is generated once and shared with aria2 through a private config file. */
function loadSecret(stateDir: string): string {
	const file = join(stateDir, "rpc-secret");
	if (!existsSync(file)) {
		try {
			writeFileSync(file, randomBytes(24).toString("hex"), {
				mode: 0o600,
				flag: "wx",
			});
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
		}
	}
	const secret = readFileSync(file, "utf8").trim();
	if (!secret)
		throw new Error(
			"The aria2 RPC secret is empty. Check the extension support folder.",
		);
	return secret;
}

async function isUp(client: Aria2): Promise<boolean> {
	try {
		await client.call("getVersion");
		return true;
	} catch {
		return false;
	}
}

/** Returns a client for our own aria2 daemon, starting it when needed. */
export async function connect(options: DaemonOptions): Promise<Aria2> {
	const { stateDir, downloadDir, port, maxConcurrent } = options;
	if (!Number.isInteger(port) || port < 1024 || port > 65535)
		throw new Error(
			"Choose an RPC port between 1024 and 65535 in Preferences.",
		);
	mkdirSync(stateDir, { recursive: true, mode: 0o700 });
	const secret = loadSecret(stateDir);
	const client = new Aria2(port, secret, stateDir);
	if (await isUp(client)) return client;

	const binary = findBinary("aria2c");
	if (!binary)
		throw new Error("aria2c is not installed. Install the 'aria2' package.");

	const session = join(stateDir, "session.txt");
	const config = join(stateDir, "aria2.conf");
	writeFileSync(session, "", { flag: "a", mode: 0o600 });
	writeFileSync(config, `rpc-secret=${secret}\n`, { mode: 0o600 });
	mkdirSync(downloadDir, { recursive: true });

	const daemon = spawn(
		binary,
		[
			`--conf-path=${config}`,
			"--enable-rpc=true",
			"--rpc-listen-all=false",
			`--rpc-listen-port=${port}`,
			"--rpc-allow-origin-all=false",
			"--check-certificate=true",
			`--dir=${downloadDir}`,
			`--input-file=${session}`,
			`--save-session=${session}`,
			"--save-session-interval=10",
			"--continue=true",
			"--auto-file-renaming=true",
			"--max-connection-per-server=16",
			"--split=16",
			"--min-split-size=1M",
			`--max-concurrent-downloads=${maxConcurrent}`,
			"--file-allocation=none",
		],
		{
			detached: true,
			stdio: "ignore",
			env: { ...process.env, PATH: PATH_ENV },
		},
	);
	let spawnError: Error | undefined;
	daemon.on("error", (error) => {
		spawnError = error;
	});
	daemon.unref();

	for (let attempt = 0; attempt < 30; attempt++) {
		await new Promise((resolve) => setTimeout(resolve, 100));
		if (spawnError) throw spawnError;
		if (await isUp(client)) return client;
	}
	throw new Error(`Could not start aria2c. Is port ${port} already in use?`);
}
