export type Range = { startTime: string; endTime: string };
export type Weekly = Range & { days: string[] };
export type Override = Range & { date: string };
export type Schedule = {
  id: number;
  name: string;
  timeZone: string;
  isDefault: boolean;
  availability: Weekly[];
  overrides: Override[];
};
export const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export const describe = (ranges: Range[]) => ranges.map((r) => `${r.startTime}-${r.endTime}`).join(", ");
export function ranges(text: string) {
  if (!text.trim()) return [];
  const parsed = text
    .split(",")
    .map((s) => {
      const [startTime, endTime, ...extra] = s.split("-").map((x) => x.trim());
      if (extra.length || ![startTime, endTime].every((x) => /^([01]\d|2[0-3]):[0-5]\d$/.test(x)) || endTime <= startTime)
        throw Error("Use hours like 09:00-12:00, 13:00-17:00.");
      return { startTime, endTime };
    })
    .sort((a, b) => a.startTime.localeCompare(b.startTime));
  if (parsed.some((r, i) => i > 0 && r.startTime < parsed[i - 1].endTime)) throw Error("Hours overlap.");
  return parsed;
}
export function replaceDay(rows: Weekly[], day: string, text: string) {
  const others = rows.map((r) => ({ ...r, days: r.days.filter((d) => d !== day) })).filter((r) => r.days.length);
  return [...others, ...ranges(text).map((r) => ({ ...r, days: [day] }))];
}
