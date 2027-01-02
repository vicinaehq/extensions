import {
  Action,
  ActionPanel,
  Alert,
  Icon,
  List,
  confirmAlert,
  showInFileBrowser,
} from "@vicinae/api";
import { ErrorView } from "./components/error-view";
import { useArdiaQuery } from "./hooks/useArdiaQuery";
import { act, call } from "./lib/ardia";
import type { DownloadItem } from "./lib/types";

function stateLabel(d: DownloadItem): string {
  if (d.paused) return "paused";
  if (d.state === "downloading" && d.total && d.received != null) {
    return `${Math.round((d.received / d.total) * 100)}%`;
  }
  return d.state;
}

function downloadIcon(d: DownloadItem): Icon {
  if (d.awaitsKeep || d.state === "failed") return Icon.Warning;
  if (d.state === "cancelled") return Icon.XMarkCircle;
  if (d.state === "finished") return Icon.CheckCircle;
  if (d.paused) return Icon.Pause;
  return Icon.Download;
}

export default function Command() {
  const { data, error, isLoading, revalidate } = useArdiaQuery(
    async () => (await call<{ items: DownloadItem[] }>("downloads.list")).items,
    [],
  );

  const run = (title: string, method: string, d: DownloadItem) =>
    act(title, () => call(method, { id: d.id }), revalidate);

  const reveal = (d: DownloadItem) =>
    act("Reveal in File Manager", async () => {
      try {
        await call("downloads.reveal", { id: d.id });
      } catch (e) {
        if (!d.path) throw e;
        await showInFileBrowser(d.path);
      }
    });

  if (error && !data) {
    return (
      <List>
        <ErrorView error={error} retry={() => void revalidate()} />
      </List>
    );
  }

  return (
    <List isLoading={isLoading} searchBarPlaceholder="Search downloads">
      <List.EmptyView icon={Icon.Download} title="No Downloads" />
      {(data ?? []).map((d) => {
        const finished = d.state === "finished" && Boolean(d.path);
        const downloading = d.state === "downloading";
        return (
          <List.Item
            key={d.id}
            icon={downloadIcon(d)}
            title={d.filename}
            subtitle={d.path ?? d.url}
            keywords={[d.url, d.path ?? "", d.filename]}
            accessories={[{ text: stateLabel(d) }]}
            actions={
              <ActionPanel>
                {finished && (
                  <Action
                    title="Open"
                    icon={Icon.AppWindow}
                    onAction={() => void run("Open", "downloads.open", d)}
                  />
                )}
                {finished && (
                  <Action
                    title="Reveal in File Manager"
                    icon={Icon.Folder}
                    onAction={() => void reveal(d)}
                  />
                )}
                {d.awaitsKeep && (
                  <Action
                    title="Keep Download"
                    icon={Icon.Check}
                    onAction={() => void run("Keep download", "downloads.keep", d)}
                  />
                )}
                {downloading && !d.paused && (
                  <Action
                    title="Pause"
                    icon={Icon.Pause}
                    onAction={() => void run("Pause", "downloads.pause", d)}
                  />
                )}
                {downloading && d.paused && (
                  <Action
                    title="Resume"
                    icon={Icon.Play}
                    onAction={() => void run("Resume", "downloads.resume", d)}
                  />
                )}
                {downloading && (
                  <Action
                    title="Cancel"
                    icon={Icon.XMarkCircle}
                    onAction={() => void run("Cancel", "downloads.cancel", d)}
                  />
                )}
                <Action
                  title="Remove from List"
                  icon={Icon.Trash}
                  onAction={() => void run("Remove from list", "downloads.remove", d)}
                />
                <Action
                  title="Clear All"
                  icon={Icon.Trash}
                  style={Action.Style.Destructive}
                  onAction={async () => {
                    if (
                      await confirmAlert({
                        title: "Clear all downloads from the list?",
                        message: "Files already saved on disk are kept.",
                        primaryAction: { title: "Clear", style: Alert.ActionStyle.Destructive },
                      })
                    ) {
                      void act("Clear downloads", () => call("downloads.clear"), revalidate);
                    }
                  }}
                />
                <Action.CopyToClipboard title="Copy Source URL" content={d.url} />
              </ActionPanel>
            }
          />
        );
      })}
    </List>
  );
}
