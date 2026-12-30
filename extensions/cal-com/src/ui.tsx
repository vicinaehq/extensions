import {
  Action,
  ActionPanel,
  Alert,
  confirmAlert,
  Form,
  launchCommand,
  LaunchType,
  List,
  showToast,
  Toast,
} from "@vicinae/api";
import { ReactNode, useEffect, useRef, useState } from "react";
import { Client } from "./api";
import { accounts, client } from "./store";

export const message = (e: unknown) => (e instanceof Error ? e.message : "Try again.");
export const toast = (title: string) => showToast({ style: Toast.Style.Success, title });
export const go = (name: string) => launchCommand({ name, type: LaunchType.UserInitiated });
export function ask(c: Client, title: string, details: string, danger = false) {
  return confirmAlert({
    title: `${title}?`,
    message: `${c.account.name} (${c.account.username})\n${details}`,
    primaryAction: { title, style: danger ? Alert.ActionStyle.Destructive : Alert.ActionStyle.Default },
  });
}
let pending = false;
export async function attempt(action: () => Promise<unknown>) {
  if (pending) return;
  pending = true;
  try {
    await action();
  } catch (e) {
    await showToast({ style: Toast.Style.Failure, title: "Cal.com", message: message(e) });
  } finally {
    pending = false;
  }
}
export function Submit({ title, run }: { title: string; run: (v: Form.Values) => Promise<unknown> }) {
  const busy = useRef(false);
  return (
    <ActionPanel>
      <Action.SubmitForm
        title={title}
        onSubmit={async (v) => {
          if (busy.current) return;
          busy.current = true;
          try {
            await attempt(() => run(v));
          } finally {
            busy.current = false;
          }
        }}
      />
    </ActionPanel>
  );
}
export function Load<T>({
  load,
  children,
}: {
  load: () => Promise<T>;
  children: (data: T, reload: () => void) => ReactNode;
}) {
  const [state, set] = useState<{ value?: T; error?: string }>({});
  const [n, tick] = useState(0);
  const reload = () => tick((i) => i + 1);
  useEffect(() => {
    let current = true;
    set({});
    void load().then(
      (value) => {
        if (current) set({ value });
      },
      (e) => {
        if (current) set({ error: message(e) });
      },
    );
    return () => {
      current = false;
    };
  }, [n]);
  if (state.error)
    return (
      <List>
        <List.EmptyView
          title={state.error}
          description="Retry or open Cal.com Accounts."
          actions={
            <ActionPanel>
              <Action title="Retry" onAction={reload} />
              <Action title="Accounts" onAction={() => go("accounts")} />
            </ActionPanel>
          }
        />
      </List>
    );
  if (state.value === undefined) return <List isLoading />;
  return <>{children(state.value, reload)}</>;
}
export function Active({ children }: { children: (c: Client) => ReactNode }) {
  return (
    <Load
      load={async () => {
        const [a] = await accounts();
        return a ? client(a) : null;
      }}
    >
      {(c) =>
        c ? (
          children(c)
        ) : (
          <List>
            <List.EmptyView
              title="Add your Cal.com account"
              description="Open Accounts and enter an API key to get started."
              actions={
                <ActionPanel>
                  <Action title="Open Accounts" onAction={() => go("accounts")} />
                </ActionPanel>
              }
            />
          </List>
        )
      }
    </Load>
  );
}
export function Info({ rows }: { rows: [string, string | undefined][] }) {
  return (
    <List.Item.Detail
      metadata={
        <List.Item.Detail.Metadata>
          {rows.map(([title, text], i) =>
            text ? <List.Item.Detail.Metadata.Label key={i} title={title} text={text} /> : null,
          )}
        </List.Item.Detail.Metadata>
      }
    />
  );
}
export function Common({ reload }: { reload: () => void }) {
  return (
    <ActionPanel.Section>
      <Action title="Refresh" shortcut={{ modifiers: ["cmd"], key: "r" }} onAction={reload} />
      <Action title="Accounts" onAction={() => go("accounts")} />
    </ActionPanel.Section>
  );
}
export const field = (v: Form.Values, key: string) => String(v[key] ?? "").trim();
