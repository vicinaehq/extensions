import { Tool } from "@vicinae/api";
import { approval, run } from "../tools-api";

type Input = {
  /** Active account ID from get-me. */
  accountId: string;
  scheduleId: number;
};

export const confirmation: Tool.Confirmation<Input> = async (input) => approval("Delete Schedule", input);

export default async function tool(input: Input) {
  return run("delete-schedule", input);
}
