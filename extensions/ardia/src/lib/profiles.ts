import type { Profile } from "./types";

/** Resolve the selected profile id against the loaded list: keep it if present, else default/first. Pure. */
export function effectiveProfileId(
  profiles: Pick<Profile, "id" | "name" | "default">[],
  selected: string,
): string {
  if (profiles.length === 0) return selected || "default";
  if (profiles.some((p) => p.id === selected)) return selected;
  return profiles.find((p) => p.default)?.id ?? profiles[0].id;
}
