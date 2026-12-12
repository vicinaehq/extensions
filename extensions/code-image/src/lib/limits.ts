/** Safety limits. Values were chosen from measurements of resvg-wasm in Node. */

/** Largest snippet accepted (characters / lines) before rendering is refused. */
export const MAX_CODE_CHARS = 200_000;
export const MAX_CODE_LINES = 5_000;

/** Custom image width bounds (logical pixels, before export scale). */
export const MIN_IMAGE_WIDTH = 200;
export const MAX_IMAGE_WIDTH = 16_384;

/**
 * Output bitmap limits. resvg-wasm runs out of its 4 GB address space above
 * ~130 MP, and 100 MP already takes several seconds to rasterise and encode.
 */
export const MAX_OUTPUT_SIDE = 32_768;
export const MAX_OUTPUT_PIXELS = 100_000_000;

export const EXPORT_SCALES = [1, 2, 3, 4] as const;

export class CodeImageError extends Error {
	override readonly name = "CodeImageError";
}

export interface ScaleDecision {
	scale: number;
	reduced: boolean;
}

function fits(width: number, height: number, scale: number): boolean {
	const w = Math.ceil(width * scale);
	const h = Math.ceil(height * scale);
	return w <= MAX_OUTPUT_SIDE && h <= MAX_OUTPUT_SIDE && w * h <= MAX_OUTPUT_PIXELS;
}

/**
 * Pick the largest export scale <= `requested` that stays inside the limits.
 * Throws when even 1× is too large — the image is never silently cropped.
 */
export function decideExportScale(width: number, height: number, requested: number): ScaleDecision {
	for (let s = Math.max(1, Math.floor(requested)); s >= 1; s--) {
		if (fits(width, height, s)) return { scale: s, reduced: s !== requested };
	}
	const mp = (width * height) / 1e6;
	throw new CodeImageError(
		`The image would be ${fmt(width)} × ${fmt(height)} px (${mp.toFixed(0)} MP), above the ${fmt(MAX_OUTPUT_SIDE)} px / ${MAX_OUTPUT_PIXELS / 1e6} MP limit. Reduce the width, font size or snippet length.`,
	);
}

export function fmt(n: number): string {
	return Math.round(n).toLocaleString("en-US");
}
