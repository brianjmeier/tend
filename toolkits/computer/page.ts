import { isBrowser } from "./seen";
import { withoutPartial } from "./words";

/** The text of a whole window in parts of a size a Tendy can take in one answer. */
export type Text = {
  readonly parts: readonly string[];
  /** What ended the reading before the window did, or null when nothing did. */
  readonly endedBy: "time" | "rows" | "size" | "app" | null;
  /** Whether it is of a page in a browser. */
  readonly isPage: boolean;
};

const LONGEST_PART = 30_000;
/** The most that is kept of one window. */
const MOST_PARTS = 20;
const SLICES = new RegExp(`[^]{1,${LONGEST_PART}}`, "gu");

type Entry = {
  readonly depth: number;
  readonly role: string;
  readonly label: string;
};

const ENTRY = /^(\s*)- (?:\[\d+\] )?(AX\w+)([^]*)$/;
/** What the driver writes behind a row's words. */
const ATTRIBUTES =
  / \[(?:id=|help=|placeholder=|enabled=|actions=\[|custom_actions=\[).*\]$/;
const LABEL = /^(?: "([^]*?)")?(?: = "([^]*)")?(?: \(([^]*)\))?$/;

const labelOf = (words: string): string => {
  const [, title = "", value = "", description = ""] =
    LABEL.exec(words.replace(ATTRIBUTES, "")) ?? [];
  const named = title || description;
  return named !== "" && value !== "" && value !== named
    ? `${named}: ${value}`
    : named || value;
};

/** The rows of the driver, each with all its words. A value of several lines goes on without a row of its own. */
const entriesOf = (tree: string): readonly Entry[] => {
  const rows: string[] = [];
  for (const line of tree.split("\n"))
    if (ENTRY.test(line) || rows.length === 0) rows.push(line);
    else rows.push(`${rows.pop()}\n${line}`);
  return rows.flatMap((row) => {
    const [, indent = "", role, words = ""] = ENTRY.exec(row) ?? [];
    return role === undefined
      ? []
      : [{ depth: indent.length, role, label: labelOf(words) }];
  });
};

/** Those that hold no text of the window, or say again what its rows say. */
const BESIDE = ["AXMenuBar", "AXScrollBar", "AXColumn"];

/** Each entry with what it is inside of. */
const nested = (
  entries: readonly Entry[],
): readonly { readonly entry: Entry; readonly inside: readonly Entry[] }[] => {
  let around: readonly Entry[] = [];
  return entries.map((entry) => {
    around = around.filter((one) => one.depth < entry.depth);
    const inside = around;
    around = [...inside, entry];
    return { entry, inside };
  });
};

const linesOf = (tree: string, isPageOnly: boolean): readonly string[] => {
  const lines: string[] = [];
  /** The row of a table that is being read, with a list of words for each of its cells. */
  let row: { readonly entry: Entry; readonly cells: string[][] } | null = null;
  const ends = (): void => {
    const cells = row?.cells.map((words) => words.join(" ")) ?? [];
    const own = row?.entry.label ?? "";
    if (cells.some((one) => one !== "")) lines.push(cells.join(" | "));
    else if (own !== "") lines.push(own);
    row = null;
  };
  for (const { entry, inside } of nested(entriesOf(tree))) {
    const all = [...inside, entry];
    if (row !== null && !inside.includes(row.entry)) ends();
    if (all.some((one) => BESIDE.includes(one.role))) continue;
    if (isPageOnly && !inside.some((one) => one.role === "AXWebArea")) continue;
    if (entry.role === "AXRow") {
      ends();
      row = { entry, cells: [] };
      continue;
    }
    const isAgain = inside.at(-1)?.label === entry.label;
    const words = isAgain ? "" : entry.label;
    if (row === null) {
      if (words !== "") lines.push(...words.split("\n"));
      continue;
    }
    if (inside.at(-1) === row.entry) row.cells.push([]);
    if (words !== "") row.cells.at(-1)!.push(words);
  }
  ends();
  return lines;
};

/** On one line, without what only steers how a text is shown. Nothing of it is cut. */
const readable = (line: string): string =>
  line.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ").replace(/\p{Cf}/gu, "");

const partsOf = (lines: readonly string[]): readonly string[] => {
  const parts: string[] = [];
  for (const line of lines.map(readable))
    for (const slice of line.match(SLICES) ?? [""]) {
      const last = parts.at(-1);
      if (last === undefined || last.length + slice.length >= LONGEST_PART)
        parts.push(slice);
      else parts[parts.length - 1] = `${last}\n${slice}`;
    }
  return parts;
};

/** Why the driver stopped before the end of a window. */
const ENDS: { readonly [reason: string]: Text["endedBy"] } = {
  app_unresponsive: "app",
  node_budget: "rows",
};

/** The text of a window the driver read: of a browser its page, of any other app all but its menus. */
export const textIn = (facts: { readonly [key: string]: unknown }): Text => {
  const tree = withoutPartial(String(facts.tree_markdown ?? ""));
  const isPage = isBrowser(facts);
  const parts = partsOf(linesOf(tree, isPage));
  const isCut = facts.truncated === true;
  return {
    parts: parts.slice(0, MOST_PARTS),
    endedBy:
      parts.length > MOST_PARTS
        ? "size"
        : isCut
          ? (ENDS[String(facts.truncation_reason)] ?? "time")
          : null,
    isPage,
  };
};
