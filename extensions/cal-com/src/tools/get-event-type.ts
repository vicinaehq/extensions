import { run } from "../tools-api";

type Input = {
  /** Numeric event type id. */
  eventTypeId: number;
};

export default async function tool(input: Input) {
  return run("get-event-type", input);
}
