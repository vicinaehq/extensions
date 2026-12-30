import { run } from "../tools-api";

type Input = {
  /** ISO 8601 start of window. */
  start: string;
  /** ISO 8601 end of window. */
  end: string;
  /** Limit to a specific connected calendar credential id. */
  credentialId?: number;
};

export default async function tool(input: Input) {
  return run("get-busy-times", input);
}
