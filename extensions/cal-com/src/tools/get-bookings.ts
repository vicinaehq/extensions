import { run } from "../tools-api";

type Input = {
  status?: "upcoming" | "unconfirmed" | "past" | "cancelled" | "recurring";
  sortStart?: "asc" | "desc";
  limit?: number;
  cursor?: string;
  afterStart?: string;
  beforeEnd?: string;
  attendeeEmail?: string;
  attendeeName?: string;
  eventTypeId?: number;
};

export default async function tool(input: Input) {
  return run("get-bookings", input);
}
