import {
  cannotTakeWords,
  canWrite,
  control,
  declaredIn,
  decodeWith,
  fieldsRefusal,
  idRefusalWords,
  isRecord,
  orJoined,
  JobId,
  SettingId,
  TEND_JOB_IDS,
  TENDS_OWN_KINDS,
  type Control,
  type FieldControl,
  type IdKind,
  type Json,
  type ListControl,
} from "../../protocol/src/index";
import type { Outcome } from "./answers";
import { ListenerId } from "./ids";
import type { Tend } from "./tend";

export type Refuses = (value: Json) => string | null;

export const refusesNothing: Refuses = () => null;

export const cannotTake = (
  id: SettingId,
  declared: { readonly label: string },
  why: string,
): string =>
  cannotTakeWords(declared.label.trim() === "" ? id : declared.label, why);

export type OlderItems = (kept: Json) => readonly Json[];

type Runs = "later" | "reviewed" | "never";

export type Critical = {
  readonly why: string;
  readonly runs: Runs;
  /** Which values, or items of a list, only hold work back. Those still count from a garden that does not decide the setting. */
  readonly tightens?: (value: Json) => boolean;
  /** Items of a list that do not hold work back count on the computer the person sits at only as kept there, never from a Home on another machine. */
  readonly widensOnlyHere?: true;
} | null;

export type ShownOn = "page" | "agent";

type Declares<Id, Job> = {
  readonly id: Id;
  readonly label: string;
  readonly job: Job;
  readonly default: Json;
  readonly refuses: Refuses;
  readonly critical: Critical;
  readonly shownOn: ShownOn;
  /** A choice that must be made in each garden. An ancestor cannot supply it. */
  readonly gardenOnly?: true;
};

type Declaring<Id, Job> =
  | (Declares<Id, Job> & { readonly control: Control })
  | (Declares<Id, Job> & {
      readonly control: ListControl;
      readonly older: OlderItems;
    });

export type SettingDecl = Declaring<SettingId, JobId>;

export type Kept =
  | { readonly kind: "grows"; readonly items: readonly Json[] }
  | { readonly kind: "replaces"; readonly items: readonly Json[] };

export const olderOf = (setting: SettingDecl): OlderItems | null =>
  "older" in setting ? setting.older : null;

export const keptAs = (older: OlderItems | null, kept: Json): Kept => {
  if (Array.isArray(kept)) return { kind: "grows", items: kept };
  return older === null
    ? { kind: "grows", items: [] }
    : { kind: "replaces", items: older(kept) };
};

export type SecretDecl = { readonly id: SettingId; readonly label: string };

export type Listener<T = unknown> = {
  readonly id: ListenerId;
  readonly every: number;
  when(tend: Tend): Promise<T | null | false>;
  then(tend: Tend, seen: T): Promise<Outcome>;
};

export type SettingDeclaration = Declaring<string, string>;

export type SecretDeclaration = { readonly id: string; readonly label: string };

export type ListenerDeclaration<T> = {
  readonly id: string;
  readonly every: number;
  readonly when: (tend: Tend) => Promise<T | null | false>;
  readonly then: (tend: Tend, seen: T) => Promise<Outcome>;
};

export type Listening<Ls extends readonly unknown[]> = {
  readonly [K in keyof Ls]: ListenerDeclaration<Ls[K]>;
};

class Faulty extends Error {}

export type Fault = (field: string, why: string) => never;

const faultFor =
  (named: string): Fault =>
  (field, why) => {
    throw new Faulty(`${named}: ${field} ${why}`);
  };

export const spelledAs = <T>(
  kind: IdKind<T>,
  text: unknown,
  field: string,
  fault: Fault,
): T => {
  if (typeof text !== "string") return fault(field, `must be a ${kind.name}`);
  const parsed = kind.parse(text);
  return parsed.kind === "id"
    ? parsed.id
    : fault(field, idRefusalWords(parsed.refusal));
};

export const words = (text: unknown, field: string, fault: Fault): string =>
  typeof text === "string" && text.trim() !== ""
    ? text
    : fault(field, "must say something");

export const oneLine = (text: unknown, field: string, fault: Fault): string => {
  const said = words(text, field, fault);
  return /[\r\n]/.test(said) ? fault(field, "must be one line") : said.trim();
};

