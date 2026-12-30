import {
  isRecord,
  kindRefusal,
  listOf,
  replacedWords,
  GATE_SAFETY,
  LISTENERS,
  OLD_LISTENERS,
  sameJson,
  SettingId,
  ROLE_LISTENERS,
  writeAt,
  type Answer,
  type Control,
  type From,
  type Json,
  type ListedCritical,
  type ListedSetting,
  type ListedJob,
  type ListItem,
  type RoleId,
  type TendyId,
  type JobId,
  tendJobListed,
} from "../../../../packages/protocol/src/index";
import { done, doneAll, refused } from "../../../../packages/tend/src/answers";
import {
  cannotTake,
  keptAs,
  olderOf,
  refusesNothing,
  type Critical,
  type OlderItems,
  type Refuses,
  type SecretDecl,
  type SettingDecl,
  type ShownOn,
} from "../../../../packages/tend/src/declare";
import { type ToolkitId } from "../../../../packages/tend/src/ids";
import type { SettingValue } from "../../../../packages/tend/src/tend";
import { criticalListed } from "../../../../packages/view/src/setting-words";
import { thrownWords } from "../../../../packages/world/src/index";
import type { KeptOn } from "../gate/asked";
import type { Safety } from "../gate/index";
import { jobsHeld, type Registry } from "../registry/index";
import { partKey } from "../runtime/stores";
import {
  sectionVersion,
  type Change,
  type Doc,
  type PartKey,
  type Writer,
} from "../state/index";
import {
  CARRIED_LIMITS,
  carriedLimits,
  wasGardens,
  type Carried,
} from "./carried-limits";
import { undeclaredWords } from "./old-calls";
import { listenerSwitchOf } from "./tend";

export type Owner =
  | { readonly kind: "toolkit"; readonly id: ToolkitId }
  | { readonly kind: "role"; readonly id: RoleId }
  | { readonly kind: "tend" };

type Declared = {
  readonly owner: Owner;
  readonly heading: string;
  readonly job: ListedJob;
  readonly label: string;
  readonly default: Json;
  readonly control: Control;
  readonly refuses: Refuses;
  readonly older: OlderItems | null;
  readonly critical: Critical;
  readonly shownOn: ShownOn;
  readonly gardenOnly: boolean;
};

export type SettingShown = {
  readonly id: SettingId;
  readonly label: string;
  readonly heading: string;
  readonly control: Control;
  readonly critical: Critical;
  readonly here: boolean;
  readonly gardenOnly: boolean;
  readonly job: ListedJob;
};

export type Chosen = {
  readonly id: SettingId;
  readonly value: Json | null;
  readonly was: Json | null;
};

export type Moved = (label: string) => string;

const opaque: unique symbol = Symbol("declarations");

export type Declarations = {
  readonly [opaque]: ReadonlyMap<SettingId, Declared>;
};

export type Scope =
  | { readonly kind: "home" }
  | { readonly kind: "garden"; readonly garden: TendyId }
  | { readonly kind: "machine" };

export type SecretStore = {
  read(id: SettingId): Promise<string | null>;
  keep(id: SettingId, value: string): Promise<void>;
  remove(id: SettingId): Promise<void>;
};

export type GardenValue = {
  readonly id: SettingId;
  readonly value: Json;
  readonly from: From;
  readonly items: readonly ListItem[] | null;
};

export type GardenValues = {
  readonly garden: TendyId;
  readonly values: readonly GardenValue[];
};

export type SettingsOptions = {
  readonly writer: Writer;
  readonly declarations: () => Declarations;
  readonly above: (garden: TendyId) => readonly TendyId[];
  readonly root: () => TendyId | null;
  readonly secrets: SecretStore;
  readonly thisMachine: readonly SettingId[];
  readonly chosenElsewhere: ReadonlyMap<SettingId, string>;
  readonly gardenAlone: readonly SettingId[];
  readonly onlyShrink: readonly SettingId[];
  readonly inUse: () => ReadonlySet<ToolkitId>;
  readonly hosts: (garden: TendyId) => boolean;
  readonly satAt: (garden: TendyId) => boolean;
  readonly sitsHere: boolean;
  readonly far: (garden: TendyId) => readonly GardenValue[] | null;
  readonly farSafety: (garden: TendyId) => Taken | null;
  readonly safety: (garden: TendyId) => Safety;
  readonly touched: (settings?: readonly SettingId[]) => void;
  readonly report: (what: string, error: unknown) => void;
};

export type SourceOf = {
  readonly id: SettingId;
  readonly label: string;
  readonly critical: boolean;
  readonly from: From;
};

export type Taken = { readonly value: Json; readonly from: From };

export type Settings = {
  read(garden: TendyId, id: SettingId): SettingValue | null;
  taken(garden: TendyId, id: SettingId): Taken | null;
  shownAt(garden: TendyId, id: SettingId): Taken | null;
  sources(garden: TendyId): readonly SourceOf[];
  one(garden: TendyId, id: SettingId): ListedSetting | null;
  items(garden: TendyId, id: SettingId): readonly ListItem[];
  here(id: SettingId): SettingValue | null;
  secret(id: SettingId): SettingValue | null;
  listed(garden: TendyId, preferExact: string | null): readonly ListedSetting[];
  shown(
    garden: TendyId,
    on: ShownOn,
    preferExact: string | null,
  ): readonly ListedSetting[];
  uncarried(id: SettingId): string | null;
  listedHere(): readonly ListedSetting[];
  listing(gardens: readonly TendyId[]): readonly GardenValues[];
  write(
    at: Scope,
    id: SettingId,
    path: readonly string[],
    value: Json | null,
  ): Promise<Answer>;
  declared(id: SettingId): SettingShown | null;
  own(garden: TendyId, id: SettingId): Json | null;
  written(id: SettingId, value: Json): Json;
  refusal(at: Scope, chosen: readonly Chosen[], moved: Moved): Answer | null;
  writeAll(at: Scope, chosen: readonly Chosen[], moved: Moved): Promise<Answer>;
  add(at: Scope, id: SettingId, item: Json): Promise<Answer>;
  alwaysAllowKeptOn(): KeptOn;
  keepSecret(id: SettingId, value: string): Promise<Answer>;
  removeSecret(id: SettingId): Promise<Answer>;
  forget(garden: TendyId): Promise<void>;
  secretsGiven(): readonly SecretGiven[];
};

export type SecretGiven = { readonly id: SettingId; readonly label: string };

export type SettingsOpening =
  | { readonly kind: "opened"; readonly settings: Settings }
  | { readonly kind: "refused"; readonly why: string };

const ownerWords = (owner: Owner): string =>
  owner.kind === "tend" ? "Tend" : `the ${owner.kind} ${owner.id}`;

const isUnder = (owner: string, id: string): boolean =>
  id === owner || id.startsWith(`${owner}.`);

export const TEND_HEADING = "Tend";

export const onlyShrinksWords = (id: SettingId): string =>
  `${id} grows only by the person's own answer on the card that asks: here one is only taken out, so nothing was written`;

export const thisMachineWords = (id: SettingId): string =>
  `${id} is this machine's own: it is chosen in Settings, under the machine it is for, and never in a garden's settings`;

