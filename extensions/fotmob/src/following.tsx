import { Action, ActionPanel, Icon, List, useNavigation } from "@vicinae/api";
import { useState } from "react";
import { Followed, isFollowed, follow, makeMyTeam, move, unfollow, useFollowing } from "./follow";
import { leagueLogo, search, SearchResult, teamLogo } from "./fotmob";
import { LeaguePage } from "./league";
import { TeamPage } from "./team";
import { useLoad } from "./use-load";

export default function Following() {
  const { push } = useNavigation();
  const following = useFollowing();
  const [text, setText] = useState("");
  const query = text.trim();
  const { data: results, error, isLoading } = useLoad<SearchResult[]>(() => (query ? search(query) : Promise.resolve([])), query);

  const item = (f: Followed, note?: string) => {
    const mine = f.type === "team" && f.id === following?.myTeam;
    const followed = following && isFollowed(following, f);
    return (
      <List.Item
        key={`${f.type}-${f.id}`}
        title={f.name}
        subtitle={note}
        icon={f.type === "team" ? teamLogo(f.id) : leagueLogo(f.id)}
        accessories={mine ? [{ tag: "My Team" }] : followed && query ? [{ tag: "Following" }] : []}
        actions={
          <ActionPanel>
            {!followed && <Action title="Follow" icon={Icon.Plus} onAction={() => follow(f)} />}
            {f.type === "team" ? (
              <Action title="Show Team" icon={Icon.TwoPeople} onAction={() => push(<TeamPage id={f.id} name={f.name} />)} />
            ) : (
              <Action title="Show League" icon={Icon.Trophy} onAction={() => push(<LeaguePage id={f.id} name={f.name} />)} />
            )}
            {f.type === "team" && !mine && <Action title="Make My Team" icon={Icon.Star} onAction={() => makeMyTeam(f)} />}
            {followed && !query && (
              <>
                <Action title="Move Up" icon={Icon.ArrowUp} shortcut={{ modifiers: ["ctrl", "shift"], key: "k" }} onAction={() => move(f, -1)} />
                <Action title="Move Down" icon={Icon.ArrowDown} shortcut={{ modifiers: ["ctrl", "shift"], key: "j" }} onAction={() => move(f, 1)} />
              </>
            )}
            {followed && !mine && (
              <Action title="Unfollow" icon={Icon.Minus} shortcut={{ modifiers: ["ctrl"], key: "x" }} onAction={() => unfollow(f)} />
            )}
          </ActionPanel>
        }
      />
    );
  };

  const section = (title: string, list: SearchResult[]) =>
    list.length > 0 && <List.Section title={title}>{list.map((r) => item(r, r.note))}</List.Section>;
  const shown: SearchResult[] = query ? (results ?? []) : [...(following?.teams ?? []), ...(following?.leagues ?? [])];

  return (
    <List
      isLoading={isLoading || !following}
      filtering={false}
      throttle
      onSearchTextChange={setText}
      searchBarPlaceholder="Search for a team or league to follow"
    >
      {section("Teams", shown.filter((r) => r.type === "team"))}
      {section("Leagues", shown.filter((r) => r.type === "league"))}
      <List.EmptyView
        title={error ?? (isLoading ? "Searching" : query ? `No team or league called ${query}` : "Search for a team or league")}
        icon={Icon.MagnifyingGlass}
      />
    </List>
  );
}
