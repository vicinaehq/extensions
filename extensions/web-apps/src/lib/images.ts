import { deflateSync } from "node:zlib";

/**
 * Just enough image handling to turn whatever a site serves into a file a
 * desktop launcher can use. The freedesktop icon spec only requires PNG and
 * SVG support, so other formats are converted (ICO) or skipped (JPEG, WebP).
 */

export type DesktopIcon = { ext: "png" | "svg"; data: Buffer; size: number };

/** Size given to SVGs when ranking candidates: they scale to anything. */
export const VECTOR_SIZE = 10_000;

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const isPng = (b: Buffer) =>
	b.length > 24 && b.subarray(0, 8).equals(PNG_MAGIC);
const pngSize = (b: Buffer) => Math.max(b.readUInt32BE(16), b.readUInt32BE(20));

const isIco = (b: Buffer) =>
	b.length > 6 &&
	b.readUInt16LE(0) === 0 &&
	b.readUInt16LE(2) === 1 &&
	b.readUInt16LE(4) > 0;

const isSvg = (b: Buffer) => {
	const head = b
		.subarray(0, 4096)
		.toString("utf8")
		.replace(/^﻿/, "")
		.trimStart();
	if (!head.startsWith("<")) return false;
	if (/<html[\s>]/i.test(head)) return false;
	return /<svg[\s>]/i.test(b.toString("utf8"));
};

/** Convert fetched bytes to a desktop-usable icon, or undefined if we can't. */
export const toDesktopIcon = (data: Buffer): DesktopIcon | undefined => {
	if (isPng(data)) return { ext: "png", data, size: pngSize(data) };
	if (isIco(data)) return decodeIco(data);
	if (isSvg(data)) return { ext: "svg", data, size: VECTOR_SIZE };
	return undefined;
};

// ---------- ICO ----------

const decodeIco = (b: Buffer): DesktopIcon | undefined => {
	const count = b.readUInt16LE(4);
	const entries = [];
	for (let i = 0; i < count; i++) {
		const o = 6 + i * 16;
		if (o + 16 > b.length) break;
		entries.push({
			width: b[o] || 256,
			bpp: b.readUInt16LE(o + 6),
			length: b.readUInt32LE(o + 8),
			offset: b.readUInt32LE(o + 12),
		});
	}
	entries.sort((x, y) => y.width - x.width || y.bpp - x.bpp);
	for (const e of entries) {
		if (e.offset + e.length > b.length) continue;
		const image = b.subarray(e.offset, e.offset + e.length);
		if (isPng(image))
			return { ext: "png", data: Buffer.from(image), size: pngSize(image) };
		const rgba = decodeDib(image);
		if (rgba)
			return {
				ext: "png",
				data: encodePng(rgba.width, rgba.height, rgba.pixels),
				size: Math.max(rgba.width, rgba.height),
			};
	}
	return undefined;
};

/** Decode the BMP (DIB) image stored inside an ICO entry to RGBA. */
const decodeDib = (b: Buffer) => {
	if (b.length < 40) return undefined;
	const headerSize = b.readUInt32LE(0);
	const width = b.readInt32LE(4);
	const height = Math.abs(b.readInt32LE(8)) / 2; // ICO stores XOR + AND mask heights
	const bpp = b.readUInt16LE(14);
	const compression = b.readUInt32LE(16);
	if (width <= 0 || height <= 0 || width > 1024 || height > 1024)
		return undefined;
	if (compression !== 0 || ![1, 4, 8, 24, 32].includes(bpp)) return undefined;

	let colorsUsed = b.readUInt32LE(32);
	if (bpp <= 8 && colorsUsed === 0) colorsUsed = 1 << bpp;
	const paletteOffset = headerSize;
	const pixelOffset = paletteOffset + (bpp <= 8 ? colorsUsed * 4 : 0);
	const stride = Math.ceil((width * bpp) / 32) * 4;
	const maskStride = Math.ceil(width / 32) * 4;
	const maskOffset = pixelOffset + stride * height;
	if (pixelOffset + stride * height > b.length) return undefined;
	const hasMask = maskOffset + maskStride * height <= b.length;

	const pixels = Buffer.alloc(width * height * 4);
	let anyAlpha = false;
	for (let y = 0; y < height; y++) {
		const row = pixelOffset + (height - 1 - y) * stride; // rows are stored bottom-up
		for (let x = 0; x < width; x++) {
			let r: number,
				g: number,
				bl: number,
				a = 255;
			if (bpp === 32) {
				const p = row + x * 4;
				[bl, g, r, a] = [b[p], b[p + 1], b[p + 2], b[p + 3]];
				if (a) anyAlpha = true;
			} else if (bpp === 24) {
				const p = row + x * 3;
				[bl, g, r] = [b[p], b[p + 1], b[p + 2]];
			} else {
				const bit = x * bpp;
				const byte = b[row + (bit >> 3)];
				const index = (byte >> (8 - bpp - (bit & 7))) & ((1 << bpp) - 1);
				const p = paletteOffset + index * 4;
				[bl, g, r] = [b[p], b[p + 1], b[p + 2]];
			}
			const o = (y * width + x) * 4;
			pixels[o] = r;
			pixels[o + 1] = g;
			pixels[o + 2] = bl;
			pixels[o + 3] = a;
		}
	}
	// Without per-pixel alpha, transparency comes from the 1-bit AND mask.
	if (!(bpp === 32 && anyAlpha) && hasMask) {
		for (let y = 0; y < height; y++) {
			const row = maskOffset + (height - 1 - y) * maskStride;
			for (let x = 0; x < width; x++) {
				const transparent = (b[row + (x >> 3)] >> (7 - (x & 7))) & 1;
				pixels[(y * width + x) * 4 + 3] = transparent ? 0 : 255;
			}
		}
	}
	return { width, height, pixels };
};

// ---------- PNG encoding ----------

const CRC_TABLE = (() => {
	const table = new Uint32Array(256);
	for (let n = 0; n < 256; n++) {
		let c = n;
		for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
		table[n] = c >>> 0;
	}
	return table;
})();

const crc32 = (buf: Buffer) => {
	let c = 0xffffffff;
	for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
	return (c ^ 0xffffffff) >>> 0;
};

const chunk = (type: string, data: Buffer) => {
	const length = Buffer.alloc(4);
	length.writeUInt32BE(data.length);
	const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
	const crc = Buffer.alloc(4);
	crc.writeUInt32BE(crc32(body));
	return Buffer.concat([length, body, crc]);
};

export const encodePng = (width: number, height: number, rgba: Buffer) => {
	const header = Buffer.alloc(13);
	header.writeUInt32BE(width, 0);
	header.writeUInt32BE(height, 4);
	header[8] = 8; // bit depth
	header[9] = 6; // RGBA
	const raw = Buffer.alloc((width * 4 + 1) * height);
	for (let y = 0; y < height; y++) {
		raw[y * (width * 4 + 1)] = 0; // filter: none
		rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
	}
	return Buffer.concat([
		PNG_MAGIC,
		chunk("IHDR", header),
		chunk("IDAT", deflateSync(raw)),
		chunk("IEND", Buffer.alloc(0)),
	]);
};
