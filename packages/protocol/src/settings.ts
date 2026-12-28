import { message, type MessageOf } from "./message";
import {
  filledSince,
  flag,
  isRecord,
  json,
  list,
  nullable,
  shapeNamed,
  struct,
  text,
  union,
  whole,
  words,
  type Shaped,
  type Json,
} from "./decode";
import {
  ComponentId,
  JobId,
  ONE_WORD,
  ProgramName,
  RoleId,
  SettingId,
  TendyId,
  ToolkitId,
} from "./ids";

export type SelectOption = { readonly value: string; readonly words: string };

export type DrawnControl =
  | { readonly kind: "select"; readonly options: readonly SelectOption[] }
  | { readonly kind: "toggle" }
  | { readonly kind: "text"; readonly trims: boolean }
  | { readonly kind: "json" }
  | { readonly kind: "folder" }
  | { readonly kind: "repository" }
  | { readonly kind: "count"; readonly least: number; readonly most: number }
  | { readonly kind: "duration"; readonly least: number }
  | { readonly kind: "sshHost" }
  | { readonly kind: "machine" }
  | { readonly kind: "role"; readonly none: string | null }
  | { readonly kind: "toolkit" }
  | { readonly kind: "component" }
  | { readonly kind: "moment" };

export type FieldControl =
  | DrawnControl
  | { readonly kind: "programKind"; readonly machine: readonly string[] }
  | { readonly kind: "programName"; readonly program: readonly string[] }
  | {
      readonly kind: "executable";
      readonly machine: readonly string[];
      readonly program: readonly string[];
    }
  | { readonly kind: "mcpTools"; readonly server: readonly string[] };

export type Applies = {
  readonly path: readonly string[];
  readonly is: readonly string[];
};

export type ItemField = {
  readonly path: readonly string[];
  readonly label: string;
  readonly control: FieldControl;
  readonly when: Applies | null;
};

export type ListControl = {
  readonly kind: "list";
  readonly titledBy: string;
  readonly shows: readonly (readonly string[])[];
  readonly starts: Json;
  readonly fields: readonly ItemField[];
};

export type Plain = DrawnControl | { readonly kind: "secret" } | ListControl;

export type TendsOwn =
  | { readonly kind: "programs"; readonly list: ListControl }
  | { readonly kind: "carried"; readonly list: ListControl }
  | { readonly kind: "starts"; readonly list: ListControl }
  | { readonly kind: "fallbacks"; readonly list: ListControl }
  | { readonly kind: "gate"; readonly options: readonly SelectOption[] };

export type Control = Plain | TendsOwn;

export const TENDS_OWN_KINDS: readonly TendsOwn["kind"][] = [
  "programs",
  "carried",
  "starts",
  "fallbacks",
  "gate",
];

export const plainOf = (control: Control): Plain => {
  if (control.kind === "gate")
    return { kind: "select", options: control.options };
  if (
    control.kind === "programs" ||
    control.kind === "carried" ||
    control.kind === "starts" ||
    control.kind === "fallbacks"
  )
    return control.list;
  return control;
};

export const listOf = (control: Control): ListControl | null => {
  const plain = plainOf(control);
  return plain.kind === "list" ? plain : null;
};

const SELECT_OPTIONS = list(struct<SelectOption>({ value: text, words: text }));

const DRAWN = {
  select: { options: SELECT_OPTIONS },
  toggle: {},
  text: { trims: flag },
  json: {},
  folder: {},
  repository: {},
  count: { least: whole, most: whole },
  duration: { least: whole },
  sshHost: {},
  machine: {},
  role: { none: nullable(text) },
  toolkit: {},
  component: {},
  moment: {},
} as const;

export const fieldControl = union<FieldControl>({
  ...DRAWN,
  programKind: { machine: list(text) },
  programName: { program: list(text) },
  executable: { machine: list(text), program: list(text) },
  mcpTools: { server: list(text) },
});

const applies = struct<Applies>({ path: list(text), is: list(text) });

const itemField: Shaped<ItemField> = shapeNamed(
  "itemField",
  struct<ItemField>({
    path: list(text),
    label: text,
    control: fieldControl,
    when: nullable(applies),
  }),
);

