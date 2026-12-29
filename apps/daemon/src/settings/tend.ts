import {
  ALLOWED_APPS,
  allowedApp,
} from "../../../../packages/tend/src/allowed-apps";
import {
  APPEARANCE_CHOICES,
  ROLE_LISTENERS,
  list,
  lockList,
  sameJson,
  type LockedListener,
  AUTOMATIONS_DEFAULT,
  AUTOMATIONS_OPTIONS,
  ComponentId,
  decodeWith,
  GATE_SAFETY,
  GATE_WORDS,
  heardAbove,
  letsThrough,
  typesGateWords,
  isRecord,
  ModelId,
  MODEL_DEFAULTS,
  MODEL_MATCHES,
  modelDefault,
  readModelMatches,
  pickedModelBan,
  REPOSITORY,
  RoleId,
  SettingId,
  writeAt,
  type Answer,
  type Appearance,
  type Automations,
  type From,
  type GardenRepository,
  type ModelBan,
  type ProgramName,
  type Json,
  type ListControl,
  type ListedSetting,
  type ListItem,
  type MovedSetting,
  type CarryRole,
  type RolesCarried,
  type RolesStarted,
  type TendyId,
  type ToolkitFrom,
  tendJobId,
  folderPathOf,
} from "../../../../packages/protocol/src/index";
import {
  keysRefusal,
  OVERLAY_EXCLUDED_SETTING,
  OVERLAY_KEYS_DEFAULT,
  OVERLAY_KEYS_SETTING,
  OVERLAY_LISTEN_SETTING,
  OVERLAY_ON_SETTING,
  OVERLAY_OUT_OF_CAPTURES_SETTING,
  OVERLAY_WAKE_WORDS_SETTING,
  OVERLAY_WATCH_FOR_SETTING,
  OVERLAY_WATCH_SETTING,
  overlayOnRefusal,
  spelledKeys,
  switchRefusal,
  wakeWordsRefusal,
  WATCH_FOR_DEFAULT_MS,
  WATCH_FOR_LEAST_MS,
  WAKE_WORDS_DEFAULT,
  watchForRefusal,
} from "../../../../packages/protocol/src/overlay";
import type { ProgramEntry } from "../../../../packages/programs/src/entries";
import type { SpentSign } from "../../../../packages/programs/src/spent";
import {
  gardenCalled,
  gardensAbove,
  getTendy,
  type Roster,
} from "../../../../packages/tend/src/ports";
import { parseRemote } from "../../../../packages/repo/src/index";
import { refused } from "../../../../packages/tend/src/answers";
import type {
  ChosenIn,
  KeptAt,
} from "../../../../packages/tend/src/kept-command";
import {
  cannotTake,
  refusesNothing,
  type SettingDecl,
} from "../../../../packages/tend/src/declare";
import {
  canBeGiven,
  carriable,
  carriedRefusal,
  carriedWhy,
  ROLES_CARRY_TITLE,
  takesToolkits,
  type Carried,
  type KeptCarry,
} from "../../../../packages/tend/src/holding";
import { ToolkitId } from "../../../../packages/tend/src/ids";
import type { Role } from "../../../../packages/tend/src/role";
import type { Toolkit } from "../../../../packages/tend/src/toolkit";
import {
  declaredComponents,
  ROLES_BOARD_TITLE,
  startOf,
  startRefusal,
  type KeptStart,
  type Starts,
} from "../../../../packages/tend/src/starts";
import type { SettingValue } from "../../../../packages/tend/src/tend";
import type { Safety } from "../gate/index";
import {
  BANNED_MODELS_TITLE,
  LADDERS_LIST,
  laddersIn,
  laddersRefusal,
  laddersRefusalIn,
  poolsIn,
  unlistedPoolRefusal,
  unlistedRefusal,
} from "../models/index";
import type { Registry } from "../registry/index";
import { foldersRefusal } from "../worktrees/rebuildable";
import type { Offered } from "./change";
import { PROJECTS_ANSWERED } from "./projects";
import type { Scope, Settings, Taken } from "./index";

const SAFETY_WORDS: { readonly [S in Safety]: string } = {
  reviewing: "Reviews each call",
  yolo: "Lets every call through",
};

export const SNOOZE_ROLE = SettingId.spelled("snooze.role");

export const SNOOZE_ROLE_SETTING: SettingDecl = {
  shownOn: "page",
  job: tendJobId("gardens"),
  id: SNOOZE_ROLE,
  label: "The Backyard's role",
  default: "gardener",
  control: { kind: "role", none: null },
  refuses: refusesNothing,
  critical: {
    why: "it chooses the role that keeps every snoozed garden",
    runs: "never",
  },
};

export const snoozeRoleOf = (read: SettingValue | null): RoleId => {
  const value = valueOf(read);
  return typeof value === "string" && value !== ""
    ? RoleId.spelled(value)
    : RoleId.spelled("gardener");
};

export const SNOOZE_AT_ONCE = SettingId.spelled("snooze.atOnce");

const AT_ONCE_COUNTS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

export type AtOnce = "free" | (typeof AT_ONCE_COUNTS)[number];

export const SNOOZE_AT_ONCE_SETTING: SettingDecl = {
  shownOn: "page",
  job: tendJobId("gardens"),
  id: SNOOZE_AT_ONCE,
  label: "Snoozed turns at once",
  default: "free",
  control: {
    kind: "select",
    options: [
      { value: "free", words: "No limit" },
      ...AT_ONCE_COUNTS.map((count) => ({
        value: String(count),
        words: String(count),
      })),
    ],
  },
  refuses: refusesNothing,
  critical: {
    why: "it sets how slowly every snoozed garden works",
    runs: "never",
  },
};

