import {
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

const ROWS = 24;

const BOXES = 40;

const LINKS = 80;

const PINS = 16;

const PIN_WORDS = 24;

const UNDRAWN = 12;

const WORD_CHARS = 40;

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

const REST: Row = {
  name: "other columns",
  type: "unchanged",
  key: "",
  is: "same",
};

const untouchedFirst = (rows: readonly Row[]): readonly Row[] => [
  ...rows.filter((one) => one.is === "same"),
  ...rows.filter((one) => one.is !== "same"),
];

const rowsOf = ({ what, is, rows }: Box): readonly Row[] => {
  if (what === "enum")
    return is === "changed"
      ? [...rows, { ...REST, name: "other values" }]
      : rows.length === 0
        ? [{ name: "values", type: "", key: "", is }]
        : rows;
  if (is === "added")
    return rows.length === 0
      ? [{ name: "no columns", type: "", key: "", is: "same" }]
      : rows;
  if (is === "removed")
    return rows.length === 0
      ? [{ name: "all columns and rows", type: "", key: "", is }]
      : rows;
  return rows.length === 0
    ? [{ ...REST, name: "columns" }]
    : [...untouchedFirst(rows), REST];
};

const fitting = (rows: readonly Row[]): readonly Row[] => {
  if (rows.length <= ROWS) return rows;
  const over = rows.slice(ROWS - 1);
  return [
    ...rows.slice(0, ROWS - 1),
    {
      name: `+${over.length} more`,
      type: "",
      key: "",
      is: over.find((one) => one.is !== "same")?.is ?? "same",
    },
  ];
};

const written = (value: unknown): string => JSON.stringify(value);

const idOf = (at: number): string => `t${at}`;

const boxText = (box: Box, at: number): string => {
  const title = clipped(box.name, 8);
  if (!isListed(box))
    return `Node(${written(idOf(at))}, ${written(title)}, ${written([box.what])}, "", ${written(box.is)})`;
  const rows = fitting(rowsOf(box)).map(({ name, type, key, is }) => [
    clipped(name, 4),
    type === "" ? "" : clipped(type, 4),
    key.split(" ").slice(0, 2).join(" "),
    ...(is === "same" || box.is === "removed" ? [] : [is]),
  ]);
  return `Entity(${written(idOf(at))}, ${written(title)}, ${written(rows)}, ${written(box.what === "enum" ? "enum" : "")}, ${written(box.is)})`;
};

const counted = (all: readonly string[]): readonly string[] =>
  [...new Set(all)].map((one) => {
    const times = all.filter((other) => other === one).length;
    return times === 1 ? one : `${one} ×${times}`;
  });

const wordsIn = (said: string): number => said.split(/\s+/).length;

const notesOf = (notes: readonly Note[], loud: boolean): readonly string[] =>
  counted(
    notes
      .filter((one) => one.loud === loud)
      .map((one) => clipped(one.says, PIN_WORDS - 1)),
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

const ruleLine = ({ name, who, may, rows, is }: Rule): string =>
  `    ${MARK[is]}${[
    name,
    who === "" ? "" : `to ${who}`,
    may.length === 0 ? "" : `(${may.join(", ")})`,
    rows === "" ? "" : `on ${rows}`,
  ]
    .filter(Boolean)
    .join(" ")}`;

const accessLines = ({ table, security, rules }: Access): readonly string[] => [
  `access to ${table}${security === "" ? "" : `, row security ${security}`}:`,
  ...rules.map(ruleLine),
];

const named = (name: string): string => (name.trim() === "" ? "…" : name);

const accessText = (access: readonly Access[]): string =>
  `Policies(${written(
    access.map(({ table, security, rules }) => [
      named(table),
      security,
      rules.map(({ name, who, may, rows, is }) => [
        named(name),
        who,
        may,
        rows,
        is,
      ]),
    ]),
  )})`;

const linesOf = ({
  boxes,
  links,
  access,
  undrawn,
}: SchemaDiff): readonly string[] => [
  ...boxes.flatMap((box) => [
    `${MARK[box.is]}${box.what} ${box.name}${box.rows.length === 0 ? "" : ":"}`,
    ...box.rows.map(
      ({ name, type, key, is }) =>
        `    ${[`${MARK[is]}${name}`, type, key].filter(Boolean).join(" ")}`,
    ),
    ...counted(box.notes.map((one) => one.says)).map((one) => `    ! ${one}`),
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

export const isSql = (path: string): boolean =>
  path.toLowerCase().endsWith(".sql");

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
  const shown = order.slice(0, BOXES).map((at) => diff.boxes[at]!);
  const placeOf = (at: number): number => shown.indexOf(diff.boxes[at]!);
  const links = diff.links
    .map((one) => ({ ...one, from: placeOf(one.from), to: placeOf(one.to) }))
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
      .map((at) => `${diff.boxes[at]!.what} ${diff.boxes[at]!.name}`),
    ...links
      .slice(LINKS)
      .map(({ from, to }) => `${shown[from]!.name} → ${shown[to]!.name}`),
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
    lines: [
      `Schema change in ${files.map((one) => one.path).join(", ")}:`,
      ...linesOf(diff),
      ...unread.map((one) => `Not drawn: ${one}`),
    ],
  };
};