const LIST = {
  titledBy: text,
  shows: list(list(text)),
  starts: json,
  fields: list(itemField),
};

const listControl = union<ListControl>({ list: LIST });

export const control = union<Control>({
  ...DRAWN,
  secret: {},
  list: LIST,
  programs: { list: listControl },
  carried: { list: listControl },
  starts: { list: listControl },
  fallbacks: { list: listControl },
  gate: { options: SELECT_OPTIONS },
});

const MINUTE_MS = 60_000;

const CANNOT_TAKE = " cannot take that value: ";

const ENDS_A_SENTENCE = /[.!?]$/;

export const cannotTakeWords = (named: string, why: string): string =>
  `${named}${CANNOT_TAKE}${why}${ENDS_A_SENTENCE.test(why) ? "" : "."}`;

export const whyAlone = (label: string, words: string): string => {
  const said = `${label}${CANNOT_TAKE}`;
  if (!words.startsWith(said)) return words;
  const why = words.slice(said.length);
  return `${why.charAt(0).toUpperCase()}${why.slice(1)}`;
};

const counted = (count: number, one: string): string =>
  `${count} ${one}${count === 1 ? "" : "s"}`;

export const replacedWords = (
  above: string,
): { readonly today: string; readonly saved: string } => ({
  today: `These rules replace the ones from ${above} today. Once they are saved, the ones from ${above} apply here too.`,
  saved: `These rules replaced the ones from ${above} here until now. Now that they are saved, the ones from ${above} apply here too.`,
});

export const lengthWords = (ms: number): string => {
  const minutes = Math.floor(ms / MINUTE_MS);
  const hours = Math.floor(minutes / 60);
  const left = minutes % 60;
  if (hours === 0) return counted(left, "minute");
  return left === 0
    ? counted(hours, "hour")
    : `${counted(hours, "hour")} ${counted(left, "minute")}`;
};

const isWhole = (value: Json): value is number =>
  typeof value === "number" && Number.isInteger(value);

const timeWords = (ms: number): string =>
  ms < MINUTE_MS ? counted(Math.floor(ms / 1_000), "second") : lengthWords(ms);

const shorterRefusal = (least: number, value: Json): string => {
  const said = isWhole(value)
    ? `${timeWords(value)} is shorter`
    : `${JSON.stringify(value)} is not a whole number of milliseconds`;
  return `a length of time here is at least ${lengthWords(least)}, and ${said}`;
};

const ONE_NAME = /^[^\s\p{Cc}-][^\s\p{Cc}]*$/u;

const said = (value: Json): string =>
  typeof value === "string" ? value : JSON.stringify(value);

const repositoryRefusal = (value: Json): string | null =>
  typeof value === "string"
    ? null
    : `a repository is a folder named from the root, like /Users/you/code, or the address git fetches it from, and ${JSON.stringify(value)} is not text`;

const fromRoot = (value: Json): boolean =>
  typeof value === "string" && (value === "" || value.startsWith("/"));

const folderRefusal = (value: Json): string | null =>
  fromRoot(value)
    ? null
    : `a folder is named from the root, like /Users/you/code, or left empty while none is chosen, and ${said(value)} does not start at /`;

const oneName = (value: Json): boolean =>
  typeof value === "string" && (value === "" || ONE_NAME.test(value));

const roleRefusal = (none: string | null, value: Json): string | null => {
  if (value === null && none !== null) return null;
  if (
    typeof value === "string" &&
    (value === "" || RoleId.parse(value).kind === "id")
  )
    return null;
  return `a role here is one of the roles Tend has, like builder${none === null ? "" : ", or none"}, and ${JSON.stringify(value)} is not one`;
};

const toolkitRefusal = (value: Json): string | null =>
  typeof value === "string" &&
  (value === "" || ToolkitId.parse(value).kind === "id")
    ? null
    : `a toolkit's id is ${ONE_WORD}, and ${JSON.stringify(value)} is not one`;