export const atOnceOf = (read: SettingValue | null): AtOnce => {
  const value = valueOf(read);
  return AT_ONCE_COUNTS.find((count) => String(count) === value) ?? "free";
};

export const GATE_SAFETY_SETTING: SettingDecl = {
  shownOn: "page",
  job: tendJobId("safety"),
  id: GATE_SAFETY,
  label: "Safety",
  default: "reviewing",
  control: {
    kind: "gate",
    options: [
      { value: "reviewing", words: SAFETY_WORDS.reviewing },
      { value: "yolo", words: SAFETY_WORDS.yolo },
    ],
  },
  refuses: refusesNothing,
  critical: {
    why: "it is the fence every call of a Tendy passes",
    runs: "never",
    tightens: (value) => value === "reviewing",
  },
};

const fromWords = (from: From, garden: (id: TendyId) => string): string => {
  if (from.kind === "chosen") return `from ${garden(from.at)}`;
  if (from.kind === "unheard") return `from ${garden(from.at)}, not heard from`;
  return from.kind === "machine" ? "from this machine" : "its default";
};

const sameFrom = (a: From, b: From): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

const movedSettings = (
  settings: Pick<Settings, "sources">,
  garden: (id: TendyId) => string,
  from: TendyId,
  to: TendyId,
): readonly MovedSetting[] => {
  const after = new Map(settings.sources(to).map((one) => [one.id, one.from]));
  return settings.sources(from).flatMap(({ id, label, critical, from }) => {
    const becomes = after.get(id);
    if (becomes === undefined || sameFrom(from, becomes)) return [];
    return [
      {
        id,
        label,
        critical,
        was: fromWords(from, garden),
        becomes: fromWords(becomes, garden),
      },
    ];
  });
};

export const safetyMoved = (
  was: Safety,
  becomes: Safety,
): MovedSetting | null =>
  was === becomes
    ? null
    : {
        id: GATE_SAFETY,
        label: GATE_SAFETY_SETTING.label,
        critical: GATE_SAFETY_SETTING.critical !== null,
        was: SAFETY_WORDS[was].toLowerCase(),
        becomes: SAFETY_WORDS[becomes].toLowerCase(),
      };

// Where a command kept in a setting comes from. A value that reads the same as the declared default counts as not chosen.
export const chosenAt =
  (settings: Pick<Settings, "one" | "declared">, roster: () => Roster) =>
  (garden: TendyId, id: SettingId): ChosenIn | null => {
    const one = settings.one(garden, id);
    if (one === null) return null;
    const now = roster();
    const keptAt = (at: TendyId): KeptAt => {
      const entry = getTendy(now, at);
      return {
        setting: id,
        label: one.setting.label,
        why: settings.declared(id)?.critical?.why ?? null,
        garden: at,
        gardenName: entry === null ? at : gardenCalled(entry),
      };
    };
    return {
      at:
        one.from.kind !== "chosen" || sameJson(one.setting.value, one.default)
          ? null
          : keptAt(one.from.at),
      way: [garden, ...gardensAbove(now, garden)].map(keptAt),
    };
  };

// What a garden chose for a setting itself, or null where it chose nothing. Nothing is known of a setting no toolkit declares now, or of a garden whose machine was not heard.
export const choseIn =
  (settings: Pick<Settings, "one">) =>
  (garden: TendyId, id: SettingId): Json | undefined => {
    const one = settings.one(garden, id);
    if (one === null || one.from.kind === "unheard") return undefined;
    return one.from.kind === "chosen" && one.from.at === garden
      ? one.setting.value
      : null;
  };

export const moveChanges =
  (
    settings: Pick<Settings, "sources">,
    roster: () => Roster,
    safety: (garden: TendyId) => Safety,
  ) =>
  (from: TendyId, to: TendyId): readonly MovedSetting[] => {
    const garden = (id: TendyId): string => {
      const entry = getTendy(roster(), id);
      return entry === null ? "a garden no longer listed" : gardenCalled(entry);
    };
    const moved = movedSettings(settings, garden, from, to);
    const changed = safetyMoved(safety(from), safety(to));
    return changed === null
      ? moved
      : [changed, ...moved.filter((one) => one.id !== GATE_SAFETY)];
  };

export const FIRST_RUN = SettingId.spelled("first-run");

export const FIRST_RUN_SETTING: SettingDecl = {
  shownOn: "page",
  job: tendJobId("gardens"),
  id: FIRST_RUN,
  label: "First run",
  default: "asks",
  control: {
    kind: "select",
    options: [
      {
        value: "asks",
        words:
          "Asks which programs Tendies use and whether Safety checks each call",
      },
      { value: "answered", words: "Answered" },
    ],
  },
  refuses: refusesNothing,
  critical: {
    why: "it skips the first questions about programs and Safety",
    runs: "never",
  },
};

export const AUTOMATIONS = SettingId.spelled("automations");

export const AUTOMATIONS_SETTING: SettingDecl = {
  job: tendJobId("gardens"),
  shownOn: "page",
  id: AUTOMATIONS,
  label: "Automations",
  default: AUTOMATIONS_DEFAULT,
  control: { kind: "select", options: AUTOMATIONS_OPTIONS },
  refuses: refusesNothing,
  critical: {
    why: "it starts work on a clock and hands pull requests on to be fixed",
    runs: "never",
    tightens: (value) => value === "off",
  },
};

export const PROGRAMS = SettingId.spelled("programs");

export const MODELS_LADDERS = SettingId.spelled("models.ladders");

