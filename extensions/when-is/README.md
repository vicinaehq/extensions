# When Is

A [Vicinae](https://github.com/vicinaehq/vicinae) extension that turns natural language phrases such as
"two Fridays from now" or "from tomorrow to in three weeks" into concrete dates and date ranges, and
creates calendar events from them.

## Features

- **Parse date / time** (list command): type a phrase and get ranked interpretations as you type. Ambiguous phrases
  ("next friday") show every reasonable reading, best first. Each result shows a detail pane with start,
  end, duration, relative time, weekday, ISO week number, ISO 8601 value, the matched text and how it was
  interpreted. Actions:
  - Create Event (opens the event form prefilled)
  - Copy ISO 8601, Copy Human-Readable, Copy As… (Unix timestamp, days until, and more), Copy ICS Event
  - Open Day in Google Calendar, Save ICS to Downloads
  - With an empty search: today's date and clickable example phrases.
  - Takes an optional inline `phrase` argument, and can be used as a fallback command from root search.
- **Create Event** (form command): Title, When (with a live preview of the interpretation), a choice
  between interpretations when the phrase is ambiguous, All-day, Location, Notes and a target:
  - default calendar app (writes a `.ics` file and opens it),
  - Google Calendar (opens a prefilled event template in the browser),
  - Outlook.com (opens a prefilled compose page).
  Secondary actions: Copy ICS, Save ICS to Downloads, open in Google Calendar / Outlook.com.
- Parsing is done by a custom grammar for relative phrases and ranges, with
  [chrono-node](https://github.com/wanasit/chrono) as a fallback for absolute dates. Everything runs locally.

## Supported phrases (examples)

Reference: Tuesday, December 8, 2026, 10:00.

| Phrase | Result |
|---|---|
| two Fridays from now | Fri, Dec 18, 2026 |
| from tomorrow to in three weeks | Wed, Dec 9 → Tue, Dec 29, 2026 (21 days) |
| next friday | Fri, Dec 11 (alternative: Fri, Dec 18) |
| this weekend | Sat, Dec 12 → Sun, Dec 13 |
| tomorrow at 3pm | Wed, Dec 9, 15:00 |
| first monday of january | Mon, Jan 4, 2027 |
| between monday and wednesday | Mon, Dec 14 → Wed, Dec 16 |
| friday 9-5 | Fri, Dec 11, 09:00 → 17:00 |
| 3 days before christmas | Tue, Dec 22 |
| the weekend after next | Sat, Dec 26 → Sun, Dec 27 |
| noon on the 3rd friday of next month | Fri, Jan 15, 2027, 12:00 |
| 2 weeks from next monday at 9 | Mon, Dec 28, 09:00 |

More of what the grammar understands:

- Days: today, tomorrow, yesterday, tonight, the day after tomorrow, now, eod / end of day, next business day,
  a week today, monday week, same time tomorrow, this time next week.
- Weekdays: friday, this friday, this coming friday, next friday, last friday, friday after next,
  friday the 13th, 2nd friday from now, 3 fridays ago, friday in 2 weeks.
- Offsets: in 3 days, in 2 hours, in a couple of weeks, 2,5 hours from now, 10 business days from today,
  a month after jan 31 (clamped to month end), 2 weeks after christmas, a week from friday.
- Periods (ranges): this/next/last week, month, year; this/next weekend; first/last week of december.
- Boundaries: end of the month, end of next month, start of next week, mid next month.
- Ordinal weekdays: the last friday of next month, the second tuesday in march.
- Times: at 3pm, 3:30 pm, 15:30, 10.30am, 0930, half past 3, quarter to 5, noon, midnight, in the morning,
  tonight at 9.
- Ranges: from A to B, A to B, A until B, A through B, between A and B, A - B, A -> B,
  wed-fri next week, tomorrow from 2pm to 4pm, friday for 3 days, for 2 weeks starting monday,
  the next 3 days, the past 7 days, until friday, until 5pm.
- Fixed holidays: christmas (eve), boxing day, new year's (eve), halloween, valentine's day.
- Absolute dates via chrono-node: december 25, march 3rd at 5pm, 2027-01-15, 1/15, the 15th.

Recurrences ("every friday", "weekly") are intentionally not parsed: they are not a single date or range.

## Preferences

| Preference | Values | Default |
|---|---|---|
| Week Starts On | Monday, Sunday | Monday |
| Meaning of "Next <Weekday>" | Upcoming occurrence, Occurrence in the following week | Upcoming occurrence |
| Default Event Duration | 15, 30, 60, 90, 120 minutes | 1 hour |
| Create Events In | Default calendar app (.ics file), Google Calendar, Outlook.com | .ics file |
| Browser | Any installed app (for Google Calendar / Outlook.com links) | Your desktop's default browser (via `xdg-open`) |

## Development

Node is provided through Nix:

```sh
nix shell nixpkgs#nodejs_22 -c npm install
nix shell nixpkgs#nodejs_22 -c npm run dev        # with Vicinae running: hot-reloads the extension
nix shell nixpkgs#nodejs_22 -c npm run typecheck
nix shell nixpkgs#nodejs_22 -c npm test           # vitest, TZ pinned to America/Toronto
```

Layout:

- `src/lib/parser.ts` – natural language to `ParseResult[]` (pure, no Vicinae imports)
- `src/lib/numbers.ts`, `src/lib/format.ts`, `src/lib/calendar.ts` – number words, formatting, events / ICS / calendar URLs
- `src/lib/preferences.ts` – typed preferences
- `src/components/` – shared UI (result item, event form)
- `src/when-is.tsx`, `src/create-event.tsx` – the two commands
- `test/` – unit tests for the pure modules

`SPEC.md` is the internal contract for types and parsing semantics.

## Installation

```sh
nix shell nixpkgs#nodejs_22 -c npm install
nix shell nixpkgs#nodejs_22 -c npm run build
```

`npm run build` (`vici build`) bundles the extension and installs it into Vicinae's local extensions
directory. To build somewhere else instead, pass an output directory: `npm run build -- -o /tmp/when-is-build`.

## License

MIT — see [LICENSE](LICENSE).
