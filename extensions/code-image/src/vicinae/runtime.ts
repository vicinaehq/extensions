/** Vicinae-specific glue shared by both commands. */
import { environment, getPreferenceValues, LocalStorage } from "@vicinae/api";
import { CodeImageEngine } from "../lib/engine";
import {
	type Appearance,
	DEFAULT_APPEARANCE,
	normalizeAppearance,
	type StyleOptions,
	styleFromPreferences,
} from "../lib/settings";

export interface Preferences {
	prefillFromClipboard?: boolean;
	previewSize?: "compact" | "standard" | "large";
	tabSize?: string;
	saveDirectory?: string;
	// Style options, interpreted by styleFromPreferences().
	font?: string;
	fontSize?: string;
	ligatures?: boolean;
	lineSpacing?: string;
	windowButtons?: string;
	corners?: string;
	shadow?: boolean;
	exportScale?: string;
}

export function preferences(): {
	prefillFromClipboard: boolean;
	previewSize: "compact" | "standard" | "large";
	tabSize: string;
	saveDirectory?: string;
} {
	const p = getPreferenceValues<Preferences>();
	return {
		prefillFromClipboard: p.prefillFromClipboard ?? true,
		previewSize: p.previewSize ?? "standard",
		tabSize: p.tabSize ?? "4",
		saveDirectory: p.saveDirectory,
	};
}

export function tabSize(): number {
	const n = Number(preferences().tabSize);
	return n === 2 || n === 8 ? n : 4;
}

/** Font, typography and window style from the extension preferences. */
export function styleOptions(): StyleOptions {
	return styleFromPreferences(getPreferenceValues<Preferences>());
}

let engine: Promise<CodeImageEngine> | undefined;

/** Fonts + WASM are loaded once per extension worker. */
export function getEngine(): Promise<CodeImageEngine> {
	engine ??= CodeImageEngine.create(environment.assetsPath, styleOptions().font).catch((error) => {
		engine = undefined;
		throw error;
	});
	return engine;
}

/** v1 data (which also held font size, scale, shadow, ...) is migrated by normalizeAppearance. */
const STORAGE_KEY = "appearance.v1";

export async function loadAppearance(): Promise<Appearance> {
	try {
		const raw = await LocalStorage.getItem<string>(STORAGE_KEY);
		return raw ? normalizeAppearance(JSON.parse(raw)) : DEFAULT_APPEARANCE;
	} catch {
		return DEFAULT_APPEARANCE;
	}
}

export async function saveAppearance(a: Appearance): Promise<void> {
	await LocalStorage.setItem(STORAGE_KEY, JSON.stringify(a));
}

export function errorMessage(error: unknown): string {
	if (error instanceof Error) return error.message;
	return String(error);
}
