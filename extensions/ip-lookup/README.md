# IP Lookup

A [Vicinae](https://github.com/vicinaehq/vicinae) extension for checking your public IP address and geolocating any IP.

## Features

- **Both IP families at once** - shows your public IPv4 and IPv6 addresses side by side, each with its own location
- **ISP, ASN and organization** of the connection
- **Country, region and city** with the country flag
- **Coordinates** with an action to open the location in OpenStreetMap
- **Timezone** and postal code when the provider reports them
- **Look up any IP** by typing an IPv4 or IPv6 address in the search bar
- **Copy the IP or a full markdown report** of the result
- **Private and reserved addresses** are rejected with a clear explanation instead of a failed request
- **Always-fresh addresses** - your IPs are detected on every open, so toggling a VPN shows up immediately; only the geolocation of each IP is cached for a few minutes

## How it works

Your own address is resolved through family-specific endpoints (`api4.ipify.org` and `api6.ipify.org`), so a dual-stack machine reports both stacks instead of only the one used for the request.

Geolocation comes from [ipwho.is](https://ipwho.is), with [ipapi.co](https://ipapi.co) as a fallback. Neither requires an API key or an account. Country flags are served by [flagcdn.com](https://flagcdn.com).

## Usage

| Action                     | What it does                                                            |
| -------------------------- | ----------------------------------------------------------------------- |
| Open the command           | Asks for an IP address (leave blank for your own) and shows its details |
| Type an IP in the argument | Looks up that address after a short debounce                            |
| `Ctrl` + `C`               | Copies the selected IP address                                          |
| `Ctrl` + `Shift` + `C`     | Copies a full markdown report                                           |
| `Ctrl` + `R`               | Refreshes the data                                                      |

## Limitations

IP geolocation is an approximation: mobile and IPv6 connections can resolve to a city that is not exactly yours. Private, loopback and link-local addresses have no public geolocation and are rejected before any request is made.

## Development

You can install the required dependencies and run your extension in development mode like so:

```bash
npm install
npm run dev
```

If you want to build the production bundle, simply run:

```bash
npm run build
```
