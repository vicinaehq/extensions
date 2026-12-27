import { Action, ActionPanel, Icon, List } from "@vicinae/api";
import { useState } from "react";
import { useFollowing } from "./follow";
import { loadNews, loadTrending, NewsItem } from "./fotmob";
import { useLoad } from "./use-load";

export function NewsRow({ item: n }: { item: NewsItem }) {
  const when = new Date(n.at).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const picture = n.picture ? `![${n.title.replace(/[[\]]/g, "")}](${n.picture})\n\n` : "";
  return (
    <List.Item
      title={n.title}
      keywords={[n.source]}
      icon={n.icon ?? Icon.BlankDocument}
      detail={<List.Item.Detail markdown={`${picture}## ${n.title}\n\n${n.source}, ${when}${n.lead ? `\n\n${n.lead}` : ""}`} />}
      actions={
        <ActionPanel>
          <Action.OpenInBrowser title="Read" icon={Icon.Globe} url={n.url} />
          <Action.CopyToClipboard title="Copy Link" content={n.url} />
        </ActionPanel>
      }
    />
  );
}

export default function News() {
  const following = useFollowing();
  const [chosen, setChosen] = useState<string>();
  const source = chosen ?? (following ? `team-${following.myTeam}` : "");
  const { data, error, isLoading } = useLoad<NewsItem[]>(() => {
    if (!source) return Promise.resolve([]);
    if (source === "trending") return loadTrending();
    const [type, id] = source.split("-");
    return loadNews(Number(id), type as "team" | "league");
  }, source);
  if (!following) return <List isLoading />;
  return (
    <List
      isShowingDetail={Boolean(data?.length)}
      isLoading={isLoading}
      searchBarPlaceholder="Search news"
      searchBarAccessory={
        <List.Dropdown tooltip="News from" value={source} onChange={setChosen}>
          {[...following.teams, ...following.leagues].map((f) => (
            <List.Dropdown.Item key={`${f.type}-${f.id}`} title={f.name} value={`${f.type}-${f.id}`} />
          ))}
          <List.Dropdown.Item title="Trending" value="trending" />
        </List.Dropdown>
      }
    >
      {(data ?? []).map((n) => (
        <NewsRow key={n.id} item={n} />
      ))}
      <List.EmptyView title={error ?? (isLoading ? "Loading news" : "No news here")} icon={Icon.BlankDocument} />
    </List>
  );
}
