import { Tool } from "@vicinae/api";
import { approval, run } from "../tools-api";

type Input = {
  /** Active account ID from get-me. */
  accountId: string;

  /** Booking UID to reschedule. */
  bookingUid: string;
  /** New ISO 8601 start time. */
  start: string;
  /** Optional reschedule reason shown to attendees. */
  rescheduleReason?: string;
  /** Cal.com user id rescheduling (defaults to authenticated user). */
  rescheduledBy?: number;
  /** Update attendee's timezone for this booking. */
  attendeeTimeZone?: string;
};

export const confirmation: Tool.Confirmation<Input> = async (input) => approval("Reschedule Booking", input);

export default async function tool(input: Input) {
  return run("reschedule-booking", input);
}