const componentRefusal = (value: Json): string | null =>
  typeof value === "string" &&
  (value === "" || ComponentId.parse(value).kind === "id")
    ? null
    : `a component is a toolkit's id, a dot and one of its components, like board.garden, and ${JSON.stringify(value)} is not one`;

const ZONED =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

export const isZonedMoment = (value: Json): value is string =>
  typeof value === "string" &&
  ZONED.test(value) &&
  !Number.isNaN(Date.parse(value));

const isMoment = (value: Json): boolean => value === "" || isZonedMoment(value);

const isNames = (value: Json): boolean =>
  Array.isArray(value) &&
  value.every((one) => typeof one === "string" && one !== "");

export const valueAt = (
  item: Json,
  path: readonly string[],
): Json | undefined => {
  if (path.length === 0) return item;
  const [key, ...rest] = path as [string, ...string[]];
  return isRecord(item) && Object.hasOwn(item, key)
    ? valueAt((item as { readonly [key: string]: Json })[key]!, rest)
    : undefined;
};

export const appliesTo = (field: ItemField, item: Json): boolean => {
  if (field.when === null) return true;
  const held = valueAt(item, field.when.path);
  return typeof held === "string" && field.when.is.includes(held);
};

const EMPTY_WORDS: Readonly<Record<FieldControl["kind"], string | null>> = {
  text: "nothing is typed yet",
  select: "choose one",
  folder: "choose a folder",
  repository: "choose a repository",
  sshHost: "choose a host",
  machine: "choose a machine",
  programKind: "choose a kind",
  programName: "type a name, or choose its kind",
  executable: "type its path, or use one found",
  role: "choose a role",
  toolkit: "choose a toolkit",
  component: "choose a component",
  moment: "choose a date and a time",
  toggle: null,
  json: null,
  count: null,
  duration: null,
  mcpTools: null,
};

export const emptyWords = (control: FieldControl): string | null =>
  EMPTY_WORDS[control.kind];

export type ItemFieldRefusal =
  | { readonly kind: "empty"; readonly words: string }
  | { readonly kind: "wrong"; readonly words: string };

export const itemFieldRefusal = (
  field: ItemField,
  item: Json,
): ItemFieldRefusal | null => {
  const value = valueAt(item, field.path);
  if (value === undefined) return null;
  const { control } = field;
  if (
    value === "" &&
    control.kind === "select" &&
    !control.options.some((option) => option.value === "")
  )
    return { kind: "empty", words: EMPTY_WORDS.select! };
  const wrong = kindRefusal(field.control, value);
  if (wrong !== null) return { kind: "wrong", words: wrong };
  const empty =
    value === "" && appliesTo(field, item) ? emptyWords(field.control) : null;
  return empty === null ? null : { kind: "empty", words: empty };
};

const fieldRefusals = (
  fields: readonly ItemField[],
  item: Json,
  at: number,
): readonly string[] =>
  fields.flatMap((field) => {
    const refusal = itemFieldRefusal(field, item);
    if (refusal === null) return [];
    return [
      refusal.kind === "empty"
        ? `item ${at + 1}'s ${field.label} is empty: ${refusal.words}`
        : `item ${at + 1}'s ${field.label}: ${refusal.words}`,
    ];
  });

const listRefusal = (
  field: ListControl,
  value: Json,
  allRoles: boolean,
): string | null => {
  if (!Array.isArray(value)) return `its ${field.kind} field cannot write it`;
  return (
    value.flatMap((item, at) =>
      fieldRefusals(
        allRoles && isRecord(item) && item.role === "*"
          ? field.fields.filter((one) => one.control.kind !== "role")
          : field.fields,
        item,
        at,
      ),
    )[0] ?? null
  );
};

