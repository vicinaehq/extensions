/**
 * Define Clipboard Word — View command for the WordLex Vicinae extension.
 *
 * Reads the word from the source selected in Preferences, extracts the first
 * word, looks it up in the WordLex database, and displays the full definition
 * in a Detail view. Also provides actions to copy the definition.
 *
 * The default is "Clipboard first" (what you copied with Ctrl+C). Linux users
 * who prefer the primary selection can switch to "Selection first" in
 * Preferences. On platforms without a primary selection, selection reads fall
 * back to the clipboard.
 */

import { useState, useEffect } from "react";
import {
  Clipboard,
  Detail,
  ActionPanel,
  Action,
  Icon,
  showToast,
  Toast,
  getSelectedText,
  getPreferenceValues,
  Keyboard,
} from "@vicinae/api";

import { lookupWordAsync, openInWordLex, cmdModifier } from "./lib/wordlex";
import {
  formatWordDetailMarkdown,
  formatWordDetailPlainText,
} from "./lib/formatter";
import type { WordDetail } from "./lib/types";

const WORD_SOURCES = [
  "clipboard",
  "selection",
  "clipboard-only",
  "selection-only",
] as const;

type WordSource = (typeof WORD_SOURCES)[number];

const DEFAULT_SOURCE: WordSource = "clipboard";

function isWordSource(value: unknown): value is WordSource {
  return (
    typeof value === "string" &&
    (WORD_SOURCES as readonly string[]).includes(value)
  );
}

async function readSelection(): Promise<string | undefined> {
  try {
    return await getSelectedText();
  } catch {
    // getSelectedText may throw if there is no selection or the platform
    // does not support it.
    return undefined;
  }
}

async function readClipboard(): Promise<string | undefined> {
  try {
    return await Clipboard.readText();
  } catch {
    return undefined;
  }
}

/** Read the configured source, falling back when a "first" mode is empty. */
async function readSource(source: WordSource): Promise<string | undefined> {
  switch (source) {
    case "clipboard-only":
      return readClipboard();
    case "selection-only":
      return readSelection();
    case "selection": {
      const selected = await readSelection();
      if (selected?.trim()) return selected;
      return readClipboard();
    }
    case "clipboard":
    default: {
      const copied = await readClipboard();
      if (copied?.trim()) return copied;
      return readSelection();
    }
  }
}

function emptyMessage(source: WordSource): string {
  switch (source) {
    case "selection-only":
      return "# 📋 No selected text\n\nSelect a word in another app first, or change the Word Source preference.";
    case "selection":
      return "# 📋 Nothing to define\n\nSelect or copy a word first, or change the Word Source preference.";
    case "clipboard-only":
      return "# 📋 Clipboard is empty\n\nCopy a word to your clipboard first.";
    case "clipboard":
    default:
      return "# 📋 Clipboard is empty\n\nCopy a word to your clipboard first, or change the Word Source preference.";
  }
}

export default function DefineClipboard() {
  const [markdown, setMarkdown] = useState("*Looking up word…*");
  const [detail, setDetail] = useState<WordDetail | null>(null);
  const [word, setWord] = useState<string | null>(null);

  useEffect(() => {
    async function define() {
      try {
        let source: WordSource = DEFAULT_SOURCE;
        try {
          const preferences = getPreferenceValues<{ source?: unknown }>();
          if (isWordSource(preferences.source)) source = preferences.source;
        } catch {
          // Preferences are unavailable; use the default.
        }

        const rawText = await readSource(source);

        if (!rawText || !rawText.trim()) {
          setMarkdown(emptyMessage(source));
          return;
        }

        // Extract the first word, stripping surrounding punctuation
        const firstWord = rawText
          .trim()
          .split(/\s+/)[0]
          .replace(/^[^\w]+|[^\w]+$/g, "");

        if (!firstWord) {
          setMarkdown(
            "# 📋 No word found\n\nThat text does not contain a recognizable word."
          );
          return;
        }

        setWord(firstWord);

        const result = await lookupWordAsync(firstWord);

        if (!result) {
          setMarkdown(
            `# ❌ "${firstWord}" not found\n\nThis word is not in the WordLex dictionary.`
          );
          return;
        }

        setDetail(result);
        setMarkdown(formatWordDetailMarkdown(result));
      } catch (err) {
        setMarkdown(
          `# Error\n\n${err instanceof Error ? err.message : "Unknown error"}`
        );
        await showToast({
          style: Toast.Style.Failure,
          title: "WordLex Error",
          message: err instanceof Error ? err.message : "Unknown error",
        });
      }
    }

    define();
  }, []);

  return (
    <Detail
      navigationTitle={word ? `Define: ${word}` : "Define Clipboard Word"}
      markdown={markdown}
      actions={
        detail && word ? (
          <ActionPanel>
            <Action.CopyToClipboard
              title="Copy Definition"
              content={formatWordDetailPlainText(detail)}
              icon={Icon.CopyClipboard}
              shortcut={
                Keyboard.Shortcut.Common.Copy as Keyboard.Shortcut.Common
              }
            />
            <Action.Paste
              title="Paste Word"
              content={word}
              icon={Icon.Text}
              shortcut={{ key: "p", modifiers: [cmdModifier, "shift"] }}
            />
            <Action.OpenInBrowser
              title="Open in Wiktionary"
              url={`https://en.wiktionary.org/wiki/${encodeURIComponent(word)}`}
              icon={Icon.Globe01}
              shortcut={{ key: "w", modifiers: [cmdModifier] }}
            />
            <Action
              title="Open in WordLex"
              icon={Icon.AppWindow}
              shortcut={{ key: "o", modifiers: [cmdModifier] }}
              onAction={() => openInWordLex(word)}
            />
          </ActionPanel>
        ) : undefined
      }
    />
  );
}
