import { Color, Icon, type ImageLike } from "@vicinae/api";

/**
 * Raycast → Vicinae icon mapping used by the port.
 * 55/59 icon names used by the original exist verbatim; these 4 are renamed.
 */
export const ICON_MAP = {
  Window: Icon.AppWindow,
  List: Icon.AppWindowList,
  ExclamationMark: Icon.Exclamationmark,
  Gear: Icon.Cog,
} as const;

/** Group symbol names from Ardia's group model (`symbol:star`, …). */
export const GROUP_SYMBOLS: Record<string, Icon> = {
  star: Icon.Star,
  heart: Icon.Heart,
  bookmark: Icon.Bookmark,
  flag: Icon.Flag,
  pin: Icon.Tack,
  bolt: Icon.Bolt,
  leaf: Icon.Leaf,
  globe: Icon.Globe,
  house: Icon.House,
  folder: Icon.Folder,
  book: Icon.Book,
  cart: Icon.Cart,
  coin: Icon.Coin,
  "chart.bar": Icon.BarChart,
  "chart.line": Icon.LineChart,
  calendar: Icon.Calendar,
  clock: Icon.Clock,
  alarm: Icon.Alarm,
  envelope: Icon.Envelope,
  "bubble.left": Icon.SpeechBubble,
  phone: Icon.Phone,
  video: Icon.Video,
  music: Icon.Music,
  headphones: Icon.Headphones,
  gamecontroller: Icon.GameController,
  paintbrush: Icon.Brush,
  brush: Icon.Brush,
  camera: Icon.Camera,
  film: Icon.FilmStrip,
  airplane: Icon.Airplane,
  map: Icon.Map,
  car: Icon.Car,
  tree: Icon.Tree,
  sun: Icon.Sun,
  moon: Icon.Moon,
  cloud: Icon.Cloud,
  snowflake: Icon.Snowflake,
  gift: Icon.Gift,
  trophy: Icon.Trophy,
  eye: Icon.Eye,
  laptop: Icon.Desktop,
  desktop: Icon.Desktop,
  keyboard: Icon.Keyboard,
  gear: Icon.Cog,
  testtube: Icon.Flask,
  ant: Icon.Bug,
  lock: Icon.Lock,
  key: Icon.Key,
  puzzlepiece: Icon.Box,
  shippingbox: Icon.Box,
  archivebox: Icon.Box,
  newspaper: Icon.BlankDocument,
  link: Icon.Link,
  magnifyingglass: Icon.MagnifyingGlass,
  safari: Icon.Compass,
  tag: Icon.Tag,
  lightbulb: Icon.LightBulb,
  "questionmark.circle": Icon.QuestionMarkCircle,
  "exclamationmark.triangle": Icon.Warning,
  graduationcap: Icon.Book,
  "doc.text": Icon.BlankDocument,
  "list.bullet": Icon.NumberedList,
  "checkmark.circle": Icon.CheckCircle,
  "person.2": Icon.TwoPeople,
  person: Icon.Person,
  code: Icon.Code,
  terminal: Icon.Terminal,
  play: Icon.Play,
  hammer: Icon.Hammer,
};

/**
 * Match Ardia's symbol names: exact, dotted base name, then the longest contained key
 * (so `bookmark` beats `book`, and `gearshape` still matches `gear`).
 */
export function symbolIcon(name: string): Icon | undefined {
  const n = name.toLowerCase();
  if (GROUP_SYMBOLS[n]) return GROUP_SYMBOLS[n];
  const base = n.split(".")[0];
  if (GROUP_SYMBOLS[base]) return GROUP_SYMBOLS[base];
  const keys = Object.keys(GROUP_SYMBOLS).sort((a, b) => b.length - a.length);
  const key = keys.find((k) => n.includes(k));
  return key ? GROUP_SYMBOLS[key] : undefined;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function emojiDataUri(value: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><text x="32" y="50" font-size="46" text-anchor="middle">${escapeXml(value)}</text></svg>`;
  return "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64");
}

const TINT: Record<string, Color> = {
  grey: Color.SecondaryText,
  blue: Color.Blue,
  red: Color.Red,
  yellow: Color.Yellow,
  green: Color.Green,
  pink: Color.Magenta,
  purple: Color.Purple,
  cyan: Color.Blue,
  orange: Color.Orange,
};

const PROFILE_TINT: Record<string, Color> = {
  plum: Color.Purple,
  blue: Color.Blue,
  purple: Color.Purple,
  pink: Color.Magenta,
  red: Color.Red,
  orange: Color.Orange,
  yellow: Color.Yellow,
  green: Color.Green,
  neutral: Color.SecondaryText,
};

/** Resolve an Ardia group icon (`symbol:…`, emoji/text, or empty) to a Vicinae ImageLike. */
export function groupIconSpec(group: { icon: string | null; color: string }): ImageLike {
  const tint = TINT[group.color];
  if (group.icon?.startsWith("symbol:")) {
    return { source: symbolIcon(group.icon.slice(7)) ?? Icon.Folder, tintColor: tint };
  }
  if (group.icon && group.icon !== "none") {
    return emojiDataUri(group.icon);
  }
  return { source: Icon.Folder, tintColor: tint };
}

/** Resolve an Ardia profile's emoji icon or its colour into a Vicinae ImageLike. */
export function profileIconSpec(profile: {
  icon?: string | null;
  color?: string | null;
}): ImageLike {
  if (profile.icon && profile.icon !== "none") return emojiDataUri(profile.icon);
  return {
    source: Icon.Person,
    tintColor: profile.color ? PROFILE_TINT[profile.color] : undefined,
  };
}
