import {
  filledInput,
  inputFieldsOf,
  isDrawn,
  unseenEscaped,
  type DrawnKind,
  type DrawnView,
  type GridRow,
  type InputField,
  type Json,
  type Press,
  type PressGlyph,
  type RegionId,
  type Subject,
  type UndrawnKind,
  type View,
} from "../../protocol/src/index";

export const SHORT_INPUT = 80;

export const VALUE_CHARS = 24;

export type RunsShown = "open" | "folded";

export type Runs = {
  readonly line: string;
  readonly whole: string | null;
  readonly shown: RunsShown;
};

export type PressShown = {
  readonly at: number;
  readonly label: string;
  readonly glyph: PressGlyph | null;
  readonly tool: string;
  readonly input: Json;
  readonly runs: Runs;
  readonly open: readonly string[];
};

export type GridHead = {
  readonly label: string;
  readonly beside: readonly Piece[];
};

export type GridLine = {
  readonly header: string;
  readonly beside: readonly Piece[];
  readonly cells: readonly (readonly Piece[])[];
  readonly press: PressShown | null;
  readonly menu: readonly PressShown[];
};

export type Leaf = Extract<
  View,
  {
    readonly kind: Exclude<
      DrawnKind,
      "stack" | "row" | "card" | "list" | "press" | "grid"
    >;
  }
>;

export type Piece =
  | Leaf
  | { readonly kind: "card"; readonly pieces: readonly Piece[] }
  | { readonly kind: "row"; readonly items: readonly (readonly Piece[])[] }
  | { readonly kind: "list"; readonly items: readonly (readonly Piece[])[] }
  | { readonly kind: "press"; readonly press: PressShown }
  | { readonly kind: "presses"; readonly presses: readonly PressShown[] }
  | {
      readonly kind: "grid";
      readonly heads: readonly GridHead[];
      readonly lines: readonly GridLine[];
    }
  | { readonly kind: "undrawn"; readonly undrawn: UndrawnKind };

export type PressedOn = { readonly board: Subject; readonly region: RegionId };

const isEmpty = (input: Json): boolean => {
  const fields = inputFieldsOf(input);
  return (
    input === null || (fields !== null && Object.keys(fields).length === 0)
  );
};

const cut = (words: string, chars: number): string =>
  words.length <= chars
    ? words
    : `${words.slice(0, chars - 1)}…(${words.length - chars + 1} more characters)`;

const startOf = (input: Json): string => {
  const fields = inputFieldsOf(input);
  if (fields === null) return cut(JSON.stringify(input), SHORT_INPUT);
  return `{${Object.entries(fields)
    .map(
      ([name, value]) =>
        `${JSON.stringify(name)}:${cut(JSON.stringify(value), VALUE_CHARS)}`,
    )
    .join(",")}}`;
};

const runsOf = (press: Press, shown: RunsShown): Runs => {
  const tool = unseenEscaped(press.tool);
  const rest = press.open.length === 0 ? "" : " and what is filled in below";
  if (isEmpty(press.input))
    return {
      line:
        press.open.length === 0
          ? `Runs ${tool}`
          : `Runs ${tool} with what is filled in below`,
      whole: null,
      shown,
    };
  const words = JSON.stringify(press.input);
  if (words.length <= SHORT_INPUT)
    return {
      line: `Runs ${tool} with ${unseenEscaped(words)}${rest}`,
      whole: null,
      shown,
    };
  const whole = JSON.stringify(press.input, null, 2)
    .split("\n")
    .map(unseenEscaped)
    .join("\n");
  return {
    line: `Runs ${tool} with ${unseenEscaped(startOf(press.input))}${rest}`,
    whole: `Runs ${tool}${rest} with\n${whole}`,
    shown,
  };
};

type Counter = { next: number; readonly runs: RunsShown };

export type Presser = (press: Press) => PressShown;

export const presser = (runs: RunsShown): Presser => {
  const counter: Counter = { next: 0, runs };
  return (press) => shown(press, counter);
};

const shown = (press: Press, counter: Counter): PressShown => {
  const at = counter.next;
  counter.next += 1;
  return {
    at,
    label: press.label,
    glyph: press.glyph,
    tool: press.tool,
    input: press.input,
    runs: runsOf(press, counter.runs),
    open: press.open,
  };
};

const UNDRAWN_NAMES: Readonly<Record<Exclude<UndrawnKind, "unknown">, string>> =
  {
    face: "a face",
    ask: "an ask",
    conversation: "a conversation",
    desk: "a desk",
    setting: "a setting",
    page: "a page",
  };

export const undrawnWords = (kind: UndrawnKind): string =>
  kind === "unknown"
    ? "This drawing holds a view the board does not read."
    : `This drawing holds ${UNDRAWN_NAMES[kind]}, which the board does not draw.`;

const lineOf = (row: GridRow, counter: Counter): GridLine => {
  const beside = grouped(
    row.beside.flatMap((view) => walk(view, counter)),
    counter,
  );
  const cells = row.cells.map((view) => grouped(walk(view, counter), counter));
  const press = row.press === null ? null : shown(row.press, counter);
  const menu = row.menu.map((one) => shown(one, counter));
  return { header: row.header, beside, cells, press, menu };
};

const together = (pieces: readonly Piece[]): readonly Piece[] =>
  pieces.reduce<readonly Piece[]>((kept, piece) => {
    if (piece.kind !== "press") return [...kept, piece];
    const last = kept.at(-1);
    if (last?.kind === "presses")
      return [
        ...kept.slice(0, -1),
        { kind: "presses", presses: [...last.presses, piece.press] },
      ];
    return [...kept, { kind: "presses", presses: [piece.press] }];
  }, []);

