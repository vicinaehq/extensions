# Cal.com for Vicinae

Open **Accounts** and enter a name and a Cal.com API key from Settings > Security. Choose Global or EU, then select **Test and Save** to check your profile.

For a self-hosted account, enter the full HTTPS API address ending in `/v2` and the public booking site. The server needs the same endpoints and versions as Cal.com Cloud.

Vicinae keeps each key in its token store. The account list holds names, addresses, user names and time zones. Adding an account selects it. Use **Accounts** to switch, test, edit or forget an account. Removing one leaves its bookings intact.

| Command | What it does |
| --- | --- |
| Next Meeting | Updates the subtitle every minute. Open it to see confirmed meetings, then press Enter to join an HTTPS call. |
| View Bookings | Filter by status and browse pages. Open Actions to confirm, decline, cancel, request a new time or mark an attendee absent. A reschedule request cancels the original meeting. |
| Share Meeting Link | Copy, paste or open a link, or make a single-use link. |
| Quick Availability | Choose an event type and browse seven days at a time. Copying a time and link leaves the slot open. |
| View Availability | Review schedules, change defaults, edit hours or add date overrides. Use `09:00-12:00, 13:00-17:00` for split days. |
| Out of Office | Review, edit and remove time off. |
| Create Out of Office | Enter inclusive dates in the account time zone and optionally redirect to a teammate. |

Meeting details show local and attendee times. You can set a second time zone for free slots and meetings without attendee time zones. Use an IANA name such as `Europe/Paris`.

The 33 tools cover profiles, event types, bookings, schedules, availability, calendars, conferencing, routing forms and organisation membership. Changes require the active account ID from Get My Profile. Vicinae controls the approval prompt and may omit the custom summary. Check the tool inputs before approving. Organisation commands require the appropriate account and role.

## Development

Run `npm ci`, then `npm run lint` and `npm run build -- -o /path/to/output`. Run `bun checks/smoke.ts` to check dates, schedules, booking requests and pagination with sample data.

## Credits

Based on the [Raycast Cal.com extension](https://github.com/raycast/extensions/tree/5a64524918e1af26a582bb33d608cf535dd84329/extensions/cal-com-share-meeting-links) by eluce2, with contributions from peduarte, pernielsentikaer, alexs, stelo, runofthemilgeek and andrewbenson. The icon and tool input definitions come from that extension. See [LICENSE](LICENSE).
