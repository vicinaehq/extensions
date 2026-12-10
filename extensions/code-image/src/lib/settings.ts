/**
 * Render settings, split by where they live:
 *  - Appearance: per-image choices edited in the form (persisted between sessions).
 *  - StyleOptions: set-and-forget typography/window style from the extension preferences.
 * Both commands render with Appearance + StyleOptions.
 */
import { DEFAULT_FONT_ID, getBundledFont } from "./fonts/catalog";
import { EXPORT_SCALES, MAX_IMAGE_WIDTH, MIN_IMAGE_WIDTH } from "./limits";
import { DEFAULT_THEME_ID, THEME_FAMILIES } from "./themes";

export const PADDING_OPTIONS = [0, 16, 32, 64, 128] as const;
export const WIDTH_PRESETS = [800, 1200, 1920, 2560, 3840] as const;
export const FONT_SIZES = [12, 13, 14, 15, 16, 18, 20, 22, 24, 28, 32] as const;

/** "auto" fits the longest line; a number is a preset; "custom" uses `customWidth`. */
export type WidthMode = "auto" | "custom" | `${(typeof WIDTH_PRESETS)[number]}`;
/**
 * "gradient": coloured backdrop + padding + shadow.
 * "transparent": padding + shadow on a transparent background.
 * "block": the code window alone.
 */
export type FrameStyle = "gradient" | "transparent" | "block";

export interface Appearance {
	theme: string;
	darkMode: boolean;
	frame: FrameStyle;
	padding: number;
	lineNumbers: boolean;
	widthMode: WidthMode;
	customWidth: number;
	wrap: boolean;
}

export const DEFAULT_APPEARANCE: Appearance = {
	theme: DEFAULT_THEME_ID,
	darkMode: true,
	frame: "gradient",
	padding: 64,
	lineNumbers: false,
	widthMode: "auto",
	customWidth: 1000,
	wrap: false,
};

export type LineSpacing = "compact" | "normal" | "relaxed";
export type WindowButtons = "colored" | "graphite" | "none";
export type CornerRadius = "none" | "small" | "medium" | "large";

export const LINE_SPACING_FACTORS: Record<LineSpacing, number> = { compact: 1.4, normal: 1.6, relaxed: 1.85 };

export interface StyleOptions {
	/** Bundled font id (see fonts/catalog.ts). */
	font: string;
	fontSize: number;
	ligatures: boolean;
	lineSpacing: LineSpacing;
	windowButtons: WindowButtons;
	corners: CornerRadius;
	shadow: boolean;
	/** Export scale (1–4×). */
	scale: number;
}

export const DEFAULT_STYLE: StyleOptions = {
	font: DEFAULT_FONT_ID,
	fontSize: 15,
	ligatures: true,
	lineSpacing: "normal",
	windowButtons: "colored",
	corners: "medium",
	shadow: true,
	scale: 2,
};

function pick<T>(value: unknown, allowed: readonly T[], fallback: T): T {
	return allowed.includes(value as T) ? (value as T) : fallback;
}

function bool(value: unknown, fallback: boolean): boolean {
	return typeof value === "boolean" ? value : fallback;
}

function record(input: unknown): Record<string, unknown> {
	return (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
}

/** Coerce untrusted (stored) data into a valid Appearance. Accepts data saved by older versions. */
export function normalizeAppearance(input: unknown): Appearance {
	const raw = record(input);
	const d = DEFAULT_APPEARANCE;
	const widthModes: WidthMode[] = ["auto", "custom", ...WIDTH_PRESETS.map((w) => `${w}` as WidthMode)];
	const customWidth = Number(raw.customWidth);
	// v1 stored frame "framed" plus a separate `background` flag.
	const frame = raw.frame === "framed" ? (raw.background === false ? "transparent" : "gradient") : raw.frame;
	return {
		theme: pick(
			raw.theme,
			THEME_FAMILIES.map((t) => t.id),
			d.theme,
		),
		darkMode: bool(raw.darkMode, d.darkMode),
		frame: pick<FrameStyle>(frame, ["gradient", "transparent", "block"], d.frame),
		padding: pick(raw.padding, PADDING_OPTIONS as readonly number[], d.padding),
		lineNumbers: bool(raw.lineNumbers, d.lineNumbers),
		widthMode: pick(raw.widthMode, widthModes, d.widthMode),
		customWidth:
			Number.isFinite(customWidth) && customWidth >= MIN_IMAGE_WIDTH && customWidth <= MAX_IMAGE_WIDTH
				? Math.round(customWidth)
				: d.customWidth,
		wrap: bool(raw.wrap, d.wrap),
	};
}

/**
 * Interpret raw extension preference values (dropdowns arrive as strings).
 * Unknown or missing values fall back to the defaults.
 */
export function styleFromPreferences(input: unknown): StyleOptions {
	const raw = record(input);
	const d = DEFAULT_STYLE;
	return {
		font: typeof raw.font === "string" && getBundledFont(raw.font) ? raw.font : d.font,
		fontSize: pick(Number(raw.fontSize), FONT_SIZES as readonly number[], d.fontSize),
		ligatures: bool(raw.ligatures, d.ligatures),
		lineSpacing: pick<LineSpacing>(raw.lineSpacing, ["compact", "normal", "relaxed"], d.lineSpacing),
		windowButtons: pick<WindowButtons>(raw.windowButtons, ["colored", "graphite", "none"], d.windowButtons),
		corners: pick<CornerRadius>(raw.corners, ["none", "small", "medium", "large"], d.corners),
		shadow: bool(raw.shadow, d.shadow),
		scale: pick(Number(raw.exportScale), EXPORT_SCALES as readonly number[], d.scale),
	};
}

/** Target image width in logical px, or undefined for auto-fit. */
export function targetWidth(a: Appearance): number | undefined {
	if (a.widthMode === "auto") return undefined;
	if (a.widthMode === "custom") return a.customWidth;
	return Number(a.widthMode);
}

/** Parse the custom width text field. Returns an error message for invalid input. */
export function parseCustomWidth(text: string): { value?: number; error?: string } {
	const trimmed = text.trim().replace(/\s*px$/i, "").replace(/[ _,]/g, "");
	if (!trimmed) return { error: "Enter a width in pixels" };
	if (!/^\d+$/.test(trimmed)) return { error: "Use whole pixels, e.g. 1440" };
	const value = Number(trimmed);
	if (value < MIN_IMAGE_WIDTH) return { error: `Minimum is ${MIN_IMAGE_WIDTH} px` };
	if (value > MAX_IMAGE_WIDTH) return { error: `Maximum is ${MAX_IMAGE_WIDTH.toLocaleString("en-US")} px` };
	return { value };
}

/** Effective frame parameters after applying the frame style. */
export function frameParams(a: Appearance, style: StyleOptions): { padding: number; background: boolean; shadow: boolean } {
	if (a.frame === "block") return { padding: 0, background: false, shadow: false };
	return {
		padding: a.padding,
		// With no padding there is no visible backdrop, and a shadow would be clipped.
		background: a.frame === "gradient" && a.padding > 0,
		shadow: style.shadow && a.padding > 0,
	};
}
