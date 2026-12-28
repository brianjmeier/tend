import { isFields, type Fields } from "../../fields";

const FRONT = /^\s*---[^\S\n]*\n([\s\S]*?)(?:\n---[^\S\n]*(?=\n|$)|$)/;
const LINE_ENDS = /\r\n|[\n\r\u0085\u2028\u2029]/;
const FIELD = /^([\w-]+)\s*:/;
const LIST_ITEM = /^\s*-\s/;

export type PageField = {
  /** Null where a line is no field Tend can tell. */
  readonly name: string | null;
  readonly text: string;
};

export type Page = {
  readonly fields: readonly PageField[];
  readonly body: string;
};

const indentOf = (line: string): number => line.search(/\S|$/);

/** A page and the fields of its head, line by line, since Claude Code mends a head that does not parse. */
export const pageOf = (text: string): Page => {
  const front = FRONT.exec(text);
  if (front === null) return { fields: [], body: text };
  const lines = front[1]!
    .split(LINE_ENDS)
    .filter((line) => !/^\s*(?:#|$)/.test(line));
  const outer = indentOf(lines[0] ?? "");
  const fields: string[][] = [];
  for (const line of lines) {
    const cut = line.slice(Math.min(outer, indentOf(line)));
    const isMore = indentOf(line) > outer || LIST_ITEM.test(line);
    if (isMore && fields.length > 0) fields.at(-1)!.push(cut);
    else fields.push([cut]);
  }
  return {
    fields: fields.map((held) => ({
      name: FIELD.exec(held[0]!)?.[1] ?? null,
      text: held.join("\n"),
    })),
    body: text.slice(front[0].length).replace(/^\n/, ""),
  };
};

export const headOf = (fields: readonly PageField[]): string =>
  fields.map((one) => one.text).join("\n");

export const pageText = (fields: readonly PageField[], body: string): string =>
  `---\n${headOf(fields)}\n---\n${body}`;

/** What a page runs as it is read, found in one pass however it is written. */
export const runsIn = (body: string): readonly string[] => {
  const found: string[] = [];
  for (const [opens, closes] of [
    ["!`", "`"],
    ["```!", "```"],
  ] as const)
    for (let at = body.indexOf(opens); at >= 0;) {
      const from = at + opens.length;
      const end = body.indexOf(closes, from);
      found.push(body.slice(from, end < 0 ? body.length : end).trim());
      at = end < 0 ? -1 : body.indexOf(opens, end + closes.length);
    }
  return found;
};

export const nameIn = (fields: readonly PageField[]): string | null => {
  const found = fields.find((one) => one.name === "name")?.text;
  const name = found
    ?.slice(found.indexOf(":") + 1)
    .trim()
    .replace(/^(["'])(.*)\1$/, "$2");
  return name === undefined || name === "" ? null : name;
};

export const named = (
  name: string,
  fields: readonly PageField[],
): readonly PageField[] => [
  { name: "name", text: `name: ${JSON.stringify(name)}` },
  ...fields.filter((one) => one.name !== "name"),
];

/** The fields of a head by what they say, or null where it cannot be read. */
export const headRead = (fields: readonly PageField[]): Fields | null => {
  const head = headOf(fields);
  try {
    // It refuses one value used in so many places that it grows without end.
    const read: unknown = Bun.YAML.parse(head === "" ? "{}" : head);
    return isFields(read) ? read : null;
  } catch {
    return null;
  }
};