export const MODELS_LADDERS_SETTING: SettingDecl = {
  shownOn: "page",
  job: tendJobId("models"),
  id: MODELS_LADDERS,
  label: "Model defaults",
  default: [],
  control: { kind: "fallbacks", list: LADDERS_LIST },
  refuses: laddersRefusal,
  critical: {
    why: "it spends your seats and names your accounts",
    runs: "never",
  },
};

export const MODELS_BANNED = SettingId.spelled("models.banned");

export const MODEL_DEFAULTS_SETTING: SettingDecl = {
  shownOn: "page",
  job: tendJobId("models"),
  id: MODEL_DEFAULTS,
  label: "Model presets",
  default: [],
  control: {
    kind: "list",
    titledBy: "role",
    shows: [],
    starts: { role: null, model: null, effort: null, lock: null },
    fields: ["role", "model", "effort", "lock"].map((field) => ({
      path: [field],
      label: field,
      control: { kind: "json" as const },
      when: null,
    })),
  },
  refuses: (value) => {
    const read = decodeWith(list(modelDefault), value);
    if (read.kind === "refused") return read.why;
    const seen = new Set<RoleId | null>();
    for (const preset of read.value) {
      if (seen.has(preset.role))
        return "Choose one default per role or garden.";
      seen.add(preset.role);
      if (!preset.model && (!preset.lock || preset.effort))
        return "Choose a model or lock a provider.";
      if (preset.lock && !preset.lock.machine.trim())
        return "Choose a provider on a machine.";
    }
    return null;
  },
  critical: {
    why: "it changes which model and provider a Tendy uses",
    runs: "never",
  },
};
export const MODEL_MATCHES_SETTING: SettingDecl = {
  shownOn: "page",
  job: tendJobId("models"),
  id: MODEL_MATCHES,
  label: "Model matches",
  default: [],
  control: {
    kind: "list",
    titledBy: "id",
    shows: [],
    starts: { provider: "", program: "", id: "", evidence: "", model: null },
    fields: ["provider", "program", "id", "evidence", "model"].map((field) => ({
      path: [field],
      label: field,
      control: { kind: "json" as const },
      when: null,
    })),
  },
  refuses: (value) => {
    const read = readModelMatches(value);
    if (read.kind === "refused") return read.why;
    const seen = new Set<string>();
    for (const rule of read.value) {
      const id = JSON.stringify([rule.provider, rule.id]);
      if (seen.has(id)) return "Decide each model match once.";
      seen.add(id);
    }
    return null;
  },
  critical: {
    why: "it changes which provider offers can run a model",
    runs: "never",
  },
};

const BANNED_WORDS =
  "each item names a model or pattern as { model } (banned everywhere) or { model, on } (banned on a pool, program, or account)";

const banOf = (item: Json): ModelBan | null => {
  const read = decodeWith(pickedModelBan, item);
  return read.kind === "decoded" ? read.value : null;
};

const bannedRefusal = (value: Json): string | null => {
  if (!Array.isArray(value))
    return `${MODELS_BANNED} is a list of banned models: ${BANNED_WORDS}`;
  const bad = value.findIndex((item) => banOf(item) === null);
  return bad === -1 ? null : `item ${bad + 1} is not one: ${BANNED_WORDS}`;
};

const BANNED_LIST: ListControl = {
  kind: "list",
  titledBy: "model",
  shows: [],
  starts: { model: "" },
  fields: [
    {
      path: ["model"],
      label: "Model",
      control: { kind: "text", trims: true },
      when: null,
    },
  ],
};

export const MODELS_BANNED_SETTING: SettingDecl = {
  shownOn: "page",
  job: tendJobId("models"),
  id: MODELS_BANNED,
  label: BANNED_MODELS_TITLE,
  default: [],
  control: BANNED_LIST,
  refuses: bannedRefusal,
  critical: {
    why: "it decides which models may be used",
    runs: "never",
    tightens: () => true,
  },
};

export const bansIn = (value: Json): readonly ModelBan[] =>
  Array.isArray(value) ? value.flatMap((item) => banOf(item) ?? []) : [];

export const bannedIn = (value: Json): readonly ModelId[] =>
  bansIn(value).flatMap((ban) => {
    if (ban.on.kind !== "everywhere") return [];
    const parsed = ModelId.parse(ban.model);
    return parsed.kind === "id" ? [parsed.id] : [];
  });

export const MODELS_SPENT = SettingId.spelled("models.spent");

const SPENT_WORDS =
  "each item names the HTTP status of a provider's error and words that error holds, as { status, says }, for an error that means the key or account behind a model is spent";

const spentSignOf = (item: Json): SpentSign | null => {
  if (
    !isRecord(item) ||
    Object.keys(item).length !== 2 ||
    typeof item.status !== "string" ||
    typeof item.says !== "string"
  )
    return null;
  const status = Number(item.status);
  return /^[1-5]\d\d$/.test(item.status) && item.says.trim() !== ""
    ? { status, says: item.says.trim() }
    : null;
};

const spentRefusal = (value: Json): string | null => {
  if (!Array.isArray(value))
    return `${MODELS_SPENT} is a list of errors: ${SPENT_WORDS}`;
  const bad = value.findIndex((item) => spentSignOf(item) === null);
  return bad === -1 ? null : `item ${bad + 1} is not one: ${SPENT_WORDS}`;
};

const SPENT_LIST: ListControl = {
  kind: "list",
  titledBy: "says",
  shows: [["status"]],
  starts: { status: "", says: "" },
  fields: [
    {
      path: ["status"],
      label: "Status",
      control: { kind: "text", trims: true },
      when: null,
    },
    {
      path: ["says"],
      label: "The error holds",
      control: { kind: "text", trims: true },
      when: null,
    },
  ],
};

