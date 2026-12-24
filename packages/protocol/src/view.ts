import { message, variants, type MessageOf } from "./message";
import {
  at,
  decodeWith,
  filledSince,
  flag,
  isRecord,
  json,
  keptSince,
  lazy,
  list,
  NAMED,
  nullable,
  refined,
  shaped,
  shapeNamed,
  struct,
  text,
  union,
  whole,
  words,
  type At,
  type Decoder,
  type Schemed,
  type Shaped,
  type Json,
} from "./decode";
import { CallId, PageId, RegionId, TendyId, ToolkitId } from "./ids";
import { settingFields, type Setting } from "./settings";
import { workState, type WorkState } from "./state";

export type Tone = "calm" | "amber" | "red";

export type PressGlyph = "trash" | "play" | "on" | "off";

export type Press = {
  readonly label: string;
  readonly tool: string;
  readonly input: Json;
  readonly open: readonly string[];
  readonly glyph: PressGlyph | null;
};

const pressNow = filledSince(
  { open: [] },
  struct<Press>({
    label: text,
    tool: text,
    input: json,
    open: list(text),
    glyph: nullable(words<PressGlyph>(["trash", "play", "on", "off"])),
  }),
);

const keptAsAction = (value: unknown): unknown => {
  if (
    !isRecord(value) ||
    !Object.hasOwn(value, "action") ||
    Object.hasOwn(value, "tool")
  )
    return value;
  const { action, ...rest } = value;
  return { ...rest, tool: action };
};

export const press: Shaped<Press> = keptSince(
  "action read as tool",
  pressNow,
  (value, where, refuse) => pressNow.decode(keptAsAction(value), where, refuse),
);

export type FieldTakes = MessageOf<typeof fieldTakes>;
export const fieldTakes = variants({
  text: {},
  number: {},
  toggle: {},
  choice: { of: list(json) },
  json: {},
});

export type InputField = MessageOf<typeof inputField>;
export const inputField = message({
  name: text,
  required: flag,
  says: nullable(text),
  takes: fieldTakes,
});

export type Maker =
  | { readonly kind: "tendy"; readonly tendy: TendyId }
  | { readonly kind: "toolkit"; readonly toolkit: ToolkitId }
  | { readonly kind: "unknown" };

export const maker = union<Maker>({
  tendy: { tendy: TendyId },
  toolkit: { toolkit: ToolkitId },
  unknown: {},
});

export const isToolkitCard = (region: string, made: Maker): boolean =>
  made.kind === "toolkit" && made.toolkit === region;

const UNKNOWN_MAKER: Maker = { kind: "unknown" };

type DrawnFromBefore = {
  <T>(codec: Shaped<T>): Shaped<T>;
  <T>(codec: Decoder<T>): Decoder<T>;
};

export const drawnFromBefore = (<T>(codec: Decoder<T>): Decoder<T> =>
  filledSince({ made: UNKNOWN_MAKER, at: null }, codec)) as DrawnFromBefore;

export type Pressed = {
  readonly label: string;
  readonly tool: string;
  readonly input: Json;
  readonly region: RegionId;
  readonly drawnBy: Maker;
  readonly at: At;
};

export const pressed = struct<Pressed>({
  label: text,
  tool: text,
  input: json,
  region: RegionId,
  drawnBy: maker,
  at,
});

export type PressEnded =
  | { readonly kind: "ran" }
  | { readonly kind: "refused"; readonly words: string }
  | { readonly kind: "waits"; readonly waitsFor: string };

export const pressEnded = union<PressEnded>({
  ran: {},
  refused: { words: text },
  waits: { waitsFor: text },
});

export type PressKept = {
  readonly pressed: Pressed;
  readonly ended: PressEnded;
};

export const pressKept = struct<PressKept>({ pressed, ended: pressEnded });

export type Subject =
  | { readonly kind: "home" }
  | { readonly kind: "tendy"; readonly tendy: TendyId }
  | { readonly kind: "settings" }
  | { readonly kind: "archive" }
  | { readonly kind: "health" }
  | { readonly kind: "kit" }
  | { readonly kind: "terminal"; readonly tendy: TendyId };

