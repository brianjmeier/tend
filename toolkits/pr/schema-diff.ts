import { inOneLine } from "./send";
import { CUT, UNREAD } from "./statements";

export type Is = "same" | "added" | "removed" | "changed";

export type Row = {
  readonly name: string;
  readonly was: string | null;
  readonly type: string;
  readonly now: string;
  readonly key: string;
  readonly is: Is;
};

export const rowOf = (
  name: string,
  is: Is,
  more: Partial<Omit<Row, "name" | "is">> = {},
): Row => ({ name, was: null, type: "", now: "", key: "", ...more, is });

export type Note = {
  readonly says: string;
  readonly loud: boolean;
  readonly column: string | null;
};

export type Box = {
  readonly name: string;
  readonly was: string | null;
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

const OPERATIONS = ["select", "insert", "update", "delete"] as const;

type Operation = (typeof OPERATIONS)[number];

export type Rule = {
  readonly name: string;
  readonly was: string | null;
  readonly narrows: boolean;
  readonly who: string;
  readonly may: readonly Operation[];
  readonly rows: string;
  readonly is: Is;
};

type Security = "" | "off" | "turned on" | "turned off";

export type Access = {
  readonly table: string;
  readonly security: Security;
  readonly rules: readonly Rule[];
};

export type SchemaDiff = {
  readonly boxes: readonly Box[];
  readonly links: readonly Link[];
  readonly access: readonly Access[];
  readonly undrawn: readonly string[];
  readonly losesData: boolean;
};

type Open<T> = { -readonly [K in keyof T]: T[K] };

type OpenBox = Omit<Open<Box>, "rows" | "notes"> & {
  rows: Row[];
  notes: Note[];
  mayStand: boolean;
  readonly standing: Set<string>;
};

type OpenAccess = { security: Security; rules: Rule[] };

type OpenLink = {
  from: OpenBox;
  to: OpenBox;
  label: string;
  is: Is;
  runs: boolean;
};

const WORD = String.raw`(?:"(?:[^"]|"")+"|[\w$\u0080-\uffff]+)`;

const NAME = String.raw`${WORD}(?: ?\. ?${WORD})*`;

const whole = (pattern: string): RegExp => new RegExp(`^${pattern}$`, "is");

const bareWord = (word: string): string =>
  word.startsWith('"')
    ? word.slice(1, -1).replaceAll('""', '"')
    : word.replace(/[A-Z]/g, (letter) => letter.toLowerCase());

const nameOf = (written: string): string => {
  const parts = (written.match(new RegExp(WORD, "g")) ?? []).map(bareWord);
  return (parts.length > 1 && parts[0] === "public" ? parts.slice(1) : parts)
    .map((part) => (part.includes(".") ? `"${part}"` : part))
    .join(".");
};

function* scanned(words: string) {
  let depth = 0;
  let quote = "";
  for (let at = 0; at < words.length; at += 1) {
    const one = words[at]!;
    const inside = quote !== "";
    if (inside) quote = one === quote ? "" : quote;
    else if (one === "'" || one === '"') quote = one;
    else if (one === "(" || one === "[") depth += 1;
    else if (one === ")" || one === "]") depth -= 1;
    yield { one, at, depth, bare: !inside && quote === "" };
  }
}

const splitTop = (words: string): readonly string[] => {
  const parts: string[] = [];
  let from = 0;
  for (const { one, at, depth, bare } of scanned(words))
    if (one === "," && depth === 0 && bare) {
      parts.push(words.slice(from, at));
      from = at + 1;
    }
  return [...parts, words.slice(from)]
    .map((part) => part.trim())
    .filter((part) => part !== "");
};

const inBrackets = (words: string): string | null => {
  if (!words.startsWith("(")) return null;
  for (const { at, depth } of scanned(words))
    if (depth === 0) return words.slice(1, at);
  return null;
};

const reachOf = (statement: string, from: number): string => {
  let so = "";
  for (const { one, depth, bare } of scanned(statement.slice(from))) {
    if (depth < 0) return so;
    if (depth === 0 && bare) so += one;
  }
  return so;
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

const TABLE_RULE = whole(
  `(?:constraint ${WORD} )?(primary key|unique|foreign key|check|exclude|like)\\b(.*)`,
);

const COLUMN = whole(`(${WORD}) (.+)`);

const listed = (words: string): readonly string[] =>
  splitTop(inBrackets(words.trim()) ?? "").map(nameOf);

const FROM_ELSEWHERE = "taken from elsewhere";

const labelOf = (written: string): string => {
  const statement = inOneLine(written);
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
  readonly access: Map<string, OpenAccess>;
  readonly undrawn: string[];
  losesData: boolean;
  strays: boolean;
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

const titleFor = (what: string, name: string): string =>
  what === FUNCTION ? `${name}()` : name;

const kindOf = (what: string): string => (what === "enum" ? "type" : what);

const keyFor = (what: string, name: string): string => {
  if (what === TABLE || what === "view" || what === FUNCTION)
    return titleFor(what, name);
  return `${kindOf(what)}\n${name}`;
};

const boxIn = (
  into: Reading,
  what: string,
  written: string,
  is: Is = "same",
): OpenBox => {
  const key = keyFor(what, nameOf(written));
  const name = titleFor(what, nameOf(written));
  const had = into.boxes.get(key);
  const isRemade = had?.is === "removed" && is === "added";
  if (had !== undefined && isRemade && kindOf(had.what) !== kindOf(what))
    into.boxes.set(`${key} (${into.boxes.size})`, had);
  else if (had !== undefined) {
    if (had.is === "same") had.is = is;
    else if (isRemade && what !== TABLE) {
      had.is = what === "enum" ? "added" : "changed";
      had.what = what;
      noted(had, "Dropped and made again");
    }
    return had;
  }
  const box: OpenBox = {
    name,
    was: null,
    what,
    is,
    rows: [],
    notes: [],
    mayStand: false,
    standing: new Set(),
  };
  into.boxes.set(key, box);
  return box;
};

const made = (
  into: Reading,
  what: string,
  written: string,
  ifMissing: string | undefined,
): OpenBox => {
  const had = into.boxes.get(keyFor(what, nameOf(written)))?.is;
  const box = boxIn(into, what, written, "added");
  if (ifMissing !== undefined && had !== "added" && box.is === "added")
    box.mayStand = true;
  return box;
};

const isSurelyNew = (box: OpenBox): boolean =>
  box.is === "added" && !box.mayStand;

const noted = (
  box: OpenBox,
  says: string,
  loud = false,
  column: string | null = null,
): void => void box.notes.push({ says, loud, column });

const bothKeys = (was: string, now: string): string =>
  [...new Set([was, now].filter((key) => key !== ""))]
    .sort((one) => (one === "PK" ? -1 : 0))
    .join(" ");

const placeOf = (box: OpenBox, name: string): number => {
  const standing = box.rows.findIndex(
    (one) => one.name === name && one.is !== "removed",
  );
  return standing === -1
    ? box.rows.findIndex((one) => one.name === name)
    : standing;
};

const isNew = (box: OpenBox, column: string): boolean =>
  box.is === "added" || box.rows[placeOf(box, column)]?.is === "added";

const doubted = (box: OpenBox, column: string): void => {
  if (box.mayStand && box.is === "added") {
    box.is = "changed";
    noted(box, "Made only if it is not there yet");
  }
  const at = placeOf(box, column);
  const had = box.rows[at];
  if (had !== undefined && box.standing.delete(column))
    box.rows[at] = { ...had, is: "same" };
};

const joined = (...parts: readonly string[]): string =>
  [...new Set(parts.filter((part) => part !== ""))].join(", ");

const put = (box: OpenBox, row: Row): void => {
  const so = box.is === "added" ? { ...row, is: "same" as const } : row;
  const at = placeOf(box, row.name);
  const had = box.rows[at];
  if (had === undefined) box.rows.push(so);
  else if (had.is === "removed") box.rows[at] = { ...so, is: "changed" };
  else
    box.rows[at] = {
      ...so,
      was: had.was,
      type: so.type || had.type,
      now: joined(had.now, so.now),
      key: bothKeys(had.key, so.key),
      is:
        had.is === "added" || (so.is === "added" && box.is !== "added")
          ? had.is === "same"
            ? "changed"
            : had.is
          : so.is,
    };
};

const renamed = (
  into: Reading,
  box: OpenBox,
  was: string,
  name: string,
): void => {
  doubted(box, was);
  const at = placeOf(box, was);
  const had = box.rows[at];
  if (had === undefined) put(box, rowOf(name, "changed", { was }));
  else
    box.rows[at] = isNew(box, was)
      ? { ...had, name }
      : { ...had, name, was: had.was ?? was, is: "changed" };
  box.notes = box.notes.map((one) =>
    one.column === was ? { ...one, column: name } : one,
  );
  for (const one of into.links)
    if (one.from === box && one.label === was) one.label = name;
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
    to.rows.push(rowOf(named, "same"));
  const same = into.links.some(
    (one) => one.from === from && one.to === to && one.label === column,
  );
  if (!same) into.links.push({ from, to, label: column, is, runs: false });
};

const taken = (into: Reading, box: OpenBox, column: string): void => {
  const at = placeOf(box, column);
  const gone = rowOf(column, "removed");
  if (at === -1) box.rows.push(gone);
  else box.rows[at] = { ...box.rows[at]!, is: "removed" };
  box.notes = box.notes.filter((one) => one.column !== column);
  noted(box, "is made and dropped here", false, column);
  const kept = into.links.filter(
    (one) => one.from !== box || one.label !== column,
  );
  into.links.splice(0, into.links.length, ...kept);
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
  if (box.is !== "added" && box.rows[placeOf(box, name)]?.is === "removed")
    noted(box, "is dropped and made again, so its values are gone", true, name);
  put(box, rowOf(name, is, { type: typeIn(rest), key: keyIn(rest) }));
  if (mustFill)
    noted(box, "has no default, so this fails if there are rows", true, name);
  const to = REFERS.exec(rest);
  if (to !== null) refer(into, box, name, to[1]!, to[2], "added");
  return true;
};

const ruleIn = (into: Reading, box: OpenBox, written: string): boolean => {
  const found = TABLE_RULE.exec(written);
  if (found === null) return false;
  const [, kind, rest] = found as unknown as [string, string, string];
  const key = { "primary key": "PK", unique: "UQ", "foreign key": "FK" }[
    kind.toLowerCase()
  ];
  if (key === undefined) {
    if (/^like$/i.test(kind))
      put(
        box,
        rowOf(rest.trim().split(" ")[0] ?? kind, "same", {
          type: "same columns",
        }),
      );
    else if (box.is !== "added")
      noted(box, "New check that every row must pass", true);
    return true;
  }
  const columns = listed(rest);
  const alone = columns.length === 1;
  if (key !== "UQ" || alone)
    for (const name of columns) put(box, rowOf(name, "changed", { key }));
  if (key === "UQ" && box.is !== "added")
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

const altered = (box: OpenBox, written: string, now: string): void => {
  const name = nameOf(written);
  if (!isNew(box, name)) put(box, rowOf(name, "changed", { now }));
};

const IF_THERE = "(?:if exists )?";

const ACTIONS: readonly Action[] = [
  [
    whole(`add (?:column )?(if not exists )?(${WORD} .+)`),
    (into, box, [, ifMissing, column]) => {
      if (ruleIn(into, box, column!)) return true;
      const name = nameOf(COLUMN.exec(column!)?.[1] ?? "");
      const unseen = box.rows[placeOf(box, name)] === undefined;
      if (ifMissing !== undefined && unseen) box.standing.add(name);
      return columnIn(into, box, column!, "added");
    },
  ],
  [
    whole(`drop constraint ${IF_THERE}(${WORD})(?: .*)?`),
    (_into, box, [, name]) => noted(box, `Rule dropped: ${nameOf(name!)}`),
  ],
  [
    whole(`drop (?:column )?${IF_THERE}(${WORD})(?: cascade| restrict)?`),
    (into, box, [, column]) => {
      const name = nameOf(column!);
      doubted(box, name);
      if (isNew(box, name)) taken(into, box, name);
      else {
        put(box, rowOf(name, "removed"));
        into.losesData = true;
      }
    },
  ],
  [
    whole(`alter (?:column )?(${WORD}) (?:set data )?type (.+)`),
    (_into, box, [, column, written]) => {
      const name = nameOf(column!);
      const type = typeIn(written!);
      doubted(box, name);
      if (isNew(box, name)) put(box, rowOf(name, "added", { type }));
      else altered(box, column!, type);
    },
  ],
  [
    whole(`alter (?:column )?(${WORD}) set not null`),
    (_into, box, [, column]) => altered(box, column!, "required"),
  ],
  [
    whole(`alter (?:column )?(${WORD}) drop not null`),
    (_into, box, [, column]) => altered(box, column!, "may be empty"),
  ],
  [
    whole(`alter (?:column )?(${WORD}) set default .+`),
    (_into, box, [, column]) => altered(box, column!, "new default"),
  ],
  [
    whole(`alter (?:column )?(${WORD}) drop default`),
    (_into, box, [, column]) => altered(box, column!, "no default"),
  ],
  [
    whole(`validate constraint (${WORD})`),
    (_into, box, [, name]) =>
      noted(box, `Every row is checked against ${nameOf(name!)}`),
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
      const schema = /^(.*\.)(?:"[^"]*"|[^."]*)$/.exec(box.name)?.[1] ?? "";
      const now = `${schema}${nameOf(name!)}`;
      doubted(box, "");
      const there = into.boxes.get(now);
      if (there !== undefined && there !== box)
        into.boxes.set(`${now} (${into.boxes.size})`, there);
      into.boxes.delete(box.name);
      into.boxes.set(now, box);
      const access = into.access.get(box.name);
      into.access.delete(box.name);
      if (access !== undefined) into.access.set(now, access);
      if (box.is !== "added") {
        box.was ??= box.name;
        box.is = "changed";
      }
      box.name = now;
    },
  ],
  [
    whole(`rename constraint (${WORD}) to (${WORD})`),
    (_into, box, [, was, now]) =>
      noted(box, `Rule ${nameOf(was!)} is now ${nameOf(now!)}`),
  ],
  [
    whole(`rename (?:column )?(${WORD}) to (${WORD})`),
    (into, box, [, was, now]) => renamed(into, box, nameOf(was!), nameOf(now!)),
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

const SECURED = /^(enable|force|disable) row level security$/i;

const accessTo = (into: Reading, table: string): OpenAccess => {
  const had = into.access.get(table) ?? { security: "", rules: [] };
  into.access.set(table, had);
  return had;
};

const accessIn = (into: Reading, written: string): OpenAccess =>
  accessTo(into, nameOf(written));

const alterTable = (into: Reading, name: string, actions: string): void => {
  const all = splitTop(actions);
  const secures = all.flatMap((one) => SECURED.exec(one)?.[1] ?? []);
  for (const how of secures)
    accessIn(into, name).security = /^disable$/i.test(how)
      ? "turned off"
      : "turned on";
  const others = all.filter((one) => !SECURED.test(one));
  if (others.length === 0) return;
  const box = boxIn(into, TABLE, name);
  for (const one of others)
    if (!act(into, box, [...RENAMES, ...ACTIONS], one)) {
      box.mayStand = true;
      into.undrawn.push(labelOf(`alter table ${box.name} ${one}`));
    }
  if (box.is === "same" && box.rows.some((row) => row.is !== "same"))
    box.is = "changed";
};

const createTable = (
  into: Reading,
  ifMissing: string | undefined,
  name: string,
  rest: string,
): void => {
  const gone = into.boxes.get(nameOf(name));
  const isRemade = gone?.is === "removed" && gone.what === TABLE;
  if (isRemade) {
    into.boxes.delete(nameOf(name));
    gone.rows = [];
  }
  const box = made(into, TABLE, name, isRemade ? undefined : ifMissing);
  if (isRemade) {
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
    put(box, rowOf("columns", "same", { type: FROM_ELSEWHERE }));
};

const enumRows = (
  into: Reading,
  name: string,
  values: string,
  is: Is,
): OpenBox => {
  const box = boxIn(into, "enum", name, is);
  for (const [, said] of values.matchAll(/'((?:[^']|'')*)'/g))
    put(box, rowOf(said!.replaceAll("''", "'"), "added"));
  return box;
};

const WRITES = new RegExp(
  String.raw`\b(delete from|update|insert into) (?:only )?(?:\( ?)?(${NAME})`,
  "gi",
);

const WRITES_READ = 50;

const writes = (into: Reading, statement: string): boolean => {
  const all = [...statement.matchAll(WRITES)].filter(
    ([, , name]) => !/^(?:set|skip|nowait|of|from)$/i.test(name!),
  );
  const found = all.slice(0, WRITES_READ);
  const deletes = statement.match(/(?<!\b(?:on|for|or) )\bdelete\b/gi) ?? [];
  const isPart =
    deletes.length > all.filter(([, how]) => /^delete/i.test(how!)).length;
  if (
    isPart ||
    all.length > found.length ||
    /\bmerge into\b/i.test(statement)
  ) {
    into.undrawn.push(`part of ${labelOf(statement)}`);
    into.losesData ||= /\bdelete\b/i.test(statement);
  }
  for (const one of found) {
    const [, how, name] = one;
    const box = boxIn(into, TABLE, name!);
    const reach = reachOf(statement, one.index);
    const some = /\bwhere\b/i.test(reach) ? "some rows" : "every row";
    const replaces = /\bdo update\b/i.test(reach);
    if (/^delete/i.test(how!)) {
      noted(box, `Deletes ${some}`, true);
      into.losesData = true;
    } else if (/^update/i.test(how!))
      noted(box, `Overwrites values in ${some}`, !isSurelyNew(box));
    else
      noted(
        box,
        replaces ? "Adds rows, or overwrites ones already there" : "Adds rows",
        !isSurelyNew(box) && replaces,
      );
  }
  return found.length > 0;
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

const EVERY_ROW = "every row";

const EVERYONE = "everyone";

const conditionAfter = (rest: string, word: RegExp): string | null => {
  const found = word.exec(rest);
  return found === null
    ? null
    : (inBrackets(rest.slice(found.index + found[0].length).trim())?.trim() ??
        "a condition Tend cannot read");
};

const rowsWords = (rest: string): string => {
  const seen = conditionAfter(rest, /\busing ?(?=\()/i);
  const written = conditionAfter(rest, /\bwith check ?(?=\()/i);
  const say = (one: string): string =>
    /^\(*true\)*$/i.test(one) ? EVERY_ROW : one;
  if (seen === null) return written === null ? "" : say(written);
  return written === null || written === seen
    ? say(seen)
    : `${say(seen)}, and after a write ${say(written)}`;
};

const rolesIn = (written: string): string =>
  splitTop(written)
    .map((one) => nameOf(one.replace(/^group /i, "")))
    .map((one) => (one === "public" ? EVERYONE : one))
    .join(", ");

const operationsIn = (rights: string): readonly Operation[] =>
  /^all\b/i.test(rights)
    ? OPERATIONS
    : OPERATIONS.filter((one) =>
        splitTop(rights).some((right) =>
          new RegExp(`^${one}\\b`, "i").test(right),
        ),
      );

const UNSAID = { was: null, narrows: false, who: "", may: [], rows: "" };

const ruleAt = (access: OpenAccess, name: string) => {
  const at = access.rules.findIndex((one) => one.name === name);
  return { at, had: access.rules[at] };
};

const ruled = (into: Reading, table: string, rule: Rule): void => {
  const access = accessIn(into, table);
  const { at, had } = ruleAt(access, rule.name);
  if (had === undefined) access.rules.push(rule);
  else
    access.rules[at] = {
      ...rule,
      was: had.was,
      narrows: rule.narrows || had.narrows,
      who: rule.who || had.who,
      may: rule.may.length === 0 ? had.may : rule.may,
      rows: rule.rows || had.rows,
      is: had.is === "added" ? "added" : "changed",
    };
};

const unruled = (into: Reading, table: string, name: string): void => {
  const access = accessIn(into, table);
  const { at, had } = ruleAt(access, name);
  if (had === undefined) access.rules.push({ ...UNSAID, name, is: "removed" });
  else access.rules[at] = { ...had, is: "removed" };
};

const ruleRenamed = (
  into: Reading,
  table: string,
  was: string,
  name: string,
): void => {
  const access = accessIn(into, table);
  const { at, had } = ruleAt(access, was);
  if (had === undefined)
    access.rules.push({ ...UNSAID, name, was, is: "changed" });
  else
    access.rules[at] =
      had.is === "added"
        ? { ...had, name }
        : { ...had, name, was: had.was ?? was, is: "changed" };
};

const policyOf = (
  written: string,
  rest: string,
  is: "added" | "changed",
): Rule => {
  const head = rest.split(/\b(?:using|with check) ?\(/i)[0]!;
  const what = /\bfor (all|select|insert|update|delete)\b/i.exec(head)?.[1];
  const who = /\bto (.+)$/i.exec(head.trim())?.[1];
  const made = is === "added";
  return {
    name: nameOf(written),
    was: null,
    narrows: /\bas restrictive\b/i.test(rest),
    who: who === undefined ? (made ? EVERYONE : "") : rolesIn(who),
    may: what === undefined && !made ? [] : operationsIn(what ?? "all"),
    rows: rowsWords(rest) || (made ? EVERY_ROW : ""),
    is,
  };
};

const grantOf = (how: string, rights: string, who: string): Rule | null => {
  const may = operationsIn(rights);
  if (may.length === 0) return null;
  const columns = /\(([^)]*)\)/.exec(rights)?.[1];
  const roles = rolesIn(
    who.replace(/ (?:with grant option|cascade|restrict)\b.*$/i, ""),
  );
  const said = rights.toLowerCase().replace(/ privileges$/, "");
  return {
    ...UNSAID,
    name: `${how.toLowerCase()} ${said}`,
    who: roles,
    may,
    rows: columns === undefined ? "" : `only ${columns.trim()}`,
    is: /^grant$/i.test(how) ? "added" : "removed",
  };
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
    whole(`create (?:unlogged )?table (if not exists )?(${NAME})(.*)`),
    (into, [, ifMissing, name, rest]) =>
      createTable(into, ifMissing, name!, rest!),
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
      renamed(into, boxIn(into, "enum", name!, "changed"), was!, now!),
  ],
  [
    whole(
      `create (or replace )?(temp |temporary )?(?:recursive )?(?:materialized )?view (if not exists )?(${NAME})(?:[ (].*)?`,
    ),
    (into, [, replaces, passing, ifMissing, bare]) => {
      const name = passing === undefined ? bare : `pg_temp.${bare}`;
      if (replaces) boxIn(into, "view", name!, "changed");
      else made(into, "view", name!, ifMissing);
    },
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
      `create (sequence|schema|extension|domain|type) (if not exists )?(${NAME})(?: .*)?`,
    ),
    (into, [, what, ifMissing, name]) =>
      void made(into, DROPS[what!.toLowerCase()]!, name!, ifMissing),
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
    (into, [, name, table, rest]) =>
      ruled(into, table!, policyOf(name!, rest ?? "", "added")),
  ],
  [
    whole(`alter policy (${WORD}) on (${NAME}) rename to (${WORD})`),
    (into, [, was, table, now]) =>
      ruleRenamed(into, table!, nameOf(was!), nameOf(now!)),
  ],
  [
    whole(`alter policy (${WORD}) on (${NAME})( .*)?`),
    (into, [, name, table, rest]) =>
      ruled(into, table!, policyOf(name!, rest ?? "", "changed")),
  ],
  [
    whole(`drop policy ${IF_THERE}(${WORD}) on (${NAME})(?: .*)?`),
    (into, [, name, table]) => unruled(into, table!, nameOf(name!)),
  ],
  [
    whole(
      `(grant|revoke) (.+?) on function (${NAME})(?: ?\\(.*?\\))? (?:to|from) (.+)`,
    ),
    (into, [, how, rights, name, who]) => {
      const gives = /^grant$/i.test(how!);
      noted(
        boxIn(into, FUNCTION, name!),
        `${gives ? "Granted" : "Revoked"} ${rights!.toLowerCase()} ${gives ? "to" : "from"} ${rolesIn(who!)}`,
      );
    },
  ],
  [
    whole(`(grant|revoke) (.+?) on (?:table )?(${NAME}) (?:to|from) (.+)`),
    (into, [, how, rights, name, who]) => {
      const rule = grantOf(how!, rights!, who!);
      if (rule === null) return false;
      accessIn(into, name!).rules.push(rule);
      return true;
    },
  ],
  [
    whole(`drop (${Object.keys(DROPS).join("|")}) ${IF_THERE}(.+)`),
    (into, [, kind, names]) => {
      const what = DROPS[kind!.toLowerCase()]!;
      const cascades = / cascade$/i.test(names!);
      const bare = names!.replace(/ (?:cascade|restrict)$/i, "");
      for (const one of splitTop(bare)) {
        const box = boxIn(into, what, one.replace(/ ?\(.*$/, ""), "removed");
        if (what === TABLE) into.access.delete(box.name);
        const isUndone =
          isSurelyNew(box) &&
          !cascades &&
          !into.strays &&
          !box.notes.some((note) => note.loud);
        if (isUndone) noted(box, "Made and dropped here");
        box.is = "removed";
        box.rows = box.rows.map((row) => ({ ...row, is: "removed" }));
        if (cascades)
          noted(box, "Takes everything that depends on it with it", true);
        if (
          !isUndone &&
          (what === TABLE || (cascades && LOSES_IF_CASCADED.has(what)))
        )
          into.losesData = true;
      }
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

const STRAYS =
  /^set (?:local |session )?(?:search_path|schema)\b|\bset_config\b/i;

const LOSES_UNDRAWN =
  /^(?:truncate|drop (?:table|schema|owned|database|foreign table)|alter (?:foreign )?table\b.* drop)\b|(?<!\b(?:on|for|or|before|after|of) )\b(?:delete|merge into)\b/i;

const losesUnread = (statement: string): boolean =>
  !/^alter default privileges\b/i.test(statement) &&
  LOSES_UNDRAWN.test(statement);

const read = (into: Reading, statement: string): void => {
  if (statement.startsWith(UNREAD)) {
    into.undrawn.unshift(
      `names, comments, text or function bodies that say ${statement.slice(UNREAD.length)}`,
    );
    return;
  }
  into.strays ||= STRAYS.test(statement);
  if (statement.includes(CUT)) {
    into.undrawn.push(`the middle of ${labelOf(statement)}`);
    into.losesData ||= /^(?:with|delete)\b/i.test(statement);
  }
  for (const [shape, does] of READERS) {
    const found = shape.exec(statement);
    if (found === null) continue;
    if (does(into, found, statement) === false)
      into.undrawn.push(labelOf(statement));
    return;
  }
  if (losesUnread(statement)) {
    into.losesData = true;
    into.undrawn.unshift(labelOf(statement));
  } else into.undrawn.push(labelOf(statement));
};

const usesOfEnums = (into: Reading, boxes: readonly OpenBox[]): void => {
  const enums = boxes.filter((one) => one.what === "enum");
  for (const from of boxes.filter((one) => one.what === TABLE))
    for (const row of from.rows)
      for (const to of enums)
        if (
          [row.type, ...row.now.split(", ")].some(
            (type) => type.toLowerCase() === to.name,
          )
        )
          into.links.push({
            from,
            to,
            label: row.name,
            is: from.is === "same" || row.is !== "same" ? row.is : from.is,
            runs: true,
          });
};

const isBackAsItWas = ({ what, is, was, rows }: OpenBox): boolean =>
  what === TABLE &&
  is === "changed" &&
  was === null &&
  rows.every((row) => row.is === "same");

export const schemaDiff = (statements: readonly string[]): SchemaDiff => {
  const into: Reading = {
    boxes: new Map(),
    links: [],
    access: new Map(),
    undrawn: [],
    losesData: false,
    strays: false,
  };
  statements.forEach((one) => read(into, one));
  const boxes = [...new Set(into.boxes.values())];
  for (const box of boxes) if (isBackAsItWas(box)) box.is = "same";
  usesOfEnums(into, boxes);
  for (const [table, one] of into.access)
    if (one.security === "" && one.rules.length === 0)
      into.access.delete(table);
  if (into.access.size > 0)
    for (const box of boxes)
      if (box.what === TABLE && box.is === "added") {
        const access = accessTo(into, box.name);
        access.security ||= "off";
      }
  return {
    boxes,
    links: into.links.flatMap(({ from, to, ...link }) =>
      boxes.includes(from) && boxes.includes(to)
        ? [{ ...link, from: boxes.indexOf(from), to: boxes.indexOf(to) }]
        : [],
    ),
    access: [...into.access].map(([table, one]) => ({ table, ...one })),
    undrawn: into.undrawn,
    losesData: into.losesData,
  };
};
