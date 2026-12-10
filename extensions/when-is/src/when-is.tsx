import { useMemo, useState } from "react";
import { Action, ActionPanel, Icon, List, type LaunchProps } from "@vicinae/api";
import { parseNaturalDate, type ParseResult } from "./lib/parser";
import { formatResultTitle } from "./lib/format";
import { getPreferences, parseOptionsFromPreferences, type Preferences } from "./lib/preferences";
import { ResultItem, resultIcon } from "./components/ResultItem";
import { EventForm } from "./components/EventForm";
import { resultKey } from "./components/eventActions";

const EXAMPLES = [
  "two Fridays from now",
  "from tomorrow to in three weeks",
  "next friday at 3pm",
  "the last friday of next month",
  "in 10 business days",
  "this weekend",
  "friday for 3 days",
  "a week from tomorrow at noon",
  "end of next month",
];

const PLACEHOLDER = `Try "two Fridays from now" or "from tomorrow to in three weeks"`;

function safeParse(text: string, prefs: Preferences, now: Date): ParseResult[] {
  try {
    return parseNaturalDate(text, parseOptionsFromPreferences(prefs, now));
  } catch (error) {
    console.error("when-is: parse failed", error);
    return [];
  }
}

interface WhenIsArguments {
  phrase?: string;
}

interface WhenIsContext {
  phrase?: string;
}

type Props = LaunchProps<{ arguments: WhenIsArguments; launchContext?: WhenIsContext }>;

/**
 * Initial search text, in priority order: programmatic launch context, the inline root-search
 * argument ("Parse date / time" → Tab → phrase), then the root search text when launched as a fallback command.
 */
function initialPhrase(props: Props): string {
  return (props.launchContext?.phrase ?? props.arguments?.phrase ?? props.fallbackText ?? "").trim();
}

export default function WhenIs(props: Props) {
  const prefs = useMemo(() => getPreferences(), []);
  const [searchText, setSearchText] = useState(() => initialPhrase(props));
  const query = searchText.trim();

  const { results, now } = useMemo(() => {
    const now = new Date();
    return { results: query ? safeParse(query, prefs, now) : [], now };
  }, [query, prefs]);

  const examples = useMemo(() => {
    if (query) return [];
    const now = new Date();
    return EXAMPLES.map((phrase) => ({ phrase, result: safeParse(phrase, prefs, now)[0] }));
  }, [query, prefs]);

  const today = useMemo(() => {
    if (query) return undefined;
    const now = new Date();
    const result = safeParse("today", prefs, now)[0];
    return result ? { result, now } : undefined;
  }, [query, prefs]);

  return (
    <List
      filtering={false}
      searchText={searchText}
      onSearchTextChange={setSearchText}
      searchBarPlaceholder={PLACEHOLDER}
      isShowingDetail={query.length > 0 && results.length > 0}
      navigationTitle="Parse date / time"
    >
      {query ? (
        results.length > 0 ? (
          <List.Section title={results.length > 1 ? "Interpretations" : "Result"} subtitle={`${results.length}`}>
            {results.map((r) => (
              <ResultItem key={resultKey(r)} result={r} phrase={query} now={now} prefs={prefs} />
            ))}
          </List.Section>
        ) : (
          <List.EmptyView
            icon={Icon.QuestionMarkCircle}
            title={`Couldn't understand "${query}"`}
            description={`Try phrases like "next tuesday at 3pm", "in 2 weeks", "the first monday of march" or "from friday to sunday".`}
            actions={
              <ActionPanel>
                <Action.Push
                  title="Create Event Anyway"
                  icon={Icon.Calendar}
                  target={<EventForm initialPhrase={query} isPushed />}
                />
                <Action title="Clear Search" icon={Icon.XMarkCircle} onAction={() => setSearchText("")} />
              </ActionPanel>
            }
          />
        )
      ) : (
        <>
          {today ? (
            <List.Section title="Today">
              <ResultItem result={today.result} phrase="today" now={today.now} prefs={prefs} />
            </List.Section>
          ) : null}
          <List.Section title="Try an Example" subtitle="Press Enter to use it">
            {examples.map(({ phrase, result }) => (
              <List.Item
                key={phrase}
                id={`example-${phrase}`}
                title={phrase}
                icon={result ? resultIcon(result) : Icon.LightBulb}
                accessories={result ? [{ text: formatResultTitle(result) }] : []}
                actions={
                  <ActionPanel>
                    <Action title="Use Example" icon={Icon.TextCursor} onAction={() => setSearchText(phrase)} />
                    {result ? (
                      <Action.Push
                        title="Create Event"
                        icon={Icon.Calendar}
                        target={<EventForm initialPhrase={phrase} initialResult={result} isPushed />}
                      />
                    ) : null}
                  </ActionPanel>
                }
              />
            ))}
          </List.Section>
        </>
      )}
    </List>
  );
}