export const subject = union<Subject>({
  home: {},
  tendy: { tendy: TendyId },
  settings: {},
  archive: {},
  health: {},
  kit: {},
  terminal: { tendy: TendyId },
});

export type GridColumn = {
  readonly label: string;
  readonly beside: readonly View[];
};

export type GridRow = {
  readonly header: string;
  readonly beside: readonly View[];
  readonly cells: readonly View[];
  readonly press: Press | null;
  readonly menu: readonly Press[];
};

export type View =
  | { readonly kind: "stack"; readonly items: readonly View[] }
  | { readonly kind: "row"; readonly items: readonly View[] }
  | { readonly kind: "card"; readonly items: readonly View[] }
  | { readonly kind: "heading"; readonly text: string; readonly level: number }
  | { readonly kind: "prose"; readonly markdown: string }
  | { readonly kind: "list"; readonly items: readonly View[] }
  | { readonly kind: "chip"; readonly state: WorkState }
  | { readonly kind: "face"; readonly tendy: TendyId }
  | {
      readonly kind: "grid";
      readonly columns: readonly GridColumn[];
      readonly rows: readonly GridRow[];
    }
  | { readonly kind: "ask"; readonly from: TendyId; readonly ask: CallId }
  | {
      readonly kind: "note";
      readonly by: string;
      readonly at: At;
      readonly text: string;
    }
  | { readonly kind: "progress"; readonly value: number; readonly max: number }
  | { readonly kind: "conversation"; readonly tendy: TendyId }
  | { readonly kind: "desk"; readonly tendy: TendyId }
  | ({ readonly kind: "setting" } & Setting)
  | ({ readonly kind: "press" } & Press)
  | { readonly kind: "timeLeft"; readonly startedAt: At; readonly ms: number }
  | {
      readonly kind: "opens";
      readonly label: string;
      readonly subject: Subject;
    }
  | { readonly kind: "page"; readonly tendy: TendyId; readonly page: PageId }
  | { readonly kind: "word"; readonly words: string; readonly tone: Tone }
  | { readonly kind: "unknown"; readonly value: Json };

type Entry<K extends View["kind"]> = Omit<
  Extract<View, { readonly kind: K }>,
  "kind"
>;

const views = list(lazy("view", () => nestedView));

const ENTRIES: { readonly [K in View["kind"]]: Shaped<Entry<K>> } = {
  stack: struct({ items: views }),
  row: struct({ items: views }),
  card: struct({ items: views }),
  heading: struct({ text, level: whole }),
  prose: struct({ markdown: text }),
  list: struct({ items: views }),
  chip: struct({ state: workState }),
  face: struct({ tendy: TendyId }),
  grid: struct({
    columns: list(struct<GridColumn>({ label: text, beside: views })),
    rows: list(
      struct<GridRow>({
        header: text,
        beside: views,
        cells: views,
        press: nullable(press),
        menu: list(press),
      }),
    ),
  }),
  ask: struct({ from: TendyId, ask: CallId }),
  note: struct({ by: text, at, text }),
  progress: struct({ value: whole, max: whole }),
  conversation: struct({ tendy: TendyId }),
  desk: struct({ tendy: TendyId }),
  setting: struct(settingFields),
  press,
  timeLeft: struct({ startedAt: at, ms: whole }),
  opens: struct({ label: text, subject }),
  page: struct({ tendy: TendyId, page: PageId }),
  word: struct({ words: text, tone: words<Tone>(["calm", "amber", "red"]) }),
  unknown: struct({ value: json }),
};

const isKnown = (kind: unknown): kind is View["kind"] =>
  typeof kind === "string" && Object.hasOwn(ENTRIES, kind);

export const VIEW_DEPTH = 16;

const DEEPER = `a view nested more than ${VIEW_DEPTH} views deep, which the board does not read`;

const rawList = (value: unknown): readonly unknown[] =>
  Array.isArray(value) ? value : [];

const rawField = (value: unknown, field: string): unknown =>
  isRecord(value) ? value[field] : undefined;

