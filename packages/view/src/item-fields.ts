import {
  appliesTo,
  isRecord,
  isZonedMoment,
  itemFieldRefusal,
  offsetAt,
  wallClockOf,
  roleNameIn,
  valueAt,
  type Control,
  type FieldControl,
  type ItemField,
  type Json,
  type ProgramFound,
  type RoleId,
} from "../../protocol/src/index";
import type { Choice } from "./index";
import type { ProgramsRead } from "./set-up";

export type PickRow<V> = {
  readonly value: V;
  readonly label: string;
  readonly chosen: boolean;
};

export type Picks<V> = {
  readonly word: string;
  readonly rows: readonly PickRow<V>[];
  readonly notes: readonly string[];
};

export const itemWith = (
  item: Json,
  path: readonly string[],
  value: Json,
): Json => {
  if (path.length === 0) return value;
  const [key, ...rest] = path as [string, ...string[]];
  const fields: { readonly [key: string]: Json } = isRecord(item)
    ? (item as { readonly [key: string]: Json })
    : {};
  return { ...fields, [key]: itemWith(fields[key] ?? null, rest, value) };
};

const textIn = (value: Json | undefined): string =>
  typeof value === "string" ? value : "";

export const fieldsApplyingOf = (
  fields: readonly ItemField[],
  item: Json,
): readonly ItemField[] => fields.filter((field) => appliesTo(field, item));

const isPath = (control: Control | FieldControl): boolean =>
  control.kind === "executable";

const trims = (control: Control | FieldControl): boolean =>
  control.kind === "text"
    ? control.trims
    : isPath(control) || control.kind === "programName";

export const typedOf = (
  control: Control | FieldControl,
  text: string,
): string => (trims(control) ? text.trim() : text);

export const trimmedOf = (fields: readonly ItemField[], item: Json): Json =>
  fieldsApplyingOf(fields, item).reduce((whole, field) => {
    const typed = valueAt(whole, field.path);
    return typeof typed === "string"
      ? itemWith(whole, field.path, typedOf(field.control, typed))
      : whole;
  }, item);

const filledFrom = (field: ItemField, path: readonly string[]): boolean =>
  field.control.kind === "programName" &&
  field.control.program.join(".") === path.join(".");

const pathOf = (field: ItemField, path: readonly string[]): boolean =>
  field.control.kind === "executable" &&
  [field.control.machine, field.control.program].some(
    (one) => one.join(".") === path.join("."),
  );

export const chosenIn = (
  fields: readonly ItemField[],
  item: Json,
  path: readonly string[],
  value: Json,
): Json => {
  const was = valueAt(item, path);
  const untyped = ["", textIn(was)];
  const named = fields
    .filter(
      (field) =>
        filledFrom(field, path) &&
        untyped.includes(textIn(valueAt(item, field.path))),
    )
    .reduce(
      (whole, field) => itemWith(whole, field.path, value),
      itemWith(item, path, value),
    );
  return was === value
    ? named
    : fields
        .filter((field) => pathOf(field, path))
        .reduce((whole, field) => itemWith(whole, field.path, ""), named);
};

export type FieldNote = {
  readonly kind: "empty" | "wrong";
  readonly words: string;
};

const sentence = (words: string): string =>
  `${words.charAt(0).toUpperCase()}${words.slice(1)}.`;

const noteOf = (field: ItemField, item: Json): FieldNote | null => {
  const refusal = itemFieldRefusal(field, item);
  if (refusal === null) return null;
  if (refusal.kind === "wrong" && field.control.kind === "moment")
    return {
      kind: "wrong",
      words:
        momentNoteOf(valueAt(item, field.path) ?? null) ??
        sentence(refusal.words),
    };
  return { kind: refusal.kind, words: sentence(refusal.words) };
};

export const fieldNotesOf = (
  fields: readonly ItemField[],
  item: Json,
): ReadonlyMap<string, FieldNote> =>
  new Map(
    fieldsApplyingOf(fields, item).flatMap((field) => {
      const note = noteOf(field, item);
      return note === null ? [] : [[field.path.join("."), note] as const];
    }),
  );

export const CHOOSE_A_MACHINE = "Choose a machine";

