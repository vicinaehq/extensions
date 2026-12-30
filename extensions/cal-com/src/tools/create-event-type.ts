import { Tool } from "@vicinae/api";
import { approval, run } from "../tools-api";

type Input = {
  /** Active account ID from get-me. */
  accountId: string;

  /** Title shown on the booking page. */
  title: string;
  /** URL slug (defaults to slugified title). */
  slug?: string;
  /** Length in minutes (e.g. 15, 30, 60). */
  lengthInMinutes: number;
  /** Description shown to bookers. */
  description?: string;
  /** Hidden from your public booking page. */
  hidden?: boolean;
  /**
   * Locations as a JSON-encoded array. Each entry: `{ "type": "integration", "integration": "office365_video" }` or `{ "type": "link", "link": "https://..." }`.
   * Set up complex locations in Cal.com. Leave blank for the defaults.
   */
  locationsJson?: string;
  /** Disable additional guests. */
  disableGuests?: boolean;
  /** Cents per booking (paid events). */
  price?: number;
  /** Currency code, e.g. "USD". */
  currency?: string;
};

export const confirmation: Tool.Confirmation<Input> = async (input) => approval("Create Event Type", input);

export default async function tool(input: Input) {
  return run("create-event-type", input);
}
