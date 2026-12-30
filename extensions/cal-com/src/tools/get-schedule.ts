import { run } from "../tools-api";

type Input = { scheduleId: number };

export default async function tool(input: Input) {
  return run("get-schedule", input);
}
