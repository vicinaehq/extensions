import { useMemo, useState } from "react";
import { OpenUrlAction } from "./openExternal";
import {
  Action,
  ActionPanel,
  Form,
  Icon,
  Keyboard,
  showToast,
  Toast,
  useNavigation,
} from "@vicinae/api";
import { parseNaturalDate, type ParseResult } from "../lib/parser";
import { formatDuration, formatRelative, formatResultTitle } from "../lib/format";
import { buildICS, type CalendarEvent, googleCalendarUrl, outlookCalendarUrl } from "../lib/calendar";
import {
  EVENT_TARGETS,
  getPreferences,
  isEventTarget,
  parseOptionsFromPreferences,
  type EventTarget,
} from "../lib/preferences";
import {
  addEventWithToast,
  buildEvent,
  DEFAULT_EVENT_TITLE,
  isAllDayResult,
  resultKey,
  saveIcsToDownloads,
} from "./eventActions";

export interface EventFormProps {
  /** Natural-language phrase to prefill the "When" field with. */
  initialPhrase?: string;
  /** Interpretation chosen by the user before opening the form (preselected if still valid). */
  initialResult?: ParseResult;
  initialTitle?: string;
  /** True when pushed on top of another view: pop on success instead of closing the window. */
  isPushed?: boolean;
}

function describeResult(r: ParseResult, now: Date): string {
  const parts = [formatResultTitle(r), formatRelative(r, now)];
  const duration = formatDuration(r);
  if (duration) parts.push(duration);
  return parts.filter(Boolean).join(" · ");
}

/** The created event's actual span, e.g. "Wed, Dec 9, 9:00 AM → Tue, Dec 29, 2026, 10:00 AM · 20 days 1 hour". */
function describeEventSpan(ev: CalendarEvent): string {
  const lastDay = new Date(ev.end.getFullYear(), ev.end.getMonth(), ev.end.getDate() - 1);
  const asResult: ParseResult = {
    kind: "range",
    start: { date: ev.start, hasTime: !ev.allDay },
    end: { date: ev.allDay ? lastDay : ev.end, hasTime: !ev.allDay },
    granularity: ev.allDay ? "day" : "minute",
    matchedText: "",
    description: "",
    source: "grammar",
    confidence: 1,
  };
  const duration = formatDuration(asResult);
  return `${formatResultTitle(asResult)}${duration ? ` · ${duration}` : ""}`;
}

