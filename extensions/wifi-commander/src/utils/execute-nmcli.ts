import { showToast } from "@vicinae/api";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { ExecResult } from "./execute-command";

const execFileAsync = promisify(execFile);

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
    const errorMessage = error instanceof Error ? error.message : "Unknown command error";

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
  try {
    const result = await executeFile([...subcommandParts(subcommand), ...args]);

    if (!result.success) {
      await showToast({
        title: "Network Command Failed",
        message: result.error || "Unknown error occurred",
      });
    }

    return result;
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : "Unknown error";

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
