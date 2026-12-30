import { run } from "../tools-api";

type Input = {
  bookingUid: string;
  attendeeId: number;
};

export default async function tool(input: Input) {
  return run("get-booking-attendee", input);
}
