import { showHUD } from "@vicinae/api";
import { stopAll } from "./lib/audio";
import { errorMessage } from "./lib/exec";

export default async function Command() {
  try {
    await stopAll();
  } catch (e) {
    await showHUD(`Soundboard: ${errorMessage(e)}`);
  }
}
