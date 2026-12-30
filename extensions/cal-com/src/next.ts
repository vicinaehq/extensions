import { environment, launchCommand, LaunchType, updateCommandMetadata } from "@vicinae/api";
import { Booking, countdown, upcoming } from "./api";
import { accounts, client } from "./store";
async function subtitle() {
  const [a] = await accounts();
  if (!a) return "Add an account";
  const c = await client(a);
  const [b] = upcoming(await c.get<Booking[]>("bookings", { status: "upcoming", sortStart: "asc", limit: 100 }));
  return b ? `${a.name}: ${b.title} • ${countdown(b)}` : `${a.name}: No upcoming meetings`;
}
export default async function Next() {
  if (environment.launchType !== LaunchType.Background)
    return launchCommand({ name: "bookings", type: LaunchType.UserInitiated, context: { next: "yes" } });
  await updateCommandMetadata({ subtitle: await subtitle().catch(() => "Check Cal.com connection") });
}