const grouped = (
  pieces: readonly Piece[],
  counter: Counter,
): readonly Piece[] => (counter.runs === "folded" ? together(pieces) : pieces);

const drawnPieces = (view: DrawnView, counter: Counter): readonly Piece[] => {
  switch (view.kind) {
    case "press":
      return [{ kind: "press", press: shown(view, counter) }];
    case "stack":
      return view.items.flatMap((item) => walk(item, counter));
    case "card":
      return [
        {
          kind: "card",
          pieces: grouped(
            view.items.flatMap((item) => walk(item, counter)),
            counter,
          ),
        },
      ];
    case "row":
    case "list":
      return [
        {
          kind: view.kind,
          items: view.items.map((item) =>
            grouped(walk(item, counter), counter),
          ),
        },
      ];
    case "grid": {
      const heads = view.columns.map((column) => ({
        label: column.label,
        beside: grouped(
          column.beside.flatMap((one) => walk(one, counter)),
          counter,
        ),
      }));
      return [
        {
          kind: "grid",
          heads,
          lines: view.rows.map((row) => lineOf(row, counter)),
        },
      ];
    }
    default:
      return [view];
  }
};

const walk = (view: View, counter: Counter): readonly Piece[] =>
  isDrawn(view)
    ? drawnPieces(view, counter)
    : [{ kind: "undrawn", undrawn: view.kind }];

export const piecesOf = (view: View, runs: RunsShown): readonly Piece[] => {
  const counter: Counter = { next: 0, runs };
  return grouped(walk(view, counter), counter);
};

export type OpenField =
  | { readonly kind: "field"; readonly field: InputField }
  | { readonly kind: "untaken"; readonly name: string };

export type OpenFields =
  | { readonly kind: "unloaded"; readonly words: string }
  | { readonly kind: "unread"; readonly words: string }
  | { readonly kind: "fields"; readonly fields: readonly OpenField[] };

export const openFieldsOf = (
  press: PressShown,
  taken: readonly InputField[] | null,
): OpenFields => {
  if (taken === null)
    return {
      kind: "unloaded",
      words: `No tool ${press.tool} is loaded where this board runs, so this press cannot be filled in.`,
    };
  return {
    kind: "fields",
    fields: press.open.map((name): OpenField => {
      const field = taken.find((one) => one.name === name);
      return field === undefined
        ? { kind: "untaken", name }
        : { kind: "field", field };
    }),
  };
};

export type Typed = Readonly<Record<string, string | boolean>>;

export type Sendable =
  | { readonly kind: "ready"; readonly input: Json }
  | { readonly kind: "unready"; readonly words: string };

type Read =
  | { readonly kind: "value"; readonly value: Json }
  | { readonly kind: "none" }
  | { readonly kind: "unready"; readonly words: string };

const parsedJson = (name: string, text: string): Read => {
  try {
    return { kind: "value", value: JSON.parse(text) as Json };
  } catch {
    return {
      kind: "unready",
      words: `${name} takes JSON, and what is typed in it is not JSON.`,
    };
  }
};

const textRead = (field: InputField, typed: string): Read => {
  const text = typed.trim();
  if (field.takes.kind === "number")
    return Number.isFinite(Number(text))
      ? { kind: "value", value: Number(text) }
      : { kind: "unready", words: `${field.name} takes a number.` };
  if (field.takes.kind === "json") return parsedJson(field.name, text);
  if (field.takes.kind === "choice") {
    const picked = field.takes.of.find((member) => String(member) === typed);
    return picked === undefined
      ? { kind: "unready", words: `Pick one for ${field.name}.` }
      : { kind: "value", value: picked };
  }
  return { kind: "value", value: typed };
};

const readOf = (
  field: InputField,
  typed: string | boolean | undefined,
): Read => {
  if (field.takes.kind === "toggle")
    return { kind: "value", value: typed === true };
  const text = typeof typed === "string" ? typed : "";
  if (text.trim() !== "") return textRead(field, text);
  if (!field.required) return { kind: "none" };
  return {
    kind: "unready",
    words:
      field.takes.kind === "choice"
        ? `Pick one for ${field.name}.`
        : `Fill in ${field.name}.`,
  };
};

export const sentOf = (
  press: PressShown,
  fields: OpenFields,
  typed: Typed,
): Sendable => {
  if (press.open.length === 0) return { kind: "ready", input: press.input };
  if (fields.kind !== "fields") return { kind: "unready", words: fields.words };
  const untaken = fields.fields.find((one) => one.kind === "untaken");
  if (untaken !== undefined)
    return {
      kind: "unready",
      words: `${press.tool} takes no field ${untaken.name}, so this press cannot be sent.`,
    };
  const reads = fields.fields.flatMap((one) =>
    one.kind === "field"
      ? [[one.field.name, readOf(one.field, typed[one.field.name])] as const]
      : [],
  );
  const unready = reads.find(([, read]) => read.kind === "unready");
  if (unready !== undefined && unready[1].kind === "unready")
    return { kind: "unready", words: unready[1].words };
  const filled = Object.fromEntries(
    reads.flatMap(([name, read]) =>
      read.kind === "value" ? [[name, read.value]] : [],
    ),
  );
  return { kind: "ready", input: filledInput(press, filled) };
};
