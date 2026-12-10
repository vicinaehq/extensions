import { Action, ActionPanel, Detail, Form, List, useNavigation } from "@vicinae/api";
import { useEffect, useState } from "react";
import { read, search } from "./web";

type Result = Awaited<ReturnType<typeof search>>[number];

function useRequest<T>(load: (value: string, signal: AbortSignal) => Promise<T>, value: string) {
  const [result, setResult] = useState<T>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    const controller = new AbortController();
    load(value, controller.signal).then(
      (response) => {
        if (!controller.signal.aborted) setResult(response);
      },
      (reason: Error) => {
        if (!controller.signal.aborted) setError(reason.message);
      },
    );
    return () => controller.abort();
  }, [load, value]);
  return { result, error, loading: result === undefined && error === undefined };
}

function Page({ source }: { source: Result }) {
  const { result, error, loading } = useRequest(read, source.url);
  // The text returned by the page must not inject links or load external images in the preview.
  const excerpt = result?.slice(0, 24000).replace(/([\\`*_{}\[\]()<>#+!|~>-])/g, "\\$1");
  const preview = result && result.length > 24000 ? excerpt + "\n\n(Preview limited to 24,000 characters.)" : excerpt;
  return (
    <Detail
      navigationTitle={source.title || source.url}
      isLoading={loading}
      markdown={error ?? preview ?? ""}
      actions={
        <ActionPanel>
          <Action.CopyToClipboard title="Copy Source URL" content={source.url} />
          <Action.OpenInBrowser title="Open Source in Browser" url={source.url} />
        </ActionPanel>
      }
    />
  );
}

function Results({ query }: { query: string }) {
  const { push } = useNavigation();
  const { result, error, loading } = useRequest(search, query);
  return (
    <List isLoading={loading} navigationTitle="Public Sources">
      {!loading && !result?.length && (
        <List.EmptyView title={error ?? "No sources found"} description="Go back and try another query." />
      )}
      {result?.map((source) => (
        <List.Item
          key={source.url}
          title={source.title || source.url}
          subtitle={new URL(source.url).hostname}
          actions={
            <ActionPanel>
              <Action title="Read Selected Page" onAction={() => push(<Page source={source} />)} />
              <Action.CopyToClipboard title="Copy Source URL" content={source.url} />
            </ActionPanel>
          }
        />
      ))}
    </List>
  );
}

export default function Command() {
  const { push } = useNavigation();
  const [error, setError] = useState<string>();
  function submit(values: Form.Values) {
    const query = String(values.query ?? "").trim();
    if (!query) {
      setError("Enter a search query.");
      return;
    }
    setError(undefined);
    push(<Results query={query} />);
  }
  return (
    <Form actions={<ActionPanel><Action.SubmitForm title="Find Sources" onSubmit={submit} /></ActionPanel>}>
      <Form.TextField id="query" title="Search public sources" error={error} />
    </Form>
  );
}
