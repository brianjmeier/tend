/** What a migration's text was judged to be: it only adds, or the first statement that may do more. */
export type Adds =
  | { readonly kind: "adds" }
  | { readonly kind: "beyond"; readonly statement: string };

const ADDS: Adds = { kind: "adds" };

const beyond = (statement: string): Adds => ({ kind: "beyond", statement });

export const UNREADABLE = "text Tend cannot read as plain SQL";

const DOLLAR = /^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/;

// Where quoted text ends, or -1. A backslash in it ends the text in one database and not in another.
const closes = (sql: string, from: number, quote: string): number => {
  const end = sql.indexOf(quote, from + 1);
  if (end === -1 || sql.slice(from, end).includes("\\")) return -1;
  return sql[end + 1] === quote ? closes(sql, end + 1, quote) : end + 1;
};

const commentEnd = (sql: string, from: number): number => {
  if (sql.startsWith("--", from)) {
    const end = sql.indexOf("\n", from);
    return end === -1 ? sql.length : end;
  }
  // MySQL runs what stands in /*! */, and a comment inside a comment ends in different places in different databases.
  const end = sql.indexOf("*/", from + 2);
  const inside = sql.slice(from + 2, end);
  return end === -1 || inside.startsWith("!") || inside.includes("/*")
    ? -1
    : end + 2;
};

// Each statement with its comments gone and its quoted text emptied, or null where the text is not plain enough to be sure.
const statementsOf = (sql: string): readonly string[] | null => {
  const found: string[] = [];
  let so = "";
  let at = 0;
  while (at < sql.length) {
    const one = sql[at]!;
    if (one === "\\" || one === "#" || one === "`") return null;
    if (one === "$" && DOLLAR.test(sql.slice(at, at + 80))) return null;
    if (sql.startsWith("--", at) || sql.startsWith("/*", at)) {
      at = commentEnd(sql, at);
      if (at === -1) return null;
      so += " ";
    } else if (one === "'") {
      at = closes(sql, at, "'");
      if (at === -1) return null;
      so += "''";
    } else if (one === '"') {
      const end = closes(sql, at, '"');
      if (end === -1) return null;
      const name = sql.slice(at + 1, end - 1);
      if (!/^[A-Za-z0-9_]+$/.test(name)) return null;
      so += `"${name}"`;
      at = end;
    } else if (one === ";") {
      found.push(so);
      so = "";
      at += 1;
    } else {
      so += one;
      at += 1;
    }
  }
  return [...found, so]
    .map((one) => one.replace(/\s+/g, " ").trim())
    .filter((one) => one !== "");
};

const NAME = String.raw`(?:"\w+"|\w+)(?: ?\. ?(?:"\w+"|\w+))?`;

const tableOf = (name: string): string => {
  const parts = name
    .split(".")
    .map((part) => part.trim())
    .map((part) =>
      part.startsWith('"') ? part.slice(1, -1) : part.toLowerCase(),
    );
  return parts.length === 1 ? `public.${parts[0]}` : parts.join(".");
};

const splitTop = (words: string): readonly string[] => {
  const parts: string[] = [];
  let depth = 0;
  let so = "";
  for (const one of words) {
    if (one === "(") depth += 1;
    if (one === ")") depth -= 1;
    if (one === "," && depth === 0) {
      parts.push(so.trim());
      so = "";
    } else so += one;
  }
  return [...parts, so.trim()];
};

const wrapped = (words: string): boolean => {
  if (!words.startsWith("(")) return false;
  let depth = 0;
  for (const [at, one] of [...words].entries()) {
    if (one === "(") depth += 1;
    if (one === ")") depth -= 1;
    if (depth === 0) return at === words.length - 1;
  }
  return false;
};

const LITERAL = String.raw`(?:''|-?\d+(?:\.\d+)?|true|false|null|now\(\)|current_timestamp)(?: ?:: ?\w+(?:\[\])?)?`;

const TYPE = String.raw`\w+(?: (?:precision|varying|with time zone|without time zone))?(?: ?\([\d, ]+\))?(?: ?\[\])?`;

// A column that is empty or holds one fixed value: neither reads nor rewrites the rows a table already has.
const COLUMN = new RegExp(
  `^add column (?:if not exists )?(?:"\\w+"|\\w+) (?!\\w*serial\\b)${TYPE}(?: null)?(?: default ${LITERAL}(?: not null)?| not null default ${LITERAL})?$`,
  "i",
);

const CREATE_TABLE = new RegExp(
  `^create table (if not exists )?(${NAME}) ?(\\(.*)$`,
  "i",
);

const ALTER_TABLE = new RegExp(
  `^alter table (?:if exists )?(?:only )?(${NAME}) (.*)$`,
  "i",
);

const INDEX = new RegExp(
  `^create (unique )?index (concurrently )?(?:if not exists )?(?:(?:"\\w+"|\\w+) )?on (?:only )?(${NAME})\\b`,
  "i",
);

const ON_TABLE = new RegExp(
  `^(?:create policy (?:"\\w+"|\\w+) on|grant [a-z, ]+ on(?: table)?) (${NAME}) `,
  "i",
);

const NEW_ALONE: readonly RegExp[] = [
  /^(?:begin|commit|start transaction)$/i,
  /^set (?:local )?(?:lock_timeout|statement_timeout) ?(?:=|to) ?(?:''|\d+)$/i,
  new RegExp(`^create schema (?:if not exists )?\\w+$`, "i"),
  new RegExp(`^create type (${NAME}) as enum ?\\([', ]*\\)$`, "i"),
  new RegExp(`^create sequence (?:if not exists )?(${NAME})$`, "i"),
];

const RULES_ROWS = /^(?:enable|force) row level security$/i;

const addsAlone = (statement: string, made: ReadonlySet<string>): boolean => {
  if (NEW_ALONE.some((one) => one.test(statement))) return true;
  const table = CREATE_TABLE.exec(statement);
  if (table !== null) return wrapped(table[3]!);
  const index = INDEX.exec(statement);
  if (index !== null)
    return (
      made.has(tableOf(index[3]!)) ||
      (index[1] === undefined && index[2] !== undefined)
    );
  const altered = ALTER_TABLE.exec(statement);
  if (altered !== null)
    return splitTop(altered[2]!).every(
      (one) =>
        COLUMN.test(one) ||
        (RULES_ROWS.test(one) && made.has(tableOf(altered[1]!))),
    );
  const on = ON_TABLE.exec(statement);
  return on !== null && made.has(tableOf(on[1]!));
};

const madeBy = (statement: string): readonly string[] => {
  const table = CREATE_TABLE.exec(statement);
  // IF NOT EXISTS may find a table that is there already, with rows in it.
  return table === null || table[1] !== undefined ? [] : [tableOf(table[2]!)];
};

/** Whether a migration only adds: a new table, type or schema, an empty column, or an index that locks nothing. What it does not know, it does not call adding. */
export const onlyAdds = (sql: string): Adds => {
  const statements = statementsOf(sql);
  if (statements === null || statements.length === 0) return beyond(UNREADABLE);
  const made = new Set<string>();
  for (const one of statements) {
    if (!addsAlone(one, made)) return beyond(one);
    for (const table of madeBy(one)) made.add(table);
  }
  return ADDS;
};
