const API_URL = "https://api.raindrop.io/rest/v1";
const ITEMS_PER_PAGE = 50;
const TIME_LIMIT_MS = 15_000;

/** Stands for the bookmarks in all collections, except those in the trash. */
export const ALL_BOOKMARKS = 0;
/** Stands for the bookmarks that are not in any collection. */
export const UNSORTED = -1;
const TRASH = -99;

export type Bookmark = {
  _id: number;
  title: string;
  link: string;
  domain: string;
  /** Kind of content, such as "link", "article" or "video". */
  type: string;
  tags: string[];
};

export type BookmarksPage = {
  items: Bookmark[];
  /** Number of matching bookmarks across all pages. */
  count: number;
};

/** What the list shows: the bookmarks in a collection that match a search. */
export type BookmarkQuery = {
  search: string;
  collectionId: number;
};

export type Collection = {
  id: number;
  /** Titles of the collection and its parents, such as "Development / CSS". */
  path: string;
};

/** Raindrop's response did not arrive, so it is unknown whether the request had an effect. */
class NoResponseError extends Error {}

/** Raindrop's response to a deletion did not arrive, so the bookmark may or may not be in the trash. */
export class UncertainDeletionError extends Error {}

function noResponse(cause: unknown): NoResponseError {
  // Leave out the original message, which can contain the token if that is not a valid header value.
  return cause instanceof DOMException && cause.name === "TimeoutError"
    ? new NoResponseError("Raindrop took too long to respond.")
    : new NoResponseError("Could not reach Raindrop. Check your connection and API token.");
}

/**
 * Sends a request to Raindrop.
 *
 * @throws An error whose message can be shown to the user. It never contains the token.
 */
async function request<Body>(apiToken: string, path: string, method = "GET"): Promise<Body | null> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method,
      headers: { Authorization: `Bearer ${apiToken}` },
      signal: AbortSignal.timeout(TIME_LIMIT_MS),
    });
  } catch (error) {
    throw noResponse(error);
  }

  if (response.status === 401)
    throw new Error("Raindrop rejected the API token. Check it in the extension's settings.");
  if (response.status === 429) throw new Error("Too many requests to Raindrop. Wait a minute, then try again.");
  if (!response.ok) throw new Error(`Raindrop returned an error (HTTP ${response.status}).`);

  try {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    return (await response.json()) as Body;
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw noResponse(error);
  }
}

function unexpectedResponse(): Error {
  return new Error("Raindrop sent an unexpected response.");
}

async function requestItems<Body extends { items: unknown[] }>(apiToken: string, path: string): Promise<Body> {
  const body = await request<Body>(apiToken, path);
  if (!Array.isArray(body?.items)) throw unexpectedResponse();
  return body;
}

/**
 * Fetches one page of the bookmarks that match a query, best matches first.
 * Without a search, it returns the newest bookmarks first.
 *
 * Bookmarks in nested collections are included.
 *
 * @param page - Zero-based page number.
 * @throws An error whose message can be shown to the user. It never contains the token.
 */
export async function fetchBookmarks(
  apiToken: string,
  { search, collectionId }: BookmarkQuery,
  page: number,
): Promise<BookmarksPage> {
  const params = new URLSearchParams({
    search,
    page: String(page),
    perpage: String(ITEMS_PER_PAGE),
    // Raindrop can only sort by relevance when there is something to search for.
    sort: search.trim() ? "score" : "-created",
    nested: "true",
  });
  return requestItems<BookmarksPage>(apiToken, `/raindrops/${collectionId}?${params}`);
}

/**
 * Fetches all collections, sorted by path so that nested collections follow their parent.
 *
 * @throws An error whose message can be shown to the user. It never contains the token.
 */
export async function fetchCollections(apiToken: string): Promise<Collection[]> {
  type Item = { _id: number; title: string; parent?: { $id: number } | null };

  const responses = await Promise.all([
    requestItems<{ items: Item[] }>(apiToken, "/collections"),
    requestItems<{ items: Item[] }>(apiToken, "/collections/childrens"),
  ]);
  const items = new Map(responses.flatMap((response) => response.items).map((item) => [item._id, item]));

  function pathOf({ title, parent }: Item): string {
    const parentItem = parent ? items.get(parent.$id) : undefined;
    return parentItem ? `${pathOf(parentItem)} / ${title}` : title;
  }

  return Array.from(items.values(), (item) => ({ id: item._id, path: pathOf(item) })).toSorted((a, b) =>
    a.path.localeCompare(b.path),
  );
}

/**
 * Moves a bookmark to the trash. Does nothing if it is already there, so it is safe to try again.
 *
 * @throws {UncertainDeletionError} If the bookmark may have been moved, but Raindrop's response did not arrive.
 * @throws An error whose message can be shown to the user. It never contains the token.
 */
