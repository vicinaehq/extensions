import { Action, ActionPanel, Icon, List } from "@vicinae/api";
import { useEffect } from "react";
import { Api, Session } from "./api";
import { run, useLoad } from "./media";
import { SignedIn } from "./signed-in";

function NowPlaying({ jellyfin }: { jellyfin: Api }) {
  const { data, isLoading, error, reload } = useLoad<Session[]>(
    async () => (await jellyfin.sessions()).filter((s) => s.NowPlayingItem),
    [],
    [],
  );
  useEffect(() => {
    const timer = setInterval(reload, 5000);
    return () => clearInterval(timer);
  }, []);
  const send = (session: Session, command: string, done: string) => () =>
    run(done, () => jellyfin.control(session.Id, command)).then(reload);
  return (
    <List isLoading={isLoading && data.length === 0}>
      {data.map((session) => (
        <List.Item
          key={session.Id}
          icon={session.PlayState?.IsPaused ? Icon.Pause : Icon.Play}
          title={[session.NowPlayingItem?.SeriesName, session.NowPlayingItem?.Name].filter(Boolean).join(" · ")}
          subtitle={`${session.DeviceName} (${session.Client})`}
          actions={
            <ActionPanel>
              <Action title="Play or Pause" icon={Icon.Play} onAction={send(session, "PlayPause", "Toggled")} />
              <Action title="Next" icon={Icon.ArrowRight} onAction={send(session, "NextTrack", "Next")} />
              <Action title="Previous" icon={Icon.ArrowLeft} onAction={send(session, "PreviousTrack", "Previous")} />
              <Action title="Stop" icon={Icon.Stop} onAction={send(session, "Stop", "Stopped")} />
            </ActionPanel>
          }
        />
      ))}
      <List.EmptyView title={error ?? "Nothing is playing"} />
    </List>
  );
}

export default function Command() {
  return <SignedIn>{(jellyfin) => <NowPlaying jellyfin={jellyfin} />}</SignedIn>;
}
