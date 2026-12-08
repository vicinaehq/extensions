/**
 * Copy PNG bytes to the system clipboard as real image data (image/png).
 *
 * Vicinae's Clipboard API (0.31) only accepts text, HTML or file URLs, so
 * pasting into chat apps or editors would not yield an image. We use the
 * standard Linux tools instead: wl-copy (Wayland) or xclip (X11).
 */
import { spawn } from "node:child_process";

export type ClipboardTool = "wl-copy" | "xclip";

export class ClipboardToolMissingError extends Error {
	override readonly name = "ClipboardToolMissingError";
	constructor(readonly tried: ClipboardTool[]) {
		super(
			tried.length === 0
				? "No graphical session detected (WAYLAND_DISPLAY / DISPLAY unset)."
				: `Install ${tried.includes("wl-copy") ? "wl-clipboard (wl-copy)" : "xclip"} to copy images to the clipboard.`,
		);
	}
}

const TIMEOUT_MS = 10_000;

function candidates(env: NodeJS.ProcessEnv): { tool: ClipboardTool; args: string[] }[] {
	const list: { tool: ClipboardTool; args: string[] }[] = [];
	if (env.WAYLAND_DISPLAY) list.push({ tool: "wl-copy", args: ["--type", "image/png"] });
	if (env.DISPLAY) list.push({ tool: "xclip", args: ["-selection", "clipboard", "-target", "image/png", "-in"] });
	return list;
}

/**
 * Pipe PNG data into the clipboard tool. Both tools fork a background process
 * that keeps serving the selection, so we wait for the *foreground* process to
 * exit rather than for its stdio to close.
 */
function runTool(command: string, args: string[], data: Uint8Array): Promise<void> {
	return new Promise((resolve, reject) => {
		const child = spawn(command, args, { stdio: ["pipe", "ignore", "pipe"], detached: false });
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
		}, TIMEOUT_MS);
		child.stderr?.on("data", (chunk: Buffer) => {
			if (stderr.length < 2000) stderr += chunk.toString();
		});
		child.on("error", (error) => finish(error));
		child.on("exit", (code, signal) => {
			if (code === 0) finish();
			else finish(new Error(stderr.trim() || `${command} exited with ${code ?? signal}`));
		});
		child.stdin?.on("error", () => undefined);
		child.stdin?.end(Buffer.from(data.buffer, data.byteOffset, data.byteLength));
	});
}

export async function copyPngToClipboard(png: Uint8Array, env = process.env): Promise<ClipboardTool> {
	const tried: ClipboardTool[] = [];
	let lastError: Error | undefined;
	for (const { tool, args } of candidates(env)) {
		tried.push(tool);
		try {
			await runTool(tool, args, png);
			return tool;
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
			lastError = error as Error;
		}
	}
	if (lastError) throw lastError;
	throw new ClipboardToolMissingError(tried);
}
