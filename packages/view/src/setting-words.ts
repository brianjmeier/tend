import {
  appliesTo,
  isRecord,
  plainOf,
  unseenEscaped,
  valueAt,
  type Control,
  type FieldControl,
  type Json,
  type ListControl,
  type ListedCritical,
  type Plain,
} from "../../protocol/src/index";
import { lengthOf, lengthPartsOf } from "./setting-kinds";

export const settingsCounted = (count: number): string =>
  `${count} setting${count === 1 ? "" : "s"}`;

type DeclaredCritical = {
  readonly why: string;
  readonly runs: ListedCritical["runs"] | "reviewed";
};

const RUNS_LATER =
  "Tend runs it later, and Safety does not review it when it runs";
const RUNS_REVIEWED =
  "Tend runs it later, and Safety reviews it before it first runs";

export const criticalWords = ({ why, runs }: DeclaredCritical): string => {
  if (runs === "never") return why;
  return `${why}. ${runs === "reviewed" ? RUNS_REVIEWED : RUNS_LATER}`;
};

// A phone paired before Safety reviewed any of these reads only later and never, so a reviewed one crosses as never with the sentence in its why.
export const criticalListed = (
  critical: DeclaredCritical | null,
): ListedCritical | null => {
  if (critical === null) return null;
  return critical.runs === "reviewed"
    ? { why: criticalWords(critical), runs: "never" }
    : { why: critical.why, runs: critical.runs };
};

export type Names = {
  readonly role: (id: string) => string | null;
  readonly toolkit: (id: string) => string | null;
  readonly component: (id: string) => string | null;
};

const ON_OFF = (value: Json): string => (value === true ? "On" : "Off");

const lengthWords = (value: Json): string => {
  const { hours, minutes } = lengthPartsOf(value);
  if (hours === 0) return `${minutes} min`;
  return minutes === 0 ? `${hours} h` : `${hours} h ${minutes}`;
};

const SHOWN_CHARS = 120;

const coded = (text: string): string =>
  unseenEscaped(text).replaceAll("`", "\\u0060");

const quoted = (text: string): string => `\`${coded(text)}\``;

const inAll = (count: number): string => ` (${count} characters in all)`;

const asWritten = (text: string): string => {
  const chars = Array.from(text);
  if (chars.length <= SHOWN_CHARS) return quoted(text);
  return `\`${coded(chars.slice(0, SHOWN_CHARS).join(""))}…\`${inAll(chars.length)}`;
};

// A value inside a sentence of Tend's own, on one line and cut where it is long, so it never reads as more of the sentence.
export const inlineWords = (text: string): string => {
  const chars = Array.from(text);
  return chars.length <= SHOWN_CHARS
    ? unseenEscaped(text)
    : `${unseenEscaped(chars.slice(0, SHOWN_CHARS).join(""))}…${inAll(chars.length)}`;
};

type Written = (text: string) => string;

const controlWords = (
  control: Plain | FieldControl,
  value: Json,
  names: Names,
  written: Written,
): string | null => {
  if (control.kind === "toggle") return ON_OFF(value);
  if (control.kind === "select")
    return control.options.find((one) => one.value === value)?.words ?? null;
  if (control.kind === "role" && value === null) return control.none;
  if (control.kind === "role") return names.role(String(value));
  if (control.kind === "toolkit") return names.toolkit(String(value));
  if (control.kind === "component") return names.component(String(value));
  if (control.kind === "duration")
    return typeof value === "number" ? lengthWords(value) : null;
  if (control.kind === "count")
    return typeof value === "number" ? String(value) : null;
  if (control.kind === "json" || control.kind === "mcpTools")
    return quoted(JSON.stringify(value));
  if (value === "" || value === null) return "none";
  return typeof value === "string" ? written(value) : null;
};

const allWorded = (
  words: readonly (string | null)[],
): readonly string[] | null =>
  words.every((one): one is string => one !== null) ? words : null;

const itemsWords = (
  control: ListControl,
  items: readonly Json[],
  names: Names,
  written: Written,
): string | null => {
  const titled = control.fields.find(
    (field) => field.path[0] === control.titledBy,
  );
  const restOf = (item: Json): string | null =>
    allWorded(
      control.fields
        .filter((field) => field !== titled && appliesTo(field, item))
        .map((field) =>
          controlWords(
            field.control,
            valueAt(item, field.path) ?? null,
            names,
            written,
          ),
        ),
    )?.join(", ") ?? null;
  const rests = allWorded(items.map(restOf));
  if (rests === null) return null;
  if (titled === undefined) return rests.join("; ");
  const titles = allWorded(
    items.map((item) =>
      controlWords(
        titled.control,
        valueAt(item, titled.path) ?? null,
        names,
        written,
      ),
    ),
  );
  if (titles === null) return null;
  const grouped = new Map<string, string[]>();
  titles.forEach((title, at) =>
    grouped.set(title, [...(grouped.get(title) ?? []), rests[at]!]),
  );
  return [...grouped]
    .map(([title, each]) => `${title}: ${each.join(", ")}`)
    .join("; ");
};

const listed = (value: Json): readonly Json[] =>
  Array.isArray(value) ? value : [];

const wordsOf = (
  declared: Control,
  value: Json,
  names: Names,
  written: Written,
): string | null => {
  if (declared.kind === "fallbacks") return null;
  const control = plainOf(declared);
  if (control.kind !== "list")
    return controlWords(control, value, names, written);
  const items = listed(value);
  const shown =
    declared.kind === "carried"
      ? {
          ...names,
          role: (id: string) => (id === "*" ? "Every role" : names.role(id)),
        }
      : names;
  return items.length === 0
    ? "none"
    : itemsWords(control, items, shown, written);
};

export const valueWords = (
  declared: Control,
  value: Json,
  names: Names,
): string | null => wordsOf(declared, value, names, asWritten);

// A value as valueWords says it, still in its quotes and on one line, with nothing of it cut.
export const uncutWords = (
  declared: Control,
  value: Json,
  names: Names,
): string | null => wordsOf(declared, value, names, quoted);

type Path = readonly string[];

const endsOf = (value: Json, path: Path): readonly Path[] =>
  isRecord(value) && Object.keys(value).length > 0
    ? Object.entries(value).flatMap(([key, held]) =>
        endsOf(held as Json, [...path, key]),
      )
    : [path];

const leadsTo = (path: Path, end: Path): boolean =>
  path.length <= end.length && path.every((key, at) => key === end[at]);

const saysAllOf = (control: ListControl, item: Json): boolean => {
  const fields = control.fields.filter((field) => appliesTo(field, item));
  return endsOf(item, []).every((end) =>
    fields.some((field) => leadsTo(field.path, end)),
  );
};

// Whether the fields of a list say every part of each of its items.
export const fieldsSayAll = (control: ListControl, value: Json): boolean =>
  Array.isArray(value) && value.every((item) => saysAllOf(control, item));

const onItsLines: Written = (text) =>
  text.split("\n").map(unseenEscaped).join("\n");

// The whole of a value in words, with nothing of it cut or left out. Null where words would not say all of it, so only the value itself does.
export const wholeWords = (
  declared: Control,
  value: Json,
  names: Names,
): string | null => {
  if (declared.kind === "json" || declared.kind === "secret") return null;
  const control = plainOf(declared);
  if (control.kind === "list")
    return fieldsSayAll(control, value)
      ? wordsOf(declared, value, names, quoted)
      : null;
  if (control.kind === "duration" && lengthOf(lengthPartsOf(value)) !== value)
    return null;
  return wordsOf(declared, value, names, onItsLines);
};