export const fn = <F>(value: F, field: string, fault: Fault): F =>
  typeof value === "function" ? value : fault(field, "must be a function");

export const often = (every: unknown, field: string, fault: Fault): number =>
  typeof every === "number" && Number.isInteger(every) && every > 0
    ? every
    : fault(field, "must be a whole number of milliseconds above 0");

export const listed = <T>(
  value: unknown,
  field: string,
  fault: Fault,
): readonly T[] =>
  Array.isArray(value) ? value : fault(field, "must be a list");

export const once = (
  ids: readonly string[],
  field: string,
  fault: Fault,
): void => {
  const twice = ids.find((id, index) => ids.indexOf(id) !== index);
  if (twice !== undefined) fault(field, `names ${twice} twice`);
};

export const isUnder = (owner: string, id: string): boolean =>
  id === owner || id.startsWith(`${owner}.`);

const deepFreeze = <T>(value: T): T => {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i += 1) deepFreeze(value[i]);
    } else {
      const record = value as Record<string, unknown>;
      for (const key in record) {
        if (Object.hasOwn(record, key)) deepFreeze(record[key]);
      }
    }
  }
  return value;
};

const UNFIELDED =
  'is missing: a list says the fields of its item, like fields: [{ path: ["says"], label: "Says", control: { kind: "text", trims: false }, when: null }]';

const UNTRIMMED =
  'is missing: a text field says whether what is typed is trimmed, true for a name, an address or a path and false for a person\'s own words, like control: { kind: "text", trims: true }';

const inListFields = <T>(
  control: Record<string, unknown>,
  at: string,
  look: (control: unknown, at: string) => T | null,
): T | null => {
  if (control.kind !== "list" || !Array.isArray(control.fields)) return null;
  return (
    control.fields
      .map((one: unknown, index: number) =>
        isRecord(one)
          ? look(one.control, `${at}.fields[${index}].control`)
          : null,
      )
      .find((found) => found !== null) ?? null
  );
};

const untrimmedIn = (control: unknown, at: string): string | null => {
  if (!isRecord(control)) return null;
  if (control.kind === "text")
    return Object.hasOwn(control, "trims") ? null : `${at}.trims`;
  return inListFields(control, at, untrimmedIn);
};

const UNWHENED =
  'is missing: a field says when it applies, null for always, or the field and values it applies at, like when: { path: ["grants", "kind"], is: ["allow", "refuse"] }';

const unwhened = (control: unknown, at: string): string | null => {
  if (
    !isRecord(control) ||
    control.kind !== "list" ||
    !Array.isArray(control.fields)
  )
    return null;
  const index = control.fields.findIndex(
    (one: unknown) => isRecord(one) && !Object.hasOwn(one, "when"),
  );
  return index < 0 ? null : `${at}.fields[${index}].when`;
};

const UNWORDED =
  'has no words: a select says what a person calls each option, like options: [{ value: "readOnlyGit", words: "Read-only git" }]';

const isWorded = (option: unknown): boolean =>
  isRecord(option) &&
  typeof option.words === "string" &&
  option.words.trim() !== "";

const unwordedIn = (control: unknown, at: string): string | null => {
  if (!isRecord(control)) return null;
  if (control.kind === "select" && Array.isArray(control.options)) {
    const index = control.options.findIndex(
      (option: unknown) => !isWorded(option),
    );
    return index < 0 ? null : `${at}.options[${index}]`;
  }
  return inListFields(control, at, unwordedIn);
};

const UNDRAWN: Readonly<Partial<Record<FieldControl["kind"], string>>> = {
  toolkit:
    'is the toolkit kind, which the settings page draws only in what a role carries, for now: name a toolkit as text, like control: { kind: "text", trims: true }',
  component:
    'is the component kind, which the settings page draws only in the board each role starts from, for now: name a component as text, like control: { kind: "text", trims: true }',
};

type Undrawn = { readonly at: string; readonly words: string };

const undrawnIn = (control: unknown, at: string): Undrawn | null => {
  if (!isRecord(control)) return null;
  const words =
    typeof control.kind === "string"
      ? declaredIn<string | undefined>(UNDRAWN, control.kind)
      : null;
  if (typeof words === "string") return { at, words };
  return inListFields(control, at, undrawnIn);
};

