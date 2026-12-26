import { Clipboard, showToast, Toast } from "@vicinae/api";
import { getConfig } from "./lib/config";
import { addDownload } from "./lib/downloads";
import { errorMessage } from "./lib/system";

export default async function Command(props: { arguments: { url?: string } }) {
	const toast = await showToast({
		style: Toast.Style.Animated,
		title: "Adding download…",
	});
	try {
		const url =
			props.arguments.url?.trim() || (await Clipboard.readText())?.trim();
		if (!url) throw new Error("Copy a link or pass it as an argument");
		const kind = await addDownload(getConfig(), url);
		toast.style = Toast.Style.Success;
		toast.title =
			kind === "video" ? "Video download started" : "Download started";
	} catch (error) {
		toast.style = Toast.Style.Failure;
		toast.title = "Could not add download";
		toast.message = errorMessage(error);
	}
}
