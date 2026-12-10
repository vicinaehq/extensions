import { SelectionView } from "./selection-view";
import { tasks } from "./tasks";

export default function Translate() {
  return <SelectionView task={tasks.translate} />;
}
