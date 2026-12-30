import { Active } from "./ui";
import { TimeOff } from "./out-of-office";
export default function Create() {
  return <Active>{(c) => <TimeOff c={c} />}</Active>;
}
