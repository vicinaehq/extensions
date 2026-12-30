import { run } from "../tools-api";

type Input = {
  /** Filter by user (id or username). Defaults to authenticated user. */
  username?: string;
};

export default async function tool(input: Input) {
  return run("get-event-types", input);
}
