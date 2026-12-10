import { SelectionView } from "./selection-view";
import { tasks } from "./tasks";

export default function Summarize() {
  return <SelectionView task={tasks.summarize} />;
}
