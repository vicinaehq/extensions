import { LaunchProps, showHUD } from "@vicinae/api";
import { playFile } from "./lib/audio";
import { errorMessage } from "./lib/exec";
import { findSound } from "./lib/sounds";

export default async function Command(props: LaunchProps<{ arguments: { sound: string } }>) {
  const query = props.arguments?.sound ?? "";
  try {
    const sound = await findSound(query);
    if (!sound) {
      await showHUD(`No sound matches "${query}"`);
      return;
    }
    await playFile(sound.path);
  } catch (e) {
    await showHUD(`Soundboard: ${errorMessage(e)}`);
  }
}
