import { Tool } from "@vicinae/api";
import { approval, run } from "../tools-api";

type Input = {
  /** Active account ID from get-me. */
  accountId: string;

  /** Event type id to book. */
  eventTypeId: number;
  /** ISO 8601 start time (must include timezone, e.g. "2026-06-01T14:00:00Z"). */
  start: string;
  /** IANA timezone, e.g. "America/Los_Angeles". */
  attendeeTimeZone: string;
  /** Attendee's name. */
  attendeeName: string;
  /** Attendee's email. */
  attendeeEmail: string;
  /** Optional booking title override. */
  title?: string;
  /** Optional meeting URL override. */
  location?: string;
  /** Phone number for SMS notifications. */
  attendeePhoneNumber?: string;
  /** Additional booking-field responses (event type's custom questions) as a JSON-encoded object keyed by field slug. */
  bookingFieldsResponsesJson?: string;
  /** Optional metadata as a JSON-encoded object. */
  metadataJson?: string;
  /** Cal.com user ID. Defaults to the event type owner. */
  userId?: number;
};

export const confirmation: Tool.Confirmation<Input> = async (input) => approval("Create Booking", input);

export default async function tool(input: Input) {
  return run("create-booking", input);
}
