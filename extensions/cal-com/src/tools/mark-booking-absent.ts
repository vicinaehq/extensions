import { Tool } from "@vicinae/api";
import { approval, run } from "../tools-api";

type Input = {
  /** Active account ID from get-me. */
  accountId: string;

  bookingUid: string;
  /**
   * Optional per-attendee no-show list. Pass `attendees: [{ email, noShow: true }, ...]`
   * to mark specific attendees absent. Pass `host: true` to mark the host absent.
   */
  attendees?: Array<{ email: string; noShow: boolean }>;
  host?: boolean;
};

export const confirmation: Tool.Confirmation<Input> = async (input) => approval("Mark Booking No-Show", input);

export default async function tool(input: Input) {
  return run("mark-booking-absent", input);
}
