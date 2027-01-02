import { useState } from "react";
import { useArdiaQuery } from "./useArdiaQuery";
import { call } from "../lib/ardia";
import { effectiveProfileId } from "../lib/profiles";
import type { Profile } from "../lib/types";

/** Shared profile dropdown state for commands that filter by profile. */
export function useProfileSelection() {
  const [selected, setProfile] = useState("");
  const query = useArdiaQuery(() => call<Profile[]>("profiles.list"), []);
  const profiles = query.data ?? [];
  return {
    profiles,
    profile: effectiveProfileId(profiles, selected),
    setProfile,
    isLoading: query.isLoading,
    error: query.error,
    revalidate: query.revalidate,
  };
}
