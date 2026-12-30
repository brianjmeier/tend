export type Is = "same" | "added" | "removed" | "changed";

export type Row = {
  readonly name: string;
  readonly type: string;
  readonly key: string;
  readonly is: Is;
};

export type Note = { readonly says: string; readonly loud: boolean };

export type Box = {
  readonly name: string;
  readonly what: string;
  readonly is: Is;
  readonly rows: readonly Row[];
  readonly notes: readonly Note[];
};

export type Link = {
  readonly from: number;
  readonly to: number;
  readonly label: string;
  readonly is: Is;
  readonly runs: boolean;
};

export type SchemaDiff = {
  readonly boxes: readonly Box[];
  readonly links: readonly Link[];
  readonly undrawn: readonly string[];
  readonly losesData: boolean;
};

type Open<T> = { -readonly [K in keyof T]: T[K] };

type OpenBox = Omit<Open<Box>, "rows" | "notes"> & {
  rows: Row[];
  notes: Note[];
};

type OpenLink = {
  from: OpenBox;
  to: OpenBox;
  label: string;
  is: Is;
  runs: boolean;
};

const WORD = String.raw`(?:"(?:[^"]|"")+"|[\w$]+)`;

const NAME = String.raw`${WORD}(?: ?\. ?${WORD})*`;

const whole = (pattern: string): RegExp => new RegExp(`^${pattern}$`, "is");

const bareWord = (word: string): string =>
  word.startsWith('"')
    ? word.slice(1, -1).replaceAll('""', '"')
    : word.toLowerCase();

const nameOf = (written: string): string => {
  const parts = (written.match(new RegExp(WORD, "g")) ?? []).map(bareWord);
  return (
    parts.length > 1 && parts[0] === "public" ? parts.slice(1) : parts
  ).join(".");
};

const splitTop = (words: string): readonly string[] => {
  const parts: string[] = [];
  let depth = 0;
  let quoted = "";
  let so = "";
  for (const one of words) {
    if (quoted !== "") quoted = one === quoted ? "" : quoted;
    else if (one === "'" || one === '"') quoted = one;
    else if (one === "(") depth += 1;
    else if (one === ")") depth -= 1;
    if (one === "," && depth === 0 && quoted === "") {
      parts.push(so.trim());
      so = "";
    } else so += one;
  }
  return [...parts, so.trim()].filter((part) => part !== "");
};

const inBrackets = (words: string): string | null => {
  if (!words.startsWith("(")) return null;
  let depth = 0;
  for (let at = 0; at < words.length; at += 1) {
    if (words[at] === "(") depth += 1;
    if (words[at] === ")") depth -= 1;
    if (depth === 0) return words.slice(1, at);
  }
  return null;
};

const SHORTER: readonly (readonly [RegExp, string])[] = [
  [/timestamp(?: ?\(\d\))? with time zone/i, "timestamptz"],
  [/timestamp(?: ?\(\d\))? without time zone/i, "timestamp"],
  [/time(?: ?\(\d\))? with time zone/i, "timetz"],
  [/character varying/i, "varchar"],
  [/double precision/i, "float8"],
];

