import {
  decodeWith,
  droppedSince,
  isRecord,
  list,
  nullable,
  refined,
  sameJson,
  struct,
  union,
  words,
  type Decoded,
  type Shaped,
  type Json,
} from "./decode";
import {
  accountCardWords,
  fallbackItemCodec,
  isKeptLadder,
  isMapOfAKind,
  keptLadderCodec,
  mapNameKey,
  modelTarget,
  pairOfLadder,
  reachedFrom,
  sameTarget,
  type AccountsMap,
  type AppliesNamer,
  type FallbackItem,
  type MapApplies,
  type ModelCard,
  type ModelsMap,
  type ModelTarget,
  type SameRoute,
} from "./fallback-maps";
import {
  CardId,
  Effort,
  LadderName,
  ProgramName,
  RoleId,
  TendyId,
} from "./ids";
import type { PickedCredential } from "./picks";

export type PoolAccount<C> = {
  readonly program: ProgramName;
  readonly credential: C;
};

export type ModelStep = {
  readonly target: ModelTarget;
  readonly effort: Effort | null;
};

export type FallbackPool<C> = {
  readonly kind: "fallbacks";
  readonly name: LadderName;
  readonly applies: MapApplies;
  readonly accounts: readonly PoolAccount<C>[];
  readonly models: readonly ModelStep[];
};

export const sameModelStep = (a: ModelStep, b: ModelStep): boolean =>
  sameTarget(a.target, b.target) && a.effort === b.effort;

const accountOnly = <C>(step: PoolAccount<C>) => ({
  program: step.program,
  credential: step.credential,
  model: null,
  effort: null,
});

export const modelStepWords = (step: ModelStep): string =>
  `${step.target.kind === "default" ? "the program's default" : step.target.model} · ${step.effort ?? "default effort"}`;

const poolRefusal =
  <C>(same: SameRoute<C>, shown: (step: PoolAccount<C>) => string) =>
  (pool: FallbackPool<C>): string | null => {
    for (const [at, step] of pool.accounts.entries()) {
      if (
        pool.accounts
          .slice(0, at)
          .some((one) => same(accountOnly(one), accountOnly(step)))
      ) {
        return `the fallback pool ${pool.name} lists ${shown(step)} twice`;
      }
    }
    for (const [at, step] of pool.models.entries()) {
      if (pool.models.slice(0, at).some((one) => sameModelStep(one, step))) {
        return `the fallback pool ${pool.name} lists ${modelStepWords(step)} twice`;
      }
    }
    return null;
  };

const appliesCodec = union<MapApplies>({
  everything: {},
  roles: { roles: list(RoleId) },
  gardens: { gardens: list(TendyId) },
});

export const fallbackPoolCodec = <C>(
  credential: Shaped<C>,
  same: SameRoute<C>,
  shown: (step: PoolAccount<C>) => string,
): Shaped<FallbackPool<C>> => {
  const account = droppedSince(
    ["serves"],
    struct<PoolAccount<C>>({ program: ProgramName, credential }),
  );
  const model = struct<ModelStep>({
    target: modelTarget,
    effort: nullable(Effort),
  });
  const pool = droppedSince(
    ["comeBack", "nearlySpent"],
    struct<FallbackPool<C>>({
      kind: words(["fallbacks"] as const),
      name: LadderName,
      applies: appliesCodec,
      accounts: list(account),
      models: list(model),
    }),
  );
  return refined(pool, poolRefusal(same, shown));
};

export const isFallbackPool = (item: unknown): boolean =>
  isRecord(item) && item.kind === "fallbacks";

export type DuplicatePool<C> = {
  readonly existing: FallbackPool<C>;
  readonly added: FallbackPool<C>;
};

export const duplicatePool = <C>(
  existing: readonly FallbackPool<C>[],
  added: readonly FallbackPool<C>[],
): DuplicatePool<C> | null => {
  for (const [at, one] of added.entries()) {
    const earlier = [...existing, ...added.slice(0, at)].find(
      (other) => mapNameKey(other.name) === mapNameKey(one.name),
    );
    if (earlier !== undefined) return { existing: earlier, added: one };
  }
  return null;
};

export const duplicatePoolWords = <C>(
  { existing, added }: DuplicatePool<C>,
  said: "two" | "another",
): string => {
  const named =
    said === "two"
      ? `two fallback pools are named ${existing.name}`
      : `another fallback pool is named ${existing.name}`;
  if (existing.name === added.name) return `${named}: give each its own name`;
  return said === "two"
    ? `${named} and ${added.name}, which differ only by spacing: give each its own name`
    : `${named}, which differs only by spacing: give each its own name`;
};

const APPLIES_WORDS = {
  role: "a role takes one",
  garden: "a garden takes one",
  everything: "one fallback pool applies to everything",
};

type Applied = {
  readonly key: string;
  readonly words: string;
  readonly rule: string;
};

const appliedTo = (
  one: MapApplies,
  named: AppliesNamer,
): readonly Applied[] => {
  if (one.kind === "everything")
    return [
      {
        key: "everything",
        words: "everything",
        rule: APPLIES_WORDS.everything,
      },
    ];
  if (one.kind === "roles")
    return one.roles.map((role) => ({
      key: `role ${role}`,
      words: `the role ${named.role(role)}`,
      rule: APPLIES_WORDS.role,
    }));
  return one.gardens.map((garden) => ({
    key: `garden ${garden}`,
    words: `the garden ${named.garden(garden)}`,
    rule: APPLIES_WORDS.garden,
  }));
};

