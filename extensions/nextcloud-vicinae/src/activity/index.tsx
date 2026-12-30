import { Action, ActionPanel, List, Icon } from "@vicinae/api";
import { formatDistanceToNow, parseISO } from "date-fns";
import { capitalize } from "../utils";
import { type Activity, useActivity } from "./hooks";
import { getIcon } from "./utils";

export function Activity() {
  const { activity, error, isLoading, pagination } = useActivity();

  return (
    <List isLoading={isLoading}>
      <List.Section title="All activities" subtitle={String(activity.length)}>
        {activity.map((result) => (
          <Item key={result.activityId + result.datetime} item={result} />
        ))}
        {error && (
          <List.Item
            title={error.title}
            subtitle={error.message}
            icon={Icon.Exclamationmark}
            actions={
              <ActionPanel>
                <Action title="Retry" onAction={error.retry} icon={Icon.ArrowClockwise} />
              </ActionPanel>
            }
          />
        )}
        {!error && !isLoading && pagination.hasMore && (
          <List.Item
            title="Load more activities..."
            icon={Icon.ArrowDown}
            actions={
              <ActionPanel>
                <Action title="Load More" onAction={pagination.onLoadMore} icon={Icon.ArrowDown} />
              </ActionPanel>
            }
          />
        )}
      </List.Section>
    </List>
  );
}

function Item({ item }: { item: Activity }) {
  const relativeDate = formatDistanceToNow(parseISO(item.datetime), { addSuffix: true });
  return (
    <List.Item
      title={item.subject}
      subtitle={capitalize(item.objectType)}
      accessories={[{ text: relativeDate }]}
      icon={getIcon(item.type)}
      actions={
        <ActionPanel>
          <ActionPanel.Section>
            <Action.OpenInBrowser title="Open in Browser" url={item.link} />
          </ActionPanel.Section>
        </ActionPanel>
      }
    />
  );
}
