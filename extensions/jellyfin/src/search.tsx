import { Grid } from "@vicinae/api";
import { useEffect, useState } from "react";
import { Api, Item } from "./api";
import { MediaItem, useLoad } from "./media";
import { SignedIn } from "./signed-in";

interface Section {
  title: string;
  items: Item[];
}

function Search({ jellyfin }: { jellyfin: Api }) {
  const [text, setText] = useState("");
  const [term, setTerm] = useState("");
  const [selected, setSelected] = useState("all");
  useEffect(() => {
    const timer = setTimeout(() => setTerm(text.trim()), 250);
    return () => clearTimeout(timer);
  }, [text]);
  const libraries = useLoad<Item[]>(() => jellyfin.libraries(), [], []);
  const results = useLoad<Section[]>(
    async () => {
      const library = libraries.data.find((l) => l.Id === selected);
      if (term) return [{ title: "Results", items: await jellyfin.search(term, library?.Id) }];
      if (library) return [{ title: library.Name, items: await jellyfin.libraryItems(library) }];
      return Promise.all(
        libraries.data.map(async (l) => ({
          title: l.Name,
          // live TV has no "latest", and one broken library must not hide the others
          items: await (l.CollectionType === "livetv" ? jellyfin.libraryItems(l) : jellyfin.latest(l.Id)).catch(
            () => [] as Item[],
          ),
        })),
      );
    },
    [],
    [libraries.data, selected, term],
  );
  return (
    <Grid
      columns={5}
      isLoading={libraries.isLoading || results.isLoading}
      filtering={false}
      onSearchTextChange={setText}
      searchBarPlaceholder="Search films, shows, music..."
      searchBarAccessory={
        <Grid.Dropdown tooltip="Library" onChange={setSelected}>
          <Grid.Dropdown.Item title="All Libraries" value="all" />
          {libraries.data.map((library) => (
            <Grid.Dropdown.Item key={library.Id} title={library.Name} value={library.Id} />
          ))}
        </Grid.Dropdown>
      }
    >
      {results.data.map((section) => (
        <Grid.Section key={section.title} title={section.title}>
          {section.items.map((item) => (
            <MediaItem key={item.Id} jellyfin={jellyfin} item={item} reload={results.reload} />
          ))}
        </Grid.Section>
      ))}
      <Grid.EmptyView title={libraries.error ?? results.error ?? "Nothing found"} />
    </Grid>
  );
}

export default function Command() {
  return <SignedIn>{(jellyfin) => <Search jellyfin={jellyfin} />}</SignedIn>;
}
