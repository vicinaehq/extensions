import { Action, ActionPanel, Detail, Icon, Image, List, useNavigation } from "@vicinae/api";
import type { ReactNode } from "react";

export interface Tab {
  name: string;
  icon: Image.ImageLike;
  page: string;
  more?: ReactNode;
  moreTitle?: string;
}

export function Tabs({ title, isLoading, tabs, children }: { title: string; isLoading: boolean; tabs: Tab[]; children: ReactNode }) {
  const { push } = useNavigation();
  return (
    <List isShowingDetail isLoading={isLoading} navigationTitle={title} searchBarPlaceholder={title}>
      {tabs.map((tab) => (
        <List.Item
          key={tab.name}
          id={tab.name}
          title={tab.name}
          icon={tab.icon}
          detail={<List.Item.Detail markdown={tab.page} />}
          actions={
            <ActionPanel>
              {tab.more && <Action title={tab.moreTitle ?? "Show More"} icon={Icon.AppWindowList} onAction={() => push(tab.more)} />}
              <Action
                title="Open Full Width"
                icon={Icon.Maximize}
                onAction={() => push(<Detail markdown={tab.page} navigationTitle={`${title}: ${tab.name}`} />)}
              />
              {children}
            </ActionPanel>
          }
        />
      ))}
    </List>
  );
}

export function NotLoaded({ title, error, isLoading, reload, url }: { title: string; error?: string; isLoading: boolean; reload: () => void; url: string }) {
  return (
    <List isLoading={isLoading} navigationTitle={title}>
      {error && (
        <List.EmptyView
          title={`Could not load ${title}`}
          description={error}
          icon={Icon.Exclamationmark}
          actions={
            <ActionPanel>
              <Action title="Try Again" icon={Icon.ArrowClockwise} onAction={reload} />
              <Action.OpenInBrowser title="Open in FotMob" icon={Icon.Globe} url={url} />
            </ActionPanel>
          }
        />
      )}
    </List>
  );
}
