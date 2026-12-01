import { Color, Icon, type Image } from "@vicinae/api";
import { type GlyphName, glyphDataUrl } from "./condition-icons";

export interface WeatherCondition {
  description: string;
  /** Vicinae icon, for list items and metadata. */
  icon: Image.ImageLike;
  /** Returns the same icon as a markdown image, `size` pixels wide. */
  markdownIcon: (size: number) => string;
}

interface ConditionVisual {
  icon: Icon;
  glyph: GlyphName;
  tint: Color;
  /** Hex equivalent of `tint`, readable on both light and dark themes. */
  hex: string;
}

interface ConditionSpec {
  description: string;
  day: ConditionVisual;
  /** Only set when the condition looks different at night. */
  night?: ConditionVisual;
}

const YELLOW = "#EAB308";
const PURPLE = "#A855F7";
const GRAY = "#94A3B8";
const BLUE = "#3B82F6";
const MAGENTA = "#D946EF";
const ICE = "#38BDF8";
const ORANGE = "#F97316";

const SUN: ConditionVisual = {
  icon: Icon.Sun,
  glyph: "sun",
  tint: Color.Yellow,
  hex: YELLOW,
};
const MOON: ConditionVisual = {
  icon: Icon.Moon,
  glyph: "moon",
  tint: Color.Purple,
  hex: PURPLE,
};
const SUN_CLOUDS: ConditionVisual = {
  icon: Icon.CloudSun,
  glyph: "cloudSun",
  tint: Color.Yellow,
  hex: YELLOW,
};
const CLOUDY: ConditionVisual = {
  icon: Icon.Cloud,
  glyph: "cloud",
  tint: Color.SecondaryText,
  hex: GRAY,
};
const FOG: ConditionVisual = {
  icon: Icon.Cloud,
  glyph: "fog",
  tint: Color.SecondaryText,
  hex: GRAY,
};
const DRIZZLE: ConditionVisual = {
  icon: Icon.Raindrop,
  glyph: "drizzle",
  tint: Color.Blue,
  hex: BLUE,
};
const RAIN: ConditionVisual = {
  icon: Icon.CloudRain,
  glyph: "rain",
  tint: Color.Blue,
  hex: BLUE,
};
const FREEZING: ConditionVisual = {
  icon: Icon.CloudRain,
  glyph: "rain",
  tint: Color.Magenta,
  hex: MAGENTA,
};
const SNOW: ConditionVisual = {
  icon: Icon.CloudSnow,
  glyph: "snow",
  tint: Color.PrimaryText,
  hex: ICE,
};
const HEAVY_SNOW: ConditionVisual = {
  icon: Icon.Snowflake,
  glyph: "snowflake",
  tint: Color.PrimaryText,
  hex: ICE,
};
const THUNDER: ConditionVisual = {
  icon: Icon.CloudLightning,
  glyph: "thunder",
  tint: Color.Orange,
  hex: ORANGE,
};

/** WMO weather interpretation codes, as returned by Open-Meteo. */
const WEATHER_CODES: Record<number, ConditionSpec> = {
  0: { description: "Clear sky", day: SUN, night: MOON },
  1: { description: "Mainly clear", day: SUN_CLOUDS, night: MOON },
  2: { description: "Partly cloudy", day: SUN_CLOUDS, night: CLOUDY },
  3: { description: "Overcast", day: CLOUDY },
  45: { description: "Fog", day: FOG },
  48: { description: "Depositing rime fog", day: FOG },
  51: { description: "Light drizzle", day: DRIZZLE },
  53: { description: "Moderate drizzle", day: DRIZZLE },
  55: { description: "Dense drizzle", day: DRIZZLE },
  56: { description: "Light freezing drizzle", day: FREEZING },
  57: { description: "Dense freezing drizzle", day: FREEZING },
  61: { description: "Slight rain", day: RAIN },
  63: { description: "Moderate rain", day: RAIN },
  65: { description: "Heavy rain", day: RAIN },
  66: { description: "Light freezing rain", day: FREEZING },
  67: { description: "Heavy freezing rain", day: FREEZING },
  71: { description: "Slight snow", day: SNOW },
  73: { description: "Moderate snow", day: SNOW },
  75: { description: "Heavy snow", day: HEAVY_SNOW },
  77: { description: "Snow grains", day: SNOW },
  80: { description: "Slight rain showers", day: RAIN },
  81: { description: "Moderate rain showers", day: RAIN },
  82: { description: "Violent rain showers", day: RAIN },
  85: { description: "Slight snow showers", day: SNOW },
  86: { description: "Heavy snow showers", day: HEAVY_SNOW },
  95: { description: "Thunderstorm", day: THUNDER },
  96: { description: "Thunderstorm with slight hail", day: THUNDER },
  99: { description: "Thunderstorm with heavy hail", day: THUNDER },
};

const UNKNOWN: ConditionSpec = { description: "Unknown", day: CLOUDY };

export function weatherCondition(code: number, isDay = true): WeatherCondition {
  const spec = WEATHER_CODES[code] ?? UNKNOWN;
  const visual = !isDay && spec.night ? spec.night : spec.day;

  return {
    description: spec.description,
    icon: { source: visual.icon, tintColor: visual.tint },
    markdownIcon: (size) =>
      `![${spec.description}](${glyphDataUrl(visual.glyph, visual.hex, size)})`,
  };
}

const WIND_DIRECTIONS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

export function windDirectionLabel(degrees: number): string {
  const index = Math.round(degrees / 45) % 8;

  return WIND_DIRECTIONS[index] ?? "N";
}

export function formatTemperature(value: number): string {
  return `${Math.round(value)}°C`;
}

export function formatWind(speed: number, degrees: number): string {
  return `${Math.round(speed)} km/h ${windDirectionLabel(degrees)}`;
}

/** Keeps one decimal so light rain (e.g. 0.4 mm) is not shown as 0 mm. */
export function formatPrecipitation(value: number): string {
  return `${Number(value.toFixed(1))} mm`;
}

/**
 * Compact "18°–25° / 0.3 mm" cell for the forecast table. Precipitation is only
 * shown on days that have some, so dry days stay short.
 */
export function formatTemperatureAndRain(
  min: number,
  max: number,
  precipitation: number,
): string {
  const range = `${Math.round(min)}°–${Math.round(max)}°`;

  return precipitation >= 0.05
    ? `${range} / ${formatPrecipitation(precipitation)}`
    : range;
}

export function formatDay(isoDate: string, index: number): string {
  if (index === 0) return "Today";

  const date = new Date(`${isoDate}T00:00:00`);

  return date.toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
  });
}

export function toMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Unexpected error";
}
