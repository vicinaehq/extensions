import { closeMainWindow, showHUD } from "@vicinae/api";
import { focusFallbackHud } from "./lib/desktop";
import { openNewTab } from "./lib/open";
import { showFailureToast } from "./lib/toast";

export default async function Command() {
  try {
    await closeMainWindow();
    const raised = await openNewTab();
    if (!raised) await showHUD(focusFallbackHud("New tab opened"));
  } catch (e) {
    await showFailureToast(e, "Could not open a new tab");
  }
}