const nestedIn = (value: unknown): readonly unknown[] => [
  ...rawList(rawField(value, "items")),
  ...rawList(rawField(value, "columns")).flatMap((column) =>
    rawList(rawField(column, "beside")),
  ),
  ...rawList(rawField(value, "rows")).flatMap((row) => [
    ...rawList(rawField(row, "beside")),
    ...rawList(rawField(row, "cells")),
  ]),
];

export const viewTooDeep = (value: unknown): boolean => {
  let level: readonly unknown[] = [value];
  for (let depth = 1; depth <= VIEW_DEPTH && level.length > 0; depth += 1)
    level = level.flatMap(nestedIn);
  return level.length > 0;
};

const decodeNested = (value: unknown): View => {
  const raw: Json =
    decodeWith(json, value).kind === "decoded" ? (value as Json) : null;
  const unknown: View = { kind: "unknown", value: raw };
  if (!isRecord(value) || !isKnown(value.kind)) return unknown;
  const { kind, ...rest } = value;
  const entry = decodeWith(ENTRIES[kind] as Shaped<object>, rest);
  return entry.kind === "decoded"
    ? ({ kind, ...entry.value } as View)
    : unknown;
};

const nestedView: Shaped<View> = shaped({ [NAMED]: "view" }, (value) =>
  decodeNested(value),
);

export const decodeView = (value: unknown): View =>
  viewTooDeep(value) ? { kind: "unknown", value: DEEPER } : decodeNested(value);

export const view: Shaped<View> = shapeNamed(
  "view",
  shaped(
    {
      kinds: Object.fromEntries(
        Object.entries(ENTRIES).map(([kind, entry]) => [kind, entry.shape]),
      ),
      otherwise: "unknown",
    },
    (value) => decodeView(value),
  ),
);

const within = (drawn: View): readonly View[] => {
  if (
    drawn.kind === "stack" ||
    drawn.kind === "row" ||
    drawn.kind === "card" ||
    drawn.kind === "list"
  )
    return drawn.items;
  if (drawn.kind === "grid")
    return [
      ...drawn.columns.flatMap((column) => column.beside),
      ...drawn.rows.flatMap((row) => [...row.beside, ...row.cells]),
    ];
  return [];
};

export const unreadIn = (drawn: View): readonly Json[] =>
  drawn.kind === "unknown" ? [drawn.value] : within(drawn).flatMap(unreadIn);

export const DRAWN_KINDS = [
  "stack",
  "row",
  "card",
  "heading",
  "prose",
  "list",
  "word",
  "note",
  "chip",
  "progress",
  "timeLeft",
  "opens",
  "press",
  "grid",
] as const satisfies readonly View["kind"][];

export type DrawnKind = (typeof DRAWN_KINDS)[number];

export type UndrawnKind = Exclude<View["kind"], DrawnKind>;

export type DrawnView = Extract<View, { readonly kind: DrawnKind }>;

export const isDrawn = (drawn: View): drawn is DrawnView =>
  (DRAWN_KINDS as readonly string[]).includes(drawn.kind);

export const undrawnIn = (drawn: View): readonly UndrawnKind[] =>
  isDrawn(drawn) ? within(drawn).flatMap(undrawnIn) : [drawn.kind];

const DRAWN_WORDS = `${DRAWN_KINDS.slice(0, -1).join(", ")} and ${DRAWN_KINDS.at(-1)}`;

const viewsIn = (drawn: View): readonly View[] => [
  drawn,
  ...within(drawn).flatMap(viewsIn),
];

const progressWords = (drawn: View): readonly string[] => {
  if (drawn.kind !== "progress") return [];
  if (drawn.max === 0)
    return [
      "a progress's max is 0, and a progress counts toward a max above 0",
    ];
  return drawn.value > drawn.max
    ? [
        `a progress at ${drawn.value} of ${drawn.max} is past its max, and a progress's value is at most its max`,
      ]
    : [];
};

export const progressRefusal = (drawn: View): string | null =>
  viewsIn(drawn).flatMap(progressWords)[0] ?? null;

