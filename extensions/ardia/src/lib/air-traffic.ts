import type { AirTrafficFallback, AirTrafficFrom, AirTrafficWhen } from "./types";

export const ANY_APP = "__any__";
export const LAST_PROFILE = "__last__";
export const NO_GROUP = "__none__";

export type AppOption = { name: string; bundleId?: string };

/** Label for the value field that belongs to a link condition kind. */
export function whenFieldLabel(kind: string): string {
  switch (kind) {
    case "site":
      return "Host";
    case "pattern":
      return "Pattern";
    case "contains":
    case "equals":
      return "Text";
    default:
      return "Value";
  }
}

/** Human-readable summary of a rule's link condition. */
export function ruleWhenLabel(when?: AirTrafficWhen | null): string {
  if (!when?.kind || when.kind === "any") return "any link";
  switch (when.kind) {
    case "site":
      return `site · ${when.host ?? "*"}`;
    case "pattern":
      return `pattern · ${when.pattern ?? "*"}`;
    case "contains":
      return `contains · ${when.text ?? ""}`;
    case "equals":
      return `equals · ${when.text ?? ""}`;
    default:
      return when.kind;
  }
}

/** Build the `when` object for airTraffic.addRule/updateRule from form state. */
export function buildWhen(kind: string, rawValue: string): AirTrafficWhen {
  if (!kind || kind === "any") return { kind: "any" };
  const value = rawValue.trim();
  if (!value) throw new Error(`${whenFieldLabel(kind)} is required`);
  switch (kind) {
    case "site":
      return { kind: "site", host: value };
    case "pattern":
      return { kind: "pattern", pattern: value };
    case "contains":
      return { kind: "contains", text: value };
    case "equals":
      return { kind: "equals", text: value };
    default:
      throw new Error(`Unknown link condition: ${kind}`);
  }
}

/**
 * Resolve the selected "From App" key to the `from` object sent to Ardia.
 * Linux apps are matched by name; an existing rule's extra bundleId is preserved
 * when its original app value is left untouched.
 */
export function resolveFrom(
  key: string,
  apps: AppOption[],
  existing?: AirTrafficFrom | null,
): AirTrafficFrom | null {
  if (!key || key === ANY_APP) return null;
  if (existing && existing.name === key) {
    return existing.bundleId
      ? { name: existing.name, bundleId: existing.bundleId }
      : { name: existing.name };
  }
  const app = apps.find((a) => a.name === key);
  if (app) return { name: app.name };
  const name = key.trim();
  return name ? { name } : null;
}

export type FallbackSelection = { open: string; profile: string; group: string };

/** Build the airTraffic.setFallback payload, keeping `open: null` clear requests minimal. */
export function buildFallbackParams(selection: FallbackSelection): Record<string, unknown> {
  if (selection.open === "clear") return { open: null };
  const profile = selection.profile === LAST_PROFILE ? null : selection.profile;
  const group =
    selection.open === "tab" && profile !== null && selection.group !== NO_GROUP
      ? selection.group
      : null;
  return { open: selection.open, profile, group };
}

/** Initial form state for Everything Else, from the current fallback (or "clear"). */
export function fallbackInitial(fallback?: AirTrafficFallback): {
  open: string;
  profile: string;
  group: string;
} {
  return {
    open: fallback?.open ?? "clear",
    profile: fallback?.profileId ?? LAST_PROFILE,
    group: fallback?.groupKey ?? NO_GROUP,
  };
}
