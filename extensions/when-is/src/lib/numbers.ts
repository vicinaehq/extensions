// Number words -> numbers. Pure, no dependencies.

const SMALL: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
};

const TENS: Record<string, number> = {
  twenty: 20,
  thirty: 30,
  forty: 40,
  fourty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

const SCALES: Record<string, number> = { hundred: 100, thousand: 1000 };

const ORD_SMALL: Record<string, number> = {
  first: 1,
  second: 2,
  third: 3,
  fourth: 4,
  fifth: 5,
  sixth: 6,
  seventh: 7,
  eighth: 8,
  ninth: 9,
  tenth: 10,
  eleventh: 11,
  twelfth: 12,
  thirteenth: 13,
  fourteenth: 14,
  fifteenth: 15,
  sixteenth: 16,
  seventeenth: 17,
  eighteenth: 18,
  nineteenth: 19,
};

const ORD_TENS: Record<string, number> = {
  twentieth: 20,
  thirtieth: 30,
  fortieth: 40,
  fiftieth: 50,
  sixtieth: 60,
  seventieth: 70,
  eightieth: 80,
  ninetieth: 90,
};

const has = (o: Record<string, number>, k: string | undefined): boolean =>
  k !== undefined && Object.prototype.hasOwnProperty.call(o, k);

const DIGITS = /^\d+(?:\.\d+)?$/;

/** Value of a hyphenated compound such as "twenty-one". */
function hyphenated(token: string): number | undefined {
  if (!token.includes("-")) return undefined;
  const [a, b, ...rest] = token.split("-");
  if (rest.length || a === undefined || b === undefined) return undefined;
  if (has(TENS, a) && has(SMALL, b) && SMALL[b]! >= 1 && SMALL[b]! <= 9) return TENS[a]! + SMALL[b]!;
  return undefined;
}

export interface NumberMatch {
  value: number;
  /** index just past the last consumed token */
  end: number;
}

/**
 * Read a (cardinal) number starting at tokens[start]. Greedy.
 * Supports digits ("3", "1.5"), words ("two", "twenty one", "twenty-one", "one hundred and five"),
 * "a"/"an" (= 1), "a couple (of)" (= 2), "a few" (= 3), "a dozen" / "dozen" (= 12).
 */
export function readNumber(tokens: readonly string[], start = 0): NumberMatch | undefined {
  const tok = tokens[start];
  if (tok === undefined) return undefined;
  if (DIGITS.test(tok)) return { value: Number(tok), end: start + 1 };

  const next = tokens[start + 1];
  const skipOf = (i: number) => (tokens[i] === "of" ? i + 1 : i);

  if (tok === "a" || tok === "an") {
    if (next === "couple") return { value: 2, end: skipOf(start + 2) };
    if (next === "few") return { value: 3, end: start + 2 };
    if (next === "dozen") return { value: 12, end: start + 2 };
    if (has(SCALES, next)) {
      const r = readWords(tokens, start + 1);
      if (r) return r;
    }
    return { value: 1, end: start + 1 };
  }
  if (tok === "couple") return { value: 2, end: skipOf(start + 1) };
  if (tok === "few") return { value: 3, end: start + 1 };
  if (tok === "dozen") return { value: 12, end: start + 1 };
  return readWords(tokens, start);
}

function readWords(tokens: readonly string[], start: number): NumberMatch | undefined {
  let total = 0;
  let current = 0;
  let prev: "none" | "small" | "tens" | "scale" = "none";
  let i = start;
  for (;;) {
    const t = tokens[i];
    if (t === undefined) break;
    const hy = hyphenated(t);
    if (hy !== undefined) {
      if (prev === "small" || prev === "tens") break;
      current += hy;
      prev = "small";
    } else if (has(SMALL, t)) {
      const v = SMALL[t]!;
      if (prev === "small" || (prev === "tens" && v >= 10)) break;
      current += v;
      prev = "small";
    } else if (has(TENS, t)) {
      if (prev === "small" || prev === "tens") break;
      current += TENS[t]!;
      prev = "tens";
    } else if (has(SCALES, t)) {
      const s = SCALES[t]!;
      current = (current || 1) * s;
      if (s >= 1000) {
        total += current;
        current = 0;
      }
      prev = "scale";
    } else if (t === "and" && prev === "scale") {
      const n = tokens[i + 1];
      if (n !== undefined && (has(SMALL, n) || has(TENS, n) || hyphenated(n) !== undefined)) {
        i++;
        continue;
      }
      break;
    } else break;
    i++;
  }
  if (i === start) return undefined;
  return { value: total + current, end: i };
}

/** Parse a single token (or hyphenated compound) as a cardinal number. */
export function parseNumber(text: string): number | undefined {
  const tokens = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!tokens.length) return undefined;
  const r = readNumber(tokens, 0);
  return r && r.end === tokens.length ? r.value : undefined;
}

/** Parse an ordinal token: "2nd", "second", "twenty-first", "21st". */
export function parseOrdinal(token: string): number | undefined {
  const t = token.toLowerCase();
  const m = /^(\d+)(st|nd|rd|th)$/.exec(t);
  if (m) return Number(m[1]);
  if (has(ORD_SMALL, t)) return ORD_SMALL[t];
  if (has(ORD_TENS, t)) return ORD_TENS[t];
  if (t.includes("-")) {
    const [a, b, ...rest] = t.split("-");
    if (!rest.length && a !== undefined && b !== undefined && has(TENS, a) && has(ORD_SMALL, b) && ORD_SMALL[b]! <= 9) return TENS[a]! + ORD_SMALL[b]!;
  }
  return undefined;
}

/** Read an ordinal starting at tokens[start]; supports "twenty first" (two tokens). */
export function readOrdinal(tokens: readonly string[], start = 0): NumberMatch | undefined {
  const t = tokens[start];
  if (t === undefined) return undefined;
  const n = tokens[start + 1];
  if (has(TENS, t) && n !== undefined && has(ORD_SMALL, n) && ORD_SMALL[n]! <= 9) {
    return { value: TENS[t]! + ORD_SMALL[n]!, end: start + 2 };
  }
  const v = parseOrdinal(t);
  return v === undefined ? undefined : { value: v, end: start + 1 };
}

/** True when the token is a number word / digits (used by the tokenizer to keep "twenty-one"). */
export function isNumberToken(token: string): boolean {
  return parseNumber(token) !== undefined || parseOrdinal(token) !== undefined;
}
