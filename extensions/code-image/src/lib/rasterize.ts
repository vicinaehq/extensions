/**
 * resvg (WebAssembly) rasteriser. Pure WASM: no native addons, no browser.
 * The module is compiled once per extension worker and reused.
 */
import { readFile } from "node:fs/promises";
import { initWasm, Resvg } from "@resvg/resvg-wasm";

let ready: Promise<void> | undefined;

export function initRasterizer(wasmPath: string): Promise<void> {
	ready ??= readFile(wasmPath)
		.then((bytes) => initWasm(bytes))
		.catch((error) => {
			ready = undefined;
			throw error;
		});
	return ready;
}

function options(fontBuffers: Uint8Array[], family: string, zoom?: number) {
	return {
		font: {
			fontBuffers,
			defaultFontFamily: family,
			monospaceFamily: family,
		},
		// geometricPrecision keeps glyph outlines exact at any zoom.
		textRendering: 2 as const,
		shapeRendering: 2 as const,
		imageRendering: 0 as const,
		fitTo: zoom === undefined || zoom === 1 ? ({ mode: "original" } as const) : ({ mode: "zoom", value: zoom } as const),
	};
}

export interface RasterResult {
	png: Uint8Array;
	width: number;
	height: number;
}

/** Rasterise an SVG to PNG at the given zoom factor. Call initRasterizer first. */
export function renderPng(svg: string, fontBuffers: Uint8Array[], family: string, zoom: number): RasterResult {
	const resvg = new Resvg(svg, options(fontBuffers, family, zoom));
	try {
		const image = resvg.render();
		try {
			return { png: image.asPng(), width: image.width, height: image.height };
		} finally {
			image.free();
		}
	} finally {
		resvg.free();
	}
}

/**
 * Normalise an SVG through usvg: text becomes vector paths, so the exported
 * file looks identical everywhere without needing the fonts installed.
 */
export function outlineSvg(svg: string, fontBuffers: Uint8Array[], family: string): string {
	const resvg = new Resvg(svg, options(fontBuffers, family));
	try {
		return shareRepeatedImages(resvg.toString());
	} finally {
		resvg.free();
	}
}

const EMBEDDED_IMAGE = /<image\b[^>]*\b(?:xlink:)?href="data:[^"]*"[^>]*\/>/g;

/**
 * usvg resolves every `<use>` of an emoji bitmap into its own `<image>` carrying
 * the whole data URI. Move images that occur more than once into `<defs>` and
 * reference them, so a repeated emoji is stored once. Only byte-identical
 * elements are shared, and the copy in `<defs>` keeps its x, y, width and
 * height: a bare `<use>` draws it exactly where the original was (usvg places
 * each copy with its parent `<g transform>`), so the rendering does not change.
 */
export function shareRepeatedImages(svg: string): string {
	const counts = new Map<string, number>();
	for (const [element] of svg.matchAll(EMBEDDED_IMAGE)) counts.set(element, (counts.get(element) ?? 0) + 1);
	const ids = new Map<string, string>();
	let defs = "";
	for (const [element, count] of counts) {
		if (count < 2 || /\sid="/.test(element)) continue;
		const id = `shared-image-${ids.size + 1}`;
		ids.set(element, id);
		defs += element.replace(/^<image\b/, `<image id="${id}"`);
	}
	if (ids.size === 0) return svg;
	const out = svg.replace(EMBEDDED_IMAGE, (element) => {
		const id = ids.get(element);
		if (!id) return element;
		return `<use ${element.includes("xlink:href=") ? "xlink:href" : "href"}="#${id}"/>`;
	});
	if (out.includes("<defs/>")) return out.replace("<defs/>", () => `<defs>${defs}</defs>`);
	if (out.includes("<defs>")) return out.replace("<defs>", () => `<defs>${defs}`);
	return out.replace(/<svg\b[^>]*>/, (open) => `${open}<defs>${defs}</defs>`);
}
