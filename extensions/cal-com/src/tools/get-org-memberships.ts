import { run } from "../tools-api";

type Input = {
  /** Organization id. Look up via get_me (organization.id) if unknown. */
  organizationId: number;
};

export default async function tool(input: Input) {
  return run("get-org-memberships", input);
}
