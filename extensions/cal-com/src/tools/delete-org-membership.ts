import { Tool } from "@vicinae/api";
import { approval, run } from "../tools-api";

type Input = {
  /** Active account ID from get-me. */
  accountId: string;

  organizationId: number;
  membershipId: number;
};

export const confirmation: Tool.Confirmation<Input> = async (input) => approval("Remove Organization Membership", input);

export default async function tool(input: Input) {
  return run("delete-org-membership", input);
}