export const machinePicksOf = (
  machines: readonly Choice<string>[],
  value: Json,
): Picks<string> => {
  const chosen = textIn(value);
  const known = machines.find((one) => one.value === chosen);
  const word = chosen === "" ? CHOOSE_A_MACHINE : (known?.label ?? chosen);
  const notes =
    chosen === "" || known !== undefined
      ? []
      : [
          `${chosen} is not linked: link it under This machine, or choose another.`,
        ];
  return {
    word,
    rows: machines.map((one) => ({
      value: one.value,
      label: one.label,
      chosen: one.value === chosen,
    })),
    notes,
  };
};

export const CHOOSE_A_ROLE = "Choose a role";

const noneRows = (
  none: string | null,
  value: Json,
): readonly PickRow<RoleId | null>[] =>
  none === null ? [] : [{ value: null, label: none, chosen: value === null }];

export const rolePicksOf = (
  roles: readonly Choice<RoleId>[],
  none: string | null,
  value: Json,
): Picks<RoleId | null> => {
  const chosen = textIn(value);
  const known = roles.find((one) => one.value === chosen);
  const rows = [
    ...noneRows(none, value),
    ...roles.map((one) => ({
      value: one.value as RoleId | null,
      label: one.label,
      chosen: one.value === chosen,
    })),
  ];
  if (value === null) return { word: none ?? CHOOSE_A_ROLE, rows, notes: [] };
  if (chosen === "") return { word: CHOOSE_A_ROLE, rows, notes: [] };
  const word = roleNameIn(
    roles.map((one) => ({ id: one.value, name: one.label })),
    chosen,
  );
  return {
    word,
    rows,
    notes: known === undefined ? [`${word} is not a role Tend has now.`] : [],
  };
};

export type MachineRead = {
  readonly machine: string;
  readonly named: string;
  readonly read: ProgramsRead | null;
};

const FIRST_THE_MACHINE = "Choose its machine first.";

const unread = (on: MachineRead, what: string): readonly string[] | null => {
  if (on.machine === "" || on.read === null) return [FIRST_THE_MACHINE];
  if (on.read.kind === "reading") return [`Reading what ${on.named} ${what}.`];
  if (on.read.kind === "refused")
    return [`What ${on.named} ${what} could not be read: ${on.read.why}`];
  return null;
};

export const CHOOSE_A_KIND = "Choose a kind";

const kindsIn = (found: readonly ProgramFound[]): ReadonlyMap<string, string> =>
  new Map(found.map((one) => [one.adapter, one.called]));

export const kindCalledOf = (
  read: ProgramsRead | null | undefined,
  kind: string,
): string =>
  read?.kind === "read" ? (kindsIn(read.found).get(kind) ?? kind) : kind;

const calledIn = (on: MachineRead, kind: string): string =>
  kindCalledOf(on.read, kind);

export const programKindPicksOf = (
  on: MachineRead,
  value: Json,
): Picks<string> => {
  const chosen = textIn(value);
  const word = chosen === "" ? CHOOSE_A_KIND : calledIn(on, chosen);
  const notes = unread(on, "can run");
  if (notes !== null || on.read?.kind !== "read")
    return { word, rows: [], notes: notes ?? [] };
  const had =
    chosen === "" ||
    on.read.found.some(
      (found) => found.kind === "found" && found.adapter === chosen,
    );
  const unfound = had
    ? []
    : [
        `${on.named} was not found to have ${word}: it stays chosen, and its path is typed.`,
      ];
  return {
    word,
    rows: [...kindsIn(on.read.found)].map(([kind, called]) => ({
      value: kind,
      label: called,
      chosen: kind === chosen,
    })),
    notes: unfound,
  };
};

export type Offers = {
  readonly offers: readonly string[];
  readonly notes: readonly string[];
};

export const executableOffersOf = (
  on: MachineRead,
  kind: Json,
  value: Json,
): Offers => {
  const notes = unread(on, "has");
  if (notes !== null || on.read?.kind !== "read")
    return { offers: [], notes: notes ?? [] };
  const program = textIn(kind);
  if (program === "") return { offers: [], notes: ["Choose its kind first."] };
  const paths = foundPaths(on.read.found, program);
  if (paths.length === 0)
    return {
      offers: [],
      notes: [
        `${on.named} has no ${calledIn(on, program)} on its path: type where it is.`,
      ],
    };
  return { offers: paths.filter((path) => path !== textIn(value)), notes: [] };
};

