import { message, type MessageOf } from "./message";
import {
  nullable,
  expectList,
  expectString,
  shaped,
  text,
  union,
  whole,
  type Shaped,
} from "./decode";
import { TendyId } from "./ids";

export type Described =
  | { readonly kind: "none" }
  | { readonly kind: "described"; readonly text: string; readonly kit: number };

export const described = union<Described>({
  none: {},
  described: { text, kit: whole },
});

export const NOT_DESCRIBED: Described = { kind: "none" };

export const NOTE_PARTS: readonly string[] = [
  "Table",
  "Graph",
  "Board",
  "Explain",
];

const calls = NOTE_PARTS.map((part) => `${part}(...)`);

export const NOTE_PART_CALLS = `${calls.slice(0, -1).join(", ")} and ${calls.at(-1)}`;

export const NAME_WORDS = 4;
export const STATE_WORDS = 3;
export const CELL_WORDS = 12;

export const TABLE_CELLS = `Give every column a heading of 1–${NAME_WORDS} words, including the first. Use plain quoted strings for data, even numbers and results (up to ${CELL_WORDS} words per cell). A pair like ["Open", "good"] is a status chip, at most ${STATE_WORDS} words, not a way to color a sentence.`;

export type SetValue = string | number | boolean | readonly string[];

export type PressDone =
  | { readonly kind: "pressed" }
  | { readonly kind: "set"; readonly value: SetValue };

const setValue: Shaped<SetValue> = shaped(
  { either: ["text", "real", "flag", { list: "text" }] },
  (value, where, refuse) => {
    if (typeof value === "string" || typeof value === "boolean") return value;
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (Array.isArray(value))
      return expectList(value, where, refuse, expectString);
    return refuse(
      `${where} must be words, a number, on or off, or a list of words`,
    );
  },
);

export const pressDone = union<PressDone>({
  pressed: {},
  set: { value: setValue },
});

export type GardenPress = MessageOf<typeof gardenPress>;
export const gardenPress = message({
  tendy: TendyId,
  word: text,
  what: text,
  done: pressDone,
});

export type GardenDescription = MessageOf<typeof gardenDescription>;
export const gardenDescription = message({
  tendy: TendyId,
  text,
  kit: whole,
});

// A null choice only inspects the layout. A choice is good for exactly the
// saved description and installed template the person was shown.
export const layoutRequest = message({
  tendy: TendyId,
  choice: nullable(text),
});
export type LayoutRequest = MessageOf<typeof layoutRequest>;

export type BoardLayout =
  | { readonly kind: "current"; readonly component: string }
  | {
      readonly kind: "saved";
      readonly component: string;
      readonly choice: string;
    }
  | {
      readonly kind: "following";
      readonly component: string;
      readonly choice: string;
    }
  | { readonly kind: "refused"; readonly why: string };

export const boardLayout = union<BoardLayout>({
  current: { component: text },
  saved: { component: text, choice: text },
  following: { component: text, choice: text },
  refused: { why: text },
});
