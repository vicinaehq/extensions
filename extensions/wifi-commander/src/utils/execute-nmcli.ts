import { showToast } from "@vicinae/api";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { ExecResult } from "./execute-command";

const execFileAsync = promisify(execFile);

function redactSecrets(message: string, args: string[]): string {
  let result = message;

  for (let i = 0; i < args.length - 1; i++) {
    if (args[i] === "password" || args[i] === "wifi-sec.psk") {
      const secret = args[i + 1];
      if (secret) result = result.split(secret).join("[redacted]");
    }
  }

  return result;
}

function safeErrorMessage(error: unknown, args: string[]): string {
  const rawStderr =
    error && typeof error === "object" && "stderr" in error
      ? (error as { stderr?: unknown }).stderr
      : undefined;
  const stderr =
    typeof rawStderr === "string"
      ? rawStderr
      : rawStderr instanceof Buffer
        ? rawStderr.toString()
        : "";

  return redactSecrets(stderr.trim() || "nmcli command failed", args);
}

function subcommandParts(subcommand: string | string[]): string[] {
  if (Array.isArray(subcommand)) return subcommand;
  const trimmed = subcommand.trim();
  return trimmed ? trimmed.split(/\s+/) : [];
}

async function executeFile(args: string[]): Promise<ExecResult> {
  try {
    const { stdout, stderr } = await execFileAsync("nmcli", args, {
      timeout: 30000,
      env: { ...process.env, LC_ALL: "C" },
    });

    return {
      success: true,
      stdout: stdout.trim(),
      stderr: stderr.trim(),
    };
  } catch (error) {
    const errorMessage = safeErrorMessage(error, args);

    return {
      success: false,
      stdout: "",
      stderr: errorMessage,
      error: errorMessage,
    };
  }
}

/**
 * Execute an nmcli command with standardized error handling and toast notifications
 */
export async function executeNmcliCommand(
  subcommand: string | string[],
  args: string[] = []
): Promise<ExecResult> {
  const argv = [...subcommandParts(subcommand), ...args];

  try {
    const result = await executeFile(argv);

    if (!result.success) {
      await showToast({
        title: "Network Command Failed",
        message: result.error || "Unknown error occurred",
      });
    }

    return result;
  } catch (error) {
    const errorMessage = safeErrorMessage(error, argv);

    await showToast({
      title: "Network Command Error",
      message: errorMessage,
    });

    return {
      success: false,
      stdout: "",
      stderr: errorMessage,
      error: errorMessage,
    };
  }
}

/**
 * Execute an nmcli command silently (no toast notifications)
 */
export async function executeNmcliCommandSilent(
  subcommand: string | string[],
  postArgs: string[] = [],
  preArgs: string[] = [],
): Promise<ExecResult> {
  return executeFile([
    ...preArgs,
    ...subcommandParts(subcommand),
    ...postArgs,
  ]);
}

/**
 * Check if nmcli is available
 */
export async function isNmcliAvailable(): Promise<boolean> {
  try {
    const result = await executeNmcliCommandSilent("--version");
    return result.success;
  } catch {
    return false;
  }
}
