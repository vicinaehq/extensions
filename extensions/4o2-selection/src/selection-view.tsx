import {
  Action,
  ActionPanel,
  Detail,
  getPreferenceValues,
  getSelectedText,
  openExtensionPreferences,
} from "@vicinae/api";
import { useCallback, useEffect, useRef, useState } from "react";
import { runHosted } from "./session";
import { runPersonal } from "./personal";
import { selectionFor, type Task } from "./tasks";

type View = { phase: "loading" | "error" | "result"; message: string };

export function SelectionView({ task }: { task: Task }) {
  const [view, setView] = useState<View>({ phase: "loading", message: "Reading selection…" });
  const selection = useRef("");
  const active = useRef<AbortController | null>(null);
  const personalKey = getPreferenceValues<{ openaiKey?: string }>().openaiKey?.trim();

  const run = useCallback(
    async (provider: "4O2" | "OpenAI") => {
      if (active.current) return;
      const controller = new AbortController();
      active.current = controller;
      const { signal } = controller;
      const status = (message: string) => {
        if (!signal.aborted) setView({ phase: "loading", message });
      };
      try {
        status("Reading selection…");
        if (!selection.current) {
          const selected = await getSelectedText().catch(() => "");
          signal.throwIfAborted();
          selection.current = selectionFor(task, selected);
        }
        status(`Waiting for ${provider}…`);
        let result: string;
        if (provider === "OpenAI") {
          if (!personalKey) throw new Error("Add a personal OpenAI key in extension preferences.");
          result = await runPersonal(task, selection.current, personalKey, signal);
        } else {
          result = await runHosted(task, selection.current, signal, status);
        }
        if (!signal.aborted) setView({ phase: "result", message: result });
      } catch (error) {
        if (signal.aborted) return;
        let message = error instanceof Error ? error.message : "Request failed. Try again.";
        if (error instanceof Error && error.name === "TimeoutError")
          message = "The request timed out. Run again when ready.";
        if (message === "fetch failed" || message === "Failed to fetch")
          message = `Could not reach ${provider}. Check your connection and try again.`;
        setView({ phase: "error", message });
      } finally {
        if (active.current === controller) active.current = null;
      }
    },
    [task, personalKey],
  );

  useEffect(() => {
    void run("4O2");
    return () => {
      active.current?.abort();
      active.current = null;
    };
  }, [run]);

  function cancel() {
    active.current?.abort();
    active.current = null;
    setView({ phase: "error", message: "Request canceled." });
  }

  // The result is plain text. Escape Markdown so a passage cannot embed images or links.
  const markdown = view.message.replace(/[\\`*_{}\[\]()<>#+.!|~-]/g, "\\$&");
  return (
    <Detail
      navigationTitle={task.title}
      markdown={markdown}
      isLoading={view.phase === "loading"}
      actions={
        <ActionPanel>
          {view.phase === "loading" && <Action title="Cancel Request" onAction={cancel} />}
          {view.phase === "result" && <Action.CopyToClipboard title="Copy Result" content={view.message} />}
          {view.phase === "error" && <Action title="Try Again with 4O2" onAction={() => run("4O2")} />}
          {view.phase === "error" &&
            Boolean(selection.current) &&
            (personalKey ? (
              <Action title="Send Selection to OpenAI with Personal Key" onAction={() => run("OpenAI")} />
            ) : (
              <Action title="Configure Personal OpenAI Key" onAction={openExtensionPreferences} />
            ))}
        </ActionPanel>
      }
    />
  );
}
