/**
 * Bundled monospace fonts. Every family ships under a licence that permits
 * redistribution (SIL OFL 1.1, or MIT/Bitstream Vera for Hack); the licence
 * text sits next to the font files in assets/fonts/<id>/. Only the selected
 * font is loaded at runtime.
 */

export type FaceStyle = "regular" | "bold" | "italic" | "boldItalic";
export const FACE_STYLES: readonly FaceStyle[] = ["regular", "bold", "italic", "boldItalic"];

export interface BundledFont {
	id: string;
	title: string;
	/** File names inside assets/fonts/<id>/. Missing styles are synthesised. */
	files: { regular: string } & Partial<Record<Exclude<FaceStyle, "regular">, string>>;
}

export const BUNDLED_FONTS: readonly BundledFont[] = [
	{
		id: "jetbrains-mono",
		title: "JetBrains Mono",
		files: {
			regular: "JetBrainsMono-Regular.ttf",
			bold: "JetBrainsMono-Bold.ttf",
			italic: "JetBrainsMono-Italic.ttf",
			boldItalic: "JetBrainsMono-BoldItalic.ttf",
		},
	},
	{
		id: "adwaita-mono",
		title: "Adwaita Mono",
		files: {
			regular: "AdwaitaMono-Regular.ttf",
			bold: "AdwaitaMono-Bold.ttf",
			italic: "AdwaitaMono-Italic.ttf",
			boldItalic: "AdwaitaMono-BoldItalic.ttf",
		},
	},
	{
		id: "cascadia-code",
		title: "Cascadia Code",
		files: {
			regular: "CascadiaCode-Regular.ttf",
			bold: "CascadiaCode-Bold.ttf",
			italic: "CascadiaCode-Italic.ttf",
			boldItalic: "CascadiaCode-BoldItalic.ttf",
		},
	},
	{
		id: "commit-mono",
		title: "Commit Mono",
		files: {
			regular: "CommitMono-400-Regular.ttf",
			bold: "CommitMono-700-Regular.ttf",
			italic: "CommitMono-400-Italic.ttf",
			boldItalic: "CommitMono-700-Italic.ttf",
		},
	},
	{
		id: "fira-code",
		title: "Fira Code",
		// Fira Code has no italics; italic tokens get a synthetic slant.
		files: { regular: "FiraCode-Regular.ttf", bold: "FiraCode-Bold.ttf" },
	},
	{
		id: "geist-mono",
		title: "Geist Mono",
		files: {
			regular: "GeistMono-Regular.ttf",
			bold: "GeistMono-Bold.ttf",
			italic: "GeistMono-Italic.ttf",
			boldItalic: "GeistMono-BoldItalic.ttf",
		},
	},
	{
		id: "hack",
		title: "Hack",
		files: {
			regular: "Hack-Regular.ttf",
			bold: "Hack-Bold.ttf",
			italic: "Hack-Italic.ttf",
			boldItalic: "Hack-BoldItalic.ttf",
		},
	},
	{
		id: "ibm-plex-mono",
		title: "IBM Plex Mono",
		files: {
			regular: "IBMPlexMono-Regular.ttf",
			bold: "IBMPlexMono-Bold.ttf",
			italic: "IBMPlexMono-Italic.ttf",
			boldItalic: "IBMPlexMono-BoldItalic.ttf",
		},
	},
	{
		id: "source-code-pro",
		title: "Source Code Pro",
		files: {
			regular: "SourceCodePro-Regular.ttf",
			bold: "SourceCodePro-Bold.ttf",
			italic: "SourceCodePro-It.ttf",
			boldItalic: "SourceCodePro-BoldIt.ttf",
		},
	},
];

export const DEFAULT_FONT_ID = "jetbrains-mono";

export function getBundledFont(id: string): BundledFont | undefined {
	return BUNDLED_FONTS.find((f) => f.id === id);
}
