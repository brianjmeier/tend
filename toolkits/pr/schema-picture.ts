import {
  rowOf,
  schemaDiff,
  type Access,
  type Box,
  type Is,
  type Link,
  type Note,
  type Row,
  type Rule,
  type SchemaDiff,
} from "./schema-diff";
import { clipped as clippedTo, inOneLine } from "./send";

const ROWS = 24;

const BOXES = 40;

const LINKS = 80;

const PINS = 16;

const PIN_WORDS = 24;

const UNDRAWN = 12;

const ACCESS_TABLES = 20;

const RULES = 20;

const LINES = 300;

const WORD_CHARS = 40;

const LINE_CHARS = 300;

const inLine = (said: string): string => clippedTo(inOneLine(said), LINE_CHARS);

const clipped = (said: string, most: number): string => {
  const words = said.split(/\s+/).filter((word) => word !== "");
  const kept = words
    .slice(0, most)
    .map((word) =>
      word.length > WORD_CHARS ? `${word.slice(0, WORD_CHARS - 1)}…` : word,
    );
  const last = kept.at(-1);
  if (last === undefined) return "…";
  if (words.length <= most) return kept.join(" ");
  const cut = last.endsWith("…") ? last : `${last.slice(0, WORD_CHARS - 1)}…`;
  return [...kept.slice(0, -1), cut].join(" ");
};

const isListed = ({ what }: Box): boolean =>
  what === "table" || what === "enum";

const restOf = (name: string): Row =>
  rowOf(name, "same", { type: "unchanged" });

const titleOf = ({ name, was }: Pick<Row, "name" | "was">): string =>
  was === null ? name : `${was} → ${name}`;

const typeOf = ({ type, now, was }: Row): string => {
  if (now !== "") return `${type} → ${now}`.trim();
  return type === "" && was !== null ? "renamed" : type;
};

const noteOf = ({ says, column }: Note): string =>
  column === null ? says : `${column} ${says}`;

const ruleTitle = (rule: Rule): string =>
  `${titleOf(rule)}${rule.narrows ? " (narrows the others)" : ""}`;

const untouchedFirst = (rows: readonly Row[]): readonly Row[] => [
  ...rows.filter((one) => one.is === "same"),
  ...rows.filter((one) => one.is !== "same"),
];

const orSaying = (rows: readonly Row[], blank: Row): readonly Row[] =>
  rows.length === 0 ? [blank] : rows;

const rowsOf = ({ what, is, rows }: Box): readonly Row[] => {
  if (what === "enum")
    return is === "changed"
      ? [...rows, restOf("other values")]
      : orSaying(rows, rowOf("values", is));
  if (is === "added") return orSaying(rows, rowOf("no columns", "same"));
  if (is === "removed")
    return orSaying(rows, rowOf("all columns and rows", is));
  return rows.length === 0
    ? [restOf("columns")]
    : [...untouchedFirst(rows), restOf("other columns")];
};

const fitting = (rows: readonly Row[]): readonly Row[] => {
  if (rows.length <= ROWS) return rows;
  const over = rows.slice(ROWS - 1);
  return [
    ...rows.slice(0, ROWS - 1),
    rowOf(
      `+${over.length} more`,
      over.find((one) => one.is !== "same")?.is ?? "same",
    ),
  ];
};

const written = (value: unknown): string => JSON.stringify(value);

const idOf = (at: number): string => `t${at}`;

const boxText = (box: Box, at: number): string => {
  const title = clipped(titleOf(box), 8);
  if (!isListed(box))
    return `Node(${written(idOf(at))}, ${written(title)}, ${written([box.what])}, "", ${written(box.is)})`;
  const rows = fitting(rowsOf(box)).map((row) => {
    const type = typeOf(row);
    return [
      clipped(titleOf(row), 4),
      type === "" ? "" : clipped(type, 4),
      row.key.split(" ").slice(0, 2).join(" "),
      ...(row.is === "same" || box.is === "removed" ? [] : [row.is]),
    ];
  });
  return `Entity(${written(idOf(at))}, ${written(title)}, ${written(rows)}, ${written(box.what === "enum" ? "enum" : "")}, ${written(box.is)})`;
};

