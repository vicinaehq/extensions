import { Action, ActionPanel, Color, Icon, Keyboard, List } from "@vicinae/api";
import type { Moment, ParseResult } from "../lib/parser";
import { copyFormats, formatDuration, formatMoment, formatRelative, formatResultTitle, toISO } from "../lib/format";
import { buildICS } from "../lib/calendar";
import type { Preferences } from "../lib/preferences";
import { EventForm } from "./EventForm";
import { OpenUrlAction } from "./openExternal";
import { addEventWithToast, buildEvent, DEFAULT_EVENT_TITLE, resultKey, saveIcsToDownloads, targetTitle } from "./eventActions";

export interface ResultItemProps {
  result: ParseResult;
  /** The phrase typed by the user (used to prefill the event form). */
  phrase: string;
  now: Date;
  prefs: Preferences;
  /** Extra actions appended at the end of the panel. */
  extraActions?: React.ReactNode;
}

/** ISO-8601 week number. */
export function isoWeek(d: Date): { week: number; year: number } {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const yearStart = Date.UTC(t.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((t.getTime() - yearStart) / 86_400_000 + 1) / 7);
  return { week, year: t.getUTCFullYear() };
}

function weekdayName(d: Date): string {
  return new Intl.DateTimeFormat(undefined, { weekday: "long" }).format(d);
}

