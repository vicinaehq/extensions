import { Tool } from "@vicinae/api";
import { approval, run } from "../tools-api";

type Input = {
  /** Active account ID from get-me. */
  accountId: string;

  eventTypeId: number;
  title?: string;
  slug?: string;
  lengthInMinutes?: number;
  description?: string;
  hidden?: boolean;
  /** Locations as a JSON-encoded array (same shape as create-event-type's locationsJson). */
  locationsJson?: string;
  disableGuests?: boolean;
  price?: number;
  currency?: string;
};

export const confirmation: Tool.Confirmation<Input> = async (input) => approval("Update Event Type", input);

export default async function tool(input: Input) {
  return run("update-event-type", input);
}