const UNCRITICAL =
  'is missing: a setting says why a press on it on a board asks the person before it is written and a move of a garden that changes it is told to them, and whether Tend runs its value later as a command or code, like critical: { why: "it posts reviews in your name", runs: "never" }, or null when neither is';

const MISSHAPEN_CRITICAL =
  'must be null when a press on it on a board is written at once and a move that changes it is told to no one, or why that press asks the person first and such a move is told to them, and whether Tend runs its value later as a command or code, like critical: { why: "it posts reviews in your name", runs: "never" }';

const RUNS: readonly Runs[] = ["later", "reviewed", "never"];

const unrun = (id: SettingId): string =>
  `${id} does not say whether Tend runs its value later as a command or code: add runs: "later" to its critical when it does, runs: "reviewed" when its toolkit has Safety review it first with tend.keptCommand, or runs: "never" when it does not`;

const runsOf = (
  id: SettingId,
  runs: unknown,
  field: string,
  fault: Fault,
): Runs =>
  (RUNS as readonly unknown[]).includes(runs)
    ? (runs as Runs)
    : fault(field, unrun(id));

const criticalOf = (
  id: SettingId,
  critical: unknown,
  field: string,
  fault: Fault,
): Critical => {
  if (critical === undefined) return fault(field, UNCRITICAL);
  if (critical === null) return null;
  if (
    !isRecord(critical) ||
    Object.keys(critical).some(
      (key) => !["why", "runs", "tightens", "widensOnlyHere"].includes(key),
    ) ||
    !["undefined", "function"].includes(typeof critical.tightens) ||
    ![undefined, true].includes(critical.widensOnlyHere as undefined | true)
  )
    return fault(field, MISSHAPEN_CRITICAL);
  return {
    why: oneLine(critical.why, `${field}.why`, fault),
    runs: runsOf(id, critical.runs, `${field}.runs`, fault),
    ...(critical.tightens === undefined
      ? {}
      : { tightens: critical.tightens as (value: Json) => boolean }),
    ...(critical.widensOnlyHere === true ? { widensOnlyHere: true } : {}),
  };
};

const SHOWN_ON: readonly ShownOn[] = ["page", "agent"];

const UNSHOWN =
  'must be "page" for a setting the person sees and changes on the Settings page, or "agent" for one only Tendies read and write';

const shownOf = (shownOn: unknown, field: string, fault: Fault): ShownOn =>
  (SHOWN_ON as readonly unknown[]).includes(shownOn)
    ? (shownOn as ShownOn)
    : fault(field, UNSHOWN);

const jobOf = (
  id: SettingId,
  job: unknown,
  field: string,
  fault: Fault,
): JobId =>
  typeof job === "string"
    ? spelledAs(JobId, job, field, fault)
    : fault(
        field,
        `${id} names no job: name the one it does, one of Tend's (${orJoined(TEND_JOB_IDS)}) or one a toolkit declares`,
      );

