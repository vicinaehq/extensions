/** Larger preview pushed on top of the editor (the form keeps its state underneath). */
import { pathToFileURL } from "node:url";
import { Detail } from "@vicinae/api";
import { useEffect, useState } from "react";
import type { PreparedImage } from "../lib/engine";
import { languageTitle } from "../lib/languages";
import { fmt } from "../lib/limits";
import { TempFiles } from "../lib/temp-files";
import { errorMessage, getEngine } from "./runtime";

/** Longest side of the bitmap shown in the detail view. */
const MAX_PREVIEW_SIDE = 2400;

export function FullPreview({ image, title }: { image: PreparedImage; title: string }) {
	const [file, setFile] = useState<string>();
	const [error, setError] = useState<string>();

	useEffect(() => {
		// One instance per effect run: a cleaned-up instance can't be reused.
		const files = new TempFiles();
		let cancelled = false;
		(async () => {
			try {
				const engine = await getEngine();
				const zoom = Math.min(2, MAX_PREVIEW_SIDE / Math.max(image.width, image.height));
				const { png } = engine.renderPng(image, zoom);
				const f = await files.write(png, "png", 1);
				if (!cancelled) setFile(f);
			} catch (e) {
				if (!cancelled) setError(errorMessage(e));
			}
		})();
		return () => {
			cancelled = true;
			void files.dispose();
		};
	}, [image]);

	const info = `${fmt(image.width)} × ${fmt(image.height)} px · ${languageTitle(image.language)}`;
	// Fixed alt text: a "]" in the title would end the image label early and break the Markdown.
	const markdown = error
		? `**Preview failed:** ${error}`
		: file
			? `![Code image](${pathToFileURL(file).href})\n\n${info}${image.notes.map((n) => `\n\n> ⚠ ${n}`).join("")}`
			: "Rendering…";
	return <Detail isLoading={!file && !error} navigationTitle={title || "Code Image Preview"} markdown={markdown} />;
}
