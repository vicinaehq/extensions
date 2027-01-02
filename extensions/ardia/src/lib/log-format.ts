const URL_RE = /\b(?:https?|ftp|file):\/\/[^\s"'<>]+/gi;

/** Redact URLs, collapse whitespace and truncate so debug logs never leak links or query text. Pure. */
export function redactMessage(input: string, max = 200): string {
  const cleaned = input.replace(URL_RE, "<url>").replace(/\s+/g, " ").trim();
  if (!cleaned) return "";
  if (cleaned.length <= max) return cleaned;
  return `${cleaned.slice(0, Math.max(0, max - 1))}…`;
}

function formatValue(value: unknown): string {
  if (typeof value === "number" || typeof value === "boolean" || value === null) {
    return String(value);
  }
  if (typeof value === "string") {
    const cleaned = redactMessage(value, 120);
    return /^[A-Za-z0-9_.@-]+$/.test(cleaned) ? cleaned : JSON.stringify(cleaned);
  }
  return JSON.stringify(redactMessage(JSON.stringify(value), 160));
}

/** Build one single-line debug record. Pure. */
export function formatDebugLine(
  scope: string,
  event: string,
  fields?: Record<string, unknown>,
): string {
  let line = `[ardia-vicinae] ${scope}: ${event}`;
  if (fields) {
    for (const [key, value] of Object.entries(fields)) {
      if (value === undefined) continue;
      line += ` ${key}=${formatValue(value)}`;
    }
  }
  return line;
}

/**
 * Safe label for an `ardia` invocation: method/subcommand names only, never argument payloads,
 * URLs or search queries. Pure.
 */
export function operationLabel(args: string[]): string {
  if (args.length === 0) return "(none)";
  const first = args[0];
  if (first === "call" && args[1]) return `call ${args[1]}`;
  if (first === "browse") return "browse";
  const second =
    args[1] && !args[1].startsWith("-") && /^[A-Za-z][\w-]*$/.test(args[1]) ? ` ${args[1]}` : "";
  return `${first}${second}`;
}
