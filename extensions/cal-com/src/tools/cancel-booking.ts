import { Tool } from "@vicinae/api";
import { approval, run } from "../tools-api";

type Input = {
  /** Active account ID from get-me. */
  accountId: string;

  bookingUid: string;
  /** Reason shared with attendees. */
  cancellationReason: string;
};

export const confirmation: Tool.Confirmation<Input> = async (input) => approval("Cancel Booking", input);

export default async function tool(input: Input) {
  return run("cancel-booking", input);
}