export function EventForm({ initialPhrase = "", initialResult, initialTitle = "", isPushed = false }: EventFormProps) {
  const { pop } = useNavigation();
  const prefs = useMemo(() => getPreferences(), []);

  const [title, setTitle] = useState(initialTitle);
  const [when, setWhen] = useState(initialPhrase);
  const [selectedKey, setSelectedKey] = useState<string | undefined>(
    initialResult ? resultKey(initialResult) : undefined,
  );
  // All-day override, scoped to the interpretation it was chosen for.
  const [allDayOverride, setAllDayOverride] = useState<{ key: string; value: boolean } | undefined>();
  const [location, setLocation] = useState("");
  const [notes, setNotes] = useState("");
  const [target, setTarget] = useState<EventTarget>(prefs.eventTarget);

  const { results, now } = useMemo(() => {
    const now = new Date();
    const text = when.trim();
    let results: ParseResult[] = [];
    if (text) {
      try {
        results = parseNaturalDate(text, parseOptionsFromPreferences(prefs, now));
      } catch {
        results = [];
      }
    }
    // Keep the interpretation picked in the list available even if "now" moved since. A fresh result
    // for the same reading ("in 2 hours" re-parsed a few seconds later) is replaced by it, not duplicated.
    if (initialResult && text === initialPhrase.trim()) {
      const key = resultKey(initialResult);
      const same = (r: ParseResult) =>
        resultKey(r) === key ||
        (r.kind === initialResult.kind &&
          r.source === initialResult.source &&
          r.description === initialResult.description &&
          r.matchedText === initialResult.matchedText);
      const idx = results.findIndex(same);
      if (idx >= 0) results = results.map((r, i) => (i === idx ? initialResult : r)).filter((r, i) => i === idx || !same(r));
      else results = [initialResult, ...results];
    }
    return { results, now };
  }, [when, prefs, initialResult, initialPhrase]);

  const selected: ParseResult | undefined =
    results.find((r) => selectedKey !== undefined && resultKey(r) === selectedKey) ?? results[0];
  const selectedResultKey = selected ? resultKey(selected) : "";
  const allDay =
    selected && allDayOverride?.key === selectedResultKey
      ? allDayOverride.value
      : selected
        ? isAllDayResult(selected)
        : true;

  const event = useMemo(() => {
    if (!selected) return undefined;
    try {
      return buildEvent(selected, {
        title: title || DEFAULT_EVENT_TITLE,
        defaultDurationMinutes: prefs.defaultDurationMinutes,
        allDay,
        location,
        description: notes,
      });
    } catch {
      return undefined;
    }
  }, [selected, title, prefs, allDay, location, notes]);

  const whenError = when.trim() && results.length === 0 ? "Couldn't understand this date" : undefined;

  async function handleSubmit(): Promise<boolean> {
    if (!selected || !event) {
      await showToast({
        style: Toast.Style.Failure,
        title: "No date understood",
        message: when.trim() ? `Couldn't parse "${when.trim()}"` : "Type when the event happens",
      });
      return false;
    }
    // Standalone command: success closes the window and confirms with a HUD (a toast would vanish with it).
    const ok = await addEventWithToast(event, target, selected, { closeWithHud: !isPushed });
    if (ok && isPushed) pop();
    return ok;
  }

  // When the all-day choice is overridden, show the span that will actually be created
  // (e.g. unchecking All-day on "next week" gives one continuous Mon 9:00 → Sun 10:00 block).
  const overridden = selected !== undefined && event !== undefined && allDay !== isAllDayResult(selected);
  const eventSpan = overridden && event ? describeEventSpan(event) : undefined;

  const preview = selected
    ? describeResult(selected, now)
    : when.trim()
      ? `Nothing understood yet. Try "next friday at 3pm", "two Fridays from now" or "from tomorrow to in three weeks".`
      : `Type a date or range, e.g. "tomorrow at 5pm" or "from monday for 3 days".`;

  return (
    <Form
      navigationTitle="Create Event"
      actions={
        <ActionPanel>
          <ActionPanel.Section>
            <Action.SubmitForm
              title={`Create Event (${EVENT_TARGETS.find((t) => t.value === target)?.title ?? target})`}
              icon={Icon.Calendar}
              onSubmit={handleSubmit}
            />
          </ActionPanel.Section>
          {event ? (
            <ActionPanel.Section title="Event File">
              <Action.CopyToClipboard
                title="Copy ICS"
                content={buildICS(event)}
                shortcut={Keyboard.Shortcut.Common.Copy}
              />
              <Action
                title="Save ICS to Downloads"
                icon={Icon.Download}
                shortcut={Keyboard.Shortcut.Common.Save}
                onAction={() => void saveIcsToDownloads(event)}
              />
              <OpenUrlAction
                title="Open in Google Calendar"
                url={googleCalendarUrl(event)}
                shortcut={{ modifiers: ["cmd", "shift"], key: "g" }}
              />
              <OpenUrlAction
                title="Open in Outlook.com"
                url={outlookCalendarUrl(event)}
                shortcut={{ modifiers: ["cmd", "shift"], key: "o" }}
              />
            </ActionPanel.Section>
          ) : null}
        </ActionPanel>
      }
    >
      <Form.TextField
        id="title"
        title="Title"
        placeholder={DEFAULT_EVENT_TITLE}
        info={`Optional. Empty titles become "${DEFAULT_EVENT_TITLE}".`}
        value={title}
        autoFocus={!initialTitle}
        onChange={setTitle}
      />
      <Form.TextField
        id="when"
        title="When"
        placeholder="two Fridays from now at 3pm"
        value={when}
        error={whenError}
        onChange={(v) => setWhen(v)}
      />
      <Form.Description title="Interpretation" text={preview} />
      {results.length > 1 ? (
        <Form.Dropdown
          id="interpretation"
          title="Meaning"
          value={selectedResultKey}
          onChange={(v) => setSelectedKey(v)}
        >
          {results.map((r) => (
            <Form.Dropdown.Item
              key={resultKey(r)}
              value={resultKey(r)}
              title={`${formatResultTitle(r)} (${r.description})`}
              icon={r.kind === "range" ? Icon.ArrowsExpand : Icon.Calendar}
            />
          ))}
        </Form.Dropdown>
      ) : null}
      {/* Only rendered once there is an interpretation: a toggle with nothing selected could not be
          stored, and the native checkbox would then disagree with the event that gets created. */}
      {selected ? (
        <Form.Checkbox
          id="allDay"
          title="All-day"
          label="All-day event"
          value={allDay}
          onChange={(v) => setAllDayOverride({ key: selectedResultKey, value: v })}
        />
      ) : null}
      {eventSpan ? <Form.Description title="Event" text={eventSpan} /> : null}
      <Form.Separator />
      <Form.TextField id="location" title="Location" placeholder="Optional" value={location} onChange={setLocation} />
      <Form.TextArea id="notes" title="Notes" placeholder="Optional" value={notes} onChange={setNotes} />
      <Form.Dropdown
        id="target"
        title="Add To"
        value={target}
        onChange={(v) => {
          if (isEventTarget(v)) setTarget(v);
        }}
      >
        {EVENT_TARGETS.map((t) => (
          <Form.Dropdown.Item
            key={t.value}
            value={t.value}
            title={t.title}
            icon={t.value === "ics" ? Icon.Calendar : Icon.Globe01}
          />
        ))}
      </Form.Dropdown>
    </Form>
  );
}

export default EventForm;
