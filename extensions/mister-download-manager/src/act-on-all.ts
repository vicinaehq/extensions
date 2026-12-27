import { showHUD } from "@vicinae/api";
import { count } from "./format";
import { act, list, message, ready, Status } from "./mdm";

export async function actOnAll(status: Status, action: "pause" | "start", done: string, none: string) {
  try {
    const changed = await ready(async () => {
      const ids = (await list()).downloads.filter((d) => d.status === status).map((d) => d.id);
      return ids.length ? (await act(action, ids)).done.length : 0;
    });
    if (changed !== undefined) await showHUD(changed ? `${done} ${count(changed, "download")}` : none);
  } catch (error) {
    await showHUD(message(error));
  }
}
