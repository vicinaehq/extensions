import {
  Action,
  ActionPanel,
  getPreferenceValues,
  Icon,
  List,
  showToast,
  Toast,
} from "@vicinae/api";
import * as fs from "fs";
import * as path from "path";
import { useEffect, useRef, useState } from "react";
import { openSearchHit, searchSemantic } from "./client";
import { FileKind, Preferences, SearchHit } from "./types";

function getKindIcon(kind: FileKind): Icon {
  switch (kind) {
    case "obsidian":
      return Icon.BlankDocument;
    case "image":
      return Icon.Image;
    case "video":
      return Icon.Video;
    case "audio":
      return Icon.Music;
    case "pdf":
      return Icon.Book;
    case "code":
      return Icon.Code;
    default:
      return Icon.BlankDocument;
  }
}

function formatLocationBadge(hit: SearchHit): string | undefined {
  if (hit.kind === "pdf" && hit.loc != null) {
    return `p. ${Math.round(hit.loc)}`;
  }
  if ((hit.kind === "video" || hit.kind === "audio") && hit.loc != null) {
    const sec = Math.max(0, Math.floor(hit.loc));
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, "0")}`;
  }
  if (hit.kind === "obsidian" && hit.vault_name) {
    return `Obsidian · ${hit.vault_name}`;
  }
  if (hit.segment_kind === "ocr") {
    return "OCR";
  }
  return undefined;
}

function buildDetailMarkdown(hit: SearchHit): string {
  const loc = formatLocationBadge(hit);
  const parts: string[] = [`# ${hit.file_name}`];

  if (hit.thumb_path && fs.existsSync(hit.thumb_path)) {
    parts.push(`![preview](file://${hit.thumb_path})`);
  }

  parts.push(`**Path:** \`${hit.path}\``);
  if (loc) {
    parts.push(`**Location:** ${loc}`);
  }
  if (hit.cosine != null) {
    parts.push(`**Cosine:** ${Math.round(Math.max(0, Math.min(1, hit.cosine)) * 100)}%`);
  }
  if (hit.z_score != null) {
    parts.push(`**Z-Score:** ${hit.z_score.toFixed(2)}`);
  }
  parts.push("---");
  parts.push(hit.excerpt ? hit.excerpt : "_No text excerpt._");

  return parts.join("\n\n");
}

