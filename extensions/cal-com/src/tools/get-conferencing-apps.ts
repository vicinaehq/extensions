import { run } from "../tools-api";

type Input = {};

export default async function tool(input: Input) {
  return run("get-conferencing-apps", input);
}
