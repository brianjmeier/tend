import { SDK_INTERFACE } from "../../../../packages/tend/src/version";
import type { Files } from "../../../../packages/world/src/index";
import { ignored, MACHINE_PART } from "../loader/sdk";

export type Move = {
  readonly line: number;
  readonly added: string;
  readonly about: "jobs" | "runs";
};

export type Moved = {
  readonly file: string;
  readonly moves: readonly Move[];
  readonly text: string;
};

type Kind = "code" | "text" | "note";

type Keys = { readonly kind: "known"; readonly keys: readonly string[] };

type Insert = {
  readonly at: number;
  readonly added: string;
  readonly shown: string;
  readonly about: Move["about"];
};

const JOBS = "jobs: [],";

const RUNS = 'runs: "later"';

const OPENS = new Set(["{", "[", "("]);

const CLOSES = new Set(["}", "]", ")"]);

const WORD = /[\w$]/;

const TYPED_WHY = /^["']?why["']?\s*\??\s*:\s*([A-Za-z_$][\w$]*)?/;

const KEY = /^(["']?)([A-Za-z_$][\w$]*)\1\s*[:(,]?/;

const KEYWORDS = new Set([
  "return",
  "typeof",
  "case",
  "in",
  "of",
  "new",
  "delete",
  "void",
  "throw",
  "yield",
  "await",
  "instanceof",
  "do",
  "else",
]);

const startsRegex = (
  text: string,
  kinds: readonly Kind[],
  at: number,
): boolean => {
  const before = previousAt(text, kinds, at - 1);
  if (before < 0) return true;
  if (kinds[before] === "text") return false;
  const one = text[before]!;
  if (one === ")" || one === "]") return false;
  if (!WORD.test(one)) return true;
  let start = before;
  while (start > 0 && WORD.test(text[start - 1]!)) start -= 1;
  return KEYWORDS.has(text.slice(start, before + 1));
};

const regexEnd = (
  text: string,
  kinds: readonly Kind[],
  at: number,
): number | null => {
  if (!startsRegex(text, kinds, at)) return at;
  let inClass = false;
  for (let one = at + 1; one < text.length; one += 1) {
    const char = text[one]!;
    if (char === "\n" || char === "\r") return null;
    if (char === "\\") one += 1;
    else if (char === "[") inClass = true;
    else if (char === "]") inClass = false;
    else if (char === "/" && !inClass) {
      let end = one + 1;
      while (end < text.length && /[a-z]/.test(text[end]!)) end += 1;
      return end;
    }
  }
  return null;
};

const kindsOf = (text: string): readonly Kind[] | null => {
  const kinds: Kind[] = Array.from({ length: text.length }, () => "code");
  const templates: number[] = [];
  let depth = 0;
  let mode: "code" | "line" | "block" | '"' | "'" | "`" = "code";
  let at = 0;
  const mark = (from: number, to: number, kind: Kind): void => {
    for (let one = from; one < Math.min(to, text.length); one += 1)
      kinds[one] = kind;
  };
  while (at < text.length) {
    const one = text[at]!;
    const next = text[at + 1];
    if (mode === "code") {
      if (one === "/" && (next === "/" || next === "*")) {
        mode = next === "/" ? "line" : "block";
        mark(at, at + 2, "note");
        at += 2;
        continue;
      }
      if (one === "/") {
        const end = regexEnd(text, kinds, at);
        if (end === null) return null;
        if (end > at) {
          mark(at, end, "text");
          at = end;
          continue;
        }
      }
      if (one === '"' || one === "'" || one === "`") {
        mode = one;
        mark(at, at + 1, "text");
        at += 1;
        continue;
      }
      if (one === "{") depth += 1;
      if (one === "}") {
        if (templates.at(-1) === depth) {
          templates.pop();
          mode = "`";
          mark(at, at + 1, "text");
          at += 1;
          continue;
        }
        depth -= 1;
      }
      at += 1;
      continue;
    }
    if (mode === "line") {
      kinds[at] = "note";
      if (one === "\n") mode = "code";
      at += 1;
      continue;
    }
    if (mode === "block") {
      const ends = one === "*" && next === "/";
      mark(at, ends ? at + 2 : at + 1, "note");
      if (ends) mode = "code";
      at += ends ? 2 : 1;
      continue;
    }
    if (one === "\\") {
      mark(at, at + 2, "text");
      at += 2;
      continue;
    }
    if (mode === "`" && one === "$" && next === "{") {
      templates.push(depth);
      mark(at, at + 2, "text");
      mode = "code";
      at += 2;
      continue;
    }
    mark(at, at + 1, "text");
    if (one === mode || (one === "\n" && mode !== "`")) mode = "code";
    at += 1;
  }
  return kinds;
};

const blank = (text: string, kinds: readonly Kind[], at: number): boolean =>
  kinds[at] === "note" || (kinds[at] === "code" && /\s/.test(text[at]!));

const nextAt = (text: string, kinds: readonly Kind[], from: number): number => {
  let at = from;
  while (at < text.length && blank(text, kinds, at)) at += 1;
  return at;
};

const previousAt = (
  text: string,
  kinds: readonly Kind[],
  from: number,
): number => {
  let at = from;
  while (at >= 0 && blank(text, kinds, at)) at -= 1;
  return at;
};

const closeOf = (
  text: string,
  kinds: readonly Kind[],
  open: number,
): number | null => {
  let depth = 0;
  for (let at = open; at < text.length; at += 1) {
    if (kinds[at] !== "code") continue;
    if (OPENS.has(text[at]!)) depth += 1;
    if (CLOSES.has(text[at]!)) depth -= 1;
    if (depth === 0) return at;
  }
  return null;
};

const partsOf = (
  text: string,
  kinds: readonly Kind[],
  open: number,
  close: number,
): readonly (readonly [number, number])[] => {
  const parts: [number, number][] = [];
  let depth = 0;
  let start = open + 1;
  for (let at = open + 1; at < close; at += 1) {
    if (kinds[at] !== "code") continue;
    if (OPENS.has(text[at]!)) depth += 1;
    if (CLOSES.has(text[at]!)) depth -= 1;
    if (depth === 0 && text[at] === ",") {
      parts.push([start, at]);
      start = at + 1;
    }
  }
  parts.push([start, close]);
  return parts
    .map(([from, to]): [number, number] => [nextAt(text, kinds, from), to])
    .filter(([from, to]) => from < to);
};

const keysOf = (
  text: string,
  kinds: readonly Kind[],
  open: number,
): Keys | null => {
  const close = closeOf(text, kinds, open);
  if (close === null) return null;
  const keys: string[] = [];
  for (const [from, to] of partsOf(text, kinds, open, close)) {
    if (text.startsWith("...", from)) {
      const spread = nextAt(text, kinds, from + 3);
      if (text[spread] !== "{" || kinds[spread] !== "code") return null;
      const inner = keysOf(text, kinds, spread);
      if (inner === null) return null;
      keys.push(...inner.keys);
      continue;
    }
    const key = KEY.exec(text.slice(from, to));
    if (key === null) return null;
    keys.push(key[2]!);
  }
  return { kind: "known", keys };
};

const codeWordsAt = (
  text: string,
  kinds: readonly Kind[],
  word: string,
): readonly number[] => {
  const found: number[] = [];
  for (
    let at = text.indexOf(word);
    at !== -1;
    at = text.indexOf(word, at + 1)
  ) {
    const before = text[at - 1];
    const after = text[at + word.length];
    if (
      kinds[at] === "code" &&
      (before === undefined || !WORD.test(before)) &&
      (after === undefined || !WORD.test(after))
    )
      found.push(at);
  }
  return found;
};

const jobsInserts = (text: string, kinds: readonly Kind[]): readonly Insert[] =>
  codeWordsAt(text, kinds, "defineToolkit").flatMap((at): Insert[] => {
    const call = nextAt(text, kinds, at + "defineToolkit".length);
    if (text[call] !== "(") return [];
    const open = nextAt(text, kinds, call + 1);
    if (text[open] !== "{" || kinds[open] !== "code") return [];
    const keys = keysOf(text, kinds, open);
    if (keys === null || keys.keys.includes("jobs")) return [];
    const first = nextAt(text, kinds, open + 1);
    const between = text.slice(open + 1, first);
    const broken = between.lastIndexOf("\n");
    const eol = between[broken - 1] === "\r" ? "\r\n" : "\n";
    const added =
      broken === -1
        ? ` ${JOBS}`
        : `${eol}${between.slice(broken + 1).replace(/\S/g, " ")}${JOBS}`;
    return [{ at: open + 1, added, shown: JOBS, about: "jobs" }];
  });

const runsInserts = (text: string, kinds: readonly Kind[]): readonly Insert[] =>
  codeWordsAt(text, kinds, "critical").flatMap((at): Insert[] => {
    const before = previousAt(text, kinds, at - 1);
    if (before >= 0 && text[before] !== "{" && text[before] !== ",") return [];
    const colon = nextAt(text, kinds, at + "critical".length);
    if (text[colon] !== ":") return [];
    const open = nextAt(text, kinds, colon + 1);
    if (text[open] !== "{" || kinds[open] !== "code") return [];
    const keys = keysOf(text, kinds, open);
    if (keys === null || keys.keys.join() !== "why") return [];
    const typed = TYPED_WHY.exec(text.slice(nextAt(text, kinds, open + 1)));
    if (typed?.[1] === "string") return [];
    const close = closeOf(text, kinds, open)!;
    const last = previousAt(text, kinds, close - 1);
    return [
      text[last] === ","
        ? { at: last + 1, added: ` ${RUNS},`, shown: RUNS, about: "runs" }
        : { at: last + 1, added: `, ${RUNS}`, shown: RUNS, about: "runs" },
    ];
  });

const lineAt = (text: string, at: number): number =>
  text.slice(0, at).split("\n").length;

export const movedSource = (
  text: string,
): { readonly text: string; readonly moves: readonly Move[] } => {
  const kinds = kindsOf(text);
  if (kinds === null) return { text, moves: [] };
  const inserts = [
    ...jobsInserts(text, kinds),
    ...runsInserts(text, kinds),
  ].sort((one, other) => one.at - other.at);
  let moved = "";
  let from = 0;
  const moves: Move[] = [];
  for (const insert of inserts) {
    moved += text.slice(from, insert.at);
    const shownAt = moved.length + insert.added.indexOf(insert.shown);
    moved += insert.added;
    from = insert.at;
    moves.push({
      line: lineAt(moved, shownAt),
      added: insert.shown,
      about: insert.about,
    });
  }
  return { text: moved + text.slice(from), moves };
};

export const decoder = new TextDecoder("utf-8", { ignoreBOM: true });

export const movesIn = async (
  files: Files,
  folder: string,
  reached: readonly string[],
): Promise<readonly Moved[]> => {
  const found: Moved[] = [];
  for (const file of reached) {
    const path = `${folder}/${file}`;
    if ((await files.kind(path)).kind !== "file") continue;
    const moved = movedSource(decoder.decode(await files.read(path)));
    if (moved.moves.length > 0) found.push({ file, ...moved });
  }
  return found;
};

const moveWords = (move: Move): string => `${move.added} at line ${move.line}`;

export const movesWords = (
  moved: readonly Pick<Moved, "file" | "moves">[],
): string =>
  moved
    .map((one) => `${one.file}: ${one.moves.map(moveWords).join(", ")}`)
    .join("; ");

export const WHY_MOVED =
  'A toolkit now lists the jobs it owns, and jobs: [] says it owns none; a setting\'s critical now says whether Tend runs its value later, and runs: "later" has Tend warn that it may, so write runs: "never" where Tend never runs it.';

export const MOVED_IN = 71;

export const INTERFACE_MARK = `${MACHINE_PART}/interface`;

const markOf = async (files: Files, folder: string): Promise<number> => {
  const path = `${folder}/${INTERFACE_MARK}`;
  if ((await files.kind(path)).kind !== "file") return 0;
  const read = Number(decoder.decode(await files.read(path)).trim());
  return Number.isInteger(read) ? read : 0;
};

export const marked = async (files: Files, folder: string): Promise<void> => {
  await ignored(files, `${folder}/${MACHINE_PART}/.gitignore`);
  await files.writeAtomic(
    `${folder}/${INTERFACE_MARK}`,
    new TextEncoder().encode(`${SDK_INTERFACE}\n`),
  );
};

export const movesDue = async (
  files: Files,
  folder: string,
): Promise<boolean> =>
  (await files.kind(`${folder}/${MACHINE_PART}`)).kind === "folder" &&
  (await markOf(files, folder)) < MOVED_IN;
