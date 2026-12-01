import { Action, ActionPanel, Icon, LaunchProps, List } from "@vicinae/api";
import { useMemo, useState } from "react";
import { EMPTY_QUERY_PLACEHOLDER } from "./constants";
import {
  type ForecastEntry,
  useForecasts,
  useGeocode,
  useOwnLocation,
} from "./hooks";
import type { GeoLocation, OwnLocation, Place, WeatherResponse } from "./types";
import {
  formatDay,
  formatPrecipitation,
  formatTemperature,
  formatTemperatureAndRain,
  formatWind,
  weatherCondition,
} from "./utils";

function placeFromOwn(own: OwnLocation): Place {
  return {
    id: "own",
    name: own.city ?? "Your location",
    subtitle: [own.region, own.country].filter(Boolean).join(", "),
    latitude: own.latitude,
    longitude: own.longitude,
  };
}

function placeFromGeo(geo: GeoLocation): Place {
  return {
    id: `${geo.latitude},${geo.longitude}`,
    name: geo.name,
    subtitle: [geo.admin1, geo.country].filter(Boolean).join(", "),
    latitude: geo.latitude,
    longitude: geo.longitude,
  };
}

function forecastMarkdown(place: Place, weather: WeatherResponse): string {
  const { current, daily } = weather;
  const condition = weatherCondition(current.weatherCode, current.isDay);

  const forecastRows = daily.time.map((day, index) => {
    const dayCondition = weatherCondition(daily.weatherCode[index] ?? 0);
    const temperatureAndRain = formatTemperatureAndRain(
      daily.temperature2mMin[index] ?? 0,
      daily.temperature2mMax[index] ?? 0,
      daily.precipitationSum[index] ?? 0,
    );

    return `| ${formatDay(day, index)} | ${dayCondition.markdownIcon(18)} ${dayCondition.description} | ${temperatureAndRain} |`;
  });

  return [
    `# ${condition.markdownIcon(32)} ${formatTemperature(current.temperature2m)} — ${condition.description}`,
    "",
    `**${place.name}**`,
    "",
    "| | |",
    "|---|---|",
    `| Feels like | ${formatTemperature(current.apparentTemperature)} |`,
    `| Humidity | ${current.relativeHumidity2m}% |`,
    `| Wind | ${formatWind(current.windSpeed10m, current.windDirection10m)} |`,
    `| Precipitation | ${formatPrecipitation(current.precipitation ?? 0)} |`,
    `| Cloud cover | ${current.cloudCover ?? 0}% |`,
    `| UV index | ${current.uvIndex ?? "—"} |`,
    "",
    "## 7-day forecast",
    "",
    "| Day | Condition | Temp / Rain |",
    "|---|---|---|",
    ...forecastRows,
  ].join("\n");
}

function WeatherDetail({
  place,
  forecast,
  isLoading,
}: {
  place: Place;
  forecast: ForecastEntry | undefined;
  isLoading: boolean;
}) {
  if (forecast?.weather) {
    return (
      <List.Item.Detail markdown={forecastMarkdown(place, forecast.weather)} />
    );
  }

  if (isLoading) {
    return <List.Item.Detail markdown="Loading forecast…" />;
  }

  const reason = forecast?.error ? `\n\n${forecast.error}` : "";

  return <List.Item.Detail markdown={`No forecast available.${reason}`} />;
}

export default function Weather(
  props: LaunchProps<{ arguments: { city?: string } }>,
) {
  const [query, setQuery] = useState(props.arguments?.city?.trim() ?? "");
  const own = useOwnLocation();
  const geocode = useGeocode(query);
  const isSearching = query.trim().length > 0;

  const places = useMemo<Place[]>(() => {
    if (isSearching) return geocode.results.map(placeFromGeo);

    return own.location ? [placeFromOwn(own.location)] : [];
  }, [isSearching, geocode.results, own.location]);

  const {
    forecasts,
    isLoading: forecastsLoading,
    reload,
  } = useForecasts(places);

  const isLoading =
    (isSearching ? geocode.isLoading : own.isLoading) ||
    (places.length > 0 && forecastsLoading);

  const emptyTitle = isSearching
    ? geocode.isLoading
      ? "Searching cities…"
      : "No cities found"
    : own.isLoading
      ? "Detecting your location…"
      : "Could not detect your location";

  const emptyDescription = isSearching
    ? (geocode.error ?? "Type a city name to search.")
    : (own.error ?? "Check your internet connection.");

  return (
    <List
      isLoading={isLoading}
      isShowingDetail
      searchBarPlaceholder={EMPTY_QUERY_PLACEHOLDER}
      onSearchTextChange={setQuery}
    >
      {places.map((place) => {
        const forecast = forecasts[place.id];
        const current = forecast?.weather?.current;
        const condition = current
          ? weatherCondition(current.weatherCode, current.isDay)
          : undefined;

        return (
          <List.Item
            key={place.id}
            id={place.id}
            title={place.name}
            subtitle={place.subtitle}
            icon={condition?.icon ?? Icon.Cloud}
            accessories={
              current && condition
                ? [
                    {
                      text: formatTemperature(current.temperature2m),
                      tooltip: condition.description,
                    },
                  ]
                : []
            }
            detail={
              <WeatherDetail
                place={place}
                forecast={forecast}
                isLoading={forecastsLoading}
              />
            }
            actions={
              <ActionPanel>
                <Action
                  title="Refresh"
                  icon={Icon.ArrowClockwise}
                  shortcut={{ modifiers: ["cmd"], key: "r" }}
                  onAction={reload}
                />
              </ActionPanel>
            }
          />
        );
      })}
      <List.EmptyView
        icon={Icon.Cloud}
        title={emptyTitle}
        description={emptyDescription}
      />
    </List>
  );
}