const settingsOf = (
  owner: string,
  settings: unknown,
  fault: Fault,
): readonly SettingDecl[] =>
  listed<SettingDeclaration>(settings, "settings", fault).map(
    (setting, index) => {
      const field = `settings[${index}]`;
      const id = spelledAs(SettingId, setting.id, `${field}.id`, fault);
      if (!isUnder(owner, id))
        fault(
          `${field}.id`,
          `${id} is not declared under ${owner}: name it ${owner} or ${owner}.<name>`,
        );
      if (
        isRecord(setting.control) &&
        setting.control.kind === "list" &&
        !Object.hasOwn(setting.control, "fields")
      )
        fault(`${field}.control.fields`, UNFIELDED);
      const whenless = unwhened(setting.control, `${field}.control`);
      if (whenless !== null) fault(whenless, UNWHENED);
      const untrimmed = untrimmedIn(setting.control, `${field}.control`);
      if (untrimmed !== null) fault(untrimmed, UNTRIMMED);
      const unworded = unwordedIn(setting.control, `${field}.control`);
      if (unworded !== null) fault(unworded, UNWORDED);
      if (
        isRecord(setting.control) &&
        (TENDS_OWN_KINDS as readonly unknown[]).includes(setting.control.kind)
      )
        fault(
          `${field}.control`,
          `is the ${String(setting.control.kind)} kind, which is Tend's own: declare a list or a select`,
        );
      const pageless = undrawnIn(setting.control, `${field}.control`);
      if (pageless !== null) fault(pageless.at, pageless.words);
      const drawn = decodeWith(control, setting.control);
      if (drawn.kind === "refused") fault(`${field}.control`, drawn.why);
      const undrawn =
        setting.control.kind === "list" ? fieldsRefusal(setting.control) : null;
      if (undrawn !== null) fault(`${field}.control`, undrawn);
      if (!canWrite(setting.control, setting.default))
        fault(
          `${field}.default`,
          `cannot be written by its own ${setting.control.kind} field`,
        );
      const refuses = fn(setting.refuses, `${field}.refuses`, fault);
      const refusal = refuses(setting.default);
      if (refusal !== null)
        fault(`${field}.default`, `is refused by its own refuses: ${refusal}`);
      if (setting.gardenOnly !== undefined && setting.gardenOnly !== true)
        fault(`${field}.gardenOnly`, "must be true when given");
      const declares = {
        ...(setting.gardenOnly ? { gardenOnly: true as const } : {}),
        id,
        label: words(setting.label, `${field}.label`, fault),
        job: jobOf(id, setting.job, `${field}.job`, fault),
        default: structuredClone(setting.default),
        refuses,
        critical: criticalOf(id, setting.critical, `${field}.critical`, fault),
        shownOn: shownOf(setting.shownOn, `${field}.shownOn`, fault),
      };
      if (!("older" in setting))
        return { ...declares, control: structuredClone(setting.control) };
      if (setting.control.kind !== "list")
        fault(
          `${field}.older`,
          "reads an older shape as items, so only a list setting has one",
        );
      return {
        ...declares,
        control: structuredClone(setting.control as ListControl),
        older: fn(setting.older, `${field}.older`, fault),
      };
    },
  );

const secretsOf = (
  owner: string,
  secrets: unknown,
  fault: Fault,
): readonly SecretDecl[] =>
  listed<SecretDeclaration>(secrets, "secrets", fault).map((secret, index) => {
    const field = `secrets[${index}]`;
    const id = spelledAs(SettingId, secret.id, `${field}.id`, fault);
    if (!isUnder(owner, id))
      fault(
        `${field}.id`,
        `${id} is not declared under ${owner}: name it ${owner} or ${owner}.<name>`,
      );
    return { id, label: words(secret.label, `${field}.label`, fault) };
  });

export const ownedBy = (
  owner: string,
  declaration: { readonly settings: unknown; readonly secrets: unknown },
  fault: Fault,
): {
  readonly settings: readonly SettingDecl[];
  readonly secrets: readonly SecretDecl[];
} => {
  const settings = settingsOf(owner, declaration.settings, fault);
  const secrets = secretsOf(owner, declaration.secrets, fault);
  once(
    [...settings, ...secrets].map((setting) => setting.id),
    "settings and secrets",
    fault,
  );
  return { settings, secrets };
};

export const declared = <T>(
  what: string,
  id: unknown,
  build: (fault: Fault) => T,
): T =>
  declaredAs(
    `${what} ${JSON.stringify(typeof id === "string" ? id : String(id))}`,
    build,
  );

export const declaredAs = <T>(named: string, build: (fault: Fault) => T): T => {
  const fault = faultFor(named);
  try {
    return deepFreeze(build(fault));
  } catch (error) {
    if (error instanceof Faulty) throw new Error(error.message);
    throw error;
  }
};

export const listensOf = (
  declared: readonly unknown[],
  fault: Fault,
): readonly Listener[] => {
  const listens = listed<ListenerDeclaration<unknown>>(
    declared,
    "listens",
    fault,
  ).map((listener, index): Listener => {
    const field = `listens[${index}]`;
    return {
      id: spelledAs(ListenerId, listener.id, `${field}.id`, fault),
      every: often(listener.every, `${field}.every`, fault),
      when: fn(listener.when, `${field}.when`, fault),
      then: fn(listener.then, `${field}.then`, fault),
    };
  });
  once(
    listens.map((listener) => listener.id),
    "listens",
    fault,
  );
  return listens;
};