export const MODELS_SPENT_SETTING: SettingDecl = {
  shownOn: "page",
  job: tendJobId("models"),
  id: MODELS_SPENT,
  label: "Errors that mean a key is spent",
  default: [],
  control: SPENT_LIST,
  refuses: spentRefusal,
  critical: {
    why: "it decides when a Tendy leaves its model for the next one on its Fallbacks",
    runs: "never",
  },
};

export const spentSignsIn = (value: Json): readonly SpentSign[] =>
  Array.isArray(value) ? value.flatMap((item) => spentSignOf(item) ?? []) : [];

export const APPEARANCE = SettingId.spelled("appearance");

export const CODE_OWN = SettingId.spelled("code.own");

export const OVERLAY_ON = SettingId.spelled(OVERLAY_ON_SETTING);

export const OVERLAY_KEYS = SettingId.spelled(OVERLAY_KEYS_SETTING);

export const OVERLAY_EXCLUDED = SettingId.spelled(OVERLAY_EXCLUDED_SETTING);

export const OVERLAY_WAKE_WORDS = SettingId.spelled(OVERLAY_WAKE_WORDS_SETTING);

export const OVERLAY_ALLOWED = SettingId.spelled(ALLOWED_APPS);

const ONE_LINE = { kind: "text", trims: true } as const;

export const OVERLAY_SETTINGS: readonly SettingDecl[] = [
  {
    shownOn: "page",
    job: tendJobId("look"),
    id: OVERLAY_ON,
    label: "Home's Tendy over your other windows",
    default: "off",
    control: {
      kind: "select",
      options: [
        { value: "off", words: "Off" },
        { value: "on", words: "On" },
      ],
    },
    refuses: overlayOnRefusal,
    critical: null,
  },
  {
    shownOn: "page",
    job: tendJobId("look"),
    id: OVERLAY_KEYS,
    label: "The keys that open Home's Tendy",
    default: spelledKeys(OVERLAY_KEYS_DEFAULT),
    control: { kind: "text", trims: true },
    refuses: keysRefusal,
    critical: null,
  },
  {
    shownOn: "page",
    job: tendJobId("look"),
    id: SettingId.spelled(OVERLAY_WATCH_SETTING),
    label:
      "Home's Tendy watches the apps you allowed it, unless Tend is hidden",
    default: false,
    control: { kind: "toggle" },
    refuses: switchRefusal,
    critical: null,
  },
  {
    shownOn: "page",
    job: tendJobId("look"),
    id: SettingId.spelled(OVERLAY_LISTEN_SETTING),
    label: "Home's Tendy listens for its name, unless Tend is hidden",
    default: false,
    control: { kind: "toggle" },
    refuses: switchRefusal,
    critical: null,
  },
  {
    shownOn: "page",
    job: tendJobId("look"),
    id: OVERLAY_WAKE_WORDS,
    label: "The words that wake Home's Tendy, joined by commas",
    default: WAKE_WORDS_DEFAULT,
    control: { kind: "text", trims: true },
    refuses: wakeWordsRefusal,
    critical: null,
  },
  {
    shownOn: "page",
    job: tendJobId("look"),
    id: OVERLAY_EXCLUDED,
    label: "Apps no Tendy sees or uses, by name or bundle id, joined by commas",
    default: "",
    control: { kind: "text", trims: true },
    refuses: refusesNothing,
    critical: null,
  },
  {
    shownOn: "page",
    job: tendJobId("look"),
    id: OVERLAY_ALLOWED,
    label: "Apps Tendies may see and use, each for one garden",
    default: [],
    control: {
      kind: "list",
      titledBy: "app",
      shows: [["developer"], ["in"]],
      starts: { app: "", developer: "", in: "" },
      fields: [
        { path: ["app"], label: "App", control: ONE_LINE, when: null },
        { path: ["developer"], label: "From", control: ONE_LINE, when: null },
        { path: ["in"], label: "In", control: ONE_LINE, when: null },
      ],
    },
    refuses: (value) => {
      const read = decodeWith(list(allowedApp), value);
      return read.kind === "decoded" ? null : read.why;
    },
    critical: null,
  },
  {
    shownOn: "page",
    job: tendJobId("look"),
    id: SettingId.spelled(OVERLAY_WATCH_FOR_SETTING),
    label: "How long Home's Tendy watches before it stops",
    default: WATCH_FOR_DEFAULT_MS,
    control: { kind: "duration", least: WATCH_FOR_LEAST_MS },
    refuses: watchForRefusal,
    critical: null,
  },
];

export const OVERLAY_OUT_OF_CAPTURES = SettingId.spelled(
  OVERLAY_OUT_OF_CAPTURES_SETTING,
);

/** Keeps Home's Tendy over other apps, and the bar of a Tendy using the computer, out of captures. Declared only where macOS keeps such a window out of captures. */
export const OVERLAY_OUT_OF_CAPTURES_DECL: SettingDecl = {
  shownOn: "page",
  job: tendJobId("look"),
  id: OVERLAY_OUT_OF_CAPTURES,
  label:
    "Keep Tend over your other apps out of screen recordings and screens you share",
  default: true,
  control: { kind: "toggle" },
  refuses: switchRefusal,
  critical: null,
};

/** Grow only by the person's own answer on a card. In Settings one is only taken out. */
export const ANSWERED_BY_THE_PERSON: readonly SettingId[] = [
  OVERLAY_ALLOWED,
  PROJECTS_ANSWERED,
];

