import { Keyboard } from "@vicinae/api";

/** `cmd` is Control on Linux. */
export const SHORTCUTS: Record<"changeBusiness" | "draftReply" | "draftWithInstructions", Keyboard.Shortcut> = {
  changeBusiness: { modifiers: ["cmd", "shift"], key: "b" },
  draftReply: { modifiers: ["cmd", "shift"], key: "r" },
  draftWithInstructions: { modifiers: ["cmd", "shift"], key: "i" },
};
