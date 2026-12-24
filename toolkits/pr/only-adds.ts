/** What a migration's text was judged to be: it only adds, or the first statement that may do more. */
export type Adds =
  | { readonly kind: "adds" }
  | { readonly kind: "beyond"; readonly statement: string };

const ADDS: Adds = { kind: "adds" };

const beyond = (statement: string): Adds => ({ kind: "beyond", statement });

export const UNREADABLE = "text Tend cannot read as plain SQL";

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

// What may stand outside quotes and comments. A dollar opens a block of code, and other signs mean one thing in one database and another in the next.
const PLAIN = /[\w \t\n"'(),.;:=<>+*/%!|&?@~{}-]/;

// A list's type, as in int[] or int[3]. SQLite reads anything else in brackets as a name, quotes and all.
const LIST = /^\[\d*\]/;

// A name or text spelled in code points, which hides what it names.
const SPELLED = /^u&["']/i;

// Quoted text that is told apart, as it is a value a column of lists or JSON takes.
const EMPTY_LISTS: ReadonlySet<string> = new Set(["'{}'", "'[]'"]);

// Each statement with its comments gone and its quoted text emptied, or null where the text is not plain enough to be sure.
const statementsOf = (sql: string): readonly string[] | null => {
  // Postgres ends a comment at a carriage return, too.
  if (sql.includes("\r")) return null;
  const found: string[] = [];
  let so = "";
  let at = 0;
  while (at < sql.length) {
    const one = sql[at]!;
    const brackets = LIST.exec(sql.slice(at, at + 12))?.[0];
    if (brackets !== undefined) {
      so += brackets;
      at += brackets.length;
      continue;
    }
    if (!PLAIN.test(one) || SPELLED.test(sql.slice(at, at + 3))) return null;
    if (sql.startsWith("--", at) || sql.startsWith("/*", at)) {
      at = commentEnd(sql, at);
      if (at === -1) return null;
      so += " ";
    } else if (one === "'") {
      const end = closes(sql, at, "'");
      if (end === -1) return null;
      const said = sql.slice(at, end);
      so += EMPTY_LISTS.has(said) ? said : "''";
      at = end;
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

const WORD = String.raw`(?:"\w+"|\w+)`;

const NAME = String.raw`${WORD}(?: ?\. ?${WORD})?`;

const whole = (pattern: string): RegExp => new RegExp(`^${pattern}$`, "i");

// A name with no schema may be found in another than the one written out, so the two are never taken for one table.
const tableOf = (name: string): string =>
  name
    .split(".")
    .map((part) => part.trim())
    .map((part) =>
      part.startsWith('"') ? part.slice(1, -1) : part.toLowerCase(),
    )
    .join(".");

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

// Types that hold any value of their kind. A serial counts, and a type of someone's own may check the rows that are there.
const TYPE = `(?:${[
  "smallint|integer|int|int2|int4|int8|bigint|real|float4|float8|double precision",
  String.raw`(?:numeric|decimal)(?: ?\(\d+(?: ?, ?\d+)?\))?`,
  String.raw`text|(?:varchar|character varying|character|char)(?: ?\(\d+\))?`,
  "boolean|bool|uuid|json|jsonb|bytea|inet|cidr|date|interval",
  "(?:time|timestamp)(?: with time zone| without time zone)?|timetz|timestamptz",
].join("|")})(?: ?\\[\\])?`;

// Each value with the types it is sure to fit, as one that does not fit fails only when it is deployed.
const FITS: readonly (readonly [type: string, value: string])[] = [
  ["text|varchar|character varying", "''(?: ?:: ?text)?"],
  ["boolean|bool", "true|false"],
  ["smallint|int2", String.raw`-?\d{1,4}`],
  ["integer|int|int4", String.raw`-?\d{1,9}`],
  ["bigint|int8", String.raw`-?\d{1,18}`],
  [
    "numeric|decimal|real|float4|float8|double precision",
    String.raw`-?\d{1,15}(?:\.\d{1,15})?`,
  ],
  ["json|jsonb", String.raw`'(?:\{\}|\[\])'(?: ?:: ?jsonb?)?`],
  [String.raw`text ?\[\]`, String.raw`'\{\}'(?: ?:: ?text ?\[\])?`],
  [
    "date|(?:time|timestamp)(?: with time zone| without time zone)?|timetz|timestamptz",
    String.raw`now\(\)|current_timestamp`,
  ],
];

const HOLDS = FITS.map(
  ([type, value]) =>
    `(?:${type})(?:(?: null)? default (?:${value})(?: not null)?| not null default (?:${value}))`,
).join("|");

// A column that is empty or holds one fixed value: neither reads nor rewrites the rows a table already has.
const COLUMN = whole(
  `add column (?:if not exists )?${WORD} (?:${TYPE}(?: null)?(?: default null)?|${HOLDS})`,
);

const CREATE_TABLE = whole(`create table (if not exists )?(${NAME}) ?(\\(.*)`);

const ALTER_TABLE = whole(
  `alter table (?:if exists )?(?:only )?(${NAME}) (add column .*|(?:enable|force) row level security)`,
);

const RULES_ROWS = whole("(?:enable|force) row level security");

const INDEX = whole(
  `create (unique )?index (concurrently )?(?:if not exists )?(?:${WORD} )?on (?:only )?(${NAME}) ?(?:using \\w+ ?)?\\(.*`,
);

const POLICY = whole(
  `create policy ${WORD} on (${NAME})(?: (?:as|for|to|using|with)\\b.*)?`,
);

const RIGHTS = "(?:select|insert|update|delete|truncate|references|trigger)";

const GRANT = whole(
  `grant (?:all(?: privileges)?|${RIGHTS}(?: ?, ?${RIGHTS})*) on (?:table )?(${NAME}) to ${WORD}(?: ?, ?${WORD})*`,
);

const NEW_ALONE: readonly RegExp[] = [
  whole("begin|commit|start transaction"),
  whole(
    "set (?:local )?(?:lock_timeout|statement_timeout) ?(?:=|to) ?(?:''|\\d+)",
  ),
  whole("create schema (?:if not exists )?\\w+"),
  whole(`create type ${NAME} as enum ?\\((?:''(?: ?, ?'')*)?\\)`),
  whole(`create sequence (?:if not exists )?${NAME}`),
];

const POINTS_AT = new RegExp(
  String.raw`\breferences (${NAME})(?![\w"]| ?\.)`,
  "gi",
);

// What a new table may not hold: a copy of another, or a pointer at one that was there, whose rows it would lock.
const standsAlone = (
  name: string,
  columns: string,
  made: ReadonlySet<string>,
): boolean => {
  const points = [...columns.matchAll(POINTS_AT)].map((one) =>
    tableOf(one[1]!),
  );
  return (
    wrapped(columns) &&
    !/\b(?:like|select)\b|^[( ]*(?:table|values|with)\b/i.test(columns) &&
    points.length === (columns.match(/references/gi) ?? []).length &&
    points.every((one) => one === tableOf(name) || made.has(one))
  );
};

// Postgres finds its own tables first under these names, whatever the file makes.
const ITS_OWN = /\bpg_/i;

const addsAlone = (statement: string, made: ReadonlySet<string>): boolean => {
  if (ITS_OWN.test(statement)) return false;
  if (NEW_ALONE.some((one) => one.test(statement))) return true;
  const table = CREATE_TABLE.exec(statement);
  if (table !== null) return standsAlone(table[2]!, table[3]!, made);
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
  const on = POLICY.exec(statement) ?? GRANT.exec(statement);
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