export const OVERLAY_HERE: readonly SettingId[] = [
  ...OVERLAY_SETTINGS.map((setting) => setting.id),
  OVERLAY_OUT_OF_CAPTURES,
];

export const CODE_OWN_SETTING: SettingDecl = {
  shownOn: "page",
  job: tendJobId("gardens"),
  id: CODE_OWN,
  label: "Your folder of toolkits/ and roles/",
  default: "",
  control: { kind: "folder" },
  refuses: refusesNothing,
  critical: { why: "it decides what code Tend loads and runs", runs: "later" },
};

export const REBUILDABLE_FOLDERS = SettingId.spelled("rebuildable.folders");

export const REBUILDABLE_FREE_UNDER = SettingId.spelled(
  "rebuildable.freeUnder",
);

export const REBUILDABLE_SETTINGS: readonly SettingDecl[] = [
  {
    shownOn: "page",
    job: tendJobId("gardens"),
    id: REBUILDABLE_FOLDERS,
    label:
      "Folders in this garden's worktrees that build again on their own, which Tend may delete from Tendies at rest when the disk runs low",
    default: [],
    control: {
      kind: "list",
      titledBy: "folder",
      shows: [],
      starts: { folder: "" },
      fields: [
        {
          path: ["folder"],
          label: "Folder, such as .next or apps/*/.next",
          control: ONE_LINE,
          when: null,
        },
      ],
    },
    refuses: foldersRefusal,
    critical: {
      why: "it names folders Tend deletes from Tendies' worktrees",
      runs: "never",
      tightens: () => false,
      widensOnlyHere: true,
    },
  },
  {
    shownOn: "page",
    job: tendJobId("gardens"),
    id: REBUILDABLE_FREE_UNDER,
    label:
      "Delete those folders when this computer has fewer free GB than this",
    default: 0,
    control: { kind: "count", least: 0, most: 100_000 },
    refuses: refusesNothing,
    critical: {
      why: "it decides when Tend deletes folders from Tendies' worktrees",
      runs: "never",
    },
  },
];

export const ownFoldersOf = (chosen: Json | null): readonly string[] =>
  typeof chosen === "string" && chosen !== ""
    ? [folderPathOf(chosen) ?? chosen]
    : [];

export const lockedIn = (value: Json | null): readonly LockedListener[] => {
  const decoded = decodeWith(lockList, value);
  return decoded.kind === "decoded" ? decoded.value : [];
};

export const ROLE_LISTENERS_SETTING: SettingDecl = {
  job: tendJobId("gardens"),
  id: ROLE_LISTENERS,
  label: "Locked Builder listeners",
  shownOn: "page",
  default: [],
  control: { kind: "json" },
  critical: {
    why: "these listeners run as each Builder in every garden",
    runs: "later",
  },
  refuses: (value) => {
    const list = decodeWith(lockList, value);
    if (list.kind === "refused") return list.why;
    if (list.value.length > 16)
      return "Home can hold up to 16 locked listeners.";
    const seen = new Set<string>();
    for (const item of list.value) {
      if (seen.has(item.id))
        return (
          item.id +
          " is already locked. Remove it in Home settings before replacing it."
        );
      seen.add(item.id);
    }
    return null;
  },
};

export const ROLES_CARRY = SettingId.spelled("roles.carry");

const PAIR_WORDS =
  "each pair names a role and a toolkit it carries, as { role, toolkit }";

type RolePairs<P> = {
  readonly id: SettingId;
  readonly words: string;
  readonly pairOf: (item: Json) => P | null;
};

const rolePair =
  <P>(field: string, make: (role: RoleId, named: string) => P | null) =>
  (item: Json): P | null => {
    if (!isRecord(item)) return null;
    const named = item[field];
    if (typeof item.role !== "string" || typeof named !== "string") return null;
    const role = RoleId.parse(item.role);
    return role.kind === "id" ? make(role.id, named) : null;
  };

const pairsRefusal =
  <P>(pairs: RolePairs<P>) =>
  (value: Json): string | null => {
    if (!Array.isArray(value))
      return `${pairs.id} is a list of pairs: ${pairs.words}`;
    const bad = value.findIndex((item) => pairs.pairOf(item) === null);
    return bad === -1 ? null : `pair ${bad + 1} is not one: ${pairs.words}`;
  };

const pairsIn = <P>(pairs: RolePairs<P>, value: Json | null): readonly P[] =>
  Array.isArray(value) ? value.flatMap((item) => pairs.pairOf(item) ?? []) : [];

const keptPairs = <P>(
  pairs: RolePairs<P>,
  items: readonly ListItem[],
): readonly (P & { readonly at: TendyId })[] =>
  items.flatMap((item) => {
    const pair = pairs.pairOf(item.value);
    return pair === null || item.from.kind !== "chosen"
      ? []
      : [{ ...pair, at: item.from.at }];
  });

const newPairRefusal = <P>(
  pairs: RolePairs<P>,
  settings: Pick<Settings, "items">,
  garden: TendyId,
  whole: Json | null,
  refusal: (pair: P) => string | null,
): string | null => {
  const kept = settings
    .items(garden, pairs.id)
    .flatMap((item) =>
      item.from.kind === "chosen" && item.from.at === garden
        ? (pairs.pairOf(item.value) ?? [])
        : [],
    );
  const added = pairsIn(pairs, whole).filter(
    (pair) => !kept.some((one) => JSON.stringify(one) === JSON.stringify(pair)),
  );
  return added.flatMap((pair) => refusal(pair) ?? [])[0] ?? null;
};

