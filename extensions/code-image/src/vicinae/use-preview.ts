/**
 * Live preview: debounced, cancellation-safe rendering into unique temp files.
 */
import { useEffect, useRef, useState } from "react";
import type { PreparedImage, RenderRequest } from "../lib/engine";
import { sweepStaleSessions, TempFiles } from "../lib/temp-files";
import { errorMessage, getEngine } from "./runtime";

export interface PreviewBox {
	width: number;
	height: number;
}

export const PREVIEW_BOXES: Record<"compact" | "standard" | "large", PreviewBox> = {
	compact: { width: 320, height: 170 },
	standard: { width: 380, height: 240 },
	large: { width: 540, height: 340 },
};

/** Preview bitmaps are rendered at 2× their display size for HiDPI screens. */
const PREVIEW_DPR = 2;

export interface PreviewState {
	/** Last successfully rendered preview (kept while a newer one renders). */
	file?: string;
	displayWidth?: number;
	displayHeight?: number;
	image?: PreparedImage;
	/** Error of the most recent render attempt, if it failed. */
	error?: string;
	empty: boolean;
	rendering: boolean;
}

export function usePreview(request: RenderRequest | undefined, box: PreviewBox, debounceMs = 200): PreviewState {
	const [state, setState] = useState<PreviewState>({ empty: false, rendering: true });
	const seq = useRef(0);
	const temp = useRef<TempFiles | undefined>(undefined);
	const firstRender = useRef(true);

	useEffect(() => {
		temp.current = new TempFiles();
		void sweepStaleSessions();
		return () => {
			seq.current++;
			void temp.current?.dispose();
			temp.current = undefined;
		};
	}, []);

	useEffect(() => {
		if (!request) return;
		const id = ++seq.current;
		if (!request.code.trim()) {
			setState((s) => ({ ...s, empty: true, rendering: false, error: undefined }));
			return;
		}
		setState((s) => (s.rendering && !s.empty ? s : { ...s, empty: false, rendering: true }));
		// The very first preview renders immediately; later edits are debounced.
		const delay = firstRender.current ? 0 : debounceMs;
		firstRender.current = false;
		const timer = setTimeout(async () => {
			try {
				const engine = await getEngine();
				if (id !== seq.current) return;
				const image = await engine.prepare(request);
				if (id !== seq.current) return;
				const fit = Math.min(box.width / image.width, box.height / image.height, 1);
				const displayWidth = Math.max(1, Math.round(image.width * fit));
				const displayHeight = Math.max(1, Math.round(image.height * fit));
				const { png } = engine.renderPng(image, fit * PREVIEW_DPR);
				const files = temp.current;
				if (!files || id !== seq.current) return;
				const file = await files.write(png, "png");
				if (id !== seq.current) return;
				setState({ file, displayWidth, displayHeight, image, empty: false, rendering: false });
			} catch (error) {
				if (id !== seq.current) return;
				console.error("Preview render failed", error);
				setState((s) => ({ ...s, empty: false, rendering: false, error: errorMessage(error) }));
			}
		}, delay);
		return () => clearTimeout(timer);
	}, [request, box.width, box.height, debounceMs]);

	return state;
}
