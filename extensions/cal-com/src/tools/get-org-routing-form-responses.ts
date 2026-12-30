import { run } from "../tools-api";

type Input = {
  organizationId: number;
  routingFormId: string;
  /** Page size. */
  take?: number;
  /** Skip count. */
  skip?: number;
};

export default async function tool(input: Input) {
  return run("get-org-routing-form-responses", input);
}
