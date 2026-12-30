import { Tool } from "@vicinae/api";
import { approval, run } from "../tools-api";

type Input = {
  /** Active account ID from get-me. */
  accountId: string;

  organizationId: number;
  userId: number;
  /** "OWNER" | "ADMIN" | "MEMBER". Default "MEMBER". */
  role?: "OWNER" | "ADMIN" | "MEMBER";
  accepted?: boolean;
};

export const confirmation: Tool.Confirmation<Input> = async (input) => approval("Create Organization Membership", input);

export default async function tool(input: Input) {
  return run("create-org-membership", input);
}
