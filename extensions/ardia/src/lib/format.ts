/** Compact local timestamp for list accessories. Pure. */
export function formatTimestamp(ms: number, now = Date.now()): string {
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return "";
  const today = new Date(now);
  const sameYear = date.getFullYear() === today.getFullYear();
  const sameDay =
    sameYear && date.getMonth() === today.getMonth() && date.getDate() === today.getDate();
  const options: Intl.DateTimeFormatOptions = sameDay
    ? { hour: "2-digit", minute: "2-digit" }
    : sameYear
      ? { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }
      : { year: "numeric", month: "short", day: "numeric" };
  return new Intl.DateTimeFormat(undefined, options).format(date);
}