type Assignment = Carried | { readonly role: "*"; readonly toolkit: ToolkitId };
const CARRIED: RolePairs<Assignment> = {
  id: ROLES_CARRY,
  words: PAIR_WORDS,
  pairOf: (item) => {
    if (
      !isRecord(item) ||
      typeof item.role !== "string" ||
      typeof item.toolkit !== "string"
    )
      return null;
    const toolkit = ToolkitId.parse(item.toolkit);
    if (toolkit.kind !== "id") return null;
    if (item.role === "*") return { role: "*", toolkit: toolkit.id };
    const role = RoleId.parse(item.role);
    return role.kind === "id" ? { role: role.id, toolkit: toolkit.id } : null;
  },
};

const ROLES_CARRY_LIST: ListControl = {
  kind: "list",
  titledBy: "role",
  shows: [],
  starts: { role: "", toolkit: "" },
  fields: [
    {
      path: ["role"],
      label: "Role",
      control: { kind: "role", none: null },
      when: null,
    },
    {
      path: ["toolkit"],
      label: "Toolkit",
      control: { kind: "toolkit" },
      when: null,
    },
  ],
};

export const ROLES_CARRY_SETTING: SettingDecl = {
  shownOn: "page",
  job: tendJobId("gardens"),
  id: ROLES_CARRY,
  label: ROLES_CARRY_TITLE,
  default: [],
  control: { kind: "carried", list: ROLES_CARRY_LIST },
  refuses: pairsRefusal(CARRIED),
  critical: {
    why: "it gives a role tools, listeners that run on a clock and sometimes a supervisor over its calls",
    runs: "never",
  },
};

export const carriedIn = (value: SettingValue | null): readonly Assignment[] =>
  pairsIn(CARRIED, valueOf(value));

const loadedIn = new WeakMap<Registry, readonly Role[]>();

const rolesLoaded = (registry: Registry): readonly Role[] => {
  const known = loadedIn.get(registry);
  if (known !== undefined) return known;
  const roles = registry
    .roles()
    .flatMap((info) => registry.role(info.id) ?? []);
  loadedIn.set(registry, roles);
  return roles;
};

const givableIn = new WeakMap<Registry, readonly Role[]>();

const rolesGivable = (registry: Registry): readonly Role[] => {
  const known = givableIn.get(registry);
  if (known !== undefined) return known;
  const toolkits = registry.toolkits();
  const roles = rolesLoaded(registry).filter((role) =>
    takesToolkits(toolkits, role),
  );
  givableIn.set(registry, roles);
  return roles;
};

const carriedWritten = (
  registry: Registry,
  settings: Pick<Settings, "items">,
  garden: TendyId,
  whole: Json | null,
): string | null => {
  return newPairRefusal(CARRIED, settings, garden, whole, (pair) => {
    if (pair.role !== "*")
      return carriedRefusal(rolesLoaded(registry), registry.toolkits(), {
        role: pair.role,
        toolkit: pair.toolkit,
      });
    const toolkit = registry.toolkit(pair.toolkit);
    return toolkit !== null && carriable(rolesGivable(registry), toolkit)
      ? null
      : "Choose a loaded toolkit that can be added to roles.";
  });
};

const keptInCache = new WeakMap<
  readonly ListItem[],
  WeakMap<Registry, readonly KeptCarry[]>
>();

// Store one assignment for every role. Resolve it against the current
// registry so newly loaded roles and newly started Tendies inherit it too.
const EMPTY_KEPT_CARRY: readonly KeptCarry[] = [];
const EMPTY_KEPT_STARTS: readonly KeptStart[] = [];
const keptStartsCache = new WeakMap<
  readonly ListItem[],
  readonly KeptStart[]
>();

export const keptIn = (
  items: readonly ListItem[],
  registry: Registry,
): readonly KeptCarry[] => {
  if (items.length === 0) return EMPTY_KEPT_CARRY;
  let byRegistry = keptInCache.get(items);
  const cached = byRegistry?.get(registry);
  if (cached !== undefined) return cached;
  const roles = rolesGivable(registry);
  const resolved = keptPairs(CARRIED, items).flatMap(
    (pair): readonly KeptCarry[] => {
      const { toolkit, at } = pair;
      if (pair.role !== "*") return [{ role: pair.role, toolkit, at }];
      const kit = registry.toolkit(toolkit);
      if (!kit || !carriable(roles, kit)) return [];
      return roles.flatMap((role) =>
        role.carries.includes(toolkit) ? [] : [{ role: role.id, toolkit, at }],
      );
    },
  );
  if (byRegistry === undefined) {
    byRegistry = new WeakMap();
    keptInCache.set(items, byRegistry);
  }
  byRegistry.set(registry, resolved);
  return resolved;
};

const rolesNamed = (registry: Registry): readonly CarryRole[] =>
  registry.roles().map((info) => ({ id: info.id, name: info.name }));

const toolkitFrom = (
  yours: readonly ToolkitId[],
  toolkit: ToolkitId,
): ToolkitFrom => (yours.includes(toolkit) ? "yours" : "tend");

export const rolesCarriedOf = (
  registry: Registry,
  yours: readonly ToolkitId[],
  listed: readonly ListedSetting[],
): RolesCarried => {
  const givable = rolesGivable(registry);
  const carried = carriedWhy(
    registry,
    registry.roles().map((info) => info.id),
    keptIn(
      listed.find((one) => one.setting.id === ROLES_CARRY)?.items ?? [],
      registry,
    ),
  );
  const shown = new Set([
    ...givable.map((role) => role.id),
    ...carried.map((one) => one.role),
  ]);
  return {
    roles: rolesNamed(registry).filter((role) => shown.has(role.id)),
    carriable: registry
      .toolkits()
      .filter((toolkit) => carriable(givable, toolkit))
      .map((toolkit) => ({
        id: toolkit.id,
        name: toolkit.name,
        from: toolkitFrom(yours, toolkit.id),
      })),
    carried,
  };
};