export const kindRefusal = (
  control: Control | FieldControl,
  value: Json,
): string | null => {
  const field =
    control.kind === "programKind" ||
    control.kind === "programName" ||
    control.kind === "executable" ||
    control.kind === "mcpTools"
      ? control
      : plainOf(control);
  const cannot = `its ${field.kind} field cannot write it`;
  if (field.kind === "select")
    return typeof value === "string" &&
      field.options.some((option) => option.value === value)
      ? null
      : cannot;
  if (field.kind === "toggle")
    return typeof value === "boolean" ? null : cannot;
  if (field.kind === "json") return null;
  if (field.kind === "list")
    return listRefusal(field, value, control.kind === "carried");
  if (field.kind === "folder") return folderRefusal(value);
  if (field.kind === "repository") return repositoryRefusal(value);
  if (field.kind === "count")
    return isWhole(value) && value >= field.least && value <= field.most
      ? null
      : `a count here is a whole number from ${field.least} to ${field.most}, and ${JSON.stringify(value)} is not`;
  if (field.kind === "duration")
    return isWhole(value) && value >= field.least
      ? null
      : shorterRefusal(field.least, value);
  if (field.kind === "sshHost")
    return oneName(value)
      ? null
      : `an ssh host is one name from ~/.ssh/config, like devbox, and ${JSON.stringify(value)} is not one`;
  if (field.kind === "machine")
    return oneName(value)
      ? null
      : `a machine is local or the name of a linked machine, like devbox, and ${JSON.stringify(value)} is not one`;
  if (field.kind === "programKind")
    return oneName(value)
      ? null
      : `a program's kind is one of the programs Tend can run, like pi, and ${JSON.stringify(value)} is not one`;
  if (field.kind === "programName")
    return typeof value === "string" &&
      (value === "" || ProgramName.parse(value).kind === "id")
      ? null
      : `a program's name is one word of letters, digits, '.', '_', ':' or '-', like claude-code, and ${JSON.stringify(value)} is not one`;
  if (field.kind === "role") return roleRefusal(field.none, value);
  if (field.kind === "toolkit") return toolkitRefusal(value);
  if (field.kind === "component") return componentRefusal(value);
  if (field.kind === "moment")
    return isMoment(value)
      ? null
      : `a moment is a date and a time with its zone, like 2027-01-31T17:00:00Z, and ${JSON.stringify(value)} is not one`;
  if (field.kind === "executable")
    return fromRoot(value)
      ? null
      : `a program's path is named from the root, like /usr/local/bin/pi, and ${said(value)} does not start at /`;
  if (field.kind === "mcpTools")
    return isNames(value)
      ? null
      : `pinned tools are a list of the names a server lists, and ${JSON.stringify(value)} is not a list`;
  return typeof value === "string" ? null : cannot;
};

const offeredFrom = (
  field: FieldControl,
): readonly (readonly [readonly string[], FieldControl["kind"]])[] => {
  if (field.kind === "programKind") return [[field.machine, "machine"]];
  if (field.kind === "programName") return [[field.program, "programKind"]];
  if (field.kind === "executable")
    return [
      [field.machine, "machine"],
      [field.program, "programKind"],
    ];
  if (field.kind === "mcpTools") return [[field.server, "text"]];
  return [];
};

const spot = (path: readonly string[]): string => path.join(".");

const whenRefusal = (
  list: ListControl,
  field: ItemField,
  named: string,
): string | null => {
  if (field.when === null) return null;
  const at = spot(field.when.path);
  const values = field.when.is.join(" or ");
  if (at === spot(field.path))
    return `${named} applies when ${at} is ${values}, which is itself`;
  if (field.when.is.length === 0)
    return `${named} applies when ${at} is none of nothing: name a value it applies at, or write when: null`;
  const on = list.fields.find((one) => spot(one.path) === at);
  if (on === undefined)
    return `${named} applies when ${at} is ${values}, and no field of the item is at ${at}`;
  if (on.when !== null)
    return `${named} applies when ${at} is ${values}, and ${at} applies only when ${spot(on.when.path)} is ${on.when.is.join(" or ")}: a field applies by one that always applies`;
  const wrong = field.when.is.find(
    (value) => kindRefusal(on.control, value) !== null,
  );
  return wrong === undefined
    ? null
    : `${named} applies when ${at} is ${wrong}, which its ${on.control.kind} field cannot write`;
};

