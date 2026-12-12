/**
 * Curated theme families. Each family pairs a dark and a light Shiki theme
 * (selected through the "Dark mode" checkbox) with an original backdrop gradient.
 */
import type { ThemeRegistrationRaw } from "shiki/core";
import ayuDark from "@shikijs/themes/ayu-dark";
import ayuLight from "@shikijs/themes/ayu-light";
import catppuccinLatte from "@shikijs/themes/catppuccin-latte";
import catppuccinMocha from "@shikijs/themes/catppuccin-mocha";
import everforestDark from "@shikijs/themes/everforest-dark";
import everforestLight from "@shikijs/themes/everforest-light";
import githubDark from "@shikijs/themes/github-dark-default";
import githubLight from "@shikijs/themes/github-light-default";
import gruvboxDark from "@shikijs/themes/gruvbox-dark-medium";
import gruvboxLight from "@shikijs/themes/gruvbox-light-medium";
import kanagawaLotus from "@shikijs/themes/kanagawa-lotus";
import kanagawaWave from "@shikijs/themes/kanagawa-wave";
import materialLighter from "@shikijs/themes/material-theme-lighter";
import materialPalenight from "@shikijs/themes/material-theme-palenight";
import minDark from "@shikijs/themes/min-dark";
import minLight from "@shikijs/themes/min-light";
import nightOwl from "@shikijs/themes/night-owl";
import nightOwlLight from "@shikijs/themes/night-owl-light";
import oneDarkPro from "@shikijs/themes/one-dark-pro";
import oneLight from "@shikijs/themes/one-light";
import rosePineDawn from "@shikijs/themes/rose-pine-dawn";
import rosePineMoon from "@shikijs/themes/rose-pine-moon";
import solarizedDark from "@shikijs/themes/solarized-dark";
import solarizedLight from "@shikijs/themes/solarized-light";
import vitesseDark from "@shikijs/themes/vitesse-dark";
import vitesseLight from "@shikijs/themes/vitesse-light";

export interface Backdrop {
	/** Gradient colour stops, evenly spaced. */
	stops: string[];
	/** Gradient direction in degrees (0 = left→right, 90 = top→bottom). */
	angle: number;
	/** Soft light bloom drawn over the gradient for depth. */
	glow: string;
}

export interface ThemeFamily {
	id: string;
	title: string;
	/** Swatch colour shown in the dropdown. */
	swatch: string;
	dark: { theme: ThemeRegistrationRaw; backdrop: Backdrop };
	light: { theme: ThemeRegistrationRaw; backdrop: Backdrop };
}

const raw = (t: unknown) => t as ThemeRegistrationRaw;