const givenToSome = (registry: Registry): readonly Toolkit[] => {
  const roles = rolesGivable(registry);
  return registry
    .toolkits()
    .filter((toolkit) => roles.some((role) => canBeGiven(role, toolkit)));
};

export const offeredIn = (registry: Registry): Offered => ({
  roles: rolesNamed(registry),
  toolkits: givenToSome(registry).map((toolkit) => ({
    id: toolkit.id,
    name: toolkit.name,
    needs: toolkit.needs,
  })),
  boards: registry.toolkits().flatMap((toolkit) =>
    Object.keys(toolkit.components).map((name) => ({
      id: `${toolkit.id}.${name}`,
      name: `${toolkit.name} ${name}`,
    })),
  ),
});

export const ROLES_BOARD = SettingId.spelled("roles.board");

const START_WORDS =
  'each pair names a role and the component its board starts from, with its toolkit, as { role, component: "board.garden" }';

const STARTS: RolePairs<Starts> = {
  id: ROLES_BOARD,
  words: START_WORDS,
  pairOf: rolePair("component", (role, named) => {
    const component = ComponentId.parse(named);
    return component.kind === "id" ? { role, component: component.id } : null;
  }),
};

const ROLES_BOARD_LIST: ListControl = {
  kind: "list",
  titledBy: "role",
  shows: [],
  starts: { role: "", component: "" },
  fields: [
    {
      path: ["role"],
      label: "Role",
      control: { kind: "role", none: null },
      when: null,
    },
    {
      path: ["component"],
      label: "Board starts from",
      control: { kind: "component" },
      when: null,
    },
  ],
};

export const ROLES_BOARD_SETTING: SettingDecl = {
  shownOn: "page",
  job: tendJobId("gardens"),
  id: ROLES_BOARD,
  label: ROLES_BOARD_TITLE,
  default: [],
  control: { kind: "starts", list: ROLES_BOARD_LIST },
  refuses: pairsRefusal(STARTS),
  critical: null,
};

export const keptStarts = (
  items: readonly ListItem[],
): readonly KeptStart[] => {
  if (items.length === 0) return EMPTY_KEPT_STARTS;
  let cached = keptStartsCache.get(items);
  if (cached === undefined) {
    cached = keptPairs(STARTS, items);
    keptStartsCache.set(items, cached);
  }
  return cached;
};

export const rolesStartedOf = (
  registry: Registry,
  yours: readonly ToolkitId[],
  listed: readonly ListedSetting[],
): RolesStarted => {
  const kept = keptStarts(
    listed.find((one) => one.setting.id === ROLES_BOARD)?.items ?? [],
  );
  return {
    roles: rolesNamed(registry),
    kits: registry
      .toolkits()
      .filter((toolkit) => Object.keys(toolkit.components).length > 0)
      .map((toolkit) => ({
        id: toolkit.id,
        name: toolkit.name,
        from: toolkitFrom(yours, toolkit.id),
        components: declaredComponents([toolkit]),
      })),
    started: [...new Set(kept.map((pair) => pair.role))].map((role) => ({
      role,
      ...startOf(registry, role, kept),
      kept: kept
        .filter((pair) => pair.role === role)
        .map((pair) => ({ component: pair.component, at: pair.at })),
    })),
  };
};

export const safetyOf = (taken: Taken | null): Safety =>
  taken?.value === "yolo" ? "yolo" : "reviewing";

type Reviewer =
  | { readonly kind: "set" }
  | { readonly kind: "unset" }
  | { readonly kind: "unheard" };

const HOME_UNHEARD =
  "Home cannot be heard from this machine, so what a Tendy started here would run on is not known, and nothing was started.";

export type SafetyReads = {
  readonly safety: (garden: TendyId) => Taken | null;
  readonly ladders: (garden: TendyId) => From | null;
  readonly served: (garden: TendyId) => boolean;
  /** Whether a garden no Fallbacks give a reviewer may go without one, or is reviewed all the same. */
  readonly unreviewed: (garden: TendyId) => boolean;
};

export type Gating = {
  readonly safety: (garden: TendyId) => Safety;
  readonly started: (garden: TendyId) => Answer | null;
};

export const gatingOf = (reads: SafetyReads): Gating => {
  const reviewerFor = (garden: TendyId): Reviewer => {
    if (reads.ladders(garden)?.kind === "unheard") return { kind: "unheard" };
    return reads.served(garden) ? { kind: "set" } : { kind: "unset" };
  };
  return {
    safety: (garden) =>
      safetyOf(reads.safety(garden)) === "yolo" ||
      (reviewerFor(garden).kind === "unset" && reads.unreviewed(garden))
        ? "yolo"
        : "reviewing",
    started: (garden) =>
      reviewerFor(garden).kind === "unheard"
        ? refused("unreachable", HOME_UNHEARD)
        : null,
  };
};

// A linked machine must hear the parent garden's choice before starting work.
export const automationsOf = (taken: Taken | null): Automations =>
  taken !== null && taken.from.kind !== "unheard" && taken.value === "on"
    ? "on"
    : "off";

export const appearanceOf = (value: SettingValue | null): Appearance => {
  const kept =
    APPEARANCE_CHOICES.find((one) => one === value?.chosen) ??
    APPEARANCE_CHOICES.find((one) => one === value?.default);
  if (kept === undefined)
    throw new Error(
      `nothing declares ${APPEARANCE} on this machine with one of its choices as the default`,
    );
  return kept;
};

