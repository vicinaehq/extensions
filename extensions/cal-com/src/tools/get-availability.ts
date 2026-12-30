import { run } from "../tools-api";

type Input = {
  /** Event type id to check availability for. */
  eventTypeId: number;
  /** ISO 8601 start of the search window. */
  start: string;
  /** ISO 8601 end of the search window. */
  end: string;
  /** Slot length in minutes (defaults to event type duration). */
  duration?: number;
  /** IANA timezone to format slots in (e.g. "America/Los_Angeles"). */
  timeZone?: string;
  /** Username to scope availability to. Defaults to authenticated user. */
  username?: string;
};

export default async function tool(input: Input) {
  return run("get-availability", input);
}
