import { run } from "../tools-api";

type Input = {
  /** Booking UID (NOT numeric id). Look up via get_bookings if unknown. */
  bookingUid: string;
};

export default async function tool(input: Input) {
  return run("get-booking", input);
}