export const uncarriedWords = (id: string, toolkit: string): string =>
  `${id} is a setting of ${toolkit}, and no role carries ${toolkit}: carry it for a role through roles.carry, then read it again`;

const GARDENS_JOB = tendJobListed("gardens");

const jobIn =
  (jobs: ReadonlyMap<JobId, ListedJob>) =>
  (job: JobId): ListedJob =>
    jobs.get(job) ?? GARDENS_JOB;

const declaredOf = (
  owner: Owner,
  heading: string,
  settings: readonly SettingDecl[],
  secrets: readonly SecretDecl[],
  jobOf: (job: JobId) => ListedJob,
): readonly (readonly [SettingId, Declared])[] => [
  ...settings.map(
    (setting) =>
      [
        setting.id,
        {
          owner,
          heading,
          job: jobOf(setting.job),
          label: setting.label,
          default: setting.default,
          control: setting.control,
          refuses: setting.refuses,
          older: olderOf(setting),
          critical: setting.critical,
          shownOn: setting.shownOn,
          gardenOnly: setting.gardenOnly === true,
        },
      ] as const,
  ),
  ...secrets.map(
    (secret) =>
      [
        secret.id,
        {
          owner,
          heading,
          job: GARDENS_JOB,
          label: secret.label,
          default: null,
          control: { kind: "secret" },
          refuses: refusesNothing,
          older: null,
          critical: null,
          shownOn: "page",
          gardenOnly: false,
        } as const,
      ] as const,
  ),
];

export const declarationsOf = (
  registry: Registry,
  own: readonly SettingDecl[],
):
  | { readonly kind: "declared"; readonly declarations: Declarations }
  | { readonly kind: "refused"; readonly why: string } => {
  const roles = registry.roles().flatMap((info) => {
    const role = registry.role(info.id);
    return role === null ? [] : [{ role, name: info.name }];
  });
  const toolkits = registry.toolkits();
  const jobOf = jobIn(jobsHeld(toolkits).jobs);
  const all = [
    ...declaredOf({ kind: "tend" }, TEND_HEADING, own, [], jobOf),
    ...toolkits.flatMap((toolkit) =>
      declaredOf(
        { kind: "toolkit", id: toolkit.id },
        toolkit.name,
        toolkit.settings,
        toolkit.secrets,
        jobOf,
      ),
    ),
    ...roles.flatMap(({ role, name }) =>
      declaredOf(
        { kind: "role", id: role.id },
        name,
        role.settings,
        role.secrets,
        jobOf,
      ),
    ),
  ];
  const declared = new Map<SettingId, Declared>();
  const refusals: string[] = [];
  for (const [id, one] of all) {
    const earlier = declared.get(id);
    if (one.owner.kind !== "tend" && !isUnder(one.owner.id, id))
      refusals.push(
        `${ownerWords(one.owner)} declares ${id}, outside its own name: name it ${one.owner.id} or ${one.owner.id}.<name>`,
      );
    if (earlier !== undefined)
      refusals.push(
        `${ownerWords(earlier.owner)} and ${ownerWords(one.owner)} both declare ${id}: one id has one declaration`,
      );
    if (earlier === undefined) declared.set(id, one);
  }
  if (refusals.length > 0) return { kind: "refused", why: refusals.join("; ") };
  return {
    kind: "declared",
    declarations: { [opaque]: declared } as Declarations,
  };
};

type Reach = "inherited" | "homeAlone" | "gardenAlone" | "thisMachine";

type Part = { readonly key: PartKey; readonly at: TendyId };

type Seen = {
  readonly value: Json;
  readonly from: From;
  readonly items: readonly ListItem[] | null;
};

type Reading = "shown" | "taken" | "past";

type ReadFor = "here" | "elsewhere";

type Choices = { readonly [id: string]: Json };

export const HOME_PART = partKey(["settings", "home"]);

export const gardenPart = (garden: TendyId): PartKey =>
  partKey(["settings", "gardens", garden]);
const MACHINE_PART = partKey(["settings", "machine"]);
const GIVEN_PART = partKey(["settings", "secrets"]);

export const choicesIn = (value: Json | null): Choices => {
  if (!isRecord(value)) return {};
  if (!Object.hasOwn(value, OLD_LISTENERS)) return value;
  const { [OLD_LISTENERS]: old, ...choices } = value;
  return { [LISTENERS]: old!, ...choices };
};

export const chosenHere = (
  doc: Pick<Doc, "part">,
  id: SettingId,
): Json | null => {
  const choices = choicesIn(doc.part(MACHINE_PART));
  return Object.hasOwn(choices, id) ? choices[id]! : null;
};

const givenIn = (value: Json | null): readonly string[] =>
  Array.isArray(value)
    ? value.filter((id): id is string => typeof id === "string")
    : [];

const itemsIn = (values: readonly Json[], from: From): readonly ListItem[] =>
  values.map((value) => ({ value, from }));

const itemsOf = (
  declared: Declared,
  value: Json,
  from: From,
): readonly ListItem[] => itemsIn(keptAs(declared.older, value).items, from);

const without = (choices: Choices, id: string): Choices =>
  Object.fromEntries(Object.entries(choices).filter(([kept]) => kept !== id));

export const travellingSettings = (settings: Json): Json =>
  isRecord(settings) ? without(choicesIn(settings), GATE_SAFETY) : settings;

const gardenChoices = (key: string) => key.startsWith("settings/gardens/");

export const sentSettings = (key: string, value: Json): Json => {
  if ((key !== HOME_PART && !gardenChoices(key)) || !isRecord(value))
    return value;
  const { [LISTENERS]: choice, ...rest } = value;
  return choice === undefined ? value : { ...rest, [OLD_LISTENERS]: choice };
};

export const receivedSettings = (key: string, value: Json): Json => {
  if (key === HOME_PART) return travellingSettings(value);
  return gardenChoices(key) && isRecord(value) ? choicesIn(value) : value;
};

export const homeSettingsOn = (doc: Doc, settings: Choices): Change => {
  const parts = new Map<PartKey, Json>([
    [HOME_PART, travellingSettings(settings)],
  ]);
  const machine = choicesIn(doc.part(MACHINE_PART));
  const gate = settings[GATE_SAFETY];
  if (
    (gate === "reviewing" || gate === "yolo") &&
    !Object.hasOwn(machine, GATE_SAFETY)
  )
    parts.set(MACHINE_PART, { ...machine, [GATE_SAFETY]: gate });
  return parts;
};

type Held =
  | { readonly kind: "held"; readonly held: Map<SettingId, string> }
  | { readonly kind: "refused"; readonly why: string };

const heldIn = async (
  secrets: SecretStore,
  ids: readonly string[],
): Promise<Held> => {
  const held = new Map<SettingId, string>();
  for (const text of ids) {
    const id = SettingId.spelled(text);
    try {
      const words = await secrets.read(id);
      if (words !== null) held.set(id, words);
    } catch (error) {
      return {
        kind: "refused",
        why: `the secret ${id} could not be read: ${thrownWords(error)}`,
      };
    }
  }
  return { kind: "held", held };
};

const RETIRED_SECRETS: readonly string[] = ["github.token"];

