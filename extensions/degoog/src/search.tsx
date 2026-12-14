import { Action, ActionPanel, getPreferenceValues, Icon, List, openExtensionPreferences, type LaunchProps } from "@vicinae/api";
import { useEffect, useState } from "react";
import { browserSearchUrl, search, type SearchResult } from "./search-api";

function escapeMarkdown(text: string): string {
  return text.replace(/[\\`*_{}\[\]()<>#+\-.!|]/g, "\\$&");
}

export default function SearchDegoog(props: LaunchProps<{ arguments: { query?: string } }>) {
  const { instanceUrl, apiKey, showDetails: defaultShowDetails } = getPreferenceValues<{ instanceUrl: string; apiKey?: string; showDetails?: boolean }>();
  const [showDetails, setShowDetails] = useState(defaultShowDetails ?? false);
  const [query, setQuery] = useState(props.arguments.query ?? "");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const trimmedQuery = query.trim();
  const isCommand = trimmedQuery.startsWith("!") || /\s!\S+$/.test(trimmedQuery);
  const [submittedCommand, setSubmittedCommand] = useState<string>();
  const commandPending = isCommand && submittedCommand !== trimmedQuery;
  let browserUrl: string | undefined;
  try { browserUrl = browserSearchUrl(instanceUrl, trimmedQuery); } catch { /* The search displays configuration errors below. */ }

  useEffect(() => {
    const controller = new AbortController();
    setResults([]);
    setError("");
    setLoading(Boolean(trimmedQuery) && !commandPending);
    if (!trimmedQuery || commandPending) return () => controller.abort();
    const timer = setTimeout(async () => {
      const timeout = setTimeout(() => controller.abort(), 30_000);
      try {
        const found = await search(instanceUrl, trimmedQuery, apiKey, controller.signal);
        if (!controller.signal.aborted) setResults(found);
      } catch (cause) {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : "Unable to reach Degoog. Check your instance and network connection.");
        }
      } finally {
        clearTimeout(timeout);
        // Cleanup aborts stale requests; a timeout must still give the user feedback.
        if (active) {
          if (controller.signal.aborted) setError("Search timed out after 30 seconds. Check your instance or try again.");
          setLoading(false);
        }
      }
    }, 400);
    let active = true;
    return () => { active = false; clearTimeout(timer); controller.abort(); };
  }, [trimmedQuery, instanceUrl, apiKey, retry, commandPending]);

  const actions = (url?: string) => (
    <ActionPanel>
      {commandPending && <Action title="Run Degoog Command" icon={Icon.MagnifyingGlass} onAction={() => setSubmittedCommand(trimmedQuery)} />}
      {url && <Action.OpenInBrowser title="Open Result in Browser" url={url} />}
      {/* Vicinae assigns Enter and Shift+Enter to the first two actions. */}
      <Action title={showDetails ? "Hide Result Details" : "Show Result Details"} icon={Icon.MagnifyingGlass} shortcut={{ modifiers: ["shift"], key: "return" }} onAction={() => setShowDetails((value) => !value)} />
      {url && <Action.CopyToClipboard title="Copy URL" content={url} shortcut={{ modifiers: ["ctrl"], key: "o" }} />}
      {trimmedQuery && browserUrl && <Action.OpenInBrowser title="Search in Browser" url={browserUrl} />}
      {trimmedQuery && <Action title="Retry Search" icon={Icon.ArrowClockwise} onAction={() => setRetry((value) => value + 1)} />}
      <Action title="Open Extension Preferences" icon={Icon.Cog} onAction={openExtensionPreferences} />
    </ActionPanel>
  );

  return (
    <List filtering={false} isShowingDetail={showDetails} isLoading={loading} searchText={query} onSearchTextChange={(value) => { setSubmittedCommand(undefined); setQuery(value); }} searchBarPlaceholder="Search Degoog…">
      <List.EmptyView
        title={commandPending ? "Press Enter to run command" : error ? "Search failed" : !trimmedQuery ? "Search your Degoog instance" : loading ? "Searching…" : "No results"}
        description={commandPending ? "Commands can perform actions on your server. Run only commands you trust." : error || (!trimmedQuery ? "Type a query to search the web." : loading ? "Waiting for your instance." : "Try another query. Your instance needs at least one enabled web engine.")}
        icon={error ? Icon.Exclamationmark : Icon.MagnifyingGlass}
        actions={actions()}
      />
      {results.map((result, index) => (
        <List.Item
          key={`${result.url}-${index}`}
          title={result.title}
          subtitle={showDetails ? undefined : result.snippet || new URL(result.url).hostname}
          icon={result.favicon ? { source: result.favicon, fallback: Icon.Globe01 } : Icon.Globe01}
          detail={
            <List.Item.Detail
              markdown={`# ${escapeMarkdown(result.title)}\n\n${escapeMarkdown(result.snippet || "No description available.")}`}
              metadata={
                <List.Item.Detail.Metadata>
                  <List.Item.Detail.Metadata.Link title="URL" text={result.url} target={result.url} />
                </List.Item.Detail.Metadata>
              }
            />
          }
          actions={actions(result.url)}
        />
      ))}
    </List>
  );
}