export const THEME_FAMILIES: ThemeFamily[] = [
	{
		id: "catppuccin",
		title: "Catppuccin",
		swatch: "#cba6f7",
		dark: {
			theme: raw(catppuccinMocha),
			backdrop: { stops: ["#8b5cf6", "#ec4899", "#fb923c"], angle: 35, glow: "#ffffff" },
		},
		light: {
			theme: raw(catppuccinLatte),
			backdrop: { stops: ["#ddd6fe", "#fbcfe8", "#fed7aa"], angle: 35, glow: "#ffffff" },
		},
	},
	{
		id: "github",
		title: "GitHub",
		swatch: "#2f81f7",
		dark: {
			theme: raw(githubDark),
			backdrop: { stops: ["#1f6feb", "#8957e5", "#db61a2"], angle: 125, glow: "#a5d6ff" },
		},
		light: {
			theme: raw(githubLight),
			backdrop: { stops: ["#b6e3ff", "#d8b9ff", "#ffc7e3"], angle: 125, glow: "#ffffff" },
		},
	},
	{
		id: "rose-pine",
		title: "Rosé Pine",
		swatch: "#ea9a97",
		dark: {
			theme: raw(rosePineMoon),
			backdrop: { stops: ["#3e8fb0", "#c4a7e7", "#ea9a97"], angle: 60, glow: "#f6c177" },
		},
		light: {
			theme: raw(rosePineDawn),
			backdrop: { stops: ["#f2e9e1", "#f4c6c3", "#c5d9e6"], angle: 60, glow: "#ffffff" },
		},
	},
	{
		id: "one",
		title: "One",
		swatch: "#61afef",
		dark: {
			theme: raw(oneDarkPro),
			backdrop: { stops: ["#3b82f6", "#a855f7", "#ef4444"], angle: 20, glow: "#93c5fd" },
		},
		light: {
			theme: raw(oneLight),
			backdrop: { stops: ["#c7dcfb", "#e7d2f6", "#f8d1d4"], angle: 20, glow: "#ffffff" },
		},
	},
	{
		id: "kanagawa",
		title: "Kanagawa",
		swatch: "#7e9cd8",
		dark: {
			theme: raw(kanagawaWave),
			backdrop: { stops: ["#223249", "#2d4f67", "#7e9cd8", "#e6c384"], angle: 150, glow: "#c8c093" },
		},
		light: {
			theme: raw(kanagawaLotus),
			backdrop: { stops: ["#c7d7e0", "#e7dba0", "#f2c8b8"], angle: 150, glow: "#ffffff" },
		},
	},
	{
		id: "night-owl",
		title: "Night Owl",
		swatch: "#82aaff",
		dark: {
			theme: raw(nightOwl),
			backdrop: { stops: ["#0b2942", "#1d4ed8", "#22d3ee"], angle: 110, glow: "#7fdbca" },
		},
		light: {
			theme: raw(nightOwlLight),
			backdrop: { stops: ["#cfe0ff", "#c9f2ec", "#eadcf7"], angle: 110, glow: "#ffffff" },
		},
	},
	{
		id: "material",
		title: "Material",
		swatch: "#c792ea",
		dark: {
			theme: raw(materialPalenight),
			backdrop: { stops: ["#6366f1", "#c792ea", "#ff8fa3"], angle: 45, glow: "#e0e7ff" },
		},
		light: {
			theme: raw(materialLighter),
			backdrop: { stops: ["#e0e7ff", "#f1e4fb", "#ffe1e7"], angle: 45, glow: "#ffffff" },
		},
	},
	{
		id: "ayu",
		title: "Ayu",
		swatch: "#ffb454",
		dark: {
			theme: raw(ayuDark),
			backdrop: { stops: ["#ff8f40", "#f07178", "#7c3aed"], angle: 160, glow: "#ffd580" },
		},
		light: {
			theme: raw(ayuLight),
			backdrop: { stops: ["#ffe4b5", "#ffd0d4", "#d4e8ff"], angle: 160, glow: "#ffffff" },
		},
	},
	{
		id: "gruvbox",
		title: "Gruvbox",
		swatch: "#fabd2f",
		dark: {
			theme: raw(gruvboxDark),
			backdrop: { stops: ["#cc241d", "#d65d0e", "#fabd2f"], angle: 75, glow: "#fbf1c7" },
		},
		light: {
			theme: raw(gruvboxLight),
			backdrop: { stops: ["#f9e2b8", "#fbd3b0", "#e4ecbf"], angle: 75, glow: "#ffffff" },
		},
	},
	{
		id: "everforest",
		title: "Everforest",
		swatch: "#a7c080",
		dark: {
			theme: raw(everforestDark),
			backdrop: { stops: ["#2f5d50", "#83c092", "#dbbc7f"], angle: 140, glow: "#e6f2c9" },
		},
		light: {
			theme: raw(everforestLight),
			backdrop: { stops: ["#dfeccd", "#cfe9de", "#f3e6c8"], angle: 140, glow: "#ffffff" },
		},
	},
	{
		id: "solarized",
		title: "Solarized",
		swatch: "#268bd2",
		dark: {
			theme: raw(solarizedDark),
			backdrop: { stops: ["#073642", "#268bd2", "#2aa198", "#b58900"], angle: 30, glow: "#eee8d5" },
		},
		light: {
			theme: raw(solarizedLight),
			backdrop: { stops: ["#f5e6b8", "#f3d9c7", "#cfe6ef"], angle: 30, glow: "#ffffff" },
		},
	},
	{
		id: "vitesse",
		title: "Vitesse",
		swatch: "#4d9375",
		dark: {
			theme: raw(vitesseDark),
			backdrop: { stops: ["#14532d", "#4d9375", "#a3d9b1"], angle: 100, glow: "#e6ffe9" },
		},
		light: {
			theme: raw(vitesseLight),
			backdrop: { stops: ["#d9efe3", "#e5f2ec", "#f4e7df"], angle: 100, glow: "#ffffff" },
		},
	},
	{
		id: "mono",
		title: "Monochrome",
		swatch: "#9ca3af",
		dark: {
			theme: raw(minDark),
			backdrop: { stops: ["#52525b", "#27272a", "#09090b"], angle: 135, glow: "#ffffff" },
		},
		light: {
			theme: raw(minLight),
			backdrop: { stops: ["#fafafa", "#e4e4e7", "#d4d4d8"], angle: 135, glow: "#ffffff" },
		},
	},
];

export const DEFAULT_THEME_ID = "catppuccin";

export function getThemeFamily(id: string): ThemeFamily {
	return THEME_FAMILIES.find((t) => t.id === id) ?? (THEME_FAMILIES[0] as ThemeFamily);
}

export function allShikiThemes(): ThemeRegistrationRaw[] {
	return THEME_FAMILIES.flatMap((f) => [f.dark.theme, f.light.theme]);
}