export async function moveToTrash(apiToken: string, id: number): Promise<void> {
  // Raindrop permanently deletes bookmarks that are already in the trash. That can happen if the bookmark
  // was deleted elsewhere, or if the response to an earlier attempt got lost.
  const bookmark = await request<{ item?: { collection?: { $id: number } } }>(apiToken, `/raindrop/${id}`);
  const collectionId = bookmark?.item?.collection?.$id;
  if (collectionId === undefined) throw unexpectedResponse();
  if (collectionId === TRASH) return;

  try {
    const deletion = await request<{ result: boolean }>(apiToken, `/raindrop/${id}`, "DELETE");
    if (!deletion?.result) throw unexpectedResponse();
  } catch (error) {
    if (error instanceof NoResponseError)
      throw new UncertainDeletionError(`${error.message} You can safely try again.`);
    throw error;
  }
}

/** Returns the address of a bookmark's edit page in the Raindrop web app. */
export function raindropUrl({ _id }: Bookmark): string {
  // Collection 0 stands for all bookmarks, so the link still works after a bookmark is moved.
  return `https://app.raindrop.io/my/0/item/${_id}/edit`;
}

/** Returns a bookmark as a Markdown link, escaping characters that would end the title or link early. */
export function markdownLink({ title, link }: Bookmark): string {
  const text = title.replaceAll(/[\\[\]]/g, String.raw`\$&`);
  const url = link.replaceAll("(", "%28").replaceAll(")", "%29");
  return `[${text}](${url})`;
}

export type BookmarkList = BookmarkQuery & {
  status: "loading" | "loaded" | "failed";
  items: Bookmark[];
  /** Whether `items` still belong to the previous query, because the first page is loading. */
  hasPreviousItems: boolean;
  nextPage: number;
  /** Where to continue after the current request, because a bookmark was deleted in the meantime. */
  resumePage?: number;
  hasMore: boolean;
  deletedIds: number[];
  /** Why the last request failed. Only set while `status` is "failed". */
  error?: string;
};

export type BookmarkListEvent =
  | ({ query: BookmarkQuery; page: number } & (
      | { type: "requested" }
      | { type: "received"; result: BookmarksPage }
      | { type: "failed"; error: string }
    ))
  | { type: "deleted"; id: number };

export const initialBookmarkList: BookmarkList = {
  search: "",
  collectionId: ALL_BOOKMARKS,
  status: "loading",
  items: [],
  hasPreviousItems: false,
  nextPage: 0,
  hasMore: false,
  deletedIds: [],
};

/**
 * Returns the list after an event. Events for an earlier query, or for a page
 * other than the next one, leave the list unchanged.
 *
 * The previous results stay visible while the first page of a new query loads.
 */
export function updateBookmarkList(list: BookmarkList, event: BookmarkListEvent): BookmarkList {
  if (event.type === "deleted") return withoutBookmark(list, event.id);

  const { query, page } = event;
  const isNextPage = query.search === list.search && query.collectionId === list.collectionId && page === list.nextPage;

  if (event.type === "requested" && page === 0 && !isNextPage) {
    return {
      ...initialBookmarkList,
      ...query,
      items: list.items,
      hasPreviousItems: true,
      deletedIds: list.deletedIds,
    };
  }
  if (!isNextPage) return list;

  const { resumePage = Infinity, ...current } = list;
  const loadedItems = list.hasPreviousItems ? [] : list.items;

  switch (event.type) {
    case "requested":
      return { ...list, status: "loading", error: undefined };
    case "received": {
      const { items: received, count } = event.result;
      // Pages can overlap after a deletion, and a response can be older than the deletion.
      const knownIds = new Set([...list.deletedIds, ...loadedItems.map((item) => item._id)]);
      const items = [...loadedItems, ...received.filter((item) => !knownIds.has(item._id))];
      return {
        ...current,
        status: "loaded",
        items,
        hasPreviousItems: false,
        nextPage: Math.min(page + 1, resumePage),
        // An empty page ends the list even if `count` promises more, or it would be requested forever.
        hasMore: received.length > 0 && items.length < count,
      };
    }
    case "failed":
      return {
        ...current,
        status: "failed",
        items: loadedItems,
        hasPreviousItems: false,
        nextPage: Math.min(page, resumePage),
        error: event.error,
      };
  }
}

function withoutBookmark(list: BookmarkList, id: number): BookmarkList {
  const items = list.items.filter((item) => item._id !== id);
  const deletedIds = [...list.deletedIds, id];

  // All later bookmarks move up by one, so continue with the page on which the list now ends.
  const page = Math.min(list.nextPage, list.resumePage ?? Infinity, Math.floor(items.length / ITEMS_PER_PAGE));
  return list.status === "loading"
    ? { ...list, items, deletedIds, resumePage: page }
    : { ...list, items, deletedIds, nextPage: page };
}