const fieldRefusal = (
  list: ListControl,
  field: ItemField,
  at: number,
): string | null => {
  const named = `fields[${at}]`;
  if (field.path.length === 0) return `${named} names no place in the item`;
  const starts = valueAt(list.starts, field.path);
  if (starts === undefined)
    return `${named} at ${spot(field.path)} names a place its new item, starts, does not hold`;
  if (kindRefusal(field.control, starts) !== null)
    return `${named} at ${spot(field.path)} starts as ${JSON.stringify(starts)}, which its ${field.control.kind} field cannot write`;
  const wrong = offeredFrom(field.control).find(
    ([path, kind]) =>
      list.fields.find((one) => spot(one.path) === spot(path))?.control.kind !==
      kind,
  );
  if (wrong !== undefined)
    return `${named} is offered from ${spot(wrong[0])}, which is not a ${wrong[1]} field`;
  return whenRefusal(list, field, named);
};

export const fieldsRefusal = (list: ListControl): string | null => {
  if (list.fields.length === 0)
    return "fields names none: a list says the fields of its item";
  const spots = list.fields.map((field) => spot(field.path));
  const twice = spots.find((one, at) => spots.indexOf(one) !== at);
  if (twice !== undefined) return `fields names ${twice} twice`;
  return (
    list.fields
      .map((field, at) => fieldRefusal(list, field, at))
      .find((refusal) => refusal !== null) ?? null
  );
};

export const canWrite = (field: Control | FieldControl, value: Json): boolean =>
  kindRefusal(field, value) === null;

export type Setting = {
  readonly id: SettingId;
  readonly path: readonly string[];
  readonly label: string;
  readonly value: Json;
  readonly control: Control;
};

export const settingFields = {
  id: SettingId,
  path: list(text),
  label: text,
  value: json,
  control,
};

export const setting = shapeNamed("setting", struct<Setting>(settingFields));

export const writeAt = (
  now: Json,
  path: readonly string[],
  value: Json,
): Json | null => {
  if (path.length === 0) return value;
  const [key, ...rest] = path as [string, ...string[]];
  if (!isRecord(now) || !Object.hasOwn(now, key)) return null;
  const written = writeAt(
    (now as { readonly [key: string]: Json })[key]!,
    rest,
    value,
  );
  return written === null ? null : { ...now, [key]: written };
};

export type From =
  | { readonly kind: "chosen"; readonly at: TendyId }
  | { readonly kind: "machine" }
  | { readonly kind: "default" }
  | { readonly kind: "unheard"; readonly at: TendyId };

export const from = union<From>({
  chosen: { at: TendyId },
  machine: {},
  default: {},
  unheard: { at: TendyId },
});

export type ListItem = { readonly value: Json; readonly from: From };

export const listItem = struct<ListItem>({ value: json, from });

export type JobPicks =
  | { readonly kind: "none" }
  | { readonly kind: "roles"; readonly roles: readonly RoleId[] }
  | { readonly kind: "rest" };

type TendJobDeclared = { readonly name: string; readonly picks: JobPicks };

const NO_PICKS: JobPicks = { kind: "none" };

export const SAFETY_REVIEWER = RoleId.spelled("safety-reviewer");

export const TEND_JOBS = {
  models: { name: "Models and accounts", picks: { kind: "rest" } },
  safety: {
    name: "Safety",
    picks: { kind: "roles", roles: [SAFETY_REVIEWER] },
  },
  pullRequests: { name: "Pull requests and review", picks: NO_PICKS },
  gardens: { name: "Gardens and roles", picks: NO_PICKS },
  machines: { name: "Machines and phone", picks: NO_PICKS },
  look: { name: "Look and keys", picks: NO_PICKS },
} as const satisfies { readonly [job: string]: TendJobDeclared };

export type TendJob = keyof typeof TEND_JOBS;

export const TEND_JOB_IDS = Object.keys(TEND_JOBS) as readonly TendJob[];

export const tendJobOf = (job: JobId): TendJob | null =>
  TEND_JOB_IDS.find((one) => one === job) ?? null;

const picksOf = (job: JobId): JobPicks => {
  const own = tendJobOf(job);
  return own === null ? NO_PICKS : TEND_JOBS[own].picks;
};

const namedPicks = (role: string): boolean =>
  TEND_JOB_IDS.some((job) => {
    const picks: JobPicks = TEND_JOBS[job].picks;
    return picks.kind === "roles" && picks.roles.some((one) => one === role);
  });

