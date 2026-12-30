import { run } from "../tools-api";

type Input = { organizationId: number };

export default async function tool(input: Input) {
  return run("get-org-routing-forms", input);
}