const foundPaths = (
  found: readonly ProgramFound[],
  kind: string,
): readonly string[] =>
  found.flatMap((one) =>
    one.kind === "found" && one.adapter === kind ? [one.path] : [],
  );

export const filledPathOf = (
  on: MachineRead,
  kind: Json,
  value: Json,
): string | null => {
  if (
    on.machine === "" ||
    on.read?.kind !== "read" ||
    textIn(kind) === "" ||
    textIn(value) !== ""
  )
    return null;
  const paths = foundPaths(on.read.found, textIn(kind));
  return paths.length === 1 ? paths[0]! : null;
};

export type ServerTool = {
  readonly name: string;
  readonly description: string;
};

export type ToolsRead =
  | { readonly kind: "unsaved" }
  | { readonly kind: "reading" }
  | { readonly kind: "read"; readonly tools: readonly ServerTool[] }
  | { readonly kind: "refused"; readonly why: string };

export type ToolRow = ServerTool & { readonly chosen: boolean };

export type ToolPicks = {
  readonly rows: readonly ToolRow[];
  readonly notes: readonly string[];
  readonly filters: boolean;
};

export const TOOLS_SCREENFUL = 12;

const namesIn = (value: Json): readonly string[] =>
  Array.isArray(value)
    ? value.filter((one): one is string => typeof one === "string")
    : [];

const toolNotes = (server: string, read: ToolsRead): readonly string[] => {
  if (read.kind === "unsaved")
    return ["Its tools are offered once it is added and signed in."];
  if (read.kind === "reading") return [`Reading the tools ${server} lists.`];
  if (read.kind === "refused") return [read.why];
  return read.tools.length === 0 ? [`${server} lists no tools.`] : [];
};

const matches = (tool: ServerTool, filter: string): boolean =>
  `${tool.name} ${tool.description}`
    .toLocaleLowerCase()
    .includes(filter.toLocaleLowerCase());

export const toolPicksOf = (
  server: string,
  read: ToolsRead,
  value: Json,
  filter: string,
): ToolPicks => {
  const pinned = namesIn(value);
  const listed = read.kind === "read" ? read.tools : [];
  const filters = listed.length > TOOLS_SCREENFUL;
  const firsts = pinned.map((name) => ({
    name,
    description:
      listed.find((tool) => tool.name === name)?.description ??
      `${server} does not list it now`,
    chosen: true,
  }));
  const rest = listed
    .filter(
      (tool) =>
        !pinned.includes(tool.name) && (!filters || matches(tool, filter)),
    )
    .map((tool) => ({ ...tool, chosen: false }));
  const unmatched =
    filters && filter !== "" && rest.length === 0
      ? [`No other tool ${server} lists matches ${filter}.`]
      : [];
  return {
    rows: [...firsts, ...rest],
    notes: [...toolNotes(server, read), ...unmatched],
    filters,
  };
};

export const pinsWith = (
  value: Json,
  name: string,
  on: boolean,
): readonly string[] => {
  const pinned = namesIn(value);
  if (!on) return pinned.filter((one) => one !== name);
  return pinned.includes(name) ? pinned : [...pinned, name];
};

const LOCAL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

export const momentShownOf = (value: Json, timeZone: string): string => {
  const ms = isZonedMoment(value) ? Date.parse(value) : Number.NaN;
  return Number.isNaN(ms)
    ? ""
    : new Date(wallClockOf(ms, timeZone)).toISOString().slice(0, 16);
};

const WALL_CLOCK = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/;

export const momentNoteOf = (value: Json): string | null => {
  if (value === null || value === "" || isZonedMoment(value)) return null;
  const kept = typeof value === "string" ? value : JSON.stringify(value);
  if (typeof value === "string" && WALL_CLOCK.test(value))
    return `This was kept as ${kept} with no time zone: choose the time again.`;
  return `This was kept as ${kept}, which is not a date and a time: choose the time again.`;
};

export const momentOf = (local: string, timeZone: string): string => {
  const read = LOCAL.exec(local);
  if (read === null) return "";
  const [, year, month, day, hour, minute] = read.map(Number) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  const guess = wall - offsetAt(wall, timeZone);
  return new Date(wall - offsetAt(guess, timeZone)).toISOString();
};
