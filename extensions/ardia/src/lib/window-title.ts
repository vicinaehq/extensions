/**
 * Pure window-title matching helpers.
 *
 * Ardia's active tab title/URL/host is compared with the title of each compositor
 * window to pick the right Ardia window when several are open. GNOME exposes the
 * raw page title, but other WMs or user rules may decorate it ("Title — Ardia",
 * "Ardia: Title", …), so matching works on normalized title variants.
 * Dependency-free so it can be unit-tested without the Vicinae runtime.
 */

const norm = (value: string | null | undefined): string => (value ?? "").trim().toLowerCase();

const APP = "(?:ardia(?:\\s+browser)?)";
// "Title — Ardia", "Title - Ardia", "Title | Ardia", "Title · Ardia (Profile 1)"
const APP_SUFFIX = new RegExp(`\\s+[-–—|·•:]\\s+${APP}(?:\\s*\\([^)]*\\))?\\s*$`, "i");
// "Ardia — Title", "Ardia: Title"
const APP_PREFIX = new RegExp(`^\\s*${APP}\\s*[-–—|·•:]\\s+`, "i");
const ELLIPSIS_SUFFIX = /\s*(?:…|\.\.\.)\s*$/;

/**
 * Lower-cased window-title variants: the raw title plus the title with app-name
 * decorations stripped. Empty input yields an empty list.
 */
export function windowTitleVariants(title: string | null | undefined): string[] {
  const raw = norm(title);
  if (!raw) return [];

  const withoutSuffix = raw.replace(APP_SUFFIX, "").trim();
  const withoutPrefix = raw.replace(APP_PREFIX, "").trim();
  const bases = [raw, withoutSuffix, withoutPrefix, withoutPrefix.replace(APP_SUFFIX, "").trim()];

  const variants = new Set<string>();
  for (const base of bases) {
    if (!base) continue;
    variants.add(base);
    const withoutEllipsis = base.replace(ELLIPSIS_SUFFIX, "").trim();
    if (withoutEllipsis) variants.add(withoutEllipsis);
  }
  return [...variants];
}

/**
 * Match candidates (an Ardia window's active tab title/URL/host) against windows
 * with titles. Preference order: raw exact title, exact after stripping app-name
 * decorations, prefix/truncation match, then containment for long strings.
 */
export function matchTitle<T extends { title: string }>(
  windows: T[],
  candidates: string[],
): T | undefined {
  const wantedList = candidates.map(norm).filter(Boolean);
  if (wantedList.length === 0 || windows.length === 0) return undefined;

  const entries = windows.map((window) => ({
    window,
    raw: norm(window.title),
    variants: windowTitleVariants(window.title),
  }));
  if (entries.every((entry) => entry.variants.length === 0)) return undefined;

  for (const wanted of wantedList) {
    const exact = entries.find(({ raw }) => raw === wanted);
    if (exact) return exact.window;
  }

  for (const wanted of wantedList) {
    const exact = entries.find(({ variants }) => variants.includes(wanted));
    if (exact) return exact.window;
  }

  for (const wanted of wantedList) {
    const prefix = entries.find(({ variants }) =>
      variants.some((variant) => {
        const shorter = variant.length <= wanted.length ? variant : wanted;
        const longer = variant.length <= wanted.length ? wanted : variant;
        return shorter.length >= 2 && longer.startsWith(shorter);
      }),
    );
    if (prefix) return prefix.window;
  }

  for (const wanted of wantedList) {
    if (wanted.length < 4) continue;
    const contains = entries.find(({ variants }) =>
      variants.some(
        (variant) => variant.length >= 4 && (variant.includes(wanted) || wanted.includes(variant)),
      ),
    );
    if (contains) return contains.window;
  }

  return undefined;
}
