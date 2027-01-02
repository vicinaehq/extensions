import { showToast, Toast } from "@vicinae/api";
import { debugLog } from "./log";
import { redactMessage } from "./log-format";

export async function showFailureToast(error: unknown, title = "Something went wrong") {
  const message = error instanceof Error ? error.message : String(error);
  debugLog("toast", "failure", { title, message: redactMessage(message) });
  await showToast({ style: Toast.Style.Failure, title, message });
}
