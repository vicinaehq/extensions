import { Tool } from "@vicinae/api";
import { approval, run } from "../tools-api";

type Input = {
  /** Active account ID from get-me. */
  accountId: string;

  /** Display name. */
  name?: string;
  /** Cal.com username (the slug after cal.com/). */
  username?: string;
  /** Short bio. */
  bio?: string;
  /** IANA timezone, e.g. "America/Los_Angeles". */
  timeZone?: string;
  /** "Sunday" | "Monday" | ... */
  weekStart?: string;
  /** 12 or 24. */
  timeFormat?: number;
  /** BCP47, e.g. "en". */
  locale?: string;
};

export const confirmation: Tool.Confirmation<Input> = async (input) => approval("Update My Profile", input);

export default async function tool(input: Input) {
  return run("update-me", input);
}
