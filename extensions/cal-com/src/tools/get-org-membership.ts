import { run } from "../tools-api";

type Input = {
  organizationId: number;
  membershipId: number;
};

export default async function tool(input: Input) {
  return run("get-org-membership", input);
}
