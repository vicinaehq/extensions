# Weather

A [Vicinae](https://github.com/vicinaehq/vicinae) extension for checking the current weather and a 7-day forecast.

## Features

- **Your location by default** - detects your location from your public IP and shows its weather
- **Look up any city** - type a city name in the argument or the search bar; the best match is selected automatically
- **Current conditions** - temperature, feels-like, humidity, wind, precipitation, cloud cover and UV index
- **7-day forecast** - daily condition, min/max temperature and precipitation
- **Condition icons** - every WMO weather code maps to its own coloured icon, shown in the list, next to the current temperature and on every day of the 7-day forecast table, with a moon at night for clear skies

## Usage

| Action           | What it does                                                 |
| ---------------- | ------------------------------------------------------------ |
| Open the command | Asks for a city (leave blank for your location)              |
| Type a city      | Searches and shows the best match, with other matches listed |
| `Ctrl` + `R`     | Refreshes the forecast                                       |

## How it works

Your location is resolved from your public IP via [ipwho.is](https://ipwho.is). Weather data comes from [Open-Meteo](https://open-meteo.com), which needs no API key. City search uses Open-Meteo's geocoding API and picks the best match by relevance.

## Limitations

Location from IP is an approximation and can be off by a city. Forecasts are provided in Celsius and kilometres per hour.

## Development

```bash
npm install
npm run dev
```

Build the production bundle with:

```bash
npm run build
```
