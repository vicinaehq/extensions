import { closeMainWindow, showHUD } from "@vicinae/api";
import { focusFallbackHud } from "./lib/desktop";
import { runMenuCommand } from "./lib/open";
import { showFailureToast } from "./lib/toast";

export default async function Command() {
  try {
    await closeMainWindow();
    const raised = await runMenuCommand("newIncognitoWindow");
    if (!raised) await showHUD(focusFallbackHud("New incognito window opened"));
  } catch (e) {
    await showFailureToast(e, "Could not open an incognito window");
  }
}
