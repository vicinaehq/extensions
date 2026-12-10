/**
 * Copy PNG bytes to the system clipboard as real image data (image/png).
 *
 * Vicinae's Clipboard API (0.31) only accepts text, HTML or file URLs, so
 * pasting into chat apps or editors would not yield an image. We use the
 * platform's own tools instead: wl-copy (Wayland) or xclip (X11) on Linux,
 * and Windows PowerShell with System.Windows.Forms on Windows.
 */
import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export type ClipboardTool = "wl-copy" | "xclip" | "powershell";

export class ClipboardToolMissingError extends Error {
	override readonly name = "ClipboardToolMissingError";
	constructor(readonly tried: ClipboardTool[]) {
		super(missingMessage(tried));
	}
}

function missingMessage(tried: ClipboardTool[]): string {
	if (tried.length === 0) return "No graphical session detected (WAYLAND_DISPLAY / DISPLAY unset).";
	if (tried.includes("powershell")) return "Windows PowerShell (powershell.exe) is needed to copy images to the clipboard.";
	return `Install ${tried.includes("wl-copy") ? "wl-clipboard (wl-copy)" : "xclip"} to copy images to the clipboard.`;
}

/** Linux tools read the PNG from stdin; PowerShell cold starts are slower, hence the longer timeout there. */
const TIMEOUT_MS = 10_000;
const WINDOWS_TIMEOUT_MS = 30_000;

/**
 * Puts the PNG on the clipboard twice: as the registered "PNG" format, which
 * keeps transparency for browsers, chat apps and Office, and as a plain bitmap
 * for older apps. `SetDataObject(..., $true, ...)` flushes the data so it stays
 * on the clipboard after PowerShell exits, retrying while another app holds the
 * clipboard open. The file path comes in through an environment variable, so
 * no path ever needs quoting inside the script.
 */
const WINDOWS_SCRIPT = [
	"$ErrorActionPreference = 'Stop'",
	"Add-Type -AssemblyName System.Windows.Forms",
	"Add-Type -AssemblyName System.Drawing",
	"$bytes = [System.IO.File]::ReadAllBytes($env:CODE_IMAGE_PNG)",
	"$stream = New-Object System.IO.MemoryStream(,$bytes)",
	"$image = [System.Drawing.Image]::FromStream($stream)",
	"$data = New-Object System.Windows.Forms.DataObject",
	"$data.SetData('PNG', $false, $stream)",
	"$data.SetImage($image)",
	"[System.Windows.Forms.Clipboard]::SetDataObject($data, $true, 10, 100)",
].join("\n");

interface Candidate {
	tool: ClipboardTool;
	command: string;
	args: string[];
}

/** Clipboard tools to try, in order, for the given platform and session. */
export function clipboardCandidates(
	env: NodeJS.ProcessEnv = process.env,
	platform: NodeJS.Platform = process.platform,
): Candidate[] {
	if (platform === "win32") {
		// -STA: the Windows clipboard requires a single-threaded apartment.
		const encoded = Buffer.from(WINDOWS_SCRIPT, "utf16le").toString("base64");
		const args = ["-NoProfile", "-NonInteractive", "-STA", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded];
		return [{ tool: "powershell", command: "powershell.exe", args }];
	}
	const list: Candidate[] = [];
	if (env.WAYLAND_DISPLAY) list.push({ tool: "wl-copy", command: "wl-copy", args: ["--type", "image/png"] });
	if (env.DISPLAY)
		list.push({ tool: "xclip", command: "xclip", args: ["-selection", "clipboard", "-target", "image/png", "-in"] });
	return list;
}

interface RunOptions {
	/** Bytes piped to stdin; stdin is closed immediately when omitted. */
	input?: Uint8Array;
	env?: NodeJS.ProcessEnv;
	timeoutMs: number;
}

/**
 * Run a clipboard tool. wl-copy and xclip fork a background process that keeps
 * serving the selection, so we wait for the *foreground* process to exit
 * rather than for its stdio to close.
 */
function runTool(command: string, args: string[], { input, env, timeoutMs }: RunOptions): Promise<void> {
	return new Promise((resolve, reject) => {
		const child = spawn(command, args, { stdio: ["pipe", "ignore", "pipe"], detached: false, env, windowsHide: true });
		let stderr = "";
		let settled = false;
		const finish = (error?: Error) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			child.stderr?.destroy();
			if (error) reject(error);
			else resolve();
		};
		const timer = setTimeout(() => {
			child.kill("SIGKILL");
			finish(new Error(`${command} timed out`));
		}, timeoutMs);
		child.stderr?.on("data", (chunk: Buffer) => {
			if (stderr.length < 2000) stderr += chunk.toString();
		});
		child.on("error", (error) => finish(error));
		child.on("exit", (code, signal) => {
			if (code === 0) finish();
			else finish(new Error(stderr.trim() || `${command} exited with ${code ?? signal}`));
		});
		child.stdin?.on("error", () => undefined);
		if (input) child.stdin?.end(Buffer.from(input.buffer, input.byteOffset, input.byteLength));
		else child.stdin?.end();
	});
}

/** PowerShell cannot take binary data on stdin reliably, so the PNG goes through a private temp file. */
async function runWindows(candidate: Candidate, png: Uint8Array, env: NodeJS.ProcessEnv): Promise<void> {
	const dir = await mkdtemp(path.join(os.tmpdir(), "vicinae-code-image-clip-"));
	try {
		const file = path.join(dir, "image.png");
		await writeFile(file, png);
		await runTool(candidate.command, candidate.args, {
			env: { ...env, CODE_IMAGE_PNG: file },
			timeoutMs: WINDOWS_TIMEOUT_MS,
		});
	} finally {
		await rm(dir, { recursive: true, force: true }).catch(() => undefined);
	}
}

export async function copyPngToClipboard(
	png: Uint8Array,
	env = process.env,
	platform: NodeJS.Platform = process.platform,
): Promise<ClipboardTool> {
	const tried: ClipboardTool[] = [];
	let lastError: Error | undefined;
	for (const candidate of clipboardCandidates(env, platform)) {
		tried.push(candidate.tool);
		try {
			if (candidate.tool === "powershell") await runWindows(candidate, png, env);
			else await runTool(candidate.command, candidate.args, { input: png, timeoutMs: TIMEOUT_MS });
			return candidate.tool;
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
			lastError = error as Error;
		}
	}
	if (lastError) throw lastError;
	throw new ClipboardToolMissingError(tried);
}
