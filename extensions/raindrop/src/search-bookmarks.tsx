import {
  Action,
  ActionPanel,
  Alert,
  List,
  Icon,
  confirmAlert,
  getPreferenceValues,
  showToast,
  Toast,
} from "@vicinae/api";
import { useCallback, useEffect, useReducer, useState } from "react";

import {
  ALL_BOOKMARKS,
  type Bookmark,
  type BookmarkQuery,
  type Collection,
  UNSORTED,
  UncertainDeletionError,
  fetchBookmarks,
  fetchCollections,
  initialBookmarkList,
  markdownLink,
  moveToTrash,
  raindropUrl,
  updateBookmarkList,
} from "./raindrop.ts";

// Links and articles have no icon: they are so common that it would not tell rows apart.
const TYPE_ICONS: Record<string, Icon> = {
  audio: Icon.Music,
  book: Icon.Book,
  document: Icon.BlankDocument,
  image: Icon.Image,
  video: Icon.Video,
};

interface Preferences {
  apiToken: string;
}

// Every tag narrows the space for the title, so a row only shows the first one.
function tagAccessories(tags: string[]): List.Item.Accessory[] {
  const [first, ...others] = tags.map((tag) => `#${tag}`);
  if (!first) return [];
  if (others.length === 0) return [{ tag: first }];
  return [{ tag: first }, { text: `+${others.length}`, tooltip: others.join(" ") }];
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export default function BookmarksList() {
  const { apiToken } = getPreferenceValues<Preferences>();
  const [{ search, collectionId, status, items, nextPage, hasMore, error }, dispatch] = useReducer(
    updateBookmarkList,
    initialBookmarkList,
  );

  const loadPage = useCallback(
    async (query: BookmarkQuery, page: number) => {
      dispatch({ type: "requested", query, page });
      try {
        const result = await fetchBookmarks(apiToken, query, page);
        dispatch({ type: "received", query, page, result });
      } catch (error) {
        dispatch({ type: "failed", query, page, error: errorMessage(error) });
      }
    },
    [apiToken],
  );

  useEffect(() => void loadPage({ search: "", collectionId: ALL_BOOKMARKS }, 0), [loadPage]);

  const [collections, setCollections] = useState<Collection[]>([]);
  useEffect(() => {
    fetchCollections(apiToken).then(setCollections, (error: unknown) =>
      showToast({ title: "Could not load collections", message: errorMessage(error), style: Toast.Style.Failure }),
    );
  }, [apiToken]);

  function selectCollection(value: string) {
    // Vicinae also reports the initial selection, whose bookmarks are already loading.
    if (Number(value) !== collectionId) void loadPage({ search, collectionId: Number(value) }, 0);
  }

  const loadNextPage = () => void loadPage({ search, collectionId }, nextPage);

  const [deletingId, setDeletingId] = useState<number>();

  async function deleteBookmark({ _id, title }: Bookmark) {
    const confirmed = await confirmAlert({
      title: "Delete bookmark?",
      message: `"${title}" will be moved to the trash in Raindrop.`,
      primaryAction: { title: "Delete", style: Alert.ActionStyle.Destructive },
    });
    if (!confirmed) return;

    setDeletingId(_id);
    try {
      await moveToTrash(apiToken, _id);
      dispatch({ type: "deleted", id: _id });
      void showToast({ title: "Moved bookmark to the trash", style: Toast.Style.Success });
    } catch (error) {
      void showToast({
        title: error instanceof UncertainDeletionError ? "Bookmark may not be deleted" : "Could not delete bookmark",
        message: errorMessage(error),
        style: Toast.Style.Failure,
      });
    } finally {
      setDeletingId(undefined);
    }
  }

  // Without any items, the empty view shows the error instead.
  const loadMoreError = items.length > 0 ? error : undefined;
  useEffect(() => {
    if (loadMoreError) {
      void showToast({ title: "Could not load more bookmarks", message: loadMoreError, style: Toast.Style.Failure });
    }
  }, [loadMoreError]);

  const retry = status === "failed" && <Action title="Try Again" icon={Icon.ArrowClockwise} onAction={loadNextPage} />;

  return (
    <List
      throttle
      searchBarPlaceholder="Search Bookmarks..."
      onSearchTextChange={(text) => void loadPage({ search: text, collectionId }, 0)}
      searchBarAccessory={
        <List.Dropdown tooltip="Collection" value={String(collectionId)} onChange={selectCollection}>
          <List.Dropdown.Item title="All bookmarks" value={String(ALL_BOOKMARKS)} />
          <List.Dropdown.Item title="Unsorted" value={String(UNSORTED)} />
          <List.Dropdown.Section title="Collections">
            {collections.map(({ id, path }) => (
              <List.Dropdown.Item key={id} title={path} value={String(id)} />
            ))}
          </List.Dropdown.Section>
        </List.Dropdown>
      }
      // Returns nothing on purpose: Vicinae blocks further calls while a returned promise is pending,
      // which would stop a new search from loading more.
      pagination={{ onLoadMore: loadNextPage, hasMore: status === "loaded" && hasMore }}
      isLoading={status === "loading"}
    >
      {error ? (
        <List.EmptyView
          title="Could not load bookmarks"
          description={error}
          icon={Icon.Warning}
          actions={<ActionPanel>{retry}</ActionPanel>}
        />
      ) : (
        <List.EmptyView
          title="No Bookmarks found."
          description="Try a different search."
          icon={{ source: "extension_icon.png", fallback: Icon.MagnifyingGlass }}
        />
      )}
      <List.Section title={"Bookmarks"}>
        {items.map((item) => (
          <List.Item
            key={item._id}
            title={item.title}
            actions={
              <ActionPanel>
                <Action.OpenInBrowser title="Open in web browser" url={item.link} />
                <Action.CopyToClipboard
                  title="Copy link to clipboard"
                  content={item.link}
                  shortcut={{ key: "return", modifiers: ["shift"] }}
                />
                <Action.CopyToClipboard title="Copy as Markdown link" content={markdownLink(item)} />
                <Action.OpenInBrowser title="Open in Raindrop" icon={Icon.Raindrop} url={raindropUrl(item)} />
                {retry}
                {/* Only one deletion at a time, so that a slow connection does not lead to several by accident. */}
                {deletingId === undefined && (
                  <ActionPanel.Section>
                    <Action
                      title="Delete"
                      icon={Icon.Trash}
                      style="destructive"
                      onAction={() => void deleteBookmark(item)}
                    />
                  </ActionPanel.Section>
                )}
              </ActionPanel>
            }
            accessories={[
              ...(item._id === deletingId ? [{ text: "Deleting..." }] : tagAccessories(item.tags)),
              { text: item.domain, icon: TYPE_ICONS[item.type] },
            ]}
          />
        ))}
      </List.Section>
    </List>
  );
}
