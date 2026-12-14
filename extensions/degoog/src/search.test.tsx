import assert from "node:assert/strict";
import Module from "node:module";
import { afterEach, beforeEach, mock, test } from "node:test";
import { createElement, type ComponentType, type PropsWithChildren, type ReactNode } from "react";
import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";

// Keep the real component and React hooks, replacing only the launcher and API boundaries.
function host(name: string) {
  return (props: PropsWithChildren<{ actions?: ReactNode }>) =>
    createElement(name, props, props.children, props.actions);
}
const Action = Object.assign(host("action"), {
  OpenInBrowser: host("open-in-browser"),
  CopyToClipboard: host("copy-to-clipboard"),
});
const List = Object.assign(host("list"), {
  EmptyView: host("empty-view"),
  Item: Object.assign(host("item"), {
    Detail: Object.assign(host("detail"), {
      Metadata: Object.assign(host("metadata"), { Link: host("link") }),
    }),
  }),
});
const result = { title: "Example", url: "https://example.com/", snippet: "A result" };
const search = mock.fn(async () => [result]);
const loader = Module as unknown as { _load: (id: string, ...args: unknown[]) => unknown };
const originalLoad = loader._load;
loader._load = function (id, ...args) {
  if (id === "@vicinae/api") return {
    Action,
    ActionPanel: host("action-panel"),
    List,
    Icon: {},
    getPreferenceValues: () => ({ instanceUrl: "https://degoog.example/", apiKey: "test-key" }),
    openExtensionPreferences: mock.fn(),
  };
  if (id === "./search-api") return {
    search,
    browserSearchUrl: (_instance: string, query: string) => `https://degoog.example/?q=${encodeURIComponent(query)}`,
  };
  return originalLoad.call(this, id, ...args);
};
let Search: ComponentType<{ arguments: { query?: string } }>;
try {
  Search = require("./search").default;
} finally {
  loader._load = originalLoad;
}

let renderer: ReactTestRenderer;
const actEnvironment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
const previousActEnvironment = actEnvironment.IS_REACT_ACT_ENVIRONMENT;
beforeEach(() => {
  actEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
  search.mock.resetCalls();
  mock.timers.enable({ apis: ["setTimeout"] });
});
afterEach(async () => {
  if (renderer) await act(async () => renderer.unmount());
  mock.timers.reset();
  actEnvironment.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
});

function nodes(name: string): ReactTestInstance[] {
  return renderer.root.findAll((node) => (node.type as unknown) === name);
}
function actionTitles(container = nodes("empty-view")[0]): string[] {
  return container.findAll((node) => ["action", "open-in-browser", "copy-to-clipboard"].includes(node.type as string))
    .map((node) => node.props.title);
}
async function mount(query?: string) {
  await act(async () => { renderer = create(createElement(Search, { arguments: { query } })); });
}
async function type(query: string) {
  await act(async () => nodes("list")[0].props.onSearchTextChange(query));
}
async function advance(ms = 400) {
  await act(async () => { mock.timers.tick(ms); });
}
async function enter() {
  // Vicinae binds Enter to the first action, not an explicit keyboard handler.
  const first = nodes("empty-view")[0].findAll((node) =>
    ["action", "open-in-browser", "copy-to-clipboard"].includes(node.type as string))[0];
  assert.equal(first.props.title, "Run Degoog Command");
  await act(async () => first.props.onAction());
}
function assertPending() {
  assert.equal(nodes("empty-view")[0].props.title, "Press Enter to run command");
  assert.equal(nodes("list")[0].props.isLoading, false);
  assert.deepEqual(actionTitles().slice(0, 2), ["Run Degoog Command", "Show Result Details"]);
  const details = nodes("action").find((node) => node.props.title === "Show Result Details")!;
  assert.deepEqual(details.props.shortcut, { modifiers: ["shift"], key: "return" });
}

test("an empty initial query makes no request", async () => {
  await mount();
  await advance(2_000);
  assert.equal(search.mock.callCount(), 0);
  assert.equal(nodes("empty-view")[0].props.title, "Search your Degoog instance");
});

test("typing bang commands never requests until the primary Enter action is invoked", async () => {
  await mount();
  for (const query of ["!", "!re", "!refresh"]) {
    await type(query);
    assertPending();
    await advance(2_000);
    assert.equal(search.mock.callCount(), 0);
  }
  await enter();
  assert.equal(nodes("list")[0].props.isLoading, true);
  await advance(399);
  assert.equal(search.mock.callCount(), 0);
  await advance(1);
  assert.equal(search.mock.callCount(), 1);
  assert.deepEqual(search.mock.calls[0].arguments.slice(0, 3), ["https://degoog.example/", "!refresh", "test-key"]);
  assert.equal((search.mock.calls[0].arguments as unknown[])[3] instanceof AbortSignal, true);
  assert.deepEqual(actionTitles(nodes("item")[0]), [
    "Open Result in Browser", "Show Result Details", "Copy URL", "Search in Browser", "Retry Search", "Open Extension Preferences",
  ]);
  await act(async () => nodes("item")[0].findAll((node) =>
    (node.type as unknown) === "action" && node.props.title === "Show Result Details")[0].props.onAction());
  await advance(2_000);
  assert.equal(search.mock.callCount(), 1, "unrelated UI rerenders must not resubmit a command");
});

test("editing a submitted command, even back to its old value, requires resubmission", async () => {
  await mount("!refresh");
  await enter();
  await advance();
  assert.equal(search.mock.callCount(), 1);
  await type("!refresh other");
  assertPending();
  assert.equal(nodes("item").length, 0, "stale results are cleared");
  await advance(2_000);
  assert.equal(search.mock.callCount(), 1);
  await type("!refresh");
  assertPending();
  await advance(2_000);
  assert.equal(search.mock.callCount(), 1);
  await enter();
  await advance();
  assert.equal(search.mock.callCount(), 2);
});

for (const query of ["!refresh", "  !refresh  ", "cats !images"]) {
  test(`launcher query ${JSON.stringify(query)} is gated until Enter`, async () => {
    await mount(query);
    assertPending();
    await advance(2_000);
    assert.equal(search.mock.callCount(), 0);
    await enter();
    await advance();
    assert.equal(search.mock.callCount(), 1);
    assert.equal((search.mock.calls[0].arguments as unknown[])[1], query.trim());
    await advance(2_000);
    assert.equal(search.mock.callCount(), 1);
  });
}

test("ordinary searches remain automatic and changing one to a bang cancels the debounce", async () => {
  await mount("ordinary query");
  await advance();
  assert.equal(search.mock.callCount(), 1);
  await type("another ordinary query");
  await advance(200);
  await type("!refresh");
  assertPending();
  await advance(2_000);
  assert.equal(search.mock.callCount(), 1);
});
