import { Action, ActionPanel, Color, Icon, List, useNavigation } from "@vicinae/api";
import type { ReactNode } from "react";
import { drawMatch } from "./draw-team";
import { Fixture, matchUrl, statusText, teamLogo } from "./fotmob";
import { useImages } from "./images";
import type { LiveState } from "./live";
import { matchPictures, MatchPage, overview, scoreSource, useMatch, withLive } from "./match";

// Only the selected match is loaded, and it shows its card until its page arrives.
export function MatchPreview({ fixture: f, live }: { fixture: Fixture; live: LiveState }) {
  const { match, error, isLoading } = useMatch(f.id);
  const images = useImages(matchPictures(f, match?.data));
  const card = drawMatch(f, images);
  const score = live.scores[f.id];
  const page = match && overview({ ...match, data: withLive(match.data, score) }, scoreSource(score), f, images);
  return <List.Item.Detail isLoading={isLoading && !match} markdown={page ?? [card, error].filter(Boolean).join("\n\n")} />;
}

export function MatchItem({ fixture: f, date, detail, children }: { fixture: Fixture; date?: string; detail?: ReactNode; children?: ReactNode }) {
  const { push } = useNavigation();
  const playing = f.status.started && !f.status.finished && !f.status.cancelled;
  return (
    <List.Item
      id={f.id}
      detail={detail}
      title={`${f.home.name} ${detail ? (f.status.scoreStr?.replace(/\s/g, "") ?? "v") : (f.status.scoreStr ?? "v")} ${f.away.name}`}
      subtitle={date}
      keywords={[f.league]}
      icon={teamLogo(f.home.id)}
      accessories={[
        // beside a preview there is only room for the names
        ...(detail ? [] : [{ tag: { value: statusText(f.status), color: playing ? Color.Green : Color.SecondaryText } }]),
        { icon: teamLogo(f.away.id), ...(detail && playing ? { text: { value: statusText(f.status), color: Color.Green } } : {}) },
      ]}
      actions={
        <ActionPanel>
          <Action title="Show Match" icon={Icon.SoccerBall} onAction={() => push(<MatchPage fixture={f} />)} />
          <Action.OpenInBrowser title="Open in FotMob" icon={Icon.Globe} url={matchUrl(f.id)} />
          {children}
        </ActionPanel>
      }
    />
  );
}
