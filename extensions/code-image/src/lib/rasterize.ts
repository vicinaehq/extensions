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
const ATTRIBUTE = /\s([\w:-]+)="([^"]*)"/g;
const GEOMETRY = ["x", "y", "width", "height"] as const;

/** The geometry and bitmap of an embedded `<image>` that can be shared, or `undefined`. */
function parseShareableImage(element: string): { href: string; key: string; geometry: string } | undefined {
	const attrs = new Map<string, string>();
	for (const [, name = "", value = ""] of element.matchAll(ATTRIBUTE)) attrs.set(name, value);
	const hrefName = attrs.has("xlink:href") ? "xlink:href" : "href";
	const data = attrs.get(hrefName);
	// Only plain stretched images: anything else (an id, a transform, styling, an
	// aspect-preserving fit) is left as it is rather than re-expressed.
	const known = new Set<string>([...GEOMETRY, "preserveAspectRatio", hrefName]);
	if (!data?.startsWith("data:") || attrs.get("preserveAspectRatio") !== "none") return undefined;
	if ([...attrs.keys()].some((name) => !known.has(name))) return undefined;
	const geometry = GEOMETRY.map((name) => ` ${name}="${attrs.get(name) ?? "0"}"`).join("");
	return { href: hrefName, key: `${hrefName}=${data}`, geometry };
}

/**
 * usvg resolves every `<use>` of an emoji bitmap into its own `<image>` carrying
 * the whole data URI. Store a bitmap that occurs more than once in `<defs>` as a
 * unit `<symbol>`, and replace each `<image>` with a `<use>` carrying that
 * image's own x, y, width and height: the symbol's viewBox stretches the bitmap
 * to exactly that box, like `preserveAspectRatio="none"` on the original.
 * `overflow="visible"` drops the symbol's viewport clip, which would otherwise
 * anti-alias the image edges differently from the original.
 */
export function shareRepeatedImages(svg: string): string {
	const counts = new Map<string, number>();
	for (const [element] of svg.matchAll(EMBEDDED_IMAGE)) {
		const image = parseShareableImage(element);
		if (image) counts.set(image.key, (counts.get(image.key) ?? 0) + 1);
	}
	const ids = new Map<string, string>();
	let defs = "";
	for (const [key, count] of counts) {
		if (count < 2) continue;
		const id = `shared-image-${ids.size + 1}`;
		ids.set(key, id);
		const [href, data] = [key.slice(0, key.indexOf("=")), key.slice(key.indexOf("=") + 1)];
		defs +=
			`<symbol id="${id}" viewBox="0 0 1 1" preserveAspectRatio="none" overflow="visible">` +
			`<image width="1" height="1" preserveAspectRatio="none" ${href}="${data}"/></symbol>`;
	}
	if (ids.size === 0) return svg;
	const out = svg.replace(EMBEDDED_IMAGE, (element) => {
		const image = parseShareableImage(element);
		const id = image && ids.get(image.key);
		if (!image || !id) return element;
		return `<use ${image.href}="#${id}"${image.geometry}/>`;
	});
	if (out.includes("<defs/>")) return out.replace("<defs/>", () => `<defs>${defs}</defs>`);
	if (out.includes("<defs>")) return out.replace("<defs>", () => `<defs>${defs}`);
	return out.replace(/<svg\b[^>]*>/, (open) => `${open}<defs>${defs}</defs>`);
}
