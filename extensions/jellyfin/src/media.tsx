import {
  Action,
  ActionPanel,
  getPreferenceValues,
  Grid,
  Icon,
  openExtensionPreferences,
  showToast,
  Toast,
  useNavigation,
} from "@vicinae/api";
import { useEffect, useState } from "react";
import { Api, Item, message, Session } from "./api";
import { DesktopAction, onDesktop } from "./app";

export function useLoad<T>(load: () => Promise<T>, initial: T, deps: unknown[]) {
  const [data, setData] = useState<T>(initial);
  const [isLoading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let current = true;
    setLoading(true);
    load()
      .then((value) => {
        if (!current) return;
        setData(value);
        setError(undefined);
      })
      .catch((problem) => {
        if (!current) return;
        setError(message(problem));
        showToast({ style: Toast.Style.Failure, title: "Jellyfin", message: message(problem) });
      })
      .finally(() => current && setLoading(false));
    return () => {
      current = false;
    };
  }, [...deps, version]);
  return { data, isLoading, error, reload: () => setVersion((v) => v + 1) };
}

export const run = async (title: string, work: () => Promise<unknown>) => {
  try {
    await work();
    await showToast({ style: Toast.Style.Success, title });
  } catch (error) {
    await showToast({ style: Toast.Style.Failure, title: "Jellyfin", message: message(error) });
  }
};

const containers = ["Series", "Season", "MusicAlbum", "BoxSet", "Playlist", "Folder", "CollectionFolder"];

function label(item: Item) {
  if (item.Type === "Episode") {
    const number = `S${item.ParentIndexNumber ?? "?"} E${item.IndexNumber ?? "?"}`;
    return { title: item.SeriesName ?? item.Name, subtitle: `${number} · ${item.Name}` };
  }
  const parts = [item.ProductionYear, item.CommunityRating && `${item.CommunityRating.toFixed(1)}★`];
  return { title: item.Name, subtitle: parts.filter(Boolean).join(" · ") };
}

export function Contents({ jellyfin, parent }: { jellyfin: Api; parent: Item }) {
  const { data, isLoading, error, reload } = useLoad<Item[]>(
    () => {
      if (parent.Type === "Series") return jellyfin.seasons(parent.Id);
      if (parent.Type === "Season" && parent.SeriesId) return jellyfin.episodes(parent.SeriesId, parent.Id);
      return jellyfin.children(parent);
    },
    [],
    [parent.Id],
  );
  return (
    <Grid columns={5} isLoading={isLoading} navigationTitle={parent.Name}>
      {data.map((item) => (
        <MediaItem key={item.Id} jellyfin={jellyfin} item={item} reload={reload} />
      ))}
      <Grid.EmptyView title={error ?? "Nothing here"} />
    </Grid>
  );
}

function PlayOn({ jellyfin, item }: { jellyfin: Api; item: Item }) {
  const [devices, setDevices] = useState<Session[]>();
  return (
    <ActionPanel.Submenu
      title="Play on Another Device"
      icon={Icon.Monitor}
      onOpen={() =>
        jellyfin
          .sessions()
          .then((all) => setDevices(all.filter((s) => s.SupportsRemoteControl)))
          .catch(() => setDevices([]))
      }
    >
      {(devices ?? []).map((device) => (
        <Action
          key={device.Id}
          title={`${device.DeviceName} (${device.Client})`}
          onAction={() => run(`Playing on ${device.DeviceName}`, () => jellyfin.play(device.Id, item, true))}
        />
      ))}
    </ActionPanel.Submenu>
  );
}

export function MediaItem({ jellyfin, item, reload }: { jellyfin: Api; item: Item; reload: () => void }) {
  const { push } = useNavigation();
  const position = item.UserData?.PlaybackPositionTicks ?? 0;
  const played = item.UserData?.Played ?? false;
  const favorite = item.UserData?.IsFavorite ?? false;
  const { title, subtitle } = label(item);
  const image = jellyfin.image(item);
  const { openIn, enterAction } = getPreferenceValues<{ openIn?: string; enterAction?: string }>();
  const playable = !containers.includes(item.Type);
  const openOnDesktop = (action: DesktopAction) =>
    onDesktop(item, action).catch((error) =>
      showToast({ style: Toast.Style.Failure, title: "Jellyfin", message: message(error) }),
    );
  const play = playable && (
    <Action
      key="play"
      title={position > 0 ? "Resume in Jellyfin App" : "Play in Jellyfin App"}
      icon={Icon.Play}
      onAction={() => openOnDesktop(position > 0 ? "resume" : "play")}
    />
  );
  const details = (
    <Action key="details" title="Show in Jellyfin App" icon={Icon.AppWindow} onAction={() => openOnDesktop("show")} />
  );
  const browser = <Action.OpenInBrowser key="browser" title="Open in Browser" icon={Icon.Globe} url={jellyfin.page(item)} />;
  // the first action is what Enter does
  const openActions =
    openIn === "browser" ? [browser, play, details] : enterAction === "details" ? [details, play, browser] : [play, details, browser];
  return (
    <Grid.Item
      title={title}
      subtitle={subtitle}
      content={image ?? Icon.FilmStrip}
      accessory={favorite ? { icon: Icon.Heart } : played ? { icon: Icon.Check } : undefined}
      actions={
        <ActionPanel>
          {containers.includes(item.Type) && (
            <Action title="Browse" icon={Icon.Folder} onAction={() => push(<Contents jellyfin={jellyfin} parent={item} />)} />
          )}
          {openActions}
          <PlayOn jellyfin={jellyfin} item={item} />
          <Action
            title={played ? "Mark Unwatched" : "Mark Watched"}
            icon={Icon.Eye}
            shortcut={{ modifiers: ["ctrl", "shift"], key: "w" }}
            onAction={() => run("Updated", () => jellyfin.setPlayed(item.Id, !played)).then(reload)}
          />
          <Action
            title={favorite ? "Remove from Favorites" : "Add to Favorites"}
            icon={Icon.Heart}
            shortcut={{ modifiers: ["ctrl"], key: "f" }}
            onAction={() => run("Updated", () => jellyfin.setFavorite(item.Id, !favorite)).then(reload)}
          />
          <Action.CopyToClipboard title="Copy Link" content={jellyfin.page(item)} />
          <Action title="Change What Enter Does" icon={Icon.Cog} onAction={openExtensionPreferences} />
          <Action title="Refresh" icon={Icon.ArrowClockwise} shortcut={{ modifiers: ["ctrl"], key: "r" }} onAction={reload} />
        </ActionPanel>
      }
    />
  );
}