const typeWords = (type: string): string =>
  SHORTER.reduce((said, [long, short]) => said.replace(long, short), type)
    .replace(/^"?public"?\./i, "")
    .replace(/ ?\( ?/g, "(")
    .replace(/ \)/g, ")")
    .replace(/ \[/g, "[");

const AFTER_TYPE =
  /(?:^| )(?:not null|null|default|primary key|unique|references|check|constraint|generated|collate|using|deferrable|initially)\b/i;

const typeIn = (rest: string): string => {
  const end = rest.search(AFTER_TYPE);
  return typeWords((end === -1 ? rest : rest.slice(0, end)).trim());
};

const keyIn = (rest: string): string => {
  if (/\bprimary key\b/i.test(rest)) return "PK";
  if (/\breferences\b/i.test(rest)) return "FK";
  return /\bunique\b/i.test(rest) ? "UQ" : "";
};

const REFERS = new RegExp(
  String.raw`\breferences (${NAME})(?: ?\(([^)]*)\))?`,
  "i",
);

const TABLE_RULE =
  /^(?:constraint (?:"[^"]+"|\w+) )?(primary key|unique|foreign key|check|exclude|like)\b(.*)$/is;

const COLUMN = whole(`(${WORD}) (.+)`);

const listed = (words: string): readonly string[] =>
  splitTop(inBrackets(words.trim()) ?? "").map(nameOf);

const FROM_ELSEWHERE = "taken from elsewhere";

const labelOf = (statement: string): string => {
  if (/^do\b/i.test(statement)) return "DO block";
  const start = statement.split(" ").slice(0, 6).join(" ");
  const clipped = start.length > 60 ? start.slice(0, 59) : start;
  return clipped === statement ? statement : `${clipped}…`;
};

const HOUSEKEEPING: readonly RegExp[] = [
  /^(?:begin|commit|end|start transaction)\b[^;]*$/i,
  /^set (?:local |session )?(?:lock_timeout|statement_timeout|idle_in_transaction_session_timeout)\b/i,
  /^comment on\b/i,
  /^analyze\b/i,
];

type Reading = {
  readonly boxes: Map<string, OpenBox>;
  readonly links: OpenLink[];
  readonly undrawn: string[];
  losesData: boolean;
};

type Reader = readonly [
  RegExp,
  (
    into: Reading,
    found: readonly string[],
    statement: string,
  ) => boolean | void,
];

const TABLE = "table";

const FUNCTION = "function";

const keyFor = (what: string, name: string): string =>
  what === FUNCTION ? `${name}()` : name;

const boxIn = (
  into: Reading,
  what: string,
  written: string,
  is: Is = "same",
): OpenBox => {
  const name = keyFor(what, nameOf(written));
  const had = into.boxes.get(name);
  if (had !== undefined) {
    if (had.is === "same") had.is = is;
    return had;
  }
  const made: OpenBox = { name, what, is, rows: [], notes: [] };
  into.boxes.set(name, made);
  return made;
};

const noted = (box: OpenBox, says: string, loud = false): void =>
  void box.notes.push({ says, loud });

const bothKeys = (was: string, now: string): string =>
  [...new Set([was, now].filter((key) => key !== ""))]
    .sort((one) => (one === "PK" ? -1 : 0))
    .join(" ");

const put = (box: OpenBox, row: Row): void => {
  const so = box.is === "added" ? { ...row, is: "same" as const } : row;
  const at = box.rows.findIndex((one) => one.name === row.name);
  if (at === -1) box.rows.push(so);
  else {
    const was = box.rows[at]!;
    box.rows[at] = {
      ...so,
      type: so.type || was.type,
      key: bothKeys(was.key, so.key),
      is: was.is === "added" ? "added" : so.is,
    };
  }
};

const refer = (
  into: Reading,
  from: OpenBox,
  column: string,
  written: string,
  target: string | undefined,
  is: Is,
): void => {
  const to = boxIn(into, TABLE, written);
  const named = target === undefined ? "" : nameOf(splitTop(target)[0] ?? "");
  if (named !== "" && !to.rows.some((one) => one.name === named))
    to.rows.push({ name: named, type: "", key: "", is: "same" });
  const same = into.links.some(
    (one) => one.from === from && one.to === to && one.label === column,
  );
  if (!same) into.links.push({ from, to, label: column, is, runs: false });
};

const columnIn = (
  into: Reading,
  box: OpenBox,
  written: string,
  is: Is,
): boolean => {
  const found = COLUMN.exec(written);
  if (found === null) return false;
  const name = nameOf(found[1]!);
  const rest = found[2]!;
  const mustFill =
    box.is !== "added" &&
    /\bnot null\b/i.test(rest) &&
    !/\bdefault\b/i.test(rest);
  put(box, { name, type: typeIn(rest), key: keyIn(rest), is });
  if (mustFill)
    noted(box, `${name} has no default, so this fails if there are rows`, true);
  const to = REFERS.exec(rest);
  if (to !== null) refer(into, box, name, to[1]!, to[2], "added");
  return true;
};

const ruleIn = (into: Reading, box: OpenBox, written: string): boolean => {
  const found = TABLE_RULE.exec(written);
  if (found === null) return false;
  const [, kind, rest] = found as unknown as [string, string, string];
  const isNew = box.is === "added";
  const key = { "primary key": "PK", unique: "UQ", "foreign key": "FK" }[
    kind.toLowerCase()
  ];
  if (key === undefined) {
    if (/^like$/i.test(kind))
      put(box, {
        name: rest.trim().split(" ")[0] ?? kind,
        type: "same columns",
        key: "",
        is: "same",
      });
    else if (!isNew) noted(box, "New check that every row must pass", true);
    return true;
  }
  const columns = listed(rest);
  const alone = columns.length === 1;
  if (key !== "UQ" || alone)
    for (const name of columns)
      put(box, { name, type: "", key, is: "changed" });
  if (key === "UQ" && !isNew)
    noted(
      box,
      `Rows must now differ in ${columns.join(" and ") || "a key"}`,
      true,
    );
  const to = REFERS.exec(rest);
  if (to !== null)
    refer(into, box, columns.join(" + "), to[1]!, to[2], "added");
  return true;
};

type Action = readonly [
  RegExp,
  (into: Reading, box: OpenBox, found: readonly string[]) => boolean | void,
];

const altered = (box: OpenBox, name: string, type: string): void =>
  put(box, { name: nameOf(name), type, key: "", is: "changed" });

const IF_THERE = "(?:if exists )?";

const ACTIONS: readonly Action[] = [
  [
    whole(`add (?:column )?(?:if not exists )?(${WORD} .+)`),
    (into, box, [, column]) =>
      ruleIn(into, box, column!) || columnIn(into, box, column!, "added"),
  ],
  [
    whole(`drop constraint ${IF_THERE}(${WORD})(?: .*)?`),
    (_into, box, [, name]) => noted(box, `Rule dropped: ${nameOf(name!)}`),
  ],
  [
    whole(`drop (?:column )?${IF_THERE}(${WORD})(?: cascade| restrict)?`),
    (into, box, [, column]) => {
      const name = nameOf(column!);
      if (box.is === "added")
        box.rows = box.rows.filter((one) => one.name !== name);
      else {
        put(box, { name, type: "", key: "", is: "removed" });
        into.losesData = true;
      }
    },
  ],
  [
    whole(`alter (?:column )?(${WORD}) (?:set data )?type (.+)`),
    (_into, box, [, column, type]) =>
      altered(box, column!, `→ ${typeIn(type!)}`),
  ],
  [
    whole(`alter (?:column )?(${WORD}) set not null`),
    (_into, box, [, column]) => altered(box, column!, "→ required"),
  ],
  [
    whole(`alter (?:column )?(${WORD}) drop not null`),
    (_into, box, [, column]) => altered(box, column!, "→ may be empty"),
  ],
  [
    whole(`alter (?:column )?(${WORD}) set default .+`),
    (_into, box, [, column]) => altered(box, column!, "→ new default"),
  ],
  [
    whole(`alter (?:column )?(${WORD}) drop default`),
    (_into, box, [, column]) => altered(box, column!, "→ no default"),
  ],
  [
    whole(`validate constraint (${WORD})`),
    (_into, box, [, name]) =>
      noted(box, `Every row is checked against ${nameOf(name!)}`),
  ],
  [
    whole("(enable|force) row level security"),
    (_into, box) => noted(box, "Row security on"),
  ],
  [
    whole("(?:disable|no force) row level security"),
    (_into, box) =>
      noted(box, "Row security off, so its policies stop applying", true),
  ],
  [
    whole(`owner to (${WORD})`),
    (_into, box, [, name]) => noted(box, `Now owned by ${nameOf(name!)}`),
  ],
];

const RENAMES: readonly Action[] = [
  [
    whole(`rename to (${WORD})`),
    (into, box, [, name]) => {
      const now = nameOf(name!);
      into.boxes.set(now, box);
      box.name = `${box.name} → ${now}`;
      box.is = box.is === "added" ? "added" : "changed";
    },
  ],
  [
    whole(`rename constraint (${WORD}) to (${WORD})`),
    (_into, box, [, was, now]) =>
      noted(box, `Rule ${nameOf(was!)} is now ${nameOf(now!)}`),
  ],
  [
    whole(`rename (?:column )?(${WORD}) to (${WORD})`),
    (_into, box, [, was, now]) =>
      put(box, {
        name: `${nameOf(was!)} → ${nameOf(now!)}`,
        type: "renamed",
        key: "",
        is: "changed",
      }),
  ],
];

const act = (
  into: Reading,
  box: OpenBox,
  actions: readonly Action[],
  written: string,
): boolean => {
  for (const [shape, does] of actions) {
    const found = shape.exec(written);
    if (found !== null) return does(into, box, found) !== false;
  }
  return false;
};

const alterTable = (into: Reading, name: string, actions: string): void => {
  const box = boxIn(into, TABLE, name);
  const was = JSON.stringify(box.rows);
  for (const one of splitTop(actions))
    if (!act(into, box, [...RENAMES, ...ACTIONS], one))
      into.undrawn.push(labelOf(`alter table ${box.name} ${one}`));
  if (box.is === "same" && JSON.stringify(box.rows) !== was) box.is = "changed";
};

const createTable = (into: Reading, name: string, rest: string): void => {
  const gone = into.boxes.get(nameOf(name));
  if (gone?.is === "removed") {
    into.boxes.delete(nameOf(name));
    gone.rows = [];
  }
  const box = boxIn(into, TABLE, name, "added");
  if (gone?.is === "removed") {
    noted(box, "Dropped and made again, so its rows are gone", true);
    into.links.forEach((one) => {
      if (one.to === gone) one.to = box;
      if (one.from === gone) one.from = box;
    });
  }
  const body = inBrackets(rest.trim());
  for (const one of splitTop(body ?? ""))
    if (!ruleIn(into, box, one)) columnIn(into, box, one, "same");
  if (box.rows.length === 0)
    put(box, { name: "columns", type: FROM_ELSEWHERE, key: "", is: "same" });
};

const enumRows = (
  into: Reading,
  name: string,
  values: string,
  is: Is,
): OpenBox => {
  const box = boxIn(into, "enum", name, is);
  for (const [, said] of values.matchAll(/'((?:[^']|'')*)'/g))
    put(box, {
      name: said!.replaceAll("''", "'"),
      type: "",
      key: "",
      is: "added",
    });
  return box;
};

const WRITES = new RegExp(
  String.raw`\b(delete from|update|insert into) (?:only )?(${NAME})`,
  "gi",
);

const writes = (into: Reading, statement: string): boolean => {
  const rows = [...statement.matchAll(WRITES)].filter(
    ([, , name]) => !/^(?:set|skip|nowait|of)$/i.test(name!),
  );
  const some = /\bwhere\b/i.test(statement) ? "some rows" : "every row";
  for (const [, how, name] of rows) {
    const box = boxIn(into, TABLE, name!);
    if (/^delete/i.test(how!)) {
      noted(box, `Deletes ${some}`, true);
      into.losesData = true;
    } else if (/^update/i.test(how!))
      noted(box, `Overwrites values in ${some}`, box.is !== "added");
    else
      noted(
        box,
        /\bdo update\b/i.test(statement)
          ? "Adds rows, or overwrites ones already there"
          : "Adds rows",
        box.is !== "added" && /\bdo update\b/i.test(statement),
      );
  }
  return rows.length > 0;
};

const DROPS: Readonly<Record<string, string>> = {
  table: TABLE,
  view: "view",
  "materialized view": "view",
  function: FUNCTION,
  procedure: FUNCTION,
  type: "type",
  domain: "type",
  sequence: "sequence",
  schema: "schema",
  extension: "extension",
};

const LOSES_IF_CASCADED: ReadonlySet<string> = new Set([
  "type",
  "schema",
  "extension",
]);

const policyWords = (rest: string): string => {
  const what = /\bfor (all|select|insert|update|delete)\b/i.exec(rest)?.[1];
  const who = /\bto (.+?)(?= using\b| with check\b|$)/i.exec(rest)?.[1];
  return `${what?.toLowerCase() ?? "all"}${who === undefined ? "" : ` to ${who}`}`;
};

const EVENTS = 3;

const triggered = (events: string): string => {
  const named = events
    .replace(/ of .*?(?= or |$)/gi, "")
    .toLowerCase()
    .split(" or ");
  return named.length >= EVENTS ? "on any change" : `on ${named.join("/")}`;
};

const READERS: readonly Reader[] = [
  ...HOUSEKEEPING.map((shape): Reader => [shape, () => true]),
  [
    whole(`create (?:unlogged )?table (?:if not exists )?(${NAME})(.*)`),
    (into, [, name, rest]) => createTable(into, name!, rest!),
  ],
  [
    whole(`alter table ${IF_THERE}(?:only )?(${NAME}) (.+)`),
    (into, [, name, actions]) => alterTable(into, name!, actions!),
  ],
  [
    whole(`create type (${NAME}) as enum ?\\((.*)\\)`),
    (into, [, name, values]) => void enumRows(into, name!, values!, "added"),
  ],
  [
    whole(`alter type (${NAME}) add value (?:if not exists )?('.*?')(?: .*)?`),
    (into, [, name, value]) => void enumRows(into, name!, value!, "changed"),
  ],
  [
    whole(`alter type (${NAME}) rename value '(.*)' to '(.*)'`),
    (into, [, name, was, now]) =>
      put(boxIn(into, "enum", name!, "changed"), {
        name: `${was} → ${now}`,
        type: "renamed",
        key: "",
        is: "changed",
      }),
  ],
  [
    whole(
      `create (or replace )?(?:temp |temporary )?(?:recursive )?(?:materialized )?view (?:if not exists )?(${NAME})(?:[ (].*)?`,
    ),
    (into, [, replaces, name]) =>
      void boxIn(into, "view", name!, replaces ? "changed" : "added"),
  ],
  [
    whole(`create (or replace )?(?:function|procedure) (${NAME}) ?\\(.*`),
    (into, [, replaces, name]) =>
      void boxIn(into, FUNCTION, name!, replaces ? "changed" : "added"),
  ],
  [
    whole(`alter (?:function|procedure) (${NAME})(?:[ (].*)?`),
    (into, [, name]) => void boxIn(into, FUNCTION, name!, "changed"),
  ],
  [
    whole(
      `create (sequence|schema|extension|domain|type) (?:if not exists )?(${NAME})(?: .*)?`,
    ),
    (into, [, what, name]) =>
      void boxIn(into, DROPS[what!.toLowerCase()]!, name!, "added"),
  ],
  [
    whole(
      `create (?:or replace )?(?:constraint )?trigger (${WORD}) (?:before|after|instead of) (.+?) on (${NAME}) .*execute (?:function|procedure) (${NAME}) ?\\(.*`,
    ),
    (into, [, , events, table, runs]) =>
      void into.links.push({
        from: boxIn(into, TABLE, table!),
        to: boxIn(into, FUNCTION, runs!),
        label: triggered(events!),
        is: "added",
        runs: true,
      }),
  ],
  [
    whole(`drop trigger ${IF_THERE}(${WORD}) on (${NAME})(?: .*)?`),
    (into, [, name, table]) =>
      noted(boxIn(into, TABLE, table!), `Trigger dropped: ${nameOf(name!)}`),
  ],
  [
    whole(
      `create (unique )?index (concurrently )?(?:if not exists )?(?:${WORD} )?on (?:only )?(${NAME})[ (].*`,
    ),
    (into, [, unique, quietly, name]) => {
      const box = boxIn(into, TABLE, name!);
      const blocks = quietly === undefined && box.is !== "added";
      noted(
        box,
        `${unique ? "Unique index" : "Index"} added${blocks ? ", blocking writes while it builds" : ""}`,
        blocks,
      );
    },
  ],
  [
    whole(`create policy (${WORD}) on (${NAME})( .*)?`),
    (into, [, , table, rest]) =>
      noted(
        boxIn(into, TABLE, table!),
        `Policy added: ${policyWords(rest ?? "")}`,
      ),
  ],
  [
    whole(`(drop|alter) policy ${IF_THERE}(${WORD}) on (${NAME})(?: .*)?`),
    (into, [, how, name, table]) =>
      noted(
        boxIn(into, TABLE, table!),
        `Policy ${/^drop/i.test(how!) ? "dropped" : "changed"}: ${nameOf(name!)}`,
        true,
      ),
  ],
  [
    whole(
      `(grant|revoke) (.+?) on (?:table )?(function )?(${NAME})(?: ?\\(.*?\\))? (?:to|from) (.+)`,
    ),
    (into, [, how, rights, runs, name, who]) =>
      noted(
        boxIn(into, runs ? FUNCTION : TABLE, name!),
        `${/^grant/i.test(how!) ? "Granted" : "Revoked"} ${rights!.toLowerCase()} ${/^grant/i.test(how!) ? "to" : "from"} ${who}`,
      ),
  ],
  [
    whole(`drop (${Object.keys(DROPS).join("|")}) ${IF_THERE}(.+)`),
    (into, [, kind, names]) => {
      const what = DROPS[kind!.toLowerCase()]!;
      const cascades = / cascade$/i.test(names!);
      const bare = names!.replace(/ (?:cascade|restrict)$/i, "");
      for (const one of splitTop(bare)) {
        const box = boxIn(into, what, one.replace(/ ?\(.*$/, ""), "removed");
        box.is = "removed";
        box.rows = box.rows.map((row) => ({ ...row, is: "removed" }));
        if (cascades)
          noted(box, "Takes everything that depends on it with it", true);
      }
      if (what === TABLE || (cascades && LOSES_IF_CASCADED.has(what)))
        into.losesData = true;
    },
  ],
  [
    whole(
      `truncate (?:table )?(?:only )?(.+?)(?: (?:restart|continue) identity)?(?: cascade| restrict)?`,
    ),
    (into, [, names]) => {
      into.losesData = true;
      for (const one of splitTop(names!))
        noted(boxIn(into, TABLE, one), "Deletes every row", true);
    },
  ],
  [
    /^(?:with|insert|update|delete)\b.*$/is,
    (into, _found, statement) => writes(into, statement),
  ],
];

const read = (into: Reading, statement: string): void => {
  for (const [shape, does] of READERS) {
    const found = shape.exec(statement);
    if (found === null) continue;
    if (does(into, found, statement) === false)
      into.undrawn.push(labelOf(statement));
    return;
  }
  into.undrawn.push(labelOf(statement));
};

const usesOfEnums = (into: Reading, boxes: readonly OpenBox[]): void => {
  const enums = boxes.filter((one) => one.what === "enum");
  for (const from of boxes.filter((one) => one.what === TABLE))
    for (const row of from.rows)
      for (const to of enums)
        if (row.type.replace("→ ", "").toLowerCase() === to.name)
          into.links.push({
            from,
            to,
            label: row.name,
            is: from.is === "same" || row.is !== "same" ? row.is : from.is,
            runs: true,
          });
};

export const schemaDiff = (statements: readonly string[]): SchemaDiff => {
  const into: Reading = {
    boxes: new Map(),
    links: [],
    undrawn: [],
    losesData: false,
  };
  statements.forEach((one) => read(into, one));
  const boxes = [...new Set(into.boxes.values())];
  usesOfEnums(into, boxes);
  return {
    boxes,
    links: into.links.flatMap(({ from, to, ...link }) =>
      boxes.includes(from) && boxes.includes(to)
        ? [{ ...link, from: boxes.indexOf(from), to: boxes.indexOf(to) }]
        : [],
    ),
    undrawn: into.undrawn,
    losesData: into.losesData,
  };
};