export const poolAppliesClash = <C>(
  pools: readonly FallbackPool<C>[],
  named: AppliesNamer,
): string | null => {
  const clashes = pools.flatMap((pool, at) =>
    pools.slice(0, at).flatMap((other) => {
      const bothAccounts =
        pool.accounts.length > 0 && other.accounts.length > 0;
      const bothModels = pool.models.length > 0 && other.models.length > 0;
      if (!bothAccounts && !bothModels) return [];
      const theirs = appliedTo(other.applies, named).map((one) => one.key);
      const both = appliedTo(pool.applies, named).find((one) =>
        theirs.includes(one.key),
      );
      return both === undefined
        ? []
        : [
            `the fallback pools ${other.name} and ${pool.name} both apply to ${both.words}: ${both.rule}`,
          ];
    }),
  );
  return clashes[0] ?? null;
};

export const poolRepeatsNearer = <C>(
  pool: FallbackPool<C>,
  nearer: readonly FallbackPool<C>[],
): boolean =>
  nearer.some((other) =>
    sameJson(other as unknown as Json, pool as unknown as Json),
  );

const every = (): boolean => true;

const mapOrder = <
  L extends { readonly from: CardId; readonly to: CardId },
>(map: {
  readonly start: CardId | null;
  readonly lines: readonly L[];
  readonly cards: readonly { readonly id: CardId }[];
}): readonly CardId[] => {
  const walked =
    map.start === null
      ? []
      : [map.start, ...reachedFrom(map.lines, map.start, every)];
  return [...walked, ...map.cards.map((card) => card.id)].filter(
    (id, at, all) => all.indexOf(id) === at,
  );
};

const accountsFromMap = <C>(map: AccountsMap<C>): readonly PoolAccount<C>[] =>
  mapOrder(map).flatMap((id) => {
    const card = map.cards.find((one) => one.id === id);
    return card === undefined
      ? []
      : [{ program: card.program, credential: card.credential }];
  });

const modelsFromMap = (map: ModelsMap): readonly ModelStep[] =>
  mapOrder(map).flatMap((id) => {
    const card = map.cards.find((one): one is ModelCard => one.id === id);
    return card === undefined
      ? []
      : [{ target: card.target, effort: card.effort }];
  });

export const poolsOfMaps = <C>(
  maps: readonly FallbackItem<C>[],
): readonly FallbackPool<C>[] => {
  const accounts = maps.filter(
    (one): one is AccountsMap<C> => one.kind === "accounts",
  );
  const models = maps.filter((one): one is ModelsMap => one.kind === "models");
  const taken = new Set<ModelsMap>();
  const paired = accounts.map((map): FallbackPool<C> => {
    const partner = models.find((one) => one.name === map.name) ?? null;
    if (partner !== null) taken.add(partner);
    return {
      kind: "fallbacks",
      name: map.name,
      applies: map.applies,
      accounts: accountsFromMap(map),
      models: partner === null ? [] : modelsFromMap(partner),
    };
  });
  const alone = models
    .filter((one) => !taken.has(one))
    .map((map): FallbackPool<C> => ({
      kind: "fallbacks",
      name: map.name,
      applies: map.applies,
      accounts: [],
      models: modelsFromMap(map),
    }));
  return [...paired, ...alone];
};

export const poolOfChain = <C>(
  name: LadderName,
  accounts: readonly PoolAccount<C>[],
  models: readonly ModelStep[],
  applies: MapApplies,
): FallbackPool<C> => ({
  kind: "fallbacks",
  name,
  applies,
  accounts,
  models,
});

const NEITHER =
  "it is neither a fallback pool, an old fallback list, nor an Accounts or Models map";

export const keptPoolsOf =
  <C extends PickedCredential>(
    credential: Shaped<C>,
    same: SameRoute<C>,
    shown: (program: ProgramName) => string,
  ) =>
  (items: readonly unknown[]): Decoded<readonly FallbackPool<C>[]> => {
    const poolCodec = fallbackPoolCodec(credential, same, (step) =>
      accountCardWords(step, shown(step.program)),
    );
    const direct: FallbackPool<C>[] = [];
    const legacy: FallbackItem<C>[] = [];
    for (const [at, item] of items.entries()) {
      if (isFallbackPool(item)) {
        const read = decodeWith(poolCodec, item);
        if (read.kind === "refused")
          return {
            kind: "refused",
            why: `fallback pool ${at + 1} does not read: ${read.why}`,
          };
        direct.push(read.value);
      } else if (isMapOfAKind(item)) {
        const read = decodeWith(
          fallbackItemCodec(credential, same, shown),
          item,
        );
        if (read.kind === "refused")
          return {
            kind: "refused",
            why: `fallback ${at + 1} does not read: ${read.why}`,
          };
        legacy.push(read.value);
      } else if (isKeptLadder(item)) {
        const read = decodeWith(keptLadderCodec(credential), item);
        if (read.kind === "refused")
          return {
            kind: "refused",
            why: `fallback ${at + 1} does not read: ${read.why}`,
          };
        legacy.push(...pairOfLadder(read.value, same).maps);
      } else {
        return {
          kind: "refused",
          why: `fallback ${at + 1} does not read: ${NEITHER}`,
        };
      }
    }
    return { kind: "decoded", value: [...direct, ...poolsOfMaps(legacy)] };
  };