export const holdsPicks = (job: JobId): boolean => picksOf(job).kind !== "none";

export const picksHeld = (job: JobId, role: string): boolean => {
  const picks = picksOf(job);
  switch (picks.kind) {
    case "none":
      return false;
    case "roles":
      return picks.roles.some((one) => one === role);
    case "rest":
      return !namedPicks(role);
  }
};

export const tendJobId = (job: TendJob): JobId => JobId.spelled(job);

export type ListedJob = { readonly id: JobId; readonly name: string };

export const listedJob = struct<ListedJob>({ id: JobId, name: text });

export const tendJobListed = (job: TendJob): ListedJob => ({
  id: tendJobId(job),
  name: TEND_JOBS[job].name,
});

export type Runs = "later" | "never";

export type ListedCritical = { readonly why: string; readonly runs: Runs };

export const listedCritical = struct<ListedCritical>({
  why: text,
  runs: words<Runs>(["later", "never"]),
});

export type ListedSetting = {
  readonly setting: Setting;
  readonly heading: string;
  readonly job: ListedJob;
  readonly chosen: boolean;
  readonly from: From;
  readonly above: From;
  readonly aboveValue: Json;
  readonly default: Json;
  readonly items: readonly ListItem[] | null;
  readonly critical: ListedCritical | null;
  /** The garden above that does not decide this setting here, since it runs on a linked machine. */
  readonly passes: TendyId | null;
};

export const comparedSettings = message({
  garden: TendyId,
  values: list(message({ id: SettingId, from, value: json })),
});
export type ComparedSettings = MessageOf<typeof comparedSettings>;
export const compareSettings = message({ ids: list(SettingId) });

export const listedSetting = shapeNamed(
  "listedSetting",
  filledSince(
    { passes: null },
    struct<ListedSetting>({
      setting,
      heading: text,
      job: listedJob,
      chosen: flag,
      from,
      above: from,
      aboveValue: json,
      default: json,
      items: nullable(list(listItem)),
      critical: nullable(listedCritical),
      passes: nullable(TendyId),
    }),
  ),
);

// What a garden takes where it holds nothing of its own. Null where the garden above has not been heard from: the value listed there is the declared default, not what that garden holds.
export const heardAbove = (
  listed: Pick<ListedSetting, "above" | "aboveValue">,
): Json => (listed.above.kind === "unheard" ? null : listed.aboveValue);

export type SettingChoice = MessageOf<typeof settingChoice>;
export const settingChoice = message({
  tendy: TendyId,
  id: SettingId,
  path: list(text),
  value: json,
});

export type SettingAdded = MessageOf<typeof settingAdded>;
export const settingAdded = message({
  tendy: TendyId,
  id: SettingId,
  item: json,
});

export type SettingHere = MessageOf<typeof settingHere>;
export const settingHere = message({
  id: SettingId,
  path: list(text),
  value: json,
});

// A setting of a machine's own, changed over what the page read of it.
export type SettingChangedHere = MessageOf<typeof settingChangedHere>;
export const settingChangedHere = message({
  id: SettingId,
  value: json,
  was: json,
});

export type SettingChangedOn = MessageOf<typeof settingChangedOn>;
export const settingChangedOn = message({
  machine: text,
  id: SettingId,
  value: json,
  was: json,
});

export type SecretGiving = { readonly id: SettingId; readonly value: string };

export const secretGiving = struct<SecretGiving>({
  id: SettingId,
  value: text,
});

export type SecretNamed = { readonly id: SettingId };

export const secretNamed = struct<SecretNamed>({ id: SettingId });

export const REPOSITORY = SettingId.spelled("repository");

export const AUTOMATIONS_CHOICES = ["off", "on"] as const;

export type Automations = (typeof AUTOMATIONS_CHOICES)[number];

export const AUTOMATIONS_DEFAULT: Automations = "on";

const AUTOMATIONS_WORDS: Readonly<Record<Automations, string>> = {
  off: "Off",
  on: "On",
};

