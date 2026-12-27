import { Action, ActionPanel, Icon, List, useNavigation } from "@vicinae/api";
import { useState } from "react";
import { follow, isFollowed, useFollowing } from "./follow";
import { leagueLogo, leagueUrl, playerImage, searchAll, SearchAll, SearchResult, teamLogo, teamUrl } from "./fotmob";
import { LeaguePage } from "./league";
import { MatchItem } from "./match-item";
import { PlayerActions } from "./player";
import { TeamPage } from "./team";
import { useLoad } from "./use-load";

const nothing: SearchAll = { teams: [], leagues: [], players: [], matches: [] };

export default function Search() {
  const { push } = useNavigation();
  const following = useFollowing();
  const [text, setText] = useState("");
  const query = text.trim();
  const { data, error, isLoading } = useLoad(() => (query ? searchAll(query) : Promise.resolve(nothing)), query);
  const { teams, leagues, players, matches } = data ?? nothing;

  const place = (r: SearchResult) => {
    const team = r.type === "team";
    return (
      <List.Item
        key={`${r.type}-${r.id}`}
        title={r.name}
        subtitle={r.note}
        icon={team ? teamLogo(r.id) : leagueLogo(r.id)}
        actions={
          <ActionPanel>
            <Action
              title={team ? "Show Team" : "Show League"}
              icon={team ? Icon.TwoPeople : Icon.Trophy}
              onAction={() => push(team ? <TeamPage id={r.id} name={r.name} /> : <LeaguePage id={r.id} name={r.name} />)}
            />
            {following && !isFollowed(following, r) && (
              <Action title="Follow" icon={Icon.Plus} onAction={() => follow({ type: r.type, id: r.id, name: r.name })} />
            )}
            <Action.OpenInBrowser title="Open in FotMob" icon={Icon.Globe} url={team ? teamUrl(r.id) : leagueUrl(r.id)} />
          </ActionPanel>
        }
      />
    );
  };

  return (
    <List isLoading={isLoading} filtering={false} throttle onSearchTextChange={setText} searchBarPlaceholder="Search teams, players, leagues and matches">
      {teams.length > 0 && <List.Section title="Teams">{teams.map(place)}</List.Section>}
      {players.length > 0 && (
        <List.Section title="Players">
          {players.map((p) => (
            <List.Item key={`player-${p.id}`} title={p.name} subtitle={p.team} icon={playerImage(p.id)} actions={<PlayerActions id={p.id} name={p.name} />} />
          ))}
        </List.Section>
      )}
      {leagues.length > 0 && <List.Section title="Leagues">{leagues.map(place)}</List.Section>}
      {matches.length > 0 && (
        <List.Section title="Matches">
          {matches.map((f) => (
            <MatchItem key={f.id} fixture={f} date={`${new Date(f.status.utcTime).toLocaleDateString([], { day: "numeric", month: "short" })} · ${f.league}`} />
          ))}
        </List.Section>
      )}
      <List.EmptyView
        title={error ?? (isLoading ? "Searching" : query ? `Nothing found for ${query}` : "Search FotMob")}
        icon={Icon.MagnifyingGlass}
      />
    </List>
  );
}
