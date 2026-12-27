import { Action, ActionPanel, List, openExtensionPreferences, showToast, Toast } from "@vicinae/api";
import { useCallback, useEffect, useRef, useState } from "react";
import { list, Listing, MdmError, message, offerApi, startMdm } from "./mdm";

// Reads MDM's list while the page is open: every second while something runs, else every three.
export function useListing() {
  const [data, setData] = useState<Listing>();
  const [error, setError] = useState<unknown>();
  const open = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const turn = useRef(0);

  const reload = useCallback(async () => {
    const mine = ++turn.current;
    clearTimeout(timer.current);
    let busy = false;
    try {
      const fresh = await list();
      if (!open.current || mine !== turn.current) return;
      busy = fresh.downloads.some((d) => d.status === "Downloading");
      setData(fresh);
      setError(undefined);
    } catch (problem) {
      if (!open.current || mine !== turn.current) return;
      setError(problem);
    }
    timer.current = setTimeout(reload, busy ? 1000 : 3000);
  }, []);

  useEffect(() => {
    open.current = true;
    reload();
    return () => {
      open.current = false;
      clearTimeout(timer.current);
    };
  }, [reload]);

  return { data, error, reload };
}

// Runs an action with a message for the start, the end and any failure.
export async function attempt(title: string, work: () => Promise<string | void>) {
  const toast = await showToast({ style: Toast.Style.Animated, title });
  try {
    const result = await work();
    toast.style = Toast.Style.Success;
    if (result) toast.title = result;
  } catch (error) {
    toast.style = Toast.Style.Failure;
    toast.title = message(error);
  }
}

export function ProblemView({ error, reload }: { error: unknown; reload: () => void }) {
  const problem = error instanceof MdmError ? error.problem : "other";
  const settings = <Action title="Open Extension Settings" icon="icons/settings.svg" onAction={() => openExtensionPreferences()} />;
  if (problem === "closed")
    return (
      <List.EmptyView
        icon="logo.png"
        title="Mister Download Manager is closed"
        description="Press Enter to start it"
        actions={
          <ActionPanel>
            <Action
              title="Start Mister Download Manager"
              icon="icons/start.svg"
              onAction={() => attempt("Starting Mister Download Manager", async () => (await startMdm(), reload(), "Started"))}
            />
            {settings}
          </ActionPanel>
        }
      />
    );
  if (problem === "api-off")
    return (
      <List.EmptyView
        icon="logo.png"
        title="MDM's automation API is off"
        description="The list needs it. Press Enter to switch it on"
        actions={
          <ActionPanel>
            <Action title="Switch On" icon="icons/start.svg" onAction={async () => (await offerApi()) && reload()} />
            {settings}
          </ActionPanel>
        }
      />
    );
  return (
    <List.EmptyView
      icon="icons/failed.svg"
      title="Could not read the downloads"
      description={message(error)}
      actions={
        <ActionPanel>
          <Action title="Try Again" icon="icons/start.svg" onAction={reload} />
          {settings}
        </ActionPanel>
      }
    />
  );
}