const PAGE_DRAWN =
  "the view is a page, and a page is not drawn as a view: a toolkit puts it up with tend.page, an agent with board.page";

const heldWords = (kind: UndrawnKind): string =>
  kind === "unknown"
    ? "a view the board does not read"
    : `a view of kind ${kind}, which the board does not draw inside a view`;

export const undrawnRefusal = (drawn: View): string | null => {
  if (drawn.kind === "page") return PAGE_DRAWN;
  const [first] = undrawnIn(drawn);
  return first === undefined
    ? null
    : `the view holds ${heldWords(first)}; the kinds it draws are ${DRAWN_WORDS}`;
};

const rowPresses = (row: GridRow): readonly Press[] => [
  ...row.beside.flatMap(pressesOf),
  ...row.cells.flatMap(pressesOf),
  ...(row.press === null ? [] : [row.press]),
  ...row.menu,
];

export const pressesOf = (drawn: View): readonly Press[] => {
  if (drawn.kind === "press")
    return [
      {
        label: drawn.label,
        tool: drawn.tool,
        input: drawn.input,
        open: drawn.open,
        glyph: drawn.glyph,
      },
    ];
  if (
    drawn.kind === "stack" ||
    drawn.kind === "row" ||
    drawn.kind === "card" ||
    drawn.kind === "list"
  )
    return drawn.items.flatMap(pressesOf);
  if (drawn.kind === "grid")
    return [
      ...drawn.columns.flatMap((column) => column.beside.flatMap(pressesOf)),
      ...drawn.rows.flatMap(rowPresses),
    ];
  return [];
};

export type PageFile = {
  readonly kind: "file";
  readonly name: string;
  readonly hash: string;
  readonly bytes: number;
  readonly width: number;
  readonly height: number;
};

export type PageBody =
  | { readonly kind: "html"; readonly html: string }
  | { readonly kind: "markdown"; readonly markdown: string }
  | {
      readonly kind: "scripted";
      readonly html: string;
      readonly presses: readonly Press[];
      readonly tells: boolean;
    }
  | PageFile;

export type PageGiven =
  | Exclude<PageBody, PageFile>
  | {
      readonly kind: "file";
      readonly file: string;
      readonly width: number;
      readonly height: number;
    };

export const PAGE_WINDOW_MOST = 8192;

const sideChecked = refined(whole, (pixels) =>
  pixels > 0 && pixels <= PAGE_WINDOW_MOST
    ? null
    : `a page's window is 1 to ${PAGE_WINDOW_MOST} pixels each way`,
);

export const pageSide: Schemed<number> = {
  decode: sideChecked.decode,
  schema: { type: "integer", minimum: 1, maximum: PAGE_WINDOW_MOST },
  shape: sideChecked.shape,
};

const WORDS_BODIES = {
  html: { html: text },
  markdown: { markdown: text },
} as const;

const FILE_BODY = {
  name: text,
  hash: text,
  bytes: whole,
  width: pageSide,
  height: pageSide,
} as const;

const SCRIPTED_BODY = {
  html: text,
  presses: list(press),
  tells: flag,
} as const;

export const pageBody = union<PageBody>({
  ...WORDS_BODIES,
  scripted: SCRIPTED_BODY,
  file: FILE_BODY,
});

export const pageGiven = union<PageGiven>({
  ...WORDS_BODIES,
  scripted: SCRIPTED_BODY,
  file: { file: text, width: pageSide, height: pageSide },
});

export type CrossedBody = Exclude<PageBody, { readonly kind: "scripted" }>;

export const crossedBody = union<CrossedBody>({
  ...WORDS_BODIES,
  file: FILE_BODY,
});

export type PageFormat = Exclude<PageBody["kind"], "file">;

export const pageFormat = words<PageFormat>(["html", "markdown", "scripted"]);

export const formatOf = (body: {
  readonly kind: PageBody["kind"];
}): PageFormat => (body.kind === "file" ? "scripted" : body.kind);

export type Fill = MessageOf<typeof fill>;
export const fill = variants({
  view: { view },
  page: { page: PageId, body: pageBody },
});