const counted = (all: readonly string[]): readonly string[] => {
  const times = new Map<string, number>();
  for (const one of all) times.set(one, (times.get(one) ?? 0) + 1);
  return [...times].map(([one, count]) =>
    count === 1 ? one : `${one} ×${count}`,
  );
};

const wordsIn = (said: string): number => said.split(/\s+/).length;

const notesOf = (notes: readonly Note[], loud: boolean): readonly string[] =>
  counted(
    notes
      .filter((one) => one.loud === loud)
      .map((one) => clipped(noteOf(one), PIN_WORDS - 1)),
  ).reduce<readonly string[]>((pins, one) => {
    const last = pins.at(-1);
    return last !== undefined && wordsIn(`${last} · ${one}`) <= PIN_WORDS
      ? [...pins.slice(0, -1), `${last} · ${one}`]
      : [...pins, clipped(one, PIN_WORDS)];
  }, []);

type PinOn = {
  readonly at: number;
  readonly says: string;
  readonly loud: boolean;
};

const pinsOf = (boxes: readonly Box[]): readonly PinOn[] =>
  [true, false].flatMap((loud) =>
    boxes.flatMap((box, at) =>
      notesOf(box.notes, loud).map((says) => ({ at, says, loud })),
    ),
  );

const pinText = ({ at, says, loud }: PinOn, mark: number): string =>
  `Pin(${written(idOf(at))}, ${written(loud ? "!" : String(mark))}, ${written(says)}, ${loud ? '"warn"' : '"plain"'})`;

const sameLink = (one: Link, other: Link): boolean =>
  one.from === other.from && one.to === other.to && one.label === other.label;

const byChange = (boxes: readonly Box[]): readonly number[] => {
  const all = boxes.map((_, at) => at);
  return [
    ...all.filter((at) => boxes[at]!.is !== "same"),
    ...all.filter((at) => boxes[at]!.is === "same"),
  ];
};

const withinLines = (lines: readonly string[]): readonly string[] =>
  lines.length <= LINES
    ? lines
    : [...lines.slice(0, LINES), `… and ${lines.length - LINES} more lines`];

const listOf = (all: readonly string[]): readonly string[] =>
  all.length <= UNDRAWN
    ? all
    : [
        ...all.slice(0, UNDRAWN - 1),
        `${all.length - UNDRAWN + 1} more statements`,
      ];

const riskOf = (
  { losesData }: SchemaDiff,
  onlyAdds: boolean,
): "adds" | "changes" | "removes" => {
  if (onlyAdds) return "adds";
  return losesData ? "removes" : "changes";
};

const MARK: Readonly<Record<Is, string>> = {
  same: "",
  added: "+ ",
  removed: "- ",
  changed: "~ ",
};

const ruleLine = (rule: Rule): string =>
  `    ${MARK[rule.is]}${[
    ruleTitle(rule),
    rule.who === ""
      ? ""
      : `${/^revoke /.test(rule.name) ? "from" : "to"} ${rule.who}`,
    rule.may.length === 0 ? "" : `(${rule.may.join(", ")})`,
    rule.rows === "" ? "" : `on ${rule.rows}`,
  ]
    .filter(Boolean)
    .join(" ")}`;

const accessLines = ({ table, security, rules }: Access): readonly string[] => [
  `access to ${table}${security === "" ? "" : `, row security ${security}`}:`,
  ...rules.map(ruleLine),
];

const named = (name: string): string => (name.trim() === "" ? "…" : name);

const rulesText = (rules: readonly Rule[]) => [
  ...rules
    .slice(0, RULES)
    .map((rule) => [
      inLine(named(ruleTitle(rule))),
      inLine(rule.who),
      rule.may,
      inLine(rule.rows),
      rule.is,
    ]),
  ...(rules.length <= RULES
    ? []
    : [[`+${rules.length - RULES} more`, "", [], "", "same"]]),
];

const accessText = (access: readonly Access[]): string =>
  `Policies(${written(
    access
      .slice(0, ACCESS_TABLES)
      .map(({ table, security, rules }) => [
        inLine(named(table)),
        security,
        rulesText(rules),
      ]),
  )})`;

