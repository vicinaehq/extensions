import { environment, launchCommand, LaunchType, updateCommandMetadata } from "@vicinae/api";
import { count, speed } from "./format";
import { list, MdmError } from "./mdm";

async function describe(): Promise<string> {
  try {
    const { downloads, speed: total } = await list();
    const running = downloads.filter((d) => d.status === "Downloading").length;
    if (running) return `${count(running, "download")}, ${speed(total)}`;
    const failed = downloads.filter((d) => d.status === "Error").length;
    return failed ? `Idle, ${failed} failed` : "Idle";
  } catch (error) {
    if (error instanceof MdmError && error.problem === "closed") return "MDM is closed";
    if (error instanceof MdmError && error.problem === "api-off") return "API is off";
    return "No answer";
  }
}

// Runs in the background to keep the subtitle fresh. Opened by hand, it shows the list.
export default async function DownloadStatus() {
  await updateCommandMetadata({ subtitle: await describe() });
  if (environment.launchType !== LaunchType.Background) await launchCommand({ name: "downloads", type: LaunchType.UserInitiated });
}
