import { Action, ActionPanel, Icon, List, openExtensionPreferences } from "@vicinae/api";

export function ErrorView({ error, retry }: { error: Error; retry: () => void }) {
  return (
    <List.EmptyView
      icon={Icon.Exclamationmark}
      title="Could not reach Ardia"
      description={error.message}
      actions={
        <ActionPanel>
          <Action title="Retry" icon={Icon.ArrowClockwise} onAction={retry} />
          <Action
            title="Open Extension Preferences"
            icon={Icon.Cog}
            onAction={() => void openExtensionPreferences()}
          />
        </ActionPanel>
      }
    />
  );
}
