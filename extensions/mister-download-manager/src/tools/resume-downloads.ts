import { Tool } from "@vicinae/api";
import { act } from "../mdm";

type Input = {
  /** The ids of the downloads, from List Downloads. */
  ids: number[];
};

export const confirmation: Tool.Confirmation<Input> = async ({ ids }) => ({ message: `Resume ${ids.length} download(s)?` });

export default ({ ids }: Input) => act("start", ids);
