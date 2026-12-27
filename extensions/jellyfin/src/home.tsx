import { Grid } from "@vicinae/api";
import { Api, Item } from "./api";
import { MediaItem, useLoad } from "./media";
import { SignedIn } from "./signed-in";

function Home({ jellyfin }: { jellyfin: Api }) {
  const { data, isLoading, error, reload } = useLoad<[string, Item[]][]>(
    async () => {
      const [resume, next, latest] = await Promise.all([jellyfin.resume(), jellyfin.nextUp(), jellyfin.latest()]);
      return [
        ["Continue Watching", resume],
        ["Next Up", next],
        ["Recently Added", latest],
      ];
    },
    [],
    [],
  );
  return (
    <Grid columns={5} isLoading={isLoading}>
      {data.map(([title, items]) => (
        <Grid.Section key={title} title={title}>
          {items.map((item) => (
            <MediaItem key={title + item.Id} jellyfin={jellyfin} item={item} reload={reload} />
          ))}
        </Grid.Section>
      ))}
      <Grid.EmptyView title={error ?? "Nothing to watch yet"} />
    </Grid>
  );
}

export default function Command() {
  return <SignedIn>{(jellyfin) => <Home jellyfin={jellyfin} />}</SignedIn>;
}