const retire = async (
  writer: Writer,
  secrets: SecretStore,
  report: SettingsOptions["report"],
): Promise<void> => {
  const kept = givenIn(writer.doc().part(GIVEN_PART));
  const removed = await Promise.all(
    kept
      .filter((id) => RETIRED_SECRETS.includes(id))
      .map((id) =>
        secrets.remove(SettingId.spelled(id)).then(
          () => id,
          (error: unknown) => {
            report(
              `the retired secret ${id} could not be removed from this machine's secret store, so the next start tries again`,
              error,
            );
            return null;
          },
        ),
      ),
  );
  const gone = removed.filter((id): id is string => id !== null);
  if (gone.length > 0)
    await writer
      .commit(
        () => new Map([[GIVEN_PART, kept.filter((id) => !gone.includes(id))]]),
      )
      .catch((error: unknown) =>
        report(
          `the retired secret ${gone.join(", ")} was removed from the secret store, but the state could not record it, so the next start removes it again`,
          error,
        ),
      );
};

export const settingsOn = async (
  options: SettingsOptions,
): Promise<SettingsOpening> => {
  const { writer, root, secrets } = options;
  await retire(writer, secrets, options.report);
  if (Object.hasOwn(choicesIn(writer.doc().part(HOME_PART)), GATE_SAFETY)) {
    try {
      await writer.commit((doc) =>
        homeSettingsOn(doc, choicesIn(doc.part(HOME_PART))),
      );
    } catch (error) {
      return {
        kind: "refused",
        why: `Could not keep Safety on this machine: ${thrownWords(error)}`,
      };
    }
  }
  const opening = await heldIn(secrets, givenIn(writer.doc().part(GIVEN_PART)));
  if (opening.kind === "refused") return opening;
  const { held } = opening;

  const thisMachineSet = new Set(options.thisMachine);
  const gardenAloneSet = new Set(options.gardenAlone);
  const onlyShrinkSet = new Set(options.onlyShrink);
  const gardenPartKeys = new Map<TendyId, PartKey>();

  const partKeyOf = (garden: TendyId): PartKey => {
    if (garden === root()) return HOME_PART;
    let key = gardenPartKeys.get(garden);
    if (key === undefined) {
      key = gardenPart(garden);
      if (gardenPartKeys.size > 4096) gardenPartKeys.clear();
      gardenPartKeys.set(garden, key);
    }
    return key;
  };

  const partOf = (garden: TendyId): Part => ({
    key: partKeyOf(garden),
    at: garden,
  });

  const keyFor = (garden: TendyId, id: SettingId): PartKey => {
    const key = partKeyOf(garden);
    return key === HOME_PART && id === GATE_SAFETY ? MACHINE_PART : key;
  };

  const scopePart = (scope: Scope): Part | null => {
    if (scope.kind === "garden") return partOf(scope.garden);
    const at = root();
    return at === null ? null : partOf(at);
  };

  const topOf = (): readonly TendyId[] => {
    const at = root();
    return at === null ? [] : [at];
  };

  const reachOf = (id: SettingId, declared: Declared): Reach => {
    if (declared.control.kind === "secret") return "homeAlone";
    if (thisMachineSet.has(id)) return "thisMachine";
    if (declared.gardenOnly || gardenAloneSet.has(id)) return "gardenAlone";
    return "inherited";
  };

  const wayUp = (garden: TendyId, reach: Reach): readonly TendyId[] => {
    if (reach === "homeAlone") return topOf();
    if (reach === "thisMachine") return [];
    if (reach === "gardenAlone") return [garden];
    const above = options.above(garden);
    const top = root();
    const way: TendyId[] = [garden];
    for (let i = 0; i < above.length; i += 1) {
      const one = above[i]!;
      if (!way.includes(one)) way.push(one);
    }
    if (top !== null && !way.includes(top)) way.push(top);
    return way;
  };

  const declarationsNow = (): ReadonlyMap<SettingId, Declared> =>
    options.declarations()[opaque];

  const given = (): readonly string[] => givenIn(writer.doc().part(GIVEN_PART));

  const homesLimits = (
    doc: Pick<Doc, "part">,
    home: TendyId,
  ): readonly GardenValue[] | null => {
    const from: From = { kind: "chosen", at: home };
    if (!options.hosts(home))
      return (
        options
          .far(home)
          ?.filter((one) => wasGardens(one.id) && one.from.kind === "chosen") ??
        null
      );
    return Object.entries(choicesIn(doc.part(HOME_PART)))
      .filter(([id]) => wasGardens(id))
      .map(([id, value]) => ({
        id: SettingId.spelled(id),
        value,
        from,
        items: null,
      }));
  };

  const carryLimits = async (): Promise<void> => {
    const home = root();
    const carriedIn = (doc: Doc): Carried | null => {
      const limits = home === null ? [] : homesLimits(doc, home);
      return limits === null
        ? null
        : carriedLimits(
            doc.part(CARRIED_LIMITS),
            home === null
              ? null
              : Object.fromEntries(limits.map(({ id, value }) => [id, value])),
            choicesIn(doc.part(MACHINE_PART)),
          );
    };
    if (carriedIn(writer.doc()) === null) return;
    await writer.commit((doc) => {
      const carried = carriedIn(doc);
      return carried === null
        ? new Map()
        : new Map<PartKey, Json>([
            [CARRIED_LIMITS, carried.kept],
            [MACHINE_PART, carried.machine],
          ]);
    });
  };

  await carryLimits().catch((error: unknown) =>
    options.report(
      "Home's limits could not be carried over to this machine; Tend will retry on restart",
      error,
    ),
  );

  const fallen = (declared: Declared): Seen => {
    const from: From = { kind: "default" };
    return {
      value: declared.default,
      from,
      items:
        listOf(declared.control) !== null
          ? itemsOf(declared, declared.default, from)
          : null,
    };
  };

  const itemsOfHome = (
    home: TendyId,
    items: readonly ListItem[],
  ): readonly ListItem[] =>
    items.map(({ value, from }) => ({
      value,
      from: from.kind === "default" ? from : { kind: "chosen", at: home },
    }));

  const listedFor = (
    garden: TendyId,
    id: SettingId,
    declared: Declared,
  ): Seen => {
    const far = options.far(garden);
    if (far === null)
      return { ...fallen(declared), from: { kind: "unheard", at: garden } };
    const found =
      far.find((one) => one.id === id) ??
      (id === LISTENERS
        ? far.find((one) => one.id === OLD_LISTENERS)
        : undefined);
    if (found === undefined)
      return declared.gardenOnly
        ? { ...fallen(declared), from: { kind: "unheard", at: garden } }
        : fallen(declared);
    if (found.from.kind === "unheard")
      return { ...fallen(declared), from: found.from };
    const items =
      listOf(declared.control) === null
        ? null
        : (found.items ?? itemsOf(declared, found.value, found.from));
    return {
      value: found.value,
      from: found.from,
      items:
        items !== null && garden === root()
          ? itemsOfHome(garden, items)
          : items,
    };
  };

  const grown = (own: readonly ListItem[], from: From, further: Seen): Seen => {
    const items = [...own, ...(further.items ?? [])];
    return { value: items.map((item) => item.value), from, items };
  };

  const allowsHere = ({ critical, control }: Declared): boolean =>
    options.sitsHere &&
    critical?.widensOnlyHere === true &&
    listOf(control) !== null;

  const decides = (
    at: TendyId,
    id: SettingId,
    declared: Declared,
    readFor: ReadFor,
  ): boolean =>
    declared.critical === null ||
    options.satAt(at) ||
    (at === root() &&
      id !== GATE_SAFETY &&
      !(readFor === "here" && allowsHere(declared)));

  const holdsBack = ({ critical }: Declared, value: Json): boolean =>
    critical?.tightens?.(value) === true;

  const readAs = (
    { older }: Declared,
    items: readonly ListItem[],
  ): readonly ListItem[] =>
    older === null
      ? items
      : items.flatMap(({ value, from }) => itemsIn(older(value), from));

  const holding = (
    declared: Declared,
    items: readonly ListItem[],
  ): readonly ListItem[] =>
    readAs(declared, items).filter(({ value }) => holdsBack(declared, value));

  const walked = (
    part: (key: PartKey) => Json | null,
    way: readonly TendyId[],
    id: SettingId,
    declared: Declared,
    reading: Reading,
    readFor: ReadFor,
    atIndex = 0,
  ): Seen => {
    const at = way[atIndex];
    if (at === undefined)
      return reading !== "shown" && readFor === "here" && allowsHere(declared)
        ? seenHere(part, id, declared)
        : fallen(declared);
    const from: From = { kind: "chosen", at };
    const further = (next: Reading): Seen =>
      walked(part, way, id, declared, next, readFor, atIndex + 1);
    const heldBack = (chosen: Seen): Seen => {
      const taken = further("past");
      if (taken.items === null)
        return holdsBack(declared, chosen.value) ? chosen : taken;
      const items = holding(declared, chosen.items ?? []);
      return items.length === 0 ? taken : grown(items, from, taken);
    };
    if (!options.hosts(at)) {
      if (
        id === GATE_SAFETY &&
        reading !== "shown" &&
        readFor === "here" &&
        at === root()
      )
        return { ...seenHere(part, id, declared), from: { kind: "machine" } };
      const listed =
        reading === "shown" && id === GATE_SAFETY && at === way[0]
          ? (() => {
              const local = options.farSafety(at);
              return local === null
                ? listedFor(at, id, declared)
                : { ...local, items: null };
            })()
          : listedFor(at, id, declared);
      if (reading === "shown") return listed;
      if (
        id === GATE_SAFETY &&
        at !== root() &&
        readFor === "here" &&
        listed.from.kind !== "unheard" &&
        !(listed.from.kind === "chosen" && listed.from.at === at)
      )
        return further("past");
      if (decides(at, id, declared, readFor)) return listed;
      if (options.far(at) === null) {
        const items = holding(declared, further("past").items ?? []);
        return items.length === 0
          ? listed
          : {
              value: items.map((item) => item.value),
              from: items[0]!.from,
              items,
            };
      }
      const own = (one: From): boolean =>
        one.kind === "chosen" && one.at === at;
      return own(listed.from) || listed.items !== null
        ? heldBack({
            ...listed,
            items: listed.items?.filter((item) => own(item.from)) ?? null,
          })
        : further("past");
    }
    const choices = choicesIn(part(keyFor(at, id)));
    if (!Object.hasOwn(choices, id)) return further(reading);
    const past = reading === "past" && at !== root();
    if (listOf(declared.control) === null) {
      const chosen: Seen = { value: choices[id]!, from, items: null };
      return past ? heldBack(chosen) : chosen;
    }
    const kept = keptAs(declared.older, choices[id]!);
    const own = itemsIn(kept.items, from);
    if (past) return heldBack({ value: choices[id]!, from, items: own });
    return kept.kind === "replaces"
      ? { value: choices[id]!, from, items: own }
      : grown(own, from, further(reading));
  };

  const seenHere = (
    part: (key: PartKey) => Json | null,
    id: SettingId,
    declared: Declared,
  ): Seen => {
    const choices = choicesIn(part(MACHINE_PART));
    if (!Object.hasOwn(choices, id)) return fallen(declared);
    const from: From = { kind: "machine" };
    return {
      value: choices[id]!,
      from,
      items:
        listOf(declared.control) !== null
          ? itemsOf(declared, choices[id]!, from)
          : null,
    };
  };

  type CachedSeen = {
    readonly declared: Declared;
    readonly root: TendyId | null;
    readonly above: readonly TendyId[] | null;
    readonly way: readonly TendyId[];
    readonly settingsVer: number | null;
    readonly partValues: readonly (Json | null)[];
    readonly checkMachine: boolean;
    readonly machinePart: Json | null;
    readonly result: Seen;
  };
  const seenCacheByReading = {
    taken: new Map<TendyId, Map<SettingId, CachedSeen>>(),
    shown: new Map<TendyId, Map<SettingId, CachedSeen>>(),
    past: new Map<TendyId, Map<SettingId, CachedSeen>>(),
  } as const;
  const aboveCacheByReading = {
    taken: new Map<TendyId, Map<SettingId, CachedSeen>>(),
    shown: new Map<TendyId, Map<SettingId, CachedSeen>>(),
  } as const;
  let seenCacheCount = 0;

  const seenAboveDoc = (
    doc: Doc,
    garden: TendyId,
    id: SettingId,
    declared: Declared,
  ): Seen => {
    const reading: "taken" | "shown" = options.hosts(garden)
      ? "taken"
      : "shown";
    const reach = reachOf(id, declared);
    const currentRoot = root();
    const checkMachine = reading !== "shown" && allowsHere(declared);
    const byGarden = aboveCacheByReading[reading].get(garden);
    const cached = byGarden?.get(id);
    const above = reach === "inherited" ? options.above(garden) : null;
    const sVer = sectionVersion(doc, "settings/");
    if (
      cached !== undefined &&
      cached.declared === declared &&
      cached.root === currentRoot &&
      cached.checkMachine === checkMachine &&
      (reach !== "inherited" || cached.above === above)
    ) {
      if (sVer !== null && cached.settingsVer === sVer) {
        let stillLocal = true;
        const way = cached.way;
        for (let i = 0; i < way.length; i += 1) {
          if (!options.hosts(way[i]!)) {
            stillLocal = false;
            break;
          }
        }
        if (stillLocal) return cached.result;
      } else if (
        !checkMachine ||
        doc.part(MACHINE_PART) === cached.machinePart
      ) {
        let matches = true;
        const way = cached.way;
        for (let i = 0; i < way.length; i += 1) {
          const at = way[i]!;
          if (
            !options.hosts(at) ||
            doc.part(keyFor(at, id)) !== cached.partValues[i]
          ) {
            matches = false;
            break;
          }
        }
        if (matches) return cached.result;
      }
    }
    const part = (key: PartKey): Json | null => doc.part(key);
    const way =
      reach === "homeAlone"
        ? currentRoot === null || currentRoot === garden
          ? []
          : [currentRoot]
        : reach === "gardenAlone" || reach === "thisMachine"
          ? []
          : (() => {
              const list: TendyId[] = [];
              for (let i = 0; i < above!.length; i += 1) {
                const one = above![i]!;
                if (one !== garden && !list.includes(one)) list.push(one);
              }
              if (
                currentRoot !== null &&
                currentRoot !== garden &&
                !list.includes(currentRoot)
              )
                list.push(currentRoot);
              return list;
            })();
    let allLocal = true;
    for (let i = 0; i < way.length; i += 1) {
      if (!options.hosts(way[i]!)) {
        allLocal = false;
        break;
      }
    }
    if (!allLocal) return walked(part, way, id, declared, reading, "here");
    const result = walked(part, way, id, declared, reading, "here");
    const partValues = way.map((at) => doc.part(keyFor(at, id)));
    if (seenCacheCount > 8192) {
      seenCacheByReading.taken.clear();
      seenCacheByReading.shown.clear();
      seenCacheByReading.past.clear();
      aboveCacheByReading.taken.clear();
      aboveCacheByReading.shown.clear();
      seenCacheCount = 0;
    }
    let gardenMap = aboveCacheByReading[reading].get(garden);
    if (gardenMap === undefined) {
      gardenMap = new Map();
      aboveCacheByReading[reading].set(garden, gardenMap);
    }
    if (!gardenMap.has(id)) seenCacheCount += 1;
    gardenMap.set(id, {
      declared,
      root: currentRoot,
      above,
      way,
      settingsVer: sVer,
      partValues,
      checkMachine,
      machinePart: checkMachine ? doc.part(MACHINE_PART) : null,
      result,
    });
    return result;
  };

  const seenDoc = (
    doc: Doc,
    garden: TendyId,
    id: SettingId,
    declared: Declared,
    reading: Reading,
  ): Seen => {
    const reach = reachOf(id, declared);
    if (reach === "thisMachine")
      return seenHere((k) => doc.part(k), id, declared);
    const currentRoot = root();
    const checkMachine = reading !== "shown" && allowsHere(declared);
    const byGarden = seenCacheByReading[reading].get(garden);
    const cached = byGarden?.get(id);
    const above = reach === "inherited" ? options.above(garden) : null;
    const sVer = sectionVersion(doc, "settings/");
    if (
      cached !== undefined &&
      cached.declared === declared &&
      cached.root === currentRoot &&
      cached.checkMachine === checkMachine &&
      (reach !== "inherited" || cached.above === above)
    ) {
      if (sVer !== null && cached.settingsVer === sVer) {
        let stillLocal = true;
        const way = cached.way;
        for (let i = 0; i < way.length; i += 1) {
          if (!options.hosts(way[i]!)) {
            stillLocal = false;
            break;
          }
        }
        if (stillLocal) return cached.result;
      } else if (
        !checkMachine ||
        doc.part(MACHINE_PART) === cached.machinePart
      ) {
        let matches = true;
        const way = cached.way;
        for (let i = 0; i < way.length; i += 1) {
          const at = way[i]!;
          if (
            !options.hosts(at) ||
            doc.part(keyFor(at, id)) !== cached.partValues[i]
          ) {
            matches = false;
            break;
          }
        }
        if (matches) return cached.result;
      }
    }
    const part = (key: PartKey): Json | null => doc.part(key);
    const way =
      reach === "homeAlone"
        ? currentRoot === null
          ? []
          : [currentRoot]
        : reach === "gardenAlone"
          ? [garden]
          : (() => {
              const list: TendyId[] = [garden];
              for (let i = 0; i < above!.length; i += 1) {
                const one = above![i]!;
                if (!list.includes(one)) list.push(one);
              }
              if (currentRoot !== null && !list.includes(currentRoot))
                list.push(currentRoot);
              return list;
            })();
    let allLocal = true;
    for (let i = 0; i < way.length; i += 1) {
      if (!options.hosts(way[i]!)) {
        allLocal = false;
        break;
      }
    }
    if (!allLocal) return walked(part, way, id, declared, reading, "here");
    const result = walked(part, way, id, declared, reading, "here");
    const partValues = way.map((at) => doc.part(keyFor(at, id)));
    if (seenCacheCount > 8192) {
      seenCacheByReading.taken.clear();
      seenCacheByReading.shown.clear();
      seenCacheByReading.past.clear();
      aboveCacheByReading.taken.clear();
      aboveCacheByReading.shown.clear();
      seenCacheCount = 0;
    }
    let gardenMap = seenCacheByReading[reading].get(garden);
    if (gardenMap === undefined) {
      gardenMap = new Map();
      seenCacheByReading[reading].set(garden, gardenMap);
    }
    if (!gardenMap.has(id)) seenCacheCount += 1;
    gardenMap.set(id, {
      declared,
      root: currentRoot,
      above,
      way,
      settingsVer: sVer,
      partValues,
      checkMachine,
      machinePart: checkMachine ? doc.part(MACHINE_PART) : null,
      result,
    });
    return result;
  };

  const seen = (
    part: (key: PartKey) => Json | null,
    garden: TendyId,
    id: SettingId,
    declared: Declared,
    reading: Reading,
  ): Seen => {
    const reach = reachOf(id, declared);
    return reach === "thisMachine"
      ? seenHere(part, id, declared)
      : walked(part, wayUp(garden, reach), id, declared, reading, "here");
  };

  const aboveOf = (
    part: (key: PartKey) => Json | null,
    garden: TendyId,
    id: SettingId,
    declared: Declared,
  ): Seen =>
    walked(
      part,
      wayUp(garden, reachOf(id, declared)).filter((one) => one !== garden),
      id,
      declared,
      options.hosts(garden) ? "taken" : "shown",
      "here",
    );

  const passedOver = (
    garden: TendyId,
    id: SettingId,
    declared: Declared,
  ): TendyId | null => {
    if (!options.hosts(garden)) return null;
    const reach = reachOf(id, declared);
    if (reach === "gardenAlone" || reach === "thisMachine") return null;
    if (reach === "homeAlone") {
      const home = root();
      return home !== null &&
        !options.hosts(home) &&
        !decides(home, id, declared, "here")
        ? home
        : null;
    }
    const above = options.above(garden);
    for (let i = 0; i < above.length; i += 1) {
      const at = above[i]!;
      if (!options.hosts(at) && !decides(at, id, declared, "here")) return at;
    }
    const home = root();
    if (
      home !== null &&
      home !== garden &&
      !options.hosts(home) &&
      !decides(home, id, declared, "here")
    )
      return home;
    return null;
  };

  const replacedAbove = (
    doc: Doc,
    garden: TendyId,
    id: SettingId,
    declared: Declared,
  ): Answer | null => {
    const above = aboveOf((key) => doc.part(key), garden, id, declared).from;
    return above.kind === "chosen"
      ? doneAll({
          written: id,
          replaced: replacedWords(
            above.at === root() ? "Home" : "the garden above",
          ).saved,
        })
      : null;
  };

  const criticalIn = (
    garden: TendyId,
    critical: Critical,
  ): ListedCritical | null =>
    criticalListed(
      critical?.runs === "reviewed" && options.safety(garden) === "yolo"
        ? { ...critical, runs: "later" }
        : critical,
    );

  const listedOne = (
    garden: TendyId,
    id: SettingId,
    declared: Declared,
  ): ListedSetting => {
    const doc = writer.doc();
    const setting = {
      id,
      path: [],
      label: declared.label,
      control: declared.control,
    };
    if (declared.control.kind === "secret") {
      const from: From = given().includes(id)
        ? { kind: "chosen", at: garden }
        : { kind: "default" };
      return {
        setting: { ...setting, value: null },
        heading: declared.heading,
        job: declared.job,
        chosen: from.kind === "chosen" && from.at === garden,
        from,
        above: { kind: "default" },
        aboveValue: null,
        default: null,
        items: null,
        critical: null,
        passes: null,
      };
    }
    const read = seenDoc(
      doc,
      garden,
      id,
      declared,
      options.hosts(garden) ? "taken" : "shown",
    );
    const above = seenAboveDoc(doc, garden, id, declared);
    return {
      setting: { ...setting, value: read.value },
      heading: declared.heading,
      job: declared.job,
      chosen: read.from.kind === "chosen" && read.from.at === garden,
      from: read.from,
      above: above.from,
      aboveValue: above.value,
      default: declared.default,
      items: read.items,
      critical: criticalIn(garden, declared.critical),
      passes: passedOver(garden, id, declared),
    };
  };

  const carried = (declared: Declared): boolean =>
    declared.owner.kind !== "toolkit" || options.inUse().has(declared.owner.id);

  const listedIn = (
    garden: TendyId,
    id: SettingId,
    declared: Declared,
  ): boolean => {
    const reach = reachOf(id, declared);
    if (reach === "thisMachine") return false;
    if (
      declared.gardenOnly &&
      !options.hosts(garden) &&
      options.far(garden)?.some((one) => one.id === id) === false
    )
      return false;
    if (id === ROLE_LISTENERS) {
      if (garden !== root()) return false;
      const value = seen(
        (key) => writer.doc().part(key),
        garden,
        id,
        declared,
        "shown",
      ).value;
      return Array.isArray(value) && value.length > 0;
    }
    return reach !== "homeAlone" || garden === root();
  };

  const homeAway = (): TendyId | null => {
    const home = root();
    return options.sitsHere && home !== null && !options.hosts(home)
      ? home
      : null;
  };

  const homePassed = (id: SettingId, declared: Declared): TendyId | null =>
    id === GATE_SAFETY || allowsHere(declared) ? homeAway() : null;

  const keepsHere = (id: SettingId, declared: Declared): boolean =>
    reachOf(id, declared) === "thisMachine" ||
    id === GATE_SAFETY ||
    homePassed(id, declared) !== null ||
    (allowsHere(declared) &&
      Object.hasOwn(choicesIn(writer.doc().part(MACHINE_PART)), id));

  const listedHere = (id: SettingId, declared: Declared): ListedSetting => {
    const doc = writer.doc();
    const read = seenHere((key) => doc.part(key), id, declared);
    const home = homePassed(id, declared);
    const uncounted =
      home === null
        ? []
        : readAs(declared, listedFor(home, id, declared).items ?? []).filter(
            ({ value, from }) =>
              from.kind === "chosen" && !holdsBack(declared, value),
          );
    return {
      setting: {
        id,
        path: [],
        label: declared.label,
        control: declared.control,
        value: read.value,
      },
      heading: declared.heading,
      job: declared.job,
      chosen: read.from.kind === "machine",
      from: read.from,
      above: { kind: "default" },
      aboveValue: null,
      default: declared.default,
      items: read.items === null ? null : [...read.items, ...uncounted],
      critical: criticalListed(declared.critical),
      passes: home,
    };
  };

  const committed = async (
    failing: string,
    change: (doc: Doc) => Change,
    settings?: readonly SettingId[],
  ): Promise<Answer | null> => {
    try {
      let changed = false;
      await writer.commit((doc) => {
        const parts = change(doc);
        changed = parts.size > 0;
        return parts;
      });
      if (changed) options.touched(settings);
      return null;
    } catch (error) {
      return refused("unreachable", `${failing}: ${thrownWords(error)}`);
    }
  };

  const stored = async (
    id: SettingId,
    value: string,
  ): Promise<Answer | null> => {
    try {
      await secrets.keep(id, value);
      held.set(id, value);
      return null;
    } catch (error) {
      return refused(
        "unreachable",
        `the secret ${id} was not kept: ${thrownWords(error)}`,
      );
    }
  };

  type Written = { readonly key: PartKey; readonly now: (doc: Doc) => Json };

  const writtenAt = (
    at: Scope,
    id: SettingId,
    declared: Declared,
  ): Written | Answer => {
    const onlyHere = reachOf(id, declared) === "thisMachine";
    if (onlyHere && at.kind !== "machine")
      return refused("invalid", thisMachineWords(id));
    if (at.kind === "machine" && keepsHere(id, declared))
      return {
        key: MACHINE_PART,
        now: (doc) => seenHere((key) => doc.part(key), id, declared).value,
      };
    if (at.kind === "machine")
      return refused(
        "invalid",
        `${id} is chosen in a garden's settings, and this machine's own settings hold only what is this machine's`,
      );
    const part = scopePart(at);
    if (part === null)
      return refused(
        "unreachable",
        `${id} is chosen in Home's settings, on the machine Home runs on, and no Home is known to this daemon yet: start Home, or ask again once the machine it runs on has listed it`,
      );
    if (!options.hosts(part.at))
      return refused(
        "unreachable",
        `${id} is chosen for ${part.at} on the machine that hosts it, and this daemon does not`,
      );
    const alone = listOf(declared.control) !== null;
    return {
      key: keyFor(part.at, id),
      now: (doc) =>
        alone
          ? (choicesIn(doc.part(part.key))[id] ?? [])
          : seen((key) => doc.part(key), part.at, id, declared, "shown").value,
    };
  };

  type Whole =
    | { readonly kind: "whole"; readonly whole: Json }
    | { readonly kind: "refused"; readonly answer: Answer };

  const judgedOf = (id: SettingId, now: Json | null, whole: Json): Json =>
    onlyShrinkSet.has(id) && Array.isArray(now) && Array.isArray(whole)
      ? whole.filter((item) => !now.some((one) => sameJson(one, item)))
      : whole;

  const wholeOf = (
    id: SettingId,
    declared: Declared,
    written: Json,
    now: Json | null,
  ): Whole => {
    const olderShape = declared.older !== null && isRecord(written);
    const unread = olderShape ? declared.refuses(written) : null;
    if (unread !== null)
      return {
        kind: "refused",
        answer: refused("invalid", cannotTake(id, declared, unread)),
      };
    const whole = olderShape ? [...declared.older!(written)] : written;
    const judged = judgedOf(id, now, whole);
    const outside = kindRefusal(declared.control, judged);
    if (outside !== null)
      return {
        kind: "refused",
        answer: refused("invalid", cannotTake(id, declared, outside)),
      };
    const refusal = declared.refuses(judged);
    return refusal === null
      ? { kind: "whole", whole }
      : {
          kind: "refused",
          answer: refused("invalid", cannotTake(id, declared, refusal)),
        };
  };

  type Placed =
    | {
        readonly kind: "placed";
        readonly declared: Declared;
        readonly part: Written;
      }
    | { readonly kind: "refused"; readonly answer: Answer };

  const placedAt = (at: Scope, id: SettingId): Placed => {
    const declared = declarationsNow().get(id);
    if (declared === undefined)
      return {
        kind: "refused",
        answer: refused("invalid", undeclaredWords(id)),
      };
    if (declared.control.kind === "secret")
      return {
        kind: "refused",
        answer: refused(
          "invalid",
          `${id} is a secret: keep it through keepSecret, never as a setting's value`,
        ),
      };
    const elsewhere = options.chosenElsewhere.get(id);
    if (elsewhere !== undefined)
      return { kind: "refused", answer: refused("invalid", elsewhere) };
    const part = writtenAt(at, id, declared);
    return "kind" in part
      ? { kind: "refused", answer: part }
      : { kind: "placed", declared, part };
  };

  type Planned =
    | {
        readonly kind: "planned";
        readonly parts: Change;
        readonly answer: Answer;
      }
    | { readonly kind: "refused"; readonly answer: Answer };

  const ownIn = (
    doc: Doc,
    key: PartKey,
    id: SettingId,
    declared: Declared,
  ): Json | null => {
    const choices = choicesIn(doc.part(key));
    if (!Object.hasOwn(choices, id)) return null;
    return listOf(declared.control) !== null
      ? [...keptAs(declared.older, choices[id]!).items]
      : choices[id]!;
  };

  const ownOf = (doc: Doc, garden: TendyId, id: SettingId): Json | null => {
    const declared = declarationsNow().get(id);
    if (declared === undefined || declared.control.kind === "secret")
      return null;
    const key =
      reachOf(id, declared) === "thisMachine"
        ? MACHINE_PART
        : keyFor(garden, id);
    return ownIn(doc, key, id, declared);
  };

  const growth = (
    id: SettingId,
    now: Json | null,
    next: Json | null,
  ): Answer | null => {
    if (!onlyShrinkSet.has(id) || next === null) return null;
    const had = Array.isArray(now) ? now : [];
    return Array.isArray(next) &&
      next.every((item) => had.some((one) => sameJson(one, item)))
      ? null
      : refused("denied", onlyShrinksWords(id));
  };

  type Edited =
    | { readonly choices: Choices; readonly answer: Answer }
    | { readonly answer: Answer };
  type Slot = {
    readonly id: SettingId;
    readonly now: Json;
    readonly choices: Choices;
    readonly placed: Extract<Placed, { kind: "placed" }>;
    readonly doc: Doc;
    readonly at: Scope;
  };
  type Edit = (slot: Slot) => Edited;
  type Write = { readonly id: SettingId; readonly edit: Edit };

  const clear: Edit = ({ id, choices }) => ({
    answer: done("cleared", id),
    choices: without(choices, id),
  });
  const noGrowthLimit: typeof growth = () => null;
  const save = (slot: Slot, value: Json, check: typeof growth): Edited => {
    const {
      id,
      now,
      placed: { declared },
      at,
      doc,
      choices,
    } = slot;
    const checked = wholeOf(id, declared, value, now);
    if (checked.kind === "refused") return checked;
    const { whole } = checked;
    const denied = check(id, now, whole);
    if (denied) return { answer: denied };
    const replaced =
      at.kind === "garden" &&
      Object.hasOwn(choices, id) &&
      Array.isArray(whole) &&
      keptAs(declared.older, choices[id]!).kind === "replaces"
        ? replacedAbove(doc, at.garden, id, declared)
        : null;
    return {
      answer: replaced ?? done("written", id),
      choices: { ...choices, [id]: whole },
    };
  };
  const replace = (value: Json): Edit =>
    value === null ? clear : (slot) => save(slot, value, growth);
  const atPath =
    (path: readonly string[], value: Json): Edit =>
    (slot) => {
      const written = writeAt(slot.now, path, value);
      return written === null
        ? {
            answer: refused(
              "invalid",
              `${slot.id} holds no place at ${path.join(".")}`,
            ),
          }
        : save(slot, written, growth);
    };
  const append =
    (item: Json): Edit =>
    (slot) =>
      Array.isArray(slot.now)
        ? save(slot, [...slot.now, item], noGrowthLimit)
        : {
            answer: refused(
              "invalid",
              `${slot.id} is not a list, so nothing is added to it`,
            ),
          };
  const checkedWrite = (one: Chosen, moved: Moved): Write => ({
    id: one.id,
    edit: (slot) => {
      const { declared, part } = slot.placed;
      const own = ownIn(slot.doc, part.key, one.id, declared);
      if (!sameJson(own, one.was))
        return { answer: refused("invalid", moved(declared.label)) };
      return replace(one.value)(slot);
    },
  });
  const planned = (doc: Doc, at: Scope, writes: readonly Write[]): Planned => {
    const parts = new Map<PartKey, Choices>();
    let answer: Answer = done("changed", []);
    for (const { id, edit } of writes) {
      const placed = placedAt(at, id);
      if (placed.kind === "refused") return placed;
      const { part } = placed;
      const choices = parts.get(part.key) ?? choicesIn(doc.part(part.key));
      const result = edit({ id, now: part.now(doc), choices, placed, doc, at });
      if (!("choices" in result))
        return { kind: "refused", answer: result.answer };
      parts.set(part.key, result.choices);
      answer = result.answer;
    }
    return { kind: "planned", parts, answer };
  };
  const commitEdits = async (
    at: Scope,
    writes: readonly Write[],
    failure: string,
    success: (answer: Answer) => Answer,
  ): Promise<Answer> => {
    const ids = writes.map((one) => one.id);
    let answer: Answer = done("changed", []);
    const failed = await committed(
      failure,
      (doc) => {
        const plan = planned(doc, at, writes);
        if (plan.kind === "refused") {
          answer = plan.answer;
          return new Map();
        }
        answer = success(plan.answer);
        return plan.parts;
      },
      ids,
    );
    return failed ?? answer;
  };
  const chooseOne = (at: Scope, id: SettingId, edit: Edit) =>
    commitEdits(
      at,
      [{ id, edit }],
      `${id} was not written`,
      (answer) => answer,
    );
  const writeOne = (
    at: Scope,
    id: SettingId,
    path: readonly string[],
    value: Json,
  ) => chooseOne(at, id, path.length ? atPath(path, value) : replace(value));
  const addOne = (at: Scope, id: SettingId, item: Json) =>
    chooseOne(at, id, append(item));

  const settings: Settings = {
    shownAt: (garden, id) => {
      const declared = declarationsNow().get(id);
      const doc = writer.doc();
      return declared === undefined
        ? null
        : seenDoc(
            doc,
            garden,
            id,
            declared,
            options.hosts(garden) ? "taken" : "shown",
          );
    },
    sources: (garden) => {
      const doc = writer.doc();
      return [...declarationsNow()]
        .filter(
          ([id, declared]) =>
            declared.control.kind !== "secret" &&
            listedIn(garden, id, declared),
        )
        .map(([id, declared]) => ({
          id,
          label: declared.label,
          critical: declared.critical !== null,
          from: seenDoc(doc, garden, id, declared, "taken").from,
        }));
    },
    taken: (garden, id) => {
      const declared = declarationsNow().get(id);
      const doc = writer.doc();
      return declared === undefined
        ? null
        : seenDoc(doc, garden, id, declared, "taken");
    },
    read: (garden, id) => {
      const declared = declarationsNow().get(id);
      if (declared === undefined || declared.control.kind === "secret")
        return null;
      const doc = writer.doc();
      const read = seenDoc(doc, garden, id, declared, "taken");
      if (id === LISTENERS && read.from.kind === "unheard")
        return { chosen: null, default: listenerSwitchOf(read) };
      return {
        chosen:
          read.from.kind === "default" || read.from.kind === "unheard"
            ? null
            : read.value,
        default: declared.default,
      };
    },
    one: (garden, id) => {
      const declared = declarationsNow().get(id);
      return declared === undefined ? null : listedOne(garden, id, declared);
    },
    items: (garden, id) => {
      const declared = declarationsNow().get(id);
      if (declared === undefined) throw new Error(undeclaredWords(id));
      if (listOf(declared.control) === null) return [];
      const doc = writer.doc();
      return seenDoc(doc, garden, id, declared, "taken").items ?? [];
    },
    here: (id) => {
      const declared = declarationsNow().get(id);
      if (declared === undefined || !keepsHere(id, declared)) return null;
      const doc = writer.doc();
      const read = seenHere((key) => doc.part(key), id, declared);
      return {
        chosen: read.from.kind === "machine" ? read.value : null,
        default: declared.default,
      };
    },
    secret: (id) => {
      const declared = declarationsNow().get(id);
      if (declared === undefined || declared.control.kind !== "secret")
        return null;
      return { chosen: held.get(id) ?? null, default: null };
    },
    listing: (gardens) => {
      const doc = writer.doc();
      const values = [...declarationsNow()].filter(
        ([id, declared]) =>
          reachOf(id, declared) === "inherited" ||
          reachOf(id, declared) === "gardenAlone",
      );
      const home = root();
      const limits = home === null ? [] : (homesLimits(doc, home) ?? []);
      return gardens.map((garden) => ({
        garden,
        values: [
          ...values.flatMap(([id, declared]) => {
            const seen = walked(
              (key) => doc.part(key),
              wayUp(garden, reachOf(id, declared)),
              id,
              declared,
              "taken",
              "elsewhere",
            );
            return id === LISTENERS
              ? [
                  { id, ...seen },
                  { id: OLD_LISTENERS, ...seen },
                ]
              : [{ id, ...seen }];
          }),
          ...limits,
        ],
      }));
    },
    listed: (garden, preferExact) => {
      const all = declarationsNow();
      const exact = preferExact === null ? null : SettingId.parse(preferExact);
      if (exact?.kind === "id") {
        const declared = all.get(exact.id);
        if (
          declared !== undefined &&
          declared.control.kind !== "secret" &&
          listedIn(garden, exact.id, declared)
        )
          return [listedOne(garden, exact.id, declared)];
      }
      return [...all]
        .filter(([id, declared]) => listedIn(garden, id, declared))
        .map(([id, declared]) => listedOne(garden, id, declared));
    },
    shown: (garden, on, preferExact) => {
      const all = declarationsNow();
      let used: ReadonlySet<ToolkitId> | null = null;
      const isCarried = (declared: Declared): boolean =>
        declared.owner.kind !== "toolkit" ||
        (used ??= options.inUse()).has(declared.owner.id);
      const exact = preferExact === null ? null : SettingId.parse(preferExact);
      if (exact?.kind === "id") {
        const declared = all.get(exact.id);
        if (
          declared !== undefined &&
          declared.control.kind !== "secret" &&
          listedIn(garden, exact.id, declared)
        ) {
          return isCarried(declared) &&
            (on === "agent" || declared.shownOn === "page")
            ? [listedOne(garden, exact.id, declared)]
            : [];
        }
      }
      const out: ListedSetting[] = [];
      for (const [id, declared] of all) {
        if (
          (on === "agent" || declared.shownOn === "page") &&
          listedIn(garden, id, declared) &&
          isCarried(declared)
        )
          out.push(listedOne(garden, id, declared));
      }
      return out;
    },
    uncarried: (id) => {
      const declared = declarationsNow().get(id);
      return declared === undefined || carried(declared)
        ? null
        : declared.heading;
    },
    listedHere: () =>
      [...declarationsNow()]
        .filter(
          ([id, declared]) =>
            keepsHere(id, declared) && !options.chosenElsewhere.has(id),
        )
        .map(([id, declared]) => listedHere(id, declared)),
    write: writeOne,
    declared: (id) => {
      const declared = declarationsNow().get(id);
      return declared === undefined
        ? null
        : {
            id,
            label: declared.label,
            heading: declared.heading,
            control: declared.control,
            critical: declared.critical,
            here: reachOf(id, declared) === "thisMachine",
            gardenOnly: declared.gardenOnly,
            job: declared.job,
          };
    },
    own: (garden, id) => ownOf(writer.doc(), garden, id),
    written: (id, value) => {
      const declared = declarationsNow().get(id);
      const whole =
        declared === undefined ? null : wholeOf(id, declared, value, null);
      return whole?.kind === "whole" ? whole.whole : value;
    },
    refusal: (at, chosen, moved) => {
      const plan = planned(
        writer.doc(),
        at,
        chosen.map((one) => checkedWrite(one, moved)),
      );
      return plan.kind === "refused" ? plan.answer : null;
    },
    writeAll: (at, chosen, moved) => {
      const ids = chosen.map((one) => String(one.id));
      return commitEdits(
        at,
        chosen.map((one) => checkedWrite(one, moved)),
        `${ids.join(", ")} were not written`,
        () => done("changed", ids),
      );
    },
    add: addOne,
    alwaysAllowKeptOn: () => (homeAway() === null ? "home" : "thisComputer"),
    keepSecret: async (id, value) => {
      const declared = declarationsNow().get(id);
      if (declared === undefined || declared.control.kind !== "secret")
        return refused("invalid", `nothing declares the secret ${id}`);
      const unstored = await stored(id, value);
      if (unstored !== null) return unstored;
      const failed = await committed(
        `the secret ${id} is kept, but Tend could not record that, so it shows as it did before: do it again`,
        (doc) =>
          new Map([
            [
              GIVEN_PART,
              [
                ...givenIn(doc.part(GIVEN_PART)).filter((one) => one !== id),
                id,
              ],
            ],
          ]),
      );
      return failed ?? done("kept", id);
    },
    removeSecret: async (id) => {
      const declared = declarationsNow().get(id);
      if (declared === undefined || declared.control.kind !== "secret")
        return refused("invalid", `nothing declares the secret ${id}`);
      if (!given().includes(id))
        return refused(
          "invalid",
          `the secret ${id} is not kept, so there is nothing to remove`,
        );
      try {
        await secrets.remove(id);
      } catch (error) {
        return refused(
          "unreachable",
          `the secret ${id} was not removed: ${thrownWords(error)}`,
        );
      }
      held.delete(id);
      const failed = await committed(
        `the secret ${id} is removed, but Tend could not record that, so it still shows as kept: remove it again`,
        (doc) =>
          new Map([
            [
              GIVEN_PART,
              givenIn(doc.part(GIVEN_PART)).filter((one) => one !== id),
            ],
          ]),
      );
      return failed ?? done("removed", id);
    },
    secretsGiven: () =>
      given().flatMap((one) => {
        const declared = declarationsNow().get(SettingId.spelled(one));
        return declared === undefined
          ? []
          : [{ id: SettingId.spelled(one), label: declared.label }];
      }),
    forget: async (garden) => {
      if (garden === root()) return;
      const part = partOf(garden);
      gardenPartKeys.delete(garden);
      await writer.commit(() => new Map([[part.key, null]]));
      options.touched();
    },
  };
  return { kind: "opened", settings };
};
