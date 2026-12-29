import {
  leftOf,
  appliesTo,
  closest,
  GATE_SAFETY,
  MODEL_DEFAULTS,
  modelDefault,
  list,
  GATE_WORDS,
  heardAbove,
  letsThrough,
  typedIn,
  typesGateWords,
  type ProcedureName,
  type InputOf,
  decodeWith,
  isRecord,
  type ListedCritical,
  type ListedSetting,
  isSecretChange,
  listOf,
  plainOf,
  modelOfTarget,
  modelPatternMatches,
  movedSinceRead,
  REPOSITORY,
  sameJson,
  holdsPicks,
  picksHeld,
  RoleId,
  TEND_JOB_IDS,
  SETTINGS_TOPICS,
  topicNameOf,
  tendJobId,
  valueAt,
  SETTINGS_SAVE,
  settingsChange,
  type Answer,
  type LadderName,
  type ModelBan,
  type ModelId,
  type Control,
  type FieldControl,
  type Hand,
  type Json,
  type Plain,
  type ProposedChange,
  type ProposedHere,
  type ProposedRow,
  type ProposedSays,
  type ProposedSettings,
  type SecretChange,
  type SecretsAsked,
  type SettingChange,
  type SettingEdit,
  SettingId,
  type SettingsAsked,
  type SettingsChange,
  type TypedChange,
  type JobId,
  type KeptPlace,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import {
  done,
  doneAll,
  refusal,
  refused,
} from "../../../../packages/tend/src/answers";
import { derivedToolkit } from "../../../../packages/tend/src/derived";
import { mcpProposal } from "../../../../packages/view/src/mcp-proposal";
import {
  reviewerGoneWords,
  reviewerServed,
} from "../../../../packages/view/src/safety-setup";
import {
  criticalListed,
  criticalWords,
  settingsCounted,
  uncutWords,
  changeLines,
  valueWords,
  wholeWords,
  type Names,
} from "../../../../packages/view/src/setting-words";
import {
  findableSetting,
  findScorer,
  findsExactly,
  type Findable,
} from "../../../../packages/view/src/settings-find";
import {
  compareMatches,
  type SearchMatch,
} from "../../../../packages/view/src/search-match";
import {
  asItsTendy,
  type ItsTendyWords,
  type Tend,
} from "../../../../packages/tend/src/tend";
import { tendiesNamed } from "../../../../packages/tend/src/ports";
import type { Toolkit } from "../../../../packages/tend/src/toolkit";
import {
  thisMachineWords,
  uncarriedWords,
  type Chosen,
  type Scope,
  type SettingShown,
  type Settings,
} from "./index";
import type { Hosting } from "../machines/route";
import {
  runChangeOf,
  type RoleRuns,
  type RunChange,
  type Worded,
} from "./roles";
import {
  ROLES_CARRY,
  MODELS_BANNED_SETTING,
  MODELS_LADDERS,
  MODELS_LADDERS_SETTING,
  ANSWERED_BY_THE_PERSON,
  type GardenRefusal,
} from "./tend";
import { laddersIn, poolsIn } from "../models/ladders";
import { rolesTouched } from "../models/pools";
import type { FallbackItem } from "../models/routing";
import type { SecretsAsking } from "../asks/index";
import { decidedBy, type Choice, type Decided } from "../proposals/index";
import type { HandleRefusal, Handles } from "./handles";
import {
  droppedWords,
  savedWords,
  withdrawnWords,
  type Followers,
  type SettingsSet,
} from "./followers";
import { undeclaredWords } from "./old-calls";
import { parsePartKey, type PartKey, type Writer } from "../state/index";
import { serially } from "../scope/serial";

export const SETTINGS_PROPOSED =
  "Nothing is written yet: the set waits as one question on your proposals card, drawn as the settings' own rows, where the person may change any of them and then picks Save to write the set as they left it, or Drop. Their answer reaches you as a letter that says, for each setting they changed, what you proposed and what they set, and nothing is written when a value moved since.";

export type Changer =
  | { readonly kind: "page" }
  | { readonly kind: "proposed"; readonly by: TendyId }
  | { readonly kind: "tendy"; readonly tendy: TendyId };

export type Offer = { readonly id: string; readonly name: string };

export type Offered = {
  readonly roles: readonly Offer[];
  readonly toolkits: readonly (Offer & { readonly needs: string })[];
  readonly boards: readonly Offer[];
};

const namedIn =
  (offers: readonly Offer[]) =>
  (id: string): string | null =>
    offers.find((one) => one.id === id)?.name ?? null;

const modelsOn = (map: FallbackItem): readonly ModelId[] =>
  (map.kind === "models"
    ? map.cards.map((card) => card.target)
    : map.cards.flatMap((card) => card.serves)
  ).flatMap((target) => modelOfTarget(target) ?? []);

type NamedModels = {
  readonly name: LadderName;
  readonly models: readonly ModelId[];
  readonly kept: Json;
};

/** Each set of model defaults kept, and the models it names, in either form. */
const setsIn = (value: Json): readonly NamedModels[] => [
  ...laddersIn(value).map((map) => ({
    name: map.name,
    models: modelsOn(map),
    kept: map as unknown as Json,
  })),
  ...poolsIn(value).map((pool) => ({
    name: pool.name,
    models: pool.models.flatMap((step) => modelOfTarget(step.target) ?? []),
    kept: pool as unknown as Json,
  })),
];

const namesOf = (offered: Offered): Names => ({
  role: namedIn(offered.roles),
  toolkit: namedIn(offered.toolkits),
  component: namedIn(offered.boards),
});

const unofferedOf = (
  control: Plain | FieldControl,
  value: Json,
  names: Names,
): string | null => {
  if (typeof value !== "string" || value === "") return null;
  if (control.kind === "role")
    return names.role(value) === null ? `the role ${value}` : null;
  if (control.kind === "toolkit")
    return names.toolkit(value) === null ? `the toolkit ${value}` : null;
  if (control.kind === "component")
    return names.component(value) === null ? `the board ${value}` : null;
  return null;
};

const unofferedIn = (
  declared: Control,
  value: Json,
  names: Names,
): string | null => {
  if (declared.kind === "fallbacks") return null;
  const control = plainOf(declared);
  if (control.kind !== "list") return unofferedOf(control, value, names);
  const items = Array.isArray(value) ? value : [];
  return (
    items
      .flatMap((item) =>
        control.fields
          .filter((field) => appliesTo(field, item))
          .map((field) =>
            declared.kind === "carried" &&
            field.control.kind === "role" &&
            valueAt(item, field.path) === "*"
              ? null
              : unofferedOf(
                  field.control,
                  valueAt(item, field.path) ?? null,
                  names,
                ),
          ),
      )
      .find((one) => one !== null) ?? null
  );
};

export type ChangeOptions = {
  readonly settings: Pick<
    Settings,
    | "declared"
    | "own"
    | "one"
    | "read"
    | "listed"
    | "shown"
    | "uncarried"
    | "listedHere"
    | "refusal"
    | "writeAll"
    | "written"
    | "keepSecret"
  >;
  readonly gardenRefusal: GardenRefusal;
  readonly bans: (garden: TendyId) => readonly ModelBan[];
  readonly root: () => TendyId | null;
  readonly hosting: (garden: TendyId, about: ProcedureName) => Hosting;
  readonly changeThere: (input: SettingsChange) => Promise<Answer>;
  readonly above: (garden: TendyId) => readonly TendyId[];
  readonly kept: (tendy: TendyId) => KeptPlace;
  readonly named: (garden: TendyId) => string;
  readonly gardens: () => readonly {
    readonly id: TendyId;
    readonly name: string;
  }[];
  readonly offered: (garden: TendyId) => Offered;
  readonly runs: RoleRuns;
  readonly writer: Pick<Writer, "doc" | "commit">;
  readonly proposed: (tendy: TendyId) => Promise<void>;
  readonly followers: Pick<
    Followers,
    "proposed" | "refused" | "settled" | "late"
  >;
  readonly handles: Handles;
  readonly ask: (tendy: TendyId, asking: SecretsAsking) => Promise<Answer>;
  readonly machine: string;
  readonly writeAllHere: (
    chosen: readonly Chosen[],
    moved: (label: string) => string,
  ) => Promise<Answer>;
  readonly hereRefusal: (id: SettingId, value: Json) => Promise<string | null>;
  readonly repositoryRefusal: (
    chooser: TendyId,
    garden: TendyId,
  ) => string | null;
};

export const answeredByThePerson = (label: string): string =>
  `Only the person changes “${label}”: they answer the card that asks, and take one out in Settings. Nothing was proposed.`;

const HELD = "settings-proposed/";

const heldKey = (tendy: TendyId): PartKey =>
  parsePartKey(`${HELD}${tendy}`) as PartKey;

type Nothing = "read" | "changed" | "asked";

const ABOUT: Readonly<Record<Nothing, ProcedureName>> = {
  read: "settings.read",
  changed: "settings.change",
  asked: "secrets.ask",
};

const REACHED_BY: Readonly<Record<Nothing, string>> = {
  read: "its settings are read",
  changed: "its settings are changed",
  asked: "its secrets are asked for",
};

type Proposing = Exclude<Nothing, "read">;

const OUTSIDE_TO: Readonly<Record<Proposing, string>> = {
  changed: "to change",
  asked: "to ask for",
};

type Reach =
  | { readonly kind: "every" }
  | {
      readonly kind: "job";
      readonly job: JobId;
      readonly name: string;
      readonly roles: Offered["roles"];
    }
  | { readonly kind: "refused"; readonly answer: Answer };

const EVERY: Reach = { kind: "every" };

const runHeld = (reach: Reach, role: string): boolean =>
  reach.kind !== "job" || picksHeld(reach.job, role);

const SECRETS = "Secrets";

const ROLES = "Roles";

const TOOLKITS = "Toolkits";

const BOARDS = "Boards";

const RUNS = SETTINGS_TOPICS.models;

const SUMMED_AT = 400;

const summed = (id: string, value: Json): Json => {
  const whole = JSON.stringify(value);
  if (whole === undefined || whole.length <= SUMMED_AT) return value;
  const size = Array.isArray(value)
    ? `a list of ${value.length}`
    : isRecord(value)
      ? `${Object.keys(value).length} entries`
      : `${whole.length} characters`;
  return `${size}, too long to show here: read it with find "${id}"`;
};

type Place =
  | "settings"
  | "secrets"
  | "roles"
  | "toolkits"
  | "boards"
  | "runs"
  | "machines"
  | "thisMachine";

type Found = {
  readonly findable: Findable;
  readonly place: Place;
  readonly shown: (whole: boolean) => Json;
  readonly role: string | null;
};

type RunPartRead = {
  readonly id: string;
  readonly label: string;
  readonly words: string;
  readonly from: string | null;
};

type RunRead = {
  readonly role: string;
  readonly name: string;
  readonly models: RunPartRead;
  readonly accounts: RunPartRead;
};

type ProgramRead = Readonly<Record<string, Json>> & {
  readonly program: string;
  readonly name: string;
  readonly models: readonly { readonly id: string; readonly name: string }[];
  readonly accounts: readonly { readonly name?: string }[];
};

type MachineRead = {
  readonly machine: string;
  readonly programs?: readonly ProgramRead[];
};

const machineWords = (one: MachineRead): readonly string[] =>
  (one.programs ?? []).flatMap((program) => [
    program.program,
    program.name,
    ...program.models.flatMap((model) => [model.id, model.name]),
    ...program.accounts.flatMap((account) => account.name ?? []),
  ]);

const machineShown = (one: MachineRead, whole: boolean): Json =>
  whole || one.programs === undefined
    ? (one as unknown as Json)
    : ({
        ...one,
        programs: one.programs.map((program) => ({
          ...program,
          models: summed(one.machine, program.models as unknown as Json),
        })),
      } as unknown as Json);

const offerFound =
  (section: string, place: Place) =>
  (one: Offer & { readonly needs?: string }): Found => ({
    findable: {
      id: one.id,
      label: one.name,
      section,
      words: one.needs === undefined ? [] : [one.needs],
    },
    place,
    shown: () => one as unknown as Json,
    role: null,
  });

const sectionsOf = (found: readonly Found[], machine: string): Json => {
  const sectionOf = (one: Found): string =>
    one.place === "thisMachine"
      ? `This machine (${machine})`
      : one.findable.section;
  const sections = [...new Set(found.map(sectionOf))];
  return sections.map((section) => ({
    section,
    items: found
      .filter((one) => sectionOf(one) === section)
      .map((one) => ({ id: one.findable.id, label: one.findable.label })),
  }));
};

type Checked =
  | {
      readonly kind: "checked";
      readonly chosen: readonly Chosen[];
      readonly runs: readonly Worded[];
    }
  | {
      readonly kind: "refused";
      readonly answer: Answer;
      readonly moved: string | null;
    };

type Shown =
  | { readonly kind: "shown"; readonly changes: readonly ProposedChange[] }
  | { readonly kind: "refused"; readonly answer: Answer };

export type Changing = {
  carry(changer: Changer, input: InputOf<"settings.carry">): Promise<Answer>;
  read(changer: Changer, input: SettingsAsked): Promise<Answer>;
  change(changer: Changer, input: SettingsChange): Promise<Answer>;
  askSecrets(changer: Changer, input: SecretsAsked): Promise<Answer>;
  withdraw(changer: Changer): Promise<Answer>;
  choices(tendy: TendyId): Promise<readonly Choice[]>;
  late(tendy: TendyId): Promise<void>;
};

const twice = (changes: readonly { readonly id: SettingId }[]): string | null =>
  changes
    .map((one) => String(one.id))
    .find((id, at, all) => all.indexOf(id) !== at) ?? null;

const fieldTakes = (control: Plain | FieldControl): string => {
  if (control.kind === "select")
    return `one of ${control.options.map((one) => `"${one.value}" (${one.words})`).join(", ")}`;
  if (control.kind === "toggle") return "true or false";
  if (control.kind === "count")
    return `a whole number from ${control.least} to ${control.most}`;
  if (control.kind === "duration")
    return `milliseconds, at least ${control.least}`;
  if (control.kind === "json") return "JSON";
  if (control.kind === "role") return "a role's id, as roles lists";
  if (control.kind === "toolkit") return "a toolkit's id, as toolkits lists";
  if (control.kind === "component") return "a board's id, as boards lists";
  if (control.kind === "folder") return "a folder's whole path";
  return "text";
};

const takesOf = (declared: Control): string => {
  const control = plainOf(declared);
  if (control.kind !== "list") return fieldTakes(control);
  return `a list, each { ${control.fields.map((field) => `"${field.path.join(".")}": ${fieldTakes(field.control)}`).join(", ")} }`;
};

const UNDECLARED: ListedCritical = {
  why: "nothing loaded now declares it, so what it does cannot be said",
  runs: "never",
};

const mapsChange = (garden: string): string =>
  `the maps change, and every role in ${garden} runs as now`;

const UNSAID = "a value only the settings page shows";

const UNSAID_NEXT = "a new value only the settings page shows";

const fromTo = (now: string, next: string): string => `${now} → ${next}`;

const ABOVE = "as the garden above holds it";

const proposedWords = (
  shown: SettingShown,
  value: Json,
  names: Names,
): string | null => {
  if (value === null) return ABOVE;
  const words =
    shown.critical !== null && (shown.here || shown.gardenOnly)
      ? uncutWords
      : valueWords;
  return words(shown.control, value, names);
};

const lineOf = (
  shown: SettingShown,
  value: Json,
  now: string,
  names: Names,
): string | null => {
  const words = proposedWords(shown, value, names);
  return words === null ? null : `${shown.label}: ${fromTo(now, words)}`;
};

export const CHANGED_BY_THE_PERSON =
  "The person changed what you proposed before it was written:";

type ValueChange = SettingChange | TypedChange;

const valuesOf = (changes: readonly ProposedChange[]): readonly ValueChange[] =>
  changes.filter((change): change is ValueChange => !isSecretChange(change));

const secretsOf = (
  changes: readonly ProposedChange[],
): readonly SecretChange[] => changes.filter(isSecretChange);

const handlesOf = (changes: readonly ProposedChange[]): readonly string[] =>
  secretsOf(changes).map((change) => change.secret);

const HANDLE_WORDS: Readonly<Record<HandleRefusal, string>> = {
  unknown: "is no secret the person typed since Tend last started",
  tendy:
    "was typed for another Tendy's ask, and only the Tendy that asked passes it",
  garden: "was typed for another garden's settings",
  id: "was typed for another secret",
  bound: "is already in a change of yours that waits for the person",
  used: "was kept already, by the person's Save",
  dropped: "was in a change the person dropped",
  replaced: "was in a change of yours that a newer one took down",
  withdrawn: "was in a change of yours that you withdrew",
  "left out": "was left out of the change by the person",
  expired: "was typed more than an hour ago, and is held no longer",
};

const handleWords = (
  handle: string,
  why: HandleRefusal,
  label: string,
): string =>
  `${handle} ${HANDLE_WORDS[why]}, so nothing was changed: ask the person for ${label} again with secrets.ask`;

const SECRET_TYPED = "typed by you";

const SECRET_LEFT_OUT = "you left it out";

const replaced = (name: string): string =>
  `Your earlier set for ${name} was still waiting for the person's answer: it is replaced, and nothing of it was written.`;

export const TYPED_IS_THE_PERSONS =
  "typed holds words only the person types, so nothing was changed: leave it out, and the card asks them";

export const SETTINGS_WITHDRAWN = (name: string): string =>
  `Your set for ${name} is taken back from your proposals card, and nothing of it was written.`;

export const NO_SET_WAITS =
  "no set of settings you proposed waits for the person's answer, so nothing was withdrawn";

export const WITHDRAW_IS_A_TENDYS =
  "settings.withdraw takes back a Tendy's own waiting set: the person drops a set with Drop on its card";

const staleWords = (label: string): string =>
  `${label} changed since this was proposed, so it can no longer be saved.`;

export const SHOWN_SET_GONE =
  "the Tendy that proposed this set took it back or replaced it since it was shown, so nothing was written";

export const settingsChanging = (options: ChangeOptions): Changing => {
  const { settings } = options;
  const scopeOf = (garden: TendyId): Scope =>
    garden === options.root() ? { kind: "home" } : { kind: "garden", garden };
  const nameOf = (garden: TendyId): string =>
    garden === options.root() ? "Home" : options.named(garden);
  const heldOf = (tendy: TendyId): SettingsChange | null => {
    const read = decodeWith(
      settingsChange,
      options.writer.doc().part(heldKey(tendy)),
    );
    return read.kind === "decoded" ? read.value : null;
  };
  const proposals = new Map<TendyId, symbol>();
  const hold = async (
    tendy: TendyId,
    set: SettingsChange | null,
  ): Promise<void> => {
    await options.writer.commit(
      () =>
        new Map<PartKey, Json | null>([
          [heldKey(tendy), set as unknown as Json],
        ]),
    );
    if (set === null) proposals.delete(tendy);
    else proposals.set(tendy, Symbol());
  };
  const inTurn = serially();
  const isWaiting = (tendy: TendyId, input: SettingsChange): boolean =>
    sameJson(heldOf(tendy) as unknown as Json, input as unknown as Json);

  const movedWords = (changer: Changer, label: string): string => {
    if (changer.kind === "proposed")
      return `${label} changed since it was proposed, so nothing was changed: pick Drop for it`;
    if (changer.kind === "tendy")
      return `${label} changed since it was read, so nothing was changed: read it again with settings.read`;
    return movedSinceRead(label);
  };

  const secretWords = (changer: Changer, label: string): string =>
    changer.kind === "tendy"
      ? `${label} is a secret, and a secret's value never passes through a Tendy: ask the person for it with secrets.ask, and pass the handle their answer gives as {"id":"<the secret's id>","secret":"<handle>"}`
      : `${label} is a secret: it is kept with Replace under Secrets, never in a set of settings`;

  const homeAway = (): Answer | null => {
    const root = options.root();
    return root !== null && options.hosting(root, "secrets.ask").kind === "here"
      ? null
      : refused(
          "unreachable",
          "Home's secrets are kept on the machine Home runs on, and that is not this one, so a Tendy here asks for none for now, and nothing was changed",
        );
  };

  const secretRefusal = (
    changer: Changer,
    garden: TendyId,
    change: SecretChange,
  ): Answer | null => {
    const shown = settings.declared(change.id);
    if (shown === null)
      return refused(
        "invalid",
        `nothing declares the secret ${change.id}: settings.read lists the secrets under secrets`,
      );
    if (shown.control.kind !== "secret")
      return refused(
        "invalid",
        `${shown.label} is a setting, not a secret: give its value and was`,
      );
    if (changer.kind !== "tendy")
      return refused("invalid", secretWords(changer, shown.label));
    const away = homeAway();
    if (away !== null) return away;
    const why = options.handles.refusal(change.secret, {
      tendy: changer.tendy,
      garden,
      id: change.id,
    });
    return why === null
      ? null
      : refused("invalid", handleWords(change.secret, why, shown.label));
  };

  const reachOf = (
    changer: Changer,
    garden: TendyId,
    nothing: Nothing,
  ): Reach => {
    if (changer.kind !== "tendy") return EVERY;
    const kept = options.kept(changer.tendy);
    if (kept.kind !== "none" && garden !== options.root())
      return {
        kind: "refused",
        answer: refused(
          "denied",
          `You keep settings for Home. Nothing was ${nothing} in ${nameOf(garden)}. Use garden home.`,
        ),
      };
    if (
      kept.kind === "none" &&
      changer.tendy !== garden &&
      !options.above(garden).includes(changer.tendy)
    )
      return {
        kind: "refused",
        answer: refused(
          "denied",
          `${nameOf(garden)} is not your garden nor one inside it: ${REACHED_BY[nothing]} by the Tendy heading it or one above, so nothing was ${nothing}`,
        ),
      };
    const hosting = options.hosting(garden, ABOUT[nothing]);
    if (hosting.kind === "unreached")
      return {
        kind: "refused",
        answer: { kind: "refused", refusal: hosting.refusal },
      };
    return kept.kind === "job"
      ? {
          kind: "job",
          job: kept.job,
          name: options.named(changer.tendy),
          roles: options.offered(garden).roles,
        }
      : EVERY;
  };

  const holds = (reach: Reach, id: SettingId): boolean => {
    if (reach.kind !== "job") return true;
    const run = runChangeOf(String(id), reach.roles);
    if (run !== null) return runHeld(reach, run.role);
    if (id === MODELS_LADDERS) return holdsPicks(reach.job);
    return settings.declared(id)?.job.id === reach.job;
  };

  const picksReached = (
    reach: Reach,
    garden: TendyId,
    change: SettingChange,
  ): Answer | null => {
    if (reach.kind !== "job") return null;
    if (change.id === MODEL_DEFAULTS) {
      for (const value of [
        settings.own(garden, MODEL_DEFAULTS),
        change.value,
      ]) {
        const rows = decodeWith(list(modelDefault), value ?? []);
        if (rows.kind === "refused") return refused("invalid", rows.why);
        if (rows.value.some((r) => r.role && !picksHeld(reach.job, r.role)))
          return refused(
            "denied",
            "This role’s model is managed by another settings garden.",
          );
      }
      return null;
    }
    if (change.id !== MODELS_LADDERS) return null;
    const touched = rolesTouched(
      poolsIn(settings.own(garden, MODELS_LADDERS)),
      poolsIn(change.value),
      reach.roles.map((one) => RoleId.spelled(one.id)),
    ).find((one) => !picksHeld(reach.job, one.role));
    if (touched === undefined) return null;
    const { role, through } = touched;
    const keeper =
      TEND_JOB_IDS.find((job) => picksHeld(tendJobId(job), role)) ?? "models";
    const job = SETTINGS_TOPICS[keeper];
    const roleName =
      reach.roles.find((one) => one.id === role)?.name ?? String(role);
    return refused(
      "denied",
      through === "named"
        ? `${MODELS_LADDERS_SETTING.label}: the change reaches what ${roleName} runs on, and ${job} keeps that role's models and accounts, not this garden. Change only the pools that serve the roles this garden keeps. Nothing was changed.`
        : `${MODELS_LADDERS_SETTING.label}: the change reaches what ${roleName} runs on, through a pool that serves every role with none of its own, and ${job} keeps that role's models and accounts, not this garden. Give ${roleName} its own pool first, which the Tendy keeping ${job} or the person does, then change this one. Nothing was changed.`,
    );
  };

  const outsideRefusal = (
    reach: Reach,
    ids: readonly SettingId[],
    nothing: Proposing,
  ): Answer | null => {
    if (reach.kind !== "job") return null;
    const outside = ids.find((id) => !holds(reach, id));
    if (outside === undefined) return null;
    return refused(
      "denied",
      `${labelOf(outside)} is not this garden's ${OUTSIDE_TO[nothing]}: it keeps only Home's settings for ${reach.name}, and the Settings page or Home's Tendy changes this one, so nothing was ${nothing}`,
    );
  };

  const awayOn = (garden: TendyId): string | null => {
    const hosting = options.hosting(garden, "settings.read");
    return hosting.kind === "away" ? String(hosting.machine) : null;
  };

  const ownOf = (garden: TendyId, id: SettingId): Json | null => {
    if (awayOn(garden) === null) return settings.own(garden, id);
    const one = settings.one(garden, id);
    if (one === null || !one.chosen) return null;
    return one.items === null
      ? one.setting.value
      : one.items.flatMap((item) =>
          item.from.kind === "chosen" && item.from.at === garden
            ? [item.value]
            : [],
        );
  };

  const proposerOf = (changer: Changer): TendyId | null =>
    changer.kind === "proposed"
      ? changer.by
      : changer.kind === "tendy"
        ? changer.tendy
        : null;

  const headsHere = (changer: Changer, garden: TendyId): boolean =>
    proposerOf(changer) === garden &&
    options.hosting(garden, "settings.read").kind === "here";

  const hereWords = (changer: Changer, id: SettingId): string => {
    if (changer.kind === "tendy")
      return `${id} is this machine's own: the Tendy heading a garden hosted on this machine proposes it, given its own garden, so nothing was changed`;
    if (changer.kind === "proposed")
      return `${id} is this machine's own: the Tendy that proposed it no longer heads a garden hosted on this machine, so nothing was changed: pick Drop for it`;
    return thisMachineWords(id);
  };

  const changeRefusal = (
    changer: Changer,
    garden: TendyId,
    change: SettingChange,
  ): Answer | null => {
    const shown = settings.declared(change.id);
    if (shown === null)
      return refused(
        "invalid",
        `${undeclaredWords(change.id)}: settings.read lists the settings of ${nameOf(garden)}`,
      );
    if (shown.control.kind === "secret")
      return refused("invalid", secretWords(changer, shown.label));
    if (ANSWERED_BY_THE_PERSON.includes(change.id) && changer.kind !== "page")
      return refused("denied", answeredByThePerson(shown.label));
    const chosenAlready =
      changer.kind === "tendy" && change.id === REPOSITORY
        ? options.repositoryRefusal(changer.tendy, garden)
        : null;
    if (chosenAlready !== null)
      return refused("denied", `${chosenAlready}, so nothing was changed`);
    return shown.here && !headsHere(changer, garden)
      ? refused("invalid", hereWords(changer, change.id))
      : null;
  };

  const isHere = (change: ProposedChange): boolean =>
    !isSecretChange(change) && settings.declared(change.id)?.here === true;

  const onMachine = (input: SettingsChange): boolean =>
    input.changes.some(isHere);

  const chosenOf = (change: SettingChange): Chosen => ({
    id: change.id,
    value:
      change.id === REPOSITORY && change.value === "" ? null : change.value,
    was: change.was,
  });

  const runOf = (garden: TendyId, change: SettingChange): RunChange | null => {
    const run = runChangeOf(String(change.id), options.offered(garden).roles);
    return run === null
      ? null
      : { ...run, value: change.value, was: change.was };
  };

  const bannedChanged = (
    garden: TendyId,
    chosen: readonly Chosen[],
  ): { readonly map: string; readonly model: ModelId } | null => {
    const maps = chosen.find((one) => one.id === MODELS_LADDERS);
    const bans = options.bans(garden);
    const presets = chosen.find((one) => one.id === MODEL_DEFAULTS);
    if (presets && bans.length) {
      const read = decodeWith(list(modelDefault), presets.value ?? []);
      if (read.kind === "decoded")
        for (const row of read.value) {
          const model = row.model;
          if (
            model &&
            bans.some(
              (b) =>
                b.on.kind === "everywhere" &&
                modelPatternMatches(b.model, model, null),
            )
          )
            return { map: row.role ?? "garden", model };
        }
    }
    if (maps === undefined || bans.length === 0) return null;
    const before = setsIn(maps.was);
    // A ban on a set refuses a model put in there. One the person left there stays theirs, and so does the ban on it.
    const barred = (set: LadderName, model: ModelId): boolean =>
      bans.some(
        ({ model: pattern, on }) =>
          modelPatternMatches(pattern, model, null) &&
          (on.kind === "everywhere" ||
            (on.kind === "pool" &&
              on.pool === set &&
              !before.some(
                (was) => was.name === set && was.models.includes(model),
              ))),
      );
    return (
      setsIn(maps.value)
        .filter((set) => !before.some((was) => sameJson(was.kept, set.kept)))
        .flatMap(({ name, models }) =>
          models
            .filter((model) => barred(name, model))
            .map((model) => ({ map: name, model })),
        )
        .at(0) ?? null
    );
  };

  const takenFrom = (garden: TendyId, id: SettingId): Json => {
    const listed = settings.one(garden, id);
    return listed === null ? null : heardAbove(listed);
  };

  const opensGate = (garden: TendyId, change: SettingChange): boolean =>
    letsThrough(change.id, change.value, takenFrom(garden, change.id));

  const gateOpened = (input: SettingsChange): ValueChange | null =>
    valuesOf(input.changes).find((change) => opensGate(input.garden, change)) ??
    null;

  const aloneWords = (changer: Changer, garden: TendyId): string => {
    const stands = `Letting every call through in ${nameOf(garden)} stands on its own card, so nothing was changed`;
    if (changer.kind === "tendy")
      return `${stands}: propose it alone, and the rest of the set apart from it`;
    const label = labelOf(GATE_SAFETY);
    return changer.kind === "proposed"
      ? `${stands}: put ${label} back to reviewing here to save the rest, and change it alone on the Settings page`
      : `${stands}: change ${label} alone`;
  };

  const mixedRefusal = (
    changer: Changer,
    input: SettingsChange,
  ): Answer | null =>
    input.changes.length > 1 && gateOpened(input) !== null
      ? refused("invalid", aloneWords(changer, input.garden))
      : null;

  const untypedRefusal = (input: SettingsChange): Answer | null => {
    const opened = gateOpened(input);
    return opened === null || typesGateWords(typedIn(opened))
      ? null
      : refused(
          "invalid",
          `Letting every call through in ${nameOf(input.garden)} takes the person's typed words, "${GATE_WORDS}", so nothing was changed`,
        );
  };

  const check = async (
    changer: Changer,
    input: SettingsChange,
  ): Promise<Checked> => {
    let movedOn: string | null = null;
    const moved = (label: string): string => {
      movedOn = label;
      return movedWords(changer, label);
    };
    const refusing = (answer: Answer): Checked => ({
      kind: "refused",
      answer,
      moved: movedOn,
    });
    if (input.changes.length === 0)
      return refusing(
        refused(
          "invalid",
          "a set names at least one change, so nothing was changed",
        ),
      );
    const doubled = twice(input.changes);
    if (doubled !== null)
      return refusing(
        refused(
          "invalid",
          `${doubled} is named twice in the set: name each setting once, with its whole value, so nothing was changed`,
        ),
      );
    const reach = reachOf(changer, input.garden, "changed");
    if (reach.kind === "refused") return refusing(reach.answer);
    const outside = outsideRefusal(
      reach,
      input.changes.map((change) => change.id),
      "changed",
    );
    if (outside !== null) return refusing(outside);
    if (
      changer.kind === "tendy" &&
      valuesOf(input.changes).some((change) => "typed" in change)
    )
      return refusing(refused("invalid", TYPED_IS_THE_PERSONS));
    const mixed = mixedRefusal(changer, input);
    if (mixed !== null) return refusing(mixed);
    const reached = valuesOf(input.changes)
      .map((change) => picksReached(reach, input.garden, change))
      .find((one) => one !== null);
    if (reached !== undefined && reached !== null) return refusing(reached);
    const here = onMachine(input);
    if (here && !input.changes.every(isHere))
      return refusing(
        refused(
          "invalid",
          "a set changes this machine's settings or a garden's, not both, so nothing was changed",
        ),
      );
    const secret = secretsOf(input.changes)
      .map((change) => secretRefusal(changer, input.garden, change))
      .find((one) => one !== null);
    if (secret !== undefined) return refusing(secret);
    const values = valuesOf(input.changes);
    const runs = values.flatMap((change) => runOf(input.garden, change) ?? []);
    const plain = values.filter(
      (change) => runOf(input.garden, change) === null,
    );
    const away = awayOn(input.garden);
    if (
      away !== null &&
      (runs.length > 0 || plain.some((change) => change.id === MODELS_LADDERS))
    )
      return refusing(
        refused(
          "invalid",
          `${nameOf(input.garden)} is hosted on ${away}, and a role's models and accounts, and Fallbacks, are not proposed from here for a garden on another machine yet: mail the Tendy heading it, which proposes them on its own card, so nothing was changed`,
        ),
      );
    if (runs.length > 0 && plain.some((change) => change.id === MODELS_LADDERS))
      return refusing(
        refused(
          "invalid",
          "a set changes a role's models or accounts, or Fallbacks whole, not both, so nothing was changed",
        ),
      );
    const each = plain
      .map(
        (change) =>
          changeRefusal(changer, input.garden, change) ??
          options.gardenRefusal(input.garden, change.id, change.value),
      )
      .find((one) => one !== null);
    if (each !== undefined) return refusing(each);
    const names = namesOf(options.offered(input.garden));
    const unoffered = plain
      .flatMap((change) => unofferedRefusal(change, names) ?? [])
      .at(0);
    if (unoffered !== undefined) return refusing(unoffered);
    const composed =
      runs.length === 0
        ? null
        : await options.runs.compose(input.garden, runs, moved);
    if (composed !== null && composed.kind === "refused")
      return refusing(refused("invalid", composed.why));
    const ladders =
      composed === null
        ? []
        : [
            {
              id: MODELS_LADDERS,
              value: composed.own,
              was: settings.own(input.garden, MODELS_LADDERS),
            },
          ];
    const laddersRefused = ladders
      .map((one) => options.gardenRefusal(input.garden, one.id, one.value))
      .find((one) => one !== null);
    if (laddersRefused !== undefined) return refusing(laddersRefused);
    const chosen = [...plain.map(chosenOf), ...ladders];
    const whole =
      chosen.length === 0 || away !== null
        ? null
        : settings.refusal(
            here ? { kind: "machine" } : scopeOf(input.garden),
            chosen,
            moved,
          );
    if (whole !== null) return refusing(whole);
    const unfit = here
      ? (
          await Promise.all(
            chosen.map(async (one) =>
              one.value === null
                ? null
                : options.hereRefusal(one.id, one.value),
            ),
          )
        ).find((one) => one !== null)
      : undefined;
    if (unfit !== undefined && unfit !== null)
      return refusing(refused("invalid", `${unfit}, so nothing was changed`));
    const banned =
      changer.kind === "tendy" ? bannedChanged(input.garden, chosen) : null;
    if (banned !== null)
      return refusing(
        refused(
          "denied",
          `${MODELS_LADDERS_SETTING.label} cannot take that change from a Tendy: the map ${banned.map} names ${banned.model}, which is listed under ${MODELS_BANNED_SETTING.label}, so only the person changes that map. Nothing was changed.`,
        ),
      );
    return {
      kind: "checked",
      chosen,
      runs: composed === null ? [] : composed.lines,
    };
  };

  const keptSecrets = (
    reach: Reach,
  ): readonly {
    readonly id: SettingId;
    readonly label: string;
    readonly kept: boolean;
  }[] => {
    const root = options.root();
    if (root === null) return [];
    return settings.listed(root, null).flatMap((one) =>
      one.setting.control.kind === "secret" && holds(reach, one.setting.id)
        ? [
            {
              id: one.setting.id,
              label: one.setting.label,
              kept: one.from.kind === "chosen",
            },
          ]
        : [],
    );
  };

  const rowOf = (
    garden: TendyId,
    listed: ListedSetting,
    whole: boolean,
  ): Json => {
    const { id } = listed.setting;
    const declared = settings.declared(id);
    const shown = (value: Json): Json => (whole ? value : summed(id, value));
    return {
      id,
      label: listed.setting.label,
      section: topicNameOf(listed),
      now: shown(listed.setting.value),
      here: shown(ownOf(garden, id)),
      takes: declared === null ? "text" : takesOf(declared.control),
      critical: declared?.critical?.why ?? null,
    };
  };

  const settingFound =
    (garden: TendyId, place: Place, also: readonly string[]) =>
    (listed: ListedSetting): Found => {
      const findable = findableSetting(listed, "topic");
      return {
        findable: { ...findable, words: [...findable.words, ...also] },
        place,
        shown: (whole) => rowOf(garden, listed, whole),
        role: null,
      };
    };

  const foundIn = async (
    changer: Changer,
    garden: TendyId,
    listed: readonly ListedSetting[],
    reach: Reach,
  ): Promise<readonly Found[]> => {
    const away = awayOn(garden);
    const offered: Offered =
      reach.kind === "job"
        ? { roles: [], toolkits: [], boards: [] }
        : options.offered(garden);
    const unsecret = (one: ListedSetting): boolean =>
      one.setting.control.kind !== "secret";
    const runs =
      away === null
        ? await options.runs.read(garden)
        : { runs: [], machines: [] };
    const here =
      headsHere(changer, garden) && changer.kind === "tendy"
        ? settings
            .listedHere()
            .filter(
              (one) =>
                unsecret(one) &&
                settings.declared(one.setting.id)?.here === true,
            )
        : [];
    const runParts = (runs.runs as unknown as readonly RunRead[])
      .filter((run) => runHeld(reach, run.role))
      .flatMap((run) =>
        [run.models, run.accounts].map((part): Found => ({
          findable: {
            id: part.id,
            label: part.label,
            section: RUNS,
            words: [part.words, part.from ?? ""],
          },
          place: "runs",
          shown: () => run as unknown as Json,
          role: run.role,
        })),
      );
    const offersMachines = reach.kind !== "job" || holdsPicks(reach.job);
    const machines = (
      offersMachines ? (runs.machines as unknown as readonly MachineRead[]) : []
    ).map((one): Found => ({
      findable: {
        id: one.machine,
        label: `${one.machine}: its programs, models and accounts`,
        section: RUNS,
        words: machineWords(one),
      },
      place: "machines",
      shown: (whole) => machineShown(one, whole),
      role: null,
    }));
    return [
      ...listed.filter(unsecret).map(settingFound(garden, "settings", [])),
      ...keptSecrets(reach).map((one): Found => ({
        findable: { id: one.id, label: one.label, section: SECRETS, words: [] },
        place: "secrets",
        shown: () => one as unknown as Json,
        role: null,
      })),
      ...offered.roles.map(offerFound(ROLES, "roles")),
      ...offered.toolkits.map(offerFound(TOOLKITS, "toolkits")),
      ...offered.boards.map(offerFound(BOARDS, "boards")),
      ...runParts,
      ...machines,
      ...here.map((one) =>
        settingFound(garden, "thisMachine", [
          `this machine ${options.machine}`,
        ])(one),
      ),
    ];
  };

  const foundAnswer = (
    garden: TendyId,
    find: string,
    found: readonly Found[],
  ): Answer => {
    const scored = findScorer(find);
    const exact = findsExactly(find);
    const chosen = found
      .flatMap((one) => {
        const match = scored(one.findable);
        return match === null ? [] : [{ one, match }];
      })
      .sort((a, b) => compareMatches(a.match, b.match))
      .map(
        ({ one }: { readonly one: Found; readonly match: SearchMatch }) => one,
      );
    if (chosen.length === 0)
      return doneAll({
        garden: nameOf(garden),
        find,
        none: `no setting of ${nameOf(garden)} matches "${find}": nothing here is about it`,
      });
    const at = (place: Place): readonly Found[] =>
      chosen.filter((one) => one.place === place);
    const shown = (place: Place): readonly Json[] =>
      at(place).map((one) => one.shown(exact(one.findable)));
    const runs = [...new Set(at("runs").map((one) => one.role))].map((role) =>
      at("runs")
        .find((one) => one.role === role)!
        .shown(false),
    );
    const lists: readonly (readonly [string, readonly Json[]])[] = [
      ["settings", shown("settings")],
      ["secrets", shown("secrets")],
      ["roles", shown("roles")],
      ["toolkits", shown("toolkits")],
      ["boards", shown("boards")],
      ["runs", runs],
      ["machines", shown("machines")],
    ];
    const here = shown("thisMachine");
    return doneAll({
      garden: nameOf(garden),
      find,
      ...Object.fromEntries(lists.filter(([, items]) => items.length > 0)),
      ...(here.length === 0
        ? {}
        : { thisMachine: { machine: options.machine, settings: here } }),
    });
  };

  const read = async (
    changer: Changer,
    input: SettingsAsked,
  ): Promise<Answer> => {
    const { garden } = input;
    const reach = reachOf(changer, garden, "read");
    if (reach.kind === "refused") return reach.answer;
    const away = awayOn(garden);
    const asked = input.find === null ? null : SettingId.parse(input.find);
    const toolkit =
      asked?.kind === "id" && holds(reach, asked.id)
        ? settings.uncarried(asked.id)
        : null;
    if (toolkit !== null)
      return refused("invalid", uncarriedWords(input.find!, toolkit));
    const listed = settings
      .shown(garden, "agent", away === null ? input.find : null)
      .filter((one) => holds(reach, one.setting.id));
    if (away !== null && listed.some((one) => one.from.kind === "unheard"))
      return refused(
        "unreachable",
        `unheard: ${nameOf(garden)}'s settings have not come from ${away} yet, so nothing was read: read them again in a moment`,
      );
    const exact = listed.find(
      (one) =>
        one.setting.id === input.find && one.setting.control.kind !== "secret",
    );
    if (exact !== undefined)
      return doneAll({
        garden: nameOf(garden),
        find: input.find,
        settings: [rowOf(garden, exact, true)],
      });
    const found = await foundIn(changer, garden, listed, reach);
    return input.find === null
      ? doneAll({
          garden: nameOf(garden),
          sections: sectionsOf(found, options.machine),
        })
      : foundAnswer(garden, input.find, found);
  };

  const valueIn = (garden: TendyId, id: SettingId): Json =>
    settings.one(garden, id)?.setting.value ?? null;

  const nowOf = (
    garden: TendyId,
    shown: SettingShown,
    names: Names,
  ): string => {
    return (
      valueWords(
        shown.control,
        settings.written(shown.id, valueIn(garden, shown.id)),
        names,
      ) ?? UNSAID
    );
  };

  // A garden's own items are all a change of its list writes: those of the gardens above stay beside them. This machine's list is written whole.
  const changesOf = (
    garden: TendyId,
    shown: SettingShown,
    next: Json,
    names: Names,
  ): readonly string[] => {
    const before =
      listOf(shown.control) !== null && !shown.here
        ? ownOf(garden, shown.id)
        : valueIn(garden, shown.id);
    return (
      changeLines(
        shown.control,
        settings.written(shown.id, before),
        next,
        names,
      ) ?? []
    );
  };

  const runsLines = async (
    garden: TendyId,
    from: Json,
    to: Json,
  ): Promise<
    readonly {
      readonly label: string;
      readonly from: string;
      readonly to: string;
    }[]
  > => {
    const [before, after] = await Promise.all([
      options.runs.under(garden, from),
      options.runs.under(garden, to),
    ]);
    return after.flatMap((one) => {
      const was = before.find((other) => other.label === one.label);
      return was === undefined || was.words === one.words
        ? []
        : [{ label: one.label, from: was.words, to: one.words }];
    });
  };

  const mapsWords = async (
    garden: TendyId,
    shown: SettingShown,
    value: Json,
  ): Promise<string | null> => {
    const own = settings.own(garden, shown.id);
    const runs = await runsLines(garden, own, value);
    const said = [
      ...runs.map((one) => `${one.label}: ${fromTo(one.from, one.to)}`),
      ...(await options.runs.bansLeft(garden, own, value)),
    ];
    return said.length === 0 ? null : said.join("; ");
  };

  const mapsLine = async (
    garden: TendyId,
    shown: SettingShown,
    value: Json,
  ): Promise<string> =>
    (await mapsWords(garden, shown, value)) ??
    `${shown.label}: ${mapsChange(nameOf(garden))}`;

  const lineFor = async (
    input: SettingsChange,
    change: SettingChange,
    names: Names,
  ): Promise<string> => {
    const shown = settings.declared(change.id);
    if (shown === null) return `${change.id}: ${UNSAID_NEXT}`;
    if (shown.control.kind === "fallbacks")
      return mapsLine(input.garden, shown, change.value);
    if (shown.here && change.id === "mcpProxy.servers") {
      const before = settings.written(
        shown.id,
        valueIn(input.garden, shown.id),
      );
      const preview = mcpProposal(
        before,
        shownValue(change),
        shown.critical === null ? null : criticalWords(shown.critical),
      );
      if (preview !== null)
        return input.changes.length === 1
          ? preview
          : [shown.label, preview].join("\n");
    }
    const changes = changesOf(input.garden, shown, shownValue(change), names);
    const line =
      (changes.length > 0 ? `${shown.label}: ${changes.join("; ")}` : null) ??
      lineOf(
        shown,
        change.value === null
          ? null
          : settings.written(change.id, change.value),
        nowOf(input.garden, shown, names),
        names,
      ) ??
      `${shown.label}: ${UNSAID_NEXT}`;
    return shown.here && shown.critical !== null
      ? `${line}; ${criticalWords(shown.critical)}`
      : line;
  };

  const labelOf = (id: SettingId): string =>
    settings.declared(id)?.label ?? String(id);

  const linesOf = (
    input: SettingsChange,
    worded: readonly Worded[],
  ): Promise<readonly string[]> => {
    const names = namesOf(options.offered(input.garden));
    const runs = input.changes.map((change) =>
      isSecretChange(change) ? null : runOf(input.garden, change),
    );
    const runLine = (at: number): string | null => {
      const run =
        runs[at] === null
          ? undefined
          : worded[runs.slice(0, at).filter((one) => one !== null).length];
      return run === undefined
        ? null
        : `${run.label}: ${fromTo(run.was, run.now)}${run.tries === null ? "" : `; ${run.tries}`}`;
    };
    return Promise.all(
      input.changes.map((change, at): string | Promise<string> =>
        isSecretChange(change)
          ? `${labelOf(change.id)}: ${SECRET_TYPED}`
          : (runLine(at) ?? lineFor(input, change, names)),
      ),
    );
  };

  const unofferedRefusal = (
    change: SettingChange,
    names: Names,
  ): Answer | null => {
    const shown = settings.declared(change.id);
    if (shown === null) return null;
    const unoffered = unofferedIn(
      shown.control,
      settings.written(change.id, change.value),
      names,
    );
    return unoffered === null
      ? null
      : refused(
          "invalid",
          `${shown.label} names ${unoffered}, which is not offered here: settings.read lists the roles, toolkits and boards it offers, so nothing was changed`,
        );
  };

  const lateThere = (garden: TendyId, answer: Answer): Answer => {
    if (
      answer.kind !== "refused" ||
      answer.refusal.kind.kind !== "machine" ||
      answer.refusal.kind.fault.reason.kind !== "deadline"
    )
      return answer;
    const name = nameOf(garden);
    return {
      kind: "refused",
      refusal: {
        ...answer.refusal,
        why: `${answer.refusal.why}, so it is not known whether ${name}'s set was written there: read ${name}'s settings again with settings.read before you propose any of it again`,
      },
    };
  };

  const changed = async (
    changer: Changer,
    input: SettingsChange,
  ): Promise<Answer> => {
    const checked = await check(changer, input);
    if (checked.kind === "refused") return checked.answer;
    const untyped = changer.kind === "tendy" ? null : untypedRefusal(input);
    if (untyped !== null) return untyped;
    if (changer.kind === "proposed" && awayOn(input.garden) !== null)
      return lateThere(
        input.garden,
        await options.changeThere({
          garden: input.garden,
          changes: valuesOf(input.changes),
        }),
      );
    if (changer.kind !== "tendy")
      return onMachine(input)
        ? options.writeAllHere(checked.chosen, (label) =>
            movedWords(changer, label),
          )
        : settings.writeAll(scopeOf(input.garden), checked.chosen, (label) =>
            movedWords(changer, label),
          );
    const earlier = heldOf(changer.tendy);
    await hold(changer.tendy, input);
    options.handles.bind(handlesOf(input.changes));
    if (earlier !== null)
      options.handles.forget(handlesOf(earlier.changes), "replaced");
    await options.followers.proposed(
      changer.tendy,
      input.garden,
      setNamed(input),
      earlier !== null,
    );
    return done(
      "proposed",
      earlier === null
        ? SETTINGS_PROPOSED
        : `${SETTINGS_PROPOSED} ${replaced(nameOf(earlier.garden))}`,
    );
  };

  const reviseProposal = async (
    tendy: TendyId,
    work: () => Promise<Answer>,
  ): Promise<Answer> => {
    const result = await inTurn(work);
    if (result.kind === "done") await options.proposed(tendy);
    return result;
  };

  const proposing = async (
    tendy: TendyId,
    input: SettingsChange,
  ): Promise<Answer> => {
    const answer = await reviseProposal(tendy, () =>
      changed({ kind: "tendy", tendy }, input),
    );
    if (answer.kind === "refused")
      await options.followers.refused(tendy, answer.refusal.why);
    return answer;
  };

  const change = (changer: Changer, input: SettingsChange): Promise<Answer> =>
    changer.kind === "tendy"
      ? proposing(changer.tendy, input)
      : changed(changer, input);

  const carry = async (
    changer: Changer,
    input: InputOf<"settings.carry">,
  ): Promise<Answer> => {
    const garden = options.root();
    if (changer.kind !== "tendy" || garden === null || changer.tendy !== garden)
      return refused(
        "denied",
        "Only Home can propose an assignment in every garden. Ask Home to add this toolkit.",
      );
    const was = ownOf(garden, ROLES_CARRY);
    const items: Json[] = Array.isArray(was) ? was : [];
    if (
      items.some(
        (item) =>
          isRecord(item) &&
          item.toolkit === input.toolkit &&
          (item.role === input.role || item.role === "*"),
      )
    )
      return done("unchanged", "This assignment already covers that scope.");
    if (heldOf(garden) !== null)
      return refused(
        "invalid",
        "Another settings proposal is waiting at Home. Finish or withdraw it first.",
      );
    return change(changer, {
      garden,
      changes: [
        {
          id: ROLES_CARRY,
          was,
          value: [...items, { role: input.role, toolkit: input.toolkit }],
        },
      ],
    });
  };

  const withdrawn = async (tendy: TendyId): Promise<Answer> => {
    const waiting = heldOf(tendy);
    if (waiting === null) return refused("gone", NO_SET_WAITS);
    await hold(tendy, null);
    forgotten(secretsOf(waiting.changes), "withdrawn");
    await options.followers.settled(
      tendy,
      setNamed(waiting).words,
      (set) => withdrawnWords(options.named(tendy), set),
      "no more",
    );
    return done("withdrawn", SETTINGS_WITHDRAWN(nameOf(waiting.garden)));
  };

  const withdraw = (changer: Changer): Promise<Answer> =>
    changer.kind === "tendy"
      ? reviseProposal(changer.tendy, () => withdrawn(changer.tendy))
      : Promise.resolve(refused("denied", WITHDRAW_IS_A_TENDYS));

  const shownLines = async (
    input: SettingsChange,
    checked: Checked,
  ): Promise<readonly string[]> => {
    const worded =
      checked.kind === "checked"
        ? checked.runs
        : await options.runs.worded(
            input.garden,
            valuesOf(input.changes).flatMap(
              (one) => runOf(input.garden, one) ?? [],
            ),
          );
    return linesOf(input, worded);
  };

  const shownValue = (change: SettingChange): Json =>
    change.value === null ? null : settings.written(change.id, change.value);

  const rowNow = (
    garden: TendyId,
    change: SettingChange,
    names: Names,
  ): string => {
    const shown = settings.declared(change.id);
    return shown === null ? UNSAID : nowOf(garden, shown, names);
  };

  const notKept = new Map<string, string>();

  const shownOf = async (
    tendy: TendyId,
    input: SettingsChange,
  ): Promise<Shown> => {
    const runs = valuesOf(input.changes).flatMap(
      (change) => runOf(input.garden, change) ?? [],
    );
    if (runs.length === 0) return { kind: "shown", changes: input.changes };
    const composed = await options.runs.compose(input.garden, runs, (label) =>
      movedWords({ kind: "proposed", by: tendy }, label),
    );
    if (composed.kind === "refused")
      return { kind: "refused", answer: refused("invalid", composed.why) };
    const fallbacks: SettingChange = {
      id: MODELS_LADDERS,
      value: composed.own,
      was: settings.own(input.garden, MODELS_LADDERS),
    };
    const first = input.changes.findIndex(
      (change) =>
        !isSecretChange(change) && runOf(input.garden, change) !== null,
    );
    return {
      kind: "shown",
      changes: input.changes.flatMap((change, at) =>
        isSecretChange(change) || runOf(input.garden, change) === null
          ? [change]
          : at === first
            ? [fallbacks]
            : [],
      ),
    };
  };

  const toWords = (
    garden: TendyId,
    shown: SettingShown,
    change: SettingChange,
    names: Names,
  ): string | null => {
    const value = shownValue(change) ?? takenFrom(garden, change.id);
    return value === null ? null : wholeWords(shown.control, value, names);
  };

  const effectOf = async (
    garden: TendyId,
    shown: SettingShown,
    change: SettingChange,
    names: Names,
  ): Promise<string | null> => {
    if (shown.control.kind === "fallbacks")
      return (
        (await mapsWords(garden, shown, change.value)) ??
        mapsChange(nameOf(garden))
      );
    const changes = changesOf(garden, shown, shownValue(change), names);
    return changes.length === 0 ? null : changes.join("\n");
  };

  const losesReviewer = (garden: TendyId, change: SettingChange): boolean => {
    const now = settings.one(garden, change.id);
    const gate = settings.one(garden, GATE_SAFETY);
    if (change.id !== MODELS_LADDERS || now === null) return false;
    if (gate !== null && gate.setting.value !== "reviewing") return false;
    const around = [garden, ...options.above(garden)];
    const left = [change.value, now.aboveValue].flatMap((one) =>
      Array.isArray(one) ? one : [],
    );
    return (
      reviewerServed(now.setting.value, around) && !reviewerServed(left, around)
    );
  };

  // Why a change here asks first: the gate asks for nothing where it goes on reviewing, and Fallbacks say when they end the review. Where the set changes the gate, or Fallbacks under a gate that reviews, whether Safety reviews a command it sets is known only once it is saved, so that row says nothing of a review.
  const criticalOf = (
    garden: TendyId,
    shown: SettingShown,
    change: SettingChange,
    beside: readonly ProposedChange[],
  ): ListedCritical | null => {
    if (change.id === GATE_SAFETY && !opensGate(garden, change)) return null;
    const letsThrough =
      settings.one(garden, GATE_SAFETY)?.setting.value === "yolo";
    const unknown =
      shown.critical?.runs === "reviewed" &&
      beside.some(
        ({ id }) =>
          id === GATE_SAFETY || (id === MODELS_LADDERS && !letsThrough),
      );
    const critical = unknown
      ? criticalListed({ ...shown.critical, runs: "never" })
      : (settings.one(garden, change.id)?.critical ??
        criticalListed(shown.critical));
    if (critical === null || !losesReviewer(garden, change)) return critical;
    return {
      ...critical,
      why: `${critical.why}. ${reviewerGoneWords(`in ${nameOf(garden)}`)}`,
    };
  };

  const saysOf = async (
    garden: TendyId,
    change: SettingChange,
    beside: readonly ProposedChange[],
    names: Names,
  ): Promise<ProposedSays | null> => {
    const shown = settings.declared(change.id);
    return shown === null
      ? null
      : {
          label: shown.label,
          to: toWords(garden, shown, change, names),
          effect: await effectOf(garden, shown, change, names),
          critical: criticalOf(garden, shown, change, beside),
        };
  };

  const rowsOf = (
    garden: TendyId,
    changes: readonly ProposedChange[],
  ): Promise<readonly ProposedRow[]> => {
    const names = namesOf(options.offered(garden));
    return Promise.all(
      changes.map(async (change): Promise<ProposedRow> =>
        isSecretChange(change)
          ? {
              kind: "secret",
              id: change.id,
              label: labelOf(change.id),
              why: notKept.get(change.secret) ?? null,
            }
          : {
              kind: "setting",
              id: change.id,
              value: shownValue(change),
              now: rowNow(garden, change, names),
              says: await saysOf(garden, change, changes, names),
            },
      ),
    );
  };

  // A list of this machine's, such as its MCP servers, is said by the question's own lines and never here.
  const hereRowsOf = (input: SettingsChange): readonly ProposedHere[] => {
    const names = namesOf(options.offered(input.garden));
    return valuesOf(input.changes).map((change) => {
      const shown = settings.declared(change.id);
      const value = shownValue(change);
      return {
        id: change.id,
        label: labelOf(change.id),
        to:
          shown === null || value === null || listOf(shown.control) !== null
            ? null
            : wholeWords(shown.control, value, names),
        critical: shown === null ? UNDECLARED : criticalListed(shown.critical),
      };
    });
  };

  const heldSettings = async (
    input: SettingsChange,
    shown: Shown,
  ): Promise<ProposedSettings | null> => {
    if (onMachine(input))
      return {
        kind: "machine",
        machine: options.machine,
        rows: hereRowsOf(input),
      };
    return shown.kind === "shown"
      ? {
          kind: "garden",
          garden: input.garden,
          rows: await rowsOf(input.garden, shown.changes),
        }
      : null;
  };

  const proposedOf = (
    values: readonly SettingChange[],
    edit: SettingEdit,
  ): Json => values.find((change) => change.id === edit.id)?.value ?? null;

  const edited = (
    values: readonly SettingChange[],
    edits: readonly SettingEdit[],
  ): readonly SettingEdit[] =>
    edits.filter((edit) => !sameJson(edit.value, proposedOf(values, edit)));

  const mapsChanged = async (
    garden: TendyId,
    shown: SettingShown,
    proposed: Json,
    set: Json,
  ): Promise<readonly string[]> => {
    const runs = await runsLines(garden, proposed, set);
    return runs.length === 0
      ? [
          `- ${shown.label}: they changed the maps you proposed, and every role runs on what you proposed`,
        ]
      : runs.map(
          (one) =>
            `- ${one.label}: you proposed ${one.from}, they set ${one.to}`,
        );
  };

  const changedLines = async (
    garden: TendyId,
    values: readonly SettingChange[],
    edits: readonly SettingEdit[],
  ): Promise<readonly string[]> => {
    const names = namesOf(options.offered(garden));
    const each = await Promise.all(
      edited(values, edits).map(async (edit): Promise<readonly string[]> => {
        const shown = settings.declared(edit.id);
        if (shown === null) return [`- ${edit.id}`];
        if (shown.control.kind === "fallbacks")
          return mapsChanged(
            garden,
            shown,
            proposedOf(values, edit),
            edit.value,
          );
        const words = (value: Json): string =>
          proposedWords(
            shown,
            value === null ? null : settings.written(edit.id, value),
            names,
          ) ?? UNSAID;
        return [
          `- ${shown.label}: you proposed ${words(proposedOf(values, edit))}, they set ${words(edit.value)}`,
        ];
      }),
    );
    return each.length === 0 ? [] : [CHANGED_BY_THE_PERSON, ...each.flat()];
  };

  const editedSet = (
    input: SettingsChange,
    edits: readonly SettingEdit[],
  ): SettingsChange => ({
    ...input,
    changes: input.changes.map((change) => {
      const edit = edits.find((one) => one.id === change.id);
      return edit === undefined ? change : { ...change, value: edit.value };
    }),
  });

  // The words of the person's answer go on the change they let through, which their own machine asks for again where the garden is hosted elsewhere.
  const typedSet = (input: SettingsChange, words: string): SettingsChange => {
    const opened = gateOpened(input);
    return opened === null || !typesGateWords(words)
      ? input
      : {
          ...input,
          changes: input.changes.map((change) =>
            change === opened ? { ...opened, typed: GATE_WORDS } : change,
          ),
        };
  };

  const forgotten = (
    changes: readonly SecretChange[],
    why: "dropped" | "withdrawn" | "left out",
  ): void => {
    options.handles.forget(handlesOf(changes), why);
    changes.forEach((change) => notKept.delete(change.secret));
  };

  const keptOne = async (change: SecretChange): Promise<string | null> => {
    const held = options.handles.words(change.secret);
    if (held.kind === "gone")
      return `it ${HANDLE_WORDS[held.why]}: leave it out and pick Save, and the Tendy asks for it again`;
    const kept = await settings.keepSecret(change.id, held.words);
    if (kept.kind !== "done")
      return kept.kind === "refused" ? kept.refusal.why : "it was not kept";
    options.handles.forget([change.secret], "used");
    notKept.delete(change.secret);
    return null;
  };

  const secretLines = (
    secrets: readonly SecretChange[],
    leftOut: readonly SecretChange[],
    unkept: ReadonlyMap<SettingId, string>,
  ): readonly string[] => {
    const lineOf = (change: SecretChange): string => {
      const why = unkept.get(change.id);
      if (leftOut.includes(change))
        return `- ${labelOf(change.id)}: ${SECRET_LEFT_OUT}`;
      return why === undefined
        ? `- ${labelOf(change.id)}: ${SECRET_TYPED}, kept for every garden`
        : `- ${labelOf(change.id)}: ${SECRET_TYPED}, and not kept: ${why}`;
    };
    return secrets.length === 0 ? [] : ["Secrets:", ...secrets.map(lineOf)];
  };

  const decided = async (
    tendy: TendyId,
    input: SettingsChange,
    proposal: symbol | undefined,
    yes: boolean,
    edits: readonly SettingEdit[],
    words: string,
  ): Promise<Decided> => {
    const secrets = secretsOf(input.changes);
    if (proposals.get(tendy) !== proposal || !isWaiting(tendy, input))
      return yes
        ? { kind: "refused", refusal: refusal("invalid", SHOWN_SET_GONE) }
        : { kind: "decided", said: [] };
    if (!yes) {
      await hold(tendy, null);
      forgotten(secrets, "dropped");
      await options.followers.settled(
        tendy,
        setNamed(input).words,
        (set) => droppedWords(options.named(tendy), set),
        "no more",
      );
      return { kind: "decided", said: [] };
    }
    const shown = await shownOf(tendy, input);
    if (shown.kind === "refused") return decidedBy(shown.answer);
    const values = valuesOf(shown.changes);
    const valueEdits = edits.filter((edit) =>
      values.some((change) => change.id === edit.id),
    );
    let left: string | null = null;
    if (values.length > 0) {
      const by: Changer = { kind: "proposed", by: tendy };
      const mixed = mixedRefusal(by, editedSet(input, valueEdits));
      if (mixed !== null) return decidedBy(mixed);
      const written = await change(
        by,
        typedSet(editedSet({ ...input, changes: values }, valueEdits), words),
      );
      if (written.kind === "refused") return decidedBy(written);
      left = leftOf(written);
    }
    const leftOut = secrets.filter((change) =>
      edits.some((edit) => edit.id === change.id),
    );
    forgotten(leftOut, "left out");
    const unkept = new Map<SettingId, string>();
    for (const change of secrets.filter((one) => !leftOut.includes(one))) {
      const why = await keptOne(change);
      if (why === null) continue;
      unkept.set(change.id, why);
      notKept.set(change.secret, why);
    }
    await hold(
      tendy,
      unkept.size === 0
        ? null
        : {
            garden: input.garden,
            changes: secrets.filter((change) => unkept.has(change.id)),
          },
    );
    const altered = leftOut.length > 0 || edited(values, valueEdits).length > 0;
    if (unkept.size === 0 || values.length > 0)
      await options.followers.settled(
        tendy,
        setNamed(input).words,
        (set) =>
          savedWords(options.named(tendy), set, {
            altered,
            unkept: [...unkept.keys()].map(labelOf),
          }),
        unkept.size === 0 ? "no more" : "again",
      );
    return {
      kind: "decided",
      said: [
        ...(await changedLines(input.garden, values, valueEdits)),
        ...secretLines(secrets, leftOut, unkept),
        ...(left === null ? [] : [left]),
      ],
    };
  };

  const changesServers = (input: SettingsChange): boolean =>
    onMachine(input) &&
    input.changes.length === 1 &&
    input.changes[0]!.id === "mcpProxy.servers";

  const titleOf = (input: SettingsChange): string => {
    const many = settingsCounted(input.changes.length);
    if (changesServers(input))
      return `Change MCP servers on ${options.machine === "local" ? "this machine" : options.machine}`;
    if (input.changes.length === 1 && input.changes[0]?.id === ROLES_CARRY)
      return input.garden === options.root()
        ? "Change toolkits in all gardens"
        : "Change toolkits in " + nameOf(input.garden) + " and its gardens";
    return onMachine(input)
      ? `Change ${many} on this machine (${options.machine})`
      : `Change ${many} in ${nameOf(input.garden)}`;
  };

  // Names alone: a Tendy that asked may not read the garden's settings.
  const setNamed = (input: SettingsChange): SettingsSet => {
    const labels = input.changes.map((change) => {
      const run = runChangeOf(
        String(change.id),
        options.offered(input.garden).roles,
      );
      return run === null
        ? labelOf(change.id)
        : options.runs.labelOf(run.role, run.decl.part);
    });
    return {
      words: `${titleOf(input)}: ${labels.join(", ")}`,
      names: [
        ...input.changes.map((change) => String(change.id)),
        ...labels.filter((label) => /\s/.test(label)),
      ],
    };
  };

  const late = (tendy: TendyId): Promise<void> =>
    options.followers.late(tendy, () => {
      const waiting = heldOf(tendy);
      return waiting === null ? null : setNamed(waiting).words;
    });

  const choices = async (tendy: TendyId): Promise<readonly Choice[]> => {
    const input = heldOf(tendy);
    if (input === null) return [];
    const proposal = proposals.get(tendy);
    const checked = await check(
      { kind: "proposed", by: tendy },
      { ...input, changes: valuesOf(input.changes) },
    );
    const [lines, shown] = await Promise.all([
      shownLines(input, checked),
      shownOf(tendy, input),
    ]);
    const moved = checked.kind === "refused" ? checked.moved : null;
    const servers = changesServers(input);
    return [
      {
        question: [titleOf(input), ...lines].join("\n"),
        yes:
          moved === null
            ? {
                label: SETTINGS_SAVE,
                consequence: servers
                  ? "Apply these changes."
                  : "Each is written as its row stands.",
              }
            : null,
        no: {
          label: "Drop",
          consequence:
            moved === null ? "Nothing is written." : staleWords(moved),
        },
        generation: proposal ?? null,
        settings: await heldSettings(input, shown),
        decide: (yes, edits, words) =>
          inTurn(() => decided(tendy, input, proposal, yes, edits, words)),
      },
    ];
  };

  const askSecrets = async (
    changer: Changer,
    input: SecretsAsked,
  ): Promise<Answer> => {
    if (changer.kind !== "tendy")
      return refused(
        "denied",
        "secrets.ask is a Tendy's, to ask the person: the person keeps a secret with Replace under Secrets",
      );
    if (input.ids.length === 0)
      return refused(
        "invalid",
        "name at least one secret to ask for, so nothing was asked",
      );
    const doubled = twice(input.ids.map((id) => ({ id })));
    if (doubled !== null)
      return refused(
        "invalid",
        `${doubled} is named twice: name each secret once, so nothing was asked`,
      );
    const reach = reachOf(changer, input.garden, "asked");
    const unreached =
      reach.kind === "refused"
        ? reach.answer
        : (homeAway() ?? outsideRefusal(reach, input.ids, "asked"));
    if (unreached !== null) return unreached;
    const secrets = input.ids.map((id) => ({
      id,
      shown: settings.declared(id),
    }));
    const unknown = secrets.find(
      (one) => one.shown === null || one.shown.control.kind !== "secret",
    );
    if (unknown !== undefined)
      return refused(
        "invalid",
        unknown.shown === null
          ? `nothing declares the secret ${unknown.id}: settings.read lists the secrets under secrets`
          : `${unknown.shown.label} is a setting, not a secret: change it with settings.change`,
      );
    const count = secrets.length;
    const context = `${nameOf(input.garden)} needs ${count === 1 ? "one secret" : `${count} secrets`}`;
    return options.ask(changer.tendy, {
      garden: input.garden,
      context,
      secrets: secrets.map((one) => ({
        id: one.id,
        label: one.shown?.label ?? String(one.id),
      })),
    });
  };

  const gardenOf = (
    named: TendyId,
    nothing: Nothing,
  ):
    | { readonly kind: "garden"; readonly garden: TendyId }
    | { readonly kind: "refused"; readonly answer: Answer } => {
    const root = options.root();
    const gardens = [
      ...options.gardens(),
      ...(root === null ? [] : [{ id: root, name: "Home" }]),
    ];
    if (gardens.some((one) => one.id === named))
      return { kind: "garden", garden: named };
    const found = tendiesNamed(named, gardens);
    if (found.length === 1) return { kind: "garden", garden: found[0]! };
    if (found.length > 1)
      return {
        kind: "refused",
        answer: refused(
          "invalid",
          `${named} names ${found.length} gardens, so nothing was ${nothing}: name one by its id`,
        ),
      };
    return {
      kind: "refused",
      answer: refused(
        {
          kind: "unknown",
          closest: closest(
            named,
            gardens.map((one) => one.name),
          ),
        },
        `${named} names no garden, so nothing was ${nothing}: name one by its id or its name, as Home`,
      ),
    };
  };

  const inGarden =
    <T extends { readonly garden: TendyId }>(
      nothing: Nothing,
      then: (changer: Changer, input: T) => Promise<Answer>,
    ) =>
    (changer: Changer, input: T): Promise<Answer> => {
      const named = gardenOf(input.garden, nothing);
      return named.kind === "refused"
        ? Promise.resolve(named.answer)
        : then(changer, { ...input, garden: named.garden });
    };

  return {
    carry,
    read: inGarden("read", read),
    change: inGarden("changed", change),
    askSecrets: inGarden("asked", askSecrets),
    withdraw,
    choices,
    late,
  };
};

export const NOT_BY_A_TOOLKIT =
  "a toolkit's own code neither reads nor changes settings: a Tendy reads and changes its garden's settings, or the person does";

export const ONLY_ON_THE_PAGE =
  "a press reads or changes settings only as the Tendy that drew it, and no Tendy drew this one, so nothing was read or changed: the person reads and changes settings on the settings page";

const CHANGING: ItsTendyWords = {
  byToolkit: NOT_BY_A_TOOLKIT,
  undrawn: ONLY_ON_THE_PAGE,
};

const changerOf = (by: Hand): Changer =>
  by.kind === "tendy" ? { kind: "tendy", tendy: by.tendy } : { kind: "page" };

export const readPort =
  (changing: () => Changing) =>
  (tend: Tend, input: SettingsAsked): Promise<Answer> =>
    asItsTendy(tend, CHANGING, null, (by) =>
      changing().read(changerOf(by), input),
    );

export const changePort =
  (changing: () => Changing) =>
  (tend: Tend, input: SettingsChange): Promise<Answer> =>
    asItsTendy(tend, CHANGING, null, (by) =>
      changing().change(changerOf(by), input),
    );

export const askPort =
  (changing: () => Changing) =>
  (tend: Tend, input: SecretsAsked): Promise<Answer> =>
    asItsTendy(tend, CHANGING, null, (by) =>
      changing().askSecrets(changerOf(by), input),
    );

export const withdrawPort =
  (changing: () => Changing) =>
  (tend: Tend): Promise<Answer> =>
    asItsTendy(tend, CHANGING, null, (by) =>
      changing().withdraw(changerOf(by)),
    );

export const settingsToolkits = (
  changing: () => Changing,
): readonly Toolkit[] => [
  derivedToolkit("settings.read", "Settings", "gardenHead", readPort(changing)),
  derivedToolkit(
    "settings.change",
    "Settings",
    "gardenHead",
    changePort(changing),
  ),
  derivedToolkit(
    "settings.withdraw",
    "Settings",
    "gardenHead",
    withdrawPort(changing),
  ),
  derivedToolkit("settings.carry", "Settings", "gardenHead", (tend, input) =>
    asItsTendy(tend, CHANGING, null, (by) =>
      changing().carry(changerOf(by), input),
    ),
  ),
  derivedToolkit("secrets.ask", "Secrets", "gardenHead", askPort(changing)),
];
