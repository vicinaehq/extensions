import {
  Clipboard,
  closeMainWindow,
  getPreferenceValues,
  LaunchProps,
  showHUD,
  showToast,
  Toast,
} from "@vicinae/api";
import { focusFallbackHud } from "./lib/desktop";
import { openInArdia } from "./lib/open";
import { showFailureToast } from "./lib/toast";
import type { Preferences } from "./lib/types";
import { isLikelyUrl, toUrl } from "./lib/url";

export default async function Command(props: LaunchProps<{ arguments: { url?: string } }>) {
  try {
    let target = props.arguments?.url?.trim() || props.fallbackText?.trim() || "";
    if (!target) {
      const clipboard = (await Clipboard.readText())?.trim();
      if (clipboard && isLikelyUrl(clipboard)) target = clipboard;
    }
    if (!target) {
      await showToast({
        style: Toast.Style.Failure,
        title: "No URL",
        message: "Type a URL or search, or copy a URL to the clipboard",
      });
      return;
    }

    const prefs = getPreferenceValues<Preferences>();
    const url = toUrl(target, prefs.searchEngine ?? "google");
    await closeMainWindow();
    const raised = await openInArdia(url);
    if (!raised) await showHUD(focusFallbackHud("Opened in Ardia"));
  } catch (e) {
    await showFailureToast(e, "Could not open URL");
  }
}
