/**
 * Quick Copy Code Image (no-view): clipboard text → PNG on the clipboard,
 * using the appearance saved by the editor and the extension preferences.
 * No window is opened.
 */
import { Clipboard, showHUD, showToast, Toast } from "@vicinae/api";
import { languageTitle } from "./lib/languages";
import { MAX_CODE_CHARS } from "./lib/limits";
import { copyPng, describeSize, rasterizeForExport } from "./vicinae/exports";
import { errorMessage, getEngine, loadAppearance, styleOptions, tabSize } from "./vicinae/runtime";

export default async function QuickCopyCodeImage() {
	try {
		const text = await Clipboard.readText();
		if (!text.trim()) {
			await showToast({
				style: Toast.Style.Failure,
				title: "No text on the clipboard",
				message: "Copy some code first, then run Quick Copy Code Image again.",
			});
			return;
		}
		if (text.length > MAX_CODE_CHARS) {
			await showToast({
				style: Toast.Style.Failure,
				title: "Clipboard text is too long",
				message: `Limit is ${MAX_CODE_CHARS.toLocaleString("en-US")} characters.`,
			});
			return;
		}
		const style = styleOptions();
		const [appearance, engine] = await Promise.all([loadAppearance(), getEngine()]);
		const image = await engine.prepare({ code: text, title: "", language: "auto", appearance, style, tabSize: tabSize() });
		const out = rasterizeForExport(engine, image, style.scale);
		const result = await copyPng(out.png);
		if (result.kind === "image") {
			await showHUD(`Copied ${languageTitle(image.language)} image · ${describeSize(out)}`);
		} else {
			await showToast({ style: Toast.Style.Success, title: "Copied image as a file", message: result.detail });
		}
	} catch (error) {
		console.error("Quick copy failed", error);
		await showToast({ style: Toast.Style.Failure, title: "Couldn't create code image", message: errorMessage(error) });
	}
}