function googleDayViewUrl(d: Date): string {
  return `https://calendar.google.com/calendar/r/day/${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}

function momentLabel(m: Moment): string {
  return formatMoment(m, { withWeekday: true });
}

function sourceLabel(r: ParseResult): string {
  return r.source === "grammar" ? "Built-in grammar" : "chrono-node";
}

function ResultDetail({ result: r, now }: { result: ParseResult; now: Date }) {
  const duration = formatDuration(r);
  const startWeek = isoWeek(r.start.date);
  const endWeek = r.end ? isoWeek(r.end.date) : undefined;
  const iso = r.end ? `${toISO(r.start)}/${toISO(r.end)}` : toISO(r.start);
  const confidencePct = Math.round(Math.max(0, Math.min(1, r.confidence)) * 100);

  return (
    <List.Item.Detail
      metadata={
        <List.Item.Detail.Metadata>
          <List.Item.Detail.Metadata.Label
            title={r.kind === "range" ? "Start" : "Date"}
            text={momentLabel(r.start)}
            icon={Icon.Calendar}
          />
          {r.end ? <List.Item.Detail.Metadata.Label title="End" text={momentLabel(r.end)} icon={Icon.Calendar} /> : null}
          {duration ? <List.Item.Detail.Metadata.Label title="Duration" text={duration} icon={Icon.Clock} /> : null}
          <List.Item.Detail.Metadata.Label title="Relative" text={formatRelative(r, now)} />
          <List.Item.Detail.Metadata.Separator />
          <List.Item.Detail.Metadata.Label
            title="Weekday"
            text={r.end ? `${weekdayName(r.start.date)} → ${weekdayName(r.end.date)}` : weekdayName(r.start.date)}
          />
          <List.Item.Detail.Metadata.Label
            title="Week"
            text={
              endWeek && (endWeek.week !== startWeek.week || endWeek.year !== startWeek.year)
                ? `W${startWeek.week} ${startWeek.year} → W${endWeek.week} ${endWeek.year}`
                : `W${startWeek.week} ${startWeek.year}`
            }
          />
          <List.Item.Detail.Metadata.Label title="ISO 8601" text={iso} />
          <List.Item.Detail.Metadata.Separator />
          <List.Item.Detail.Metadata.Label title="Understood" text={`“${r.matchedText}”`} />
          <List.Item.Detail.Metadata.Label title="Interpretation" text={r.description} />
          <List.Item.Detail.Metadata.TagList title="Source">
            <List.Item.Detail.Metadata.TagList.Item
              text={sourceLabel(r)}
              color={r.source === "grammar" ? Color.Green : Color.Blue}
            />
            <List.Item.Detail.Metadata.TagList.Item
              text={`${confidencePct}% confidence`}
              color={confidencePct >= 70 ? Color.Green : confidencePct >= 40 ? Color.Yellow : Color.Orange}
            />
          </List.Item.Detail.Metadata.TagList>
        </List.Item.Detail.Metadata>
      }
    />
  );
}

export function resultIcon(r: ParseResult) {
  if (r.kind === "range") return { source: Icon.ArrowsExpand, tintColor: Color.Purple };
  if (r.start.hasTime) return { source: Icon.Clock, tintColor: Color.Orange };
  return { source: Icon.Calendar, tintColor: Color.Blue };
}

export function ResultItem({ result: r, phrase, now, prefs, extraActions }: ResultItemProps) {
  const title = formatResultTitle(r);
  const relative = formatRelative(r, now);
  const duration = formatDuration(r);
  const formats = copyFormats(r, now);
  const isoValue = r.end ? `${toISO(r.start)}/${toISO(r.end)}` : toISO(r.start);
  const quickTitle = DEFAULT_EVENT_TITLE;

  const quickEvent = () =>
    buildEvent(r, { title: quickTitle, defaultDurationMinutes: prefs.defaultDurationMinutes });

  const accessories: List.Item.Accessory[] = [];
  if (duration) accessories.push({ tag: { value: duration, color: Color.Purple } });
  if (relative) accessories.push({ text: relative });

  return (
    <List.Item
      id={resultKey(r)}
      title={title}
      subtitle={r.description}
      icon={{ value: resultIcon(r), tooltip: r.kind === "range" ? "Date range" : "Date" }}
      accessories={accessories}
      detail={<ResultDetail result={r} now={now} />}
      actions={
        <ActionPanel title={title}>
          <ActionPanel.Section>
            <Action.Push
              title="Create Event"
              icon={Icon.Calendar}
              target={<EventForm initialPhrase={phrase} initialResult={r} isPushed />}
            />
            <Action
              title={`Add to Calendar (${targetTitle(prefs.eventTarget)})`}
              icon={Icon.Plus}
              shortcut={{ modifiers: ["cmd"], key: "return" }}
              onAction={() => void addEventWithToast(quickEvent(), prefs.eventTarget, r)}
            />
          </ActionPanel.Section>
          <ActionPanel.Section title="Copy">
            <Action.CopyToClipboard title="Copy ISO 8601" content={isoValue} shortcut={Keyboard.Shortcut.Common.Copy} />
            <Action.CopyToClipboard
              title="Copy Human-Readable"
              content={title}
              shortcut={{ modifiers: ["cmd", "shift"], key: "h" }}
            />
            {formats.length > 0 ? (
              <ActionPanel.Submenu
                title="Copy As…"
                icon={Icon.CopyClipboard}
                shortcut={{ modifiers: ["cmd", "shift"], key: "f" }}
              >
                {formats.map((f, i) => (
                  <Action.CopyToClipboard key={`${f.label}-${i}`} title={`${f.label}: ${f.value}`} content={f.value} />
                ))}
              </ActionPanel.Submenu>
            ) : null}
            <Action.CopyToClipboard
              title="Copy ICS Event"
              content={buildICS(quickEvent())}
              shortcut={{ modifiers: ["cmd", "shift"], key: "i" }}
            />
          </ActionPanel.Section>
          <ActionPanel.Section title="Open">
            <OpenUrlAction
              title="Open Day in Google Calendar"
              url={googleDayViewUrl(r.start.date)}
              shortcut={Keyboard.Shortcut.Common.Open}
            />
            <Action
              title="Save ICS to Downloads"
              icon={Icon.Download}
              shortcut={Keyboard.Shortcut.Common.Save}
              onAction={() => void saveIcsToDownloads(quickEvent())}
            />
          </ActionPanel.Section>
          {extraActions}
        </ActionPanel>
      }
    />
  );
}

export default ResultItem;