export const AUTOMATIONS_OPTIONS: readonly SelectOption[] =
  AUTOMATIONS_CHOICES.map((value) => ({
    value,
    words: AUTOMATIONS_WORDS[value],
  }));

export const automations = words<Automations>(AUTOMATIONS_CHOICES);

export type GardenAutomations = MessageOf<typeof gardenAutomations>;
export const gardenAutomations = message({
  garden: TendyId,
  automations,
});

export type GardenRepository = MessageOf<typeof gardenRepository>;
export const gardenRepository = message({
  garden: TendyId,
  repository: text,
  from,
  above: from,
});

export const APPEARANCE_CHOICES = ["light", "dark", "system"] as const;

export type Appearance = (typeof APPEARANCE_CHOICES)[number];

export type MachineAppearance = MessageOf<typeof machineAppearance>;
export const machineAppearance = message({
  machine: text,
  appearance: words<Appearance>(APPEARANCE_CHOICES),
});

export type CarriedFrom =
  | { readonly kind: "role" }
  | {
      readonly kind: "garden";
      readonly at: TendyId;
      readonly also: readonly TendyId[];
    };

export type CarryFault = "role" | "toolkit" | "base" | "always";

export type Carrying = {
  readonly role: RoleId;
  readonly toolkit: ToolkitId;
  readonly name: string;
  readonly from: CarriedFrom;
  readonly fault: CarryFault | null;
};

export type ToolkitFrom = "tend" | "yours";

export type Carriable = {
  readonly id: ToolkitId;
  readonly name: string;
  readonly from: ToolkitFrom;
};

export type CarryRole = { readonly id: RoleId; readonly name: string };

export type RolesCarried = {
  readonly roles: readonly CarryRole[];
  readonly carriable: readonly Carriable[];
  readonly carried: readonly Carrying[];
};

const carriedFrom = union<CarriedFrom>({
  role: {},
  garden: { at: TendyId, also: list(TendyId) },
});

const carrying = struct<Carrying>({
  role: RoleId,
  toolkit: ToolkitId,
  name: text,
  from: carriedFrom,
  fault: nullable(words<CarryFault>(["role", "toolkit", "base", "always"])),
});

const carriable = struct<Carriable>({
  id: ToolkitId,
  name: text,
  from: words<ToolkitFrom>(["tend", "yours"]),
});

const carryRole = struct<CarryRole>({ id: RoleId, name: text });

export const rolesCarried = struct<RolesCarried>({
  roles: list(carryRole),
  carriable: list(carriable),
  carried: list(carrying),
});

export type StartedFrom =
  { readonly kind: "garden"; readonly at: TendyId } | { readonly kind: "role" };

export type KeptBoard = {
  readonly component: ComponentId;
  readonly at: TendyId;
};

export type PassedOver = KeptBoard & { readonly why: string };

export type RoleBoard = {
  readonly role: RoleId;
  readonly component: ComponentId | null;
  readonly from: StartedFrom;
  readonly skipped: readonly PassedOver[];
  readonly kept: readonly KeptBoard[];
};

export type BoardKit = {
  readonly id: ToolkitId;
  readonly name: string;
  readonly from: ToolkitFrom;
  readonly components: readonly ComponentId[];
};

export type RolesStarted = {
  readonly roles: readonly CarryRole[];
  readonly kits: readonly BoardKit[];
  readonly started: readonly RoleBoard[];
};

const keptBoard = struct<KeptBoard>({ component: ComponentId, at: TendyId });

const passedOver = struct<PassedOver>({
  component: ComponentId,
  at: TendyId,
  why: text,
});

const roleBoard = struct<RoleBoard>({
  role: RoleId,
  component: nullable(ComponentId),
  from: union<StartedFrom>({ garden: { at: TendyId }, role: {} }),
  skipped: list(passedOver),
  kept: list(keptBoard),
});

const boardKit = struct<BoardKit>({
  id: ToolkitId,
  name: text,
  from: words<ToolkitFrom>(["tend", "yours"]),
  components: list(ComponentId),
});

export const rolesStarted = struct<RolesStarted>({
  roles: list(carryRole),
  kits: list(boardKit),
  started: list(roleBoard),
});
