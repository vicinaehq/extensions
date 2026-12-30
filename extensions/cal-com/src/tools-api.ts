import { accounts, client } from "./store";
import { Client, day, Profile, Query, Request, segment } from "./api";

export async function approval(action: string, input: Query) {
  const [a] = await accounts();
  if (!a || input.accountId !== a.id) throw Error("Account changed. Run Get My Profile again.");
  return {
    message: `${action} on ${a.name} (${a.username})?`,
    info: Object.entries(input)
      .filter(([k]) => k !== "accountId")
      .map(([name, value]) => ({ name, value: JSON.stringify(value) })),
  };
}

function parse(value: unknown, label: string) {
  try {
    return JSON.parse(String(value));
  } catch {
    throw Error(`Check JSON in ${label}.`);
  }
}
export function route(name: string, fields: Query): Request {
  const p = { ...fields };
  const id = (key: string) => {
    const s = segment(p[key]);
    delete p[key];
    return s;
  };
  const get = (path: string) => ({ path, params: p });
  const post = (path: string, body = p): Request => ({ path, method: "POST", body });
  const patch = (path: string): Request => ({ path, method: "PATCH", body: p });
  const drop = (path: string): Request => ({ path, method: "DELETE" });
  const booking = () => `bookings/${id("bookingUid")}`;
  const org = () => `organizations/${id("organizationId")}`;
  for (const field of ["locations", "availability", "overrides", "bookingFieldsResponses", "metadata", "response"]) {
    const key = field + "Json";
    if (p[key] != null) {
      p[field] = parse(p[key], key);
      delete p[key];
    }
  }
  switch (name) {
    case "get-me":
      return get("me");
    case "update-me":
      return patch("me");
    case "get-event-types":
      return get("event-types");
    case "get-event-type":
      return get(`event-types/${id("eventTypeId")}`);
    case "create-event-type":
      return post("event-types");
    case "update-event-type":
      return patch(`event-types/${id("eventTypeId")}`);
    case "delete-event-type":
      return drop(`event-types/${id("eventTypeId")}`);
    case "get-bookings":
      p.status ??= "upcoming";
      return get("bookings");
    case "get-booking":
      return get(booking());
    case "create-booking": {
      const { attendeeName, attendeeEmail, attendeeTimeZone, attendeePhoneNumber, ...rest } = p;
      return post("bookings", {
        ...rest,
        attendee: { name: attendeeName, email: attendeeEmail, timeZone: attendeeTimeZone, phoneNumber: attendeePhoneNumber },
      });
    }
    case "reschedule-booking":
      return post(`${booking()}/reschedule`);
    case "cancel-booking":
      return post(`${booking()}/cancel`);
    case "confirm-booking":
      return post(`${booking()}/confirm`);
    case "mark-booking-absent":
      return post(`${booking()}/mark-no-show`);
    case "get-booking-attendees":
      return get(`${booking()}/attendees`);
    case "get-booking-attendee":
      return get(`${booking()}/attendees/${id("attendeeId")}`);
    case "add-booking-attendee":
      return post(`${booking()}/attendees`);
    case "get-schedules":
      return get("schedules");
    case "get-schedule":
      return get(`schedules/${id("scheduleId")}`);
    case "get-default-schedule":
      return get("schedules/default");
    case "create-schedule":
      return post("schedules");
    case "update-schedule":
      return patch(`schedules/${id("scheduleId")}`);
    case "delete-schedule":
      return drop(`schedules/${id("scheduleId")}`);
    case "get-availability":
      return get("slots");
    case "get-conferencing-apps":
      return get("conferencing");
    case "calculate-routing-form-slots":
      return post(`routing-forms/${id("routingFormId")}/slots`);
    case "get-org-memberships":
      return get(`${org()}/memberships`);
    case "create-org-membership":
      p.role ??= "MEMBER";
      return post(`${org()}/memberships`);
    case "get-org-membership":
      return get(`${org()}/memberships/${id("membershipId")}`);
    case "delete-org-membership":
      return drop(`${org()}/memberships/${id("membershipId")}`);
    case "get-org-routing-forms":
      return get(`${org()}/routing-forms`);
    case "get-org-routing-form-responses":
      return get(`${org()}/routing-forms/${id("routingFormId")}/responses`);
    default:
      throw Error("Unknown Cal.com action.");
  }
}
async function busy(c: Client, p: Query) {
  const { connectedCalendars } = await c.get<{
    connectedCalendars: { credentialId: number; calendars: { externalId: string; isSelected: boolean }[] }[];
  }>("calendars");
  const calendar = connectedCalendars
    .filter((g) => p.credentialId == null || g.credentialId === p.credentialId)
    .flatMap((g) => g.calendars.filter((x) => x.isSelected).map((x) => `${g.credentialId},${x.externalId}`));
  if (!calendar.length) throw Error("Select a connected calendar in Cal.com first.");
  const timeZone = c.account.zone;
  const start = Date.parse(String(p.start)),
    end = Date.parse(String(p.end));
  if (!(end > start)) throw Error("Enter a valid start and end.");
  const rows = await c.get<{ start: string; end: string }[]>("calendars/busy-times", {
    calendar,
    timeZone,
    dateFrom: day(String(p.start), timeZone),
    dateTo: day(String(p.end), timeZone),
  });
  return rows.filter((r) => Date.parse(r.start) < end && Date.parse(r.end) > start);
}
export async function run(name: string, input: Query = {}): Promise<unknown> {
  const [a] = await accounts();
  const c = await client(a);
  const { accountId, ...p } = input;
  if (name === "get-busy-times") return busy(c, p);
  const request = route(name, p);
  if (request.method && accountId !== a.id) throw Error("Run Get My Profile and confirm the active account first.");
  if (name.includes("-org-")) {
    const me = await c.get<Profile>("me");
    if ((me.organizationId ?? me.organization?.id) !== p.organizationId)
      throw Error("The active Cal.com account does not belong to this organisation.");
  }
  const result = await c.page<unknown>(request);
  if (name === "get-me") return { accountId: a.id, accountName: a.name, profile: result.data };
  return result.pagination ? result : (result.data ?? { success: true });
}
