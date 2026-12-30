import { Tool } from "@vicinae/api";
import { approval, run } from "../tools-api";

type Input = {
  /** Active account ID from get-me. */
  accountId: string;
  bookingUid: string;
};

export const confirmation: Tool.Confirmation<Input> = async (input) => approval("Confirm Booking", input);

export default async function tool(input: Input) {
  return run("confirm-booking", input);
}
