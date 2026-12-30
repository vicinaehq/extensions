import { Tool } from "@vicinae/api";
import { approval, run } from "../tools-api";

type Input = {
  /** Active account ID from get-me. */
  accountId: string;

  bookingUid: string;
  name: string;
  email: string;
  /** IANA timezone. */
  timeZone: string;
  /** BCP47 locale. Defaults to "en". */
  locale?: string;
};

export const confirmation: Tool.Confirmation<Input> = async (input) => approval("Add Booking Attendee", input);

export default async function tool(input: Input) {
  return run("add-booking-attendee", input);
}
