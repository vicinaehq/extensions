import { environment, launchCommand, LaunchType, updateCommandMetadata } from "@vicinae/api";
import { isAhead, isPlaying } from "./draw-team";
import { readFollowing } from "./follow";
import { Fixture, loadTeam, localDay, statusText, withCurrentStatus } from "./fotmob";
import { canBeLive, liveNow, liveStatus } from "./live";

function describe(f: Fixture): string {
  if (isPlaying(f)) return `${f.home.name} ${f.status.scoreStr ?? "v"} ${f.away.name}, ${statusText(f.status)}`;
  const day = localDay(f.status.utcTime);
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const when =
    day === localDay(new Date())
      ? "today"
      : day === localDay(tomorrow)
        ? "tomorrow"
        : new Date(f.status.utcTime).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });
  return `${f.home.name} v ${f.away.name}, ${when} ${statusText(f.status)}`;
}

// Runs in the background to keep the subtitle fresh. Opened by hand, it shows My Team.
export default async function NextMatch() {
  if (environment.launchType !== LaunchType.Background) await launchCommand({ name: "my-team", type: LaunchType.UserInitiated });
  const { myTeam } = await readFollowing();
  const { data } = await loadTeam(myTeam, 3600_000);
  const fixtures = await withCurrentStatus(data.fixtures);
  const current = fixtures.find(canBeLive);
  const score = current && Date.parse(current.status.utcTime) < Date.now() ? await liveNow(current) : undefined;
  const all = fixtures.map((f) => (f === current ? { ...f, status: liveStatus(f.status, score) } : f));
  const match = all.find(isPlaying) ?? all.find(isAhead);
  await updateCommandMetadata({ subtitle: match ? describe(match) : "No match planned" });
}