export default function Command() {
  const { daemonUrl } = getPreferenceValues<Preferences>();
  const [searchText, setSearchText] = useState("");
  const [kindFilter, setKindFilter] = useState<FileKind | "all">("all");
  const [results, setResults] = useState<SearchHit[]>([]);
  const [tookMs, setTookMs] = useState<number>(0);
  const [isLoading, setIsLoading] = useState(false);
  const [backendError, setBackendError] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const trimmed = searchText.trim();
    if (timerRef.current) {
      clearTimeout(timerRef.current);
    }
    if (!trimmed) {
      setResults([]);
      setBackendError(null);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    timerRef.current = setTimeout(async () => {
      try {
        const resp = await searchSemantic(trimmed, kindFilter, 30, daemonUrl);
        setResults(resp.results);
        setTookMs(resp.took_ms);
        setBackendError(null);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        setBackendError(msg);
        showToast({
          style: Toast.Style.Failure,
          title: "SemSearch daemon unreachable",
          message: "Start semsearch-daemon or install semsearch CLI.",
        });
      } finally {
        setIsLoading(false);
      }
    }, 120);

    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
  }, [searchText, kindFilter, daemonUrl]);

  const strongHits = results.filter((r) => r.strong);
  const weakHits = results.filter((r) => !r.strong);

  const renderItem = (hit: SearchHit, idx: number) => {
    const badge = formatLocationBadge(hit);
    const accessories: List.Item.Accessory[] = [];
    if (badge) {
      accessories.push({ text: badge });
    }
    const pct =
      hit.cosine != null
        ? Math.round(Math.max(0, Math.min(1, hit.cosine)) * 100)
        : Math.round(Math.max(0, Math.min(1, hit.score)) * 100);
    accessories.push({
      text: `${pct}%`,
      tooltip: hit.z_score != null ? `z-score: ${hit.z_score.toFixed(2)}` : undefined,
    });

    return (
      <List.Item
        key={`${hit.file_id}-${hit.segment_id}-${idx}`}
        title={hit.file_name}
        subtitle={path.dirname(hit.path)}
        icon={getKindIcon(hit.kind)}
        accessories={accessories}
        detail={
          <List.Item.Detail
            markdown={buildDetailMarkdown(hit)}
            metadata={
              <List.Item.Detail.Metadata>
                <List.Item.Detail.Metadata.Label title="Type" text={hit.kind.toUpperCase()} />
                <List.Item.Detail.Metadata.Label title="Modality" text={hit.modality} />
                {badge && <List.Item.Detail.Metadata.Label title="Location" text={badge} />}
                {hit.mtime > 0 && (
                  <List.Item.Detail.Metadata.Label
                    title="Modified"
                    text={new Date(hit.mtime * 1000).toLocaleString()}
                  />
                )}
              </List.Item.Detail.Metadata>
            }
          />
        }
        actions={
          <ActionPanel>
            <ActionPanel.Section title="Open">
              <Action
                title={badge ? `Open at ${badge}` : "Open"}
                icon={Icon.ArrowRight}
                onAction={async () => {
                  try {
                    await openSearchHit(hit, daemonUrl);
                  } catch (e: unknown) {
                    showToast({
                      style: Toast.Style.Failure,
                      title: "Open failed",
                      message: e instanceof Error ? e.message : String(e),
                    });
                  }
                }}
              />
              <Action.Open title="Open File Normally" target={hit.path} />
              <Action.ShowInFinder title="Show in File Manager" path={hit.path} />
            </ActionPanel.Section>
            <ActionPanel.Section title="Clipboard">
              <Action.CopyToClipboard title="Copy File Path" content={hit.path} />
              <Action.CopyToClipboard title="Copy Excerpt" content={hit.excerpt} />
            </ActionPanel.Section>
          </ActionPanel>
        }
      />
    );
  };

  return (
    <List
      isShowingDetail
      isLoading={isLoading}
      searchBarPlaceholder="Search photos, videos, audio, PDFs, Obsidian notes..."
      onSearchTextChange={setSearchText}
      searchBarAccessory={
        <List.Dropdown
          tooltip="Filter by file type"
          value={kindFilter}
          onChange={(val) => setKindFilter(val as FileKind | "all")}
        >
          <List.Dropdown.Item title="All Types" value="all" />
          <List.Dropdown.Item title="Obsidian Notes" value="obsidian" />
          <List.Dropdown.Item title="Photos & Screenshots" value="image" />
          <List.Dropdown.Item title="Videos" value="video" />
          <List.Dropdown.Item title="Audio" value="audio" />
          <List.Dropdown.Item title="PDFs" value="pdf" />
          <List.Dropdown.Item title="Documents" value="document" />
          <List.Dropdown.Item title="Code" value="code" />
        </List.Dropdown>
      }
      throttle
    >
      {results.length === 0 ? (
        <List.EmptyView
          icon={backendError ? Icon.Exclamationmark : Icon.MagnifyingGlass}
          title={
            backendError
              ? "SemSearch daemon not running"
              : searchText.trim()
                ? "No multimodal matches found"
                : "SemSearch (Local Multimodal Search)"
          }
          description={
            backendError
              ? "Start semsearch-daemon (`systemctl --user start semsearch-daemon.service`) or ensure `semsearch` is in PATH."
              : searchText.trim()
                ? "Try different words or switch the category filter."
                : "100% local EmbeddingGemma 2 search across images, videos, audio, PDFs, screenshots (OCR) & Obsidian."
          }
        />
      ) : (
        <>
          {strongHits.length > 0 && (
            <List.Section title={`Matches (${strongHits.length}) · ${tookMs} ms`}>
              {strongHits.map(renderItem)}
            </List.Section>
          )}
          {weakHits.length > 0 && (
            <List.Section title={`Weaker (${weakHits.length})`}>
              {weakHits.map(renderItem)}
            </List.Section>
          )}
        </>
      )}
    </List>
  );
}
