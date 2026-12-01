import { LaunchProps, showHUD } from "@vicinae/api";
import { addTask } from "./storage";

export default async function AddTask(
  props: LaunchProps<{ arguments: Arguments.AddTask }>,
) {
  const title = props.arguments.task.trim();
  if (!title) {
    await showHUD("Task is empty");
    return;
  }
  await addTask(title);
  await showHUD(`Added: ${title}`);
}
