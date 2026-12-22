import {
  appliesTo,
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
import { lengthPartsOf } from "./setting-kinds";

export const settingsCounted = (count: number): string =>
  `${count} setting${count === 1 ? "" : "s"}`;

const RUNS_LATER =
  "Tend runs it later, and Safety does not review it when it runs";

export const criticalWords = (critical: ListedCritical): string =>
  critical.runs === "later" ? `${critical.why}. ${RUNS_LATER}` : critical.why;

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

const asWritten = (text: string): string => {
  const chars = Array.from(text);
  if (chars.length <= SHOWN_CHARS) return quoted(text);
  return `\`${coded(chars.slice(0, SHOWN_CHARS).join(""))}…\` (${chars.length} characters in all)`;
};

// A value inside a sentence of Tend's own, on one line and cut where it is long, so it never reads as more of the sentence.
export const inlineWords = (text: string): string => {
  const chars = Array.from(text);
  return unseenEscaped(
    chars.length <= SHOWN_CHARS
      ? text
      : `${chars.slice(0, SHOWN_CHARS).join("")}…`,
  );
};

const controlWords = (
  control: Plain | FieldControl,
  value: Json,
  names: Names,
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
  return typeof value === "string" ? asWritten(value) : null;
};

const allWorded = (
  words: readonly (string | null)[],
): readonly string[] | null =>
  words.every((one): one is string => one !== null) ? words : null;

const itemsWords = (
  control: ListControl,
  items: readonly Json[],
  names: Names,
): string | null => {
  const titled = control.fields.find(
    (field) => field.path[0] === control.titledBy,
  );
  const restOf = (item: Json): string | null =>
    allWorded(
      control.fields
        .filter((field) => field !== titled && appliesTo(field, item))
        .map((field) =>
          controlWords(field.control, valueAt(item, field.path) ?? null, names),
        ),
    )?.join(", ") ?? null;
  const rests = allWorded(items.map(restOf));
  if (rests === null) return null;
  if (titled === undefined) return rests.join("; ");
  const titles = allWorded(
    items.map((item) =>
      controlWords(titled.control, valueAt(item, titled.path) ?? null, names),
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

export const valueWords = (
  declared: Control,
  value: Json,
  names: Names,
): string | null => {
  if (declared.kind === "fallbacks") return null;
  const control = plainOf(declared);
  if (control.kind !== "list") return controlWords(control, value, names);
  const items = listed(value);
  const shown =
    declared.kind === "carried"
      ? {
          ...names,
          role: (id: string) => (id === "*" ? "Every role" : names.role(id)),
        }
      : names;
  return items.length === 0 ? "none" : itemsWords(control, items, shown);
};

// The whole of a value where valueWords would cut it. Null where only the value itself says it, as JSON does.
export const wholeWords = (
  declared: Control,
  value: Json,
  names: Names,
): string | null => {
  if (declared.kind === "json" || declared.kind === "secret") return null;
  const words = valueWords(declared, value, names);
  return typeof value === "string" && value !== "" && words === asWritten(value)
    ? value.split("\n").map(unseenEscaped).join("\n")
    : words;
};