const linesOf = ({
  boxes,
  links,
  access,
  undrawn,
}: SchemaDiff): readonly string[] => [
  ...boxes.flatMap((box) => [
    `${MARK[box.is]}${box.what} ${titleOf(box)}${box.rows.length === 0 ? "" : ":"}`,
    ...box.rows.map(
      (row) =>
        `    ${[`${MARK[row.is]}${titleOf(row)}`, typeOf(row), row.key].filter(Boolean).join(" ")}`,
    ),
    ...counted(box.notes.map(noteOf)).map((one) => `    ! ${one}`),
  ]),
  ...links.map(
    ({ from, to, label, is }) =>
      `${MARK[is]}${boxes[from]!.name} → ${boxes[to]!.name} (${label})`,
  ),
  ...access.flatMap(accessLines),
  ...counted(undrawn).map((one) => `Not drawn: ${one}`),
];

export type SchemaFile = {
  readonly path: string;
  readonly statements: readonly string[] | null;
  readonly onlyAdds: boolean;
};

export type SchemaPicture = {
  readonly visual: string | null;
  readonly policies: string | null;
  readonly lines: readonly string[];
};

const nameOf = (files: readonly SchemaFile[]): string =>
  files.length === 1
    ? files[0]!.path.split("/").at(-1)!
    : `${files.length} migrations`;

export const schemaPicture = (files: readonly SchemaFile[]): SchemaPicture => {
  const diff = schemaDiff(files.flatMap((one) => one.statements ?? []));
  const unread = files
    .filter((one) => one.statements === null)
    .map((one) => `${one.path}, not a new file Tend can read whole`);
  const order = byChange(diff.boxes);

  const placed = order.slice(0, BOXES);
  const shown = placed.map((at) => diff.boxes[at]!);
  const links = diff.links
    .map((one) => ({
      ...one,
      from: placed.indexOf(one.from),
      to: placed.indexOf(one.to),
    }))
    .filter((one) => one.from !== -1 && one.to !== -1)
    .map((one) => ({
      ...one,
      label: one.label === "" ? "" : clipped(one.label, 4),
    }))
    .filter(
      (one, at, all) => all.findIndex((other) => sameLink(one, other)) === at,
    );
  const pins = pinsOf(shown);
  const left = [
    ...unread,
    ...diff.undrawn,
    ...order
      .slice(BOXES)
      .map((at) => `${diff.boxes[at]!.what} ${titleOf(diff.boxes[at]!)}`),
    ...links
      .slice(LINKS)
      .map(({ from, to }) => `${shown[from]!.name} → ${shown[to]!.name}`),
    ...diff.access.slice(ACCESS_TABLES).map((one) => `access to ${one.table}`),
    ...pins.slice(PINS).map(({ at, says }) => `${shown[at]!.name}: ${says}`),
  ];
  const children = [
    ...shown.map(boxText),
    ...links
      .slice(0, LINKS)
      .map(
        ({ from, to, label, is, runs }) =>
          `Edge(${written(idOf(from))}, ${written(idOf(to))}, ${written(label)}, ${runs ? '"dashed"' : '"solid"'}, "", ${written(is)})`,
      ),
    ...pins.slice(0, PINS).map((one, at) => pinText(one, at + 1)),
  ];
  const undrawn = listOf(counted(left));
  const nothing = children.length === 0 && undrawn.length === 0;
  return {
    visual:
      nothing && diff.access.length > 0
        ? null
        : `Migration(${written(nameOf(files))}, ${written(
            riskOf(
              diff,
              files.every((one) => one.onlyAdds),
            ),
          )}, ${written(nothing ? ["no statement that changes the schema"] : undrawn)}, [${children.join(", ")}])`,
    policies: diff.access.length === 0 ? null : accessText(diff.access),
    lines: withinLines(
      [
        `Schema change in ${files.map((one) => one.path).join(", ")}:`,
        ...unread.map((one) => `Not drawn: ${one}`),
        ...linesOf(diff),
      ].map(inLine),
    ),
  };
};
