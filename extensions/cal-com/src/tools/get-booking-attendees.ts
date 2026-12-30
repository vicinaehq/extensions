import { run } from "../tools-api";

type Input = { bookingUid: string };

export default async function tool(input: Input) {
  return run("get-booking-attendees", input);
}
