import { Tool } from "@vicinae/api";
import { approval, run } from "../tools-api";

type Input = {
  /** Active account ID from get-me. */
  accountId: string;

  scheduleId: number;
  /** New schedule name. */
  name?: string;
  /** IANA timezone, e.g. "America/Los_Angeles". */
  timeZone?: string;
  /** Set this schedule as default. */
  isDefault?: boolean;
  /** Weekly availability rules as a JSON-encoded array of `{ "days": ["Monday", ...], "startTime": "09:00", "endTime": "17:00" }`. */
  availabilityJson?: string;
  /** Date-specific overrides as a JSON-encoded array of `{ "date": "YYYY-MM-DD", "startTime": "09:00", "endTime": "17:00" }`. */
  overridesJson?: string;
};

export const confirmation: Tool.Confirmation<Input> = async (input) => approval("Update Schedule", input);

export default async function tool(input: Input) {
  return run("update-schedule", input);
}
