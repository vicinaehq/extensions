# DNS Lookup

A [Vicinae](https://github.com/vicinaehq/vicinae) extension for looking up DNS records for any domain.

## Features

- **A and AAAA records** for IPv4 and IPv6 addresses
- **Mail and routing records** including MX, TXT, NS and CNAME
- **Authoritative metadata** with SOA and service records (SRV)
- **Search from the command** by passing a domain as a direct argument
- **Copy actions** for the selected value or a complete markdown report
- **Caching** of complete results for five minutes per domain; refreshing always resolves again
- **Clear feedback** for invalid input, failed lookups and domains without matching records

## Usage

| Action                                | What it does                      |
| ------------------------------------- | --------------------------------- |
| Open the command                      | Type a domain in the search bar   |
| Type a domain as the command argument | Starts the lookup immediately     |
| `Ctrl` + `C`                          | Copies the selected record value  |
| `Ctrl` + `Shift` + `C`                | Copies a complete markdown report |
| `Ctrl` + `R`                          | Refreshes the current lookup      |

## How it works

The extension uses Node's built-in DNS resolver, so lookups use the DNS servers configured by the operating system. No API key, account or additional executable is required.

Results are grouped by record type. The selected record includes additional details in the detail panel, and the report action includes every record returned for the current query.

## Limitations

The results depend on the configured DNS resolver and the records published by the domain. Some record types may be absent, hidden by the authoritative server or resolved differently by public resolvers. The extension does not provide DNSSEC validation, zone transfers or DNS history.

## Development

Install the required dependencies and run the extension in development mode with:

```bash
npm install
npm run dev
```

Build the production bundle with:

```bash
npm run build
```
