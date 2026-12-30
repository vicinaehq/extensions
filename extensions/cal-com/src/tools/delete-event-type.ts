import { Tool } from "@vicinae/api";
import { approval, run } from "../tools-api";

type Input = {
  /** Active account ID from get-me. */
  accountId: string;
  eventTypeId: number;
};

export const confirmation: Tool.Confirmation<Input> = async (input) => approval("Delete Event Type", input);

export default async function tool(input: Input) {
  return run("delete-event-type", input);
}
