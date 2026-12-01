export interface GeoLocation {
  name: string;
  admin1?: string | undefined;
  country?: string | undefined;
  countryCode?: string | undefined;
  latitude: number;
  longitude: number;
}

export interface WeatherCurrent {
  time: string;
  isDay: boolean;
  temperature2m: number;
  relativeHumidity2m: number;
  apparentTemperature: number;
  weatherCode: number;
  windSpeed10m: number;
  windDirection10m: number;
  uvIndex?: number | undefined;
  precipitation?: number | undefined;
  cloudCover?: number | undefined;
}

export interface WeatherDaily {
  time: string[];
  weatherCode: number[];
  temperature2mMax: number[];
  temperature2mMin: number[];
  precipitationSum: number[];
}

export interface WeatherResponse {
  latitude: number;
  longitude: number;
  timezone: string;
  current: WeatherCurrent;
  daily: WeatherDaily;
}

export interface OwnLocation {
  latitude: number;
  longitude: number;
  city?: string | undefined;
  region?: string | undefined;
  country?: string | undefined;
  countryCode?: string | undefined;
}

/** A place shown in the list, either the user's own location or a search hit. */
export interface Place {
  id: string;
  name: string;
  subtitle: string;
  latitude: number;
  longitude: number;
}
