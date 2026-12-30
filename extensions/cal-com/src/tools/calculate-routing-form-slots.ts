import { Tool } from "@vicinae/api";
import { approval, run } from "../tools-api";

type Input = {
  /** Active account ID from get-me. */
  accountId: string;

  routingFormId: string;
  /** Routing form field responses as a JSON-encoded object keyed by field id. */
  responseJson: string;
  /** ISO 8601 start of window to search. */
  start: string;
  /** ISO 8601 end of window. */
  end: string;
  /** IANA timezone for the returned slots. */
  timeZone?: string;
};

export const confirmation: Tool.Confirmation<Input> = async (input) => approval("Calculate Routing Form Slots", input);

export default async function tool(input: Input) {
  return run("calculate-routing-form-slots", input);
}