export const valueOf = (read: SettingValue | null): Json =>
  read === null ? {} : (read.chosen ?? read.default);

export const writtenValue = (
  read: SettingValue | null,
  path: readonly string[],
  value: Json | null,
): Json | null => {
  if (path.length === 0) return value ?? read?.default ?? null;
  return writeAt(valueOf(read), path, value ?? null);
};

export { REPOSITORY } from "../../../../packages/protocol/src/index";

export { REPOSITORY_SETTING } from "../../../../packages/tend/src/repository";

const NONE_ABOVE: From = { kind: "default" };

export const repositoryOf = (
  garden: TendyId,
  listed: ListedSetting | null,
): GardenRepository => {
  const value = listed?.setting.value;
  return {
    garden,
    repository: typeof value === "string" ? value : "",
    from: listed?.from ?? NONE_ABOVE,
    above: listed?.above ?? NONE_ABOVE,
  };
};

export const repositoryRefusal = (value: Json | null): string | null => {
  if (value === null || value === "") return null;
  if (typeof value === "string" && typeof parseRemote(value) === "string")
    return null;
  return `${JSON.stringify(value)} is not a repository git can fetch: name a folder from the root, like /Users/you/code, or the address git fetches it from`;
};

export type GardenWriteOptions = {
  readonly settings: Pick<Settings, "read" | "items" | "write" | "one">;
  readonly registry: () => Registry;
  readonly programsIn: (garden: TendyId) => readonly ProgramEntry[];
  readonly shown: (garden: TendyId) => (program: ProgramName) => string;
  readonly root: () => TendyId | null;
};

export type GardenRefusal = (
  garden: TendyId,
  id: SettingId,
  whole: Json | null,
) => Answer | null;

export const gardenRefusal =
  ({
    root,
    settings,
    registry,
    programsIn,
    shown,
  }: GardenWriteOptions): GardenRefusal =>
  (garden, id, whole) => {
    if (id === MODEL_DEFAULTS && Array.isArray(whole)) {
      for (const setting of whole) {
        const read = decodeWith(modelDefault, setting);
        if (read.kind === "refused") return refused("invalid", read.why);
        const { role } = read.value;
        if (!role) continue;
        if (garden !== root())
          return refused(
            "denied",
            "Change role defaults in Home. This garden can set its own default.",
          );
        const entry = registry()
          .roles()
          .find((one) => one.id === role);
        if (!entry || !entry.pickable)
          return refused("invalid", "Choose a role available for new Tendies.");
      }
    }
    if (id === ROLE_LISTENERS && whole !== null) {
      const kept = lockedIn(valueOf(settings.read(garden, id)));
      if (
        !Array.isArray(whole) ||
        whole.some((one) => !kept.some((old) => sameJson(one, old)))
      )
        return refused(
          "denied",
          "Lock new or changed listeners from the Builder’s board.",
        );
    }
    const refusing = id === REPOSITORY ? repositoryRefusal(whole) : null;
    if (refusing !== null) return refused("invalid", refusing);
    const carried =
      id === ROLES_CARRY
        ? carriedWritten(registry(), settings, garden, whole)
        : null;
    if (carried !== null)
      return refused("invalid", cannotTake(id, ROLES_CARRY_SETTING, carried));
    const started =
      id === ROLES_BOARD
        ? newPairRefusal(STARTS, settings, garden, whole, (pair) =>
            startRefusal(
              registry()
                .roles()
                .map((info) => info.id),
              registry().toolkits(),
              pair,
            ),
          )
        : null;
    if (started !== null)
      return refused("invalid", cannotTake(id, ROLES_BOARD_SETTING, started));
    if (id !== MODELS_LADDERS) return null;
    const unread = Array.isArray(whole)
      ? laddersRefusalIn(whole, shown(garden))
      : null;
    if (unread !== null)
      return refused("invalid", cannotTake(id, MODELS_LADDERS_SETTING, unread));
    const listed = programsIn(garden).map((entry) => entry.name);
    const unlisted =
      whole === null
        ? null
        : (unlistedRefusal(laddersIn(whole), listed) ??
          unlistedPoolRefusal(poolsIn(whole), listed));
    return unlisted === null
      ? null
      : refused("invalid", cannotTake(id, MODELS_LADDERS_SETTING, unlisted));
  };

export const gardenWrite = (
  options: GardenWriteOptions,
): ((
  garden: TendyId,
  id: SettingId,
  path: readonly string[],
  value: Json | null,
  typed?: string,
) => Promise<Answer>) => {
  const refusal = gardenRefusal(options);
  return async (garden, id, path, value, typed) => {
    if (id === GATE_SAFETY) {
      if (path.length > 0)
        return refused("invalid", "Safety is changed as a whole.");
      const row = options.settings.one(garden, id);
      if (
        letsThrough(id, value, row === null ? null : heardAbove(row)) &&
        !typesGateWords(typed ?? "")
      )
        return refused(
          "invalid",
          `Letting every call through takes the person's typed words, "${GATE_WORDS}", so nothing was changed`,
        );
    }
    const at: Scope =
      garden === options.root() ? { kind: "home" } : { kind: "garden", garden };
    const whole = writtenValue(options.settings.read(garden, id), path, value);
    const refusing = refusal(garden, id, whole);
    if (refusing !== null) return refusing;
    if (id === REPOSITORY && whole === "")
      return options.settings.write(at, id, [], null);
    return options.settings.write(at, id, path, value);
  };
};
