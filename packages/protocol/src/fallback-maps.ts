import {
  decodeWith,
  flag,
  isRecord,
  list,
  nullable,
  refined,
  sameJson,
  struct,
  union,
  whole,
  words,
  type Decoded,
  type Shaped,
  type Json,
} from "./decode";
import {
  CardId,
  Effort,
  LadderName,
  ModelId,
  ProgramName,
  RoleId,
  TendyId,
} from "./ids";
import { credentialWords, REST, type PickedCredential } from "./picks";

export type RouteOf<C> = {
  readonly program: ProgramName;
  readonly credential: C;
  readonly model: ModelId | null;
  readonly effort: Effort | null;
};

export type SameRoute<C> = (a: RouteOf<C>, b: RouteOf<C>) => boolean;

export type Place = { readonly x: number; readonly y: number };

export const CARD_STEP_X = 240;
export const CARD_STEP_Y = 80;

export type KeptRefusal<C> = {
  readonly program: ProgramName;
  readonly credential: C | null;
  readonly model: ModelId | null;
  readonly effort: Effort | null;
  readonly back: "nextMessage" | "stay";
};

export type KeptLadder<C> = {
  readonly name: LadderName;
  readonly rungs: readonly RouteOf<C>[];
  readonly onWarning: "stay" | "handOff";
  readonly returnOnReset: boolean;
  readonly onRefusal: KeptRefusal<C> | null;
  readonly serves: readonly RoleId[];
};

const KEPT_WARNINGS = ["stay", "handOff"] as const;

const KEPT_REFUSAL_BACKS = ["nextMessage", "stay"] as const;

const routeCodec = <C>(credential: Shaped<C>): Shaped<RouteOf<C>> =>
  struct<RouteOf<C>>({
    program: ProgramName,
    credential,
    model: nullable(ModelId),
    effort: nullable(Effort),
  });

export const keptLadderCodec = <C>(
  credential: Shaped<C>,
): Shaped<KeptLadder<C>> => {
  const refusal = struct<KeptRefusal<C>>({
    program: ProgramName,
    credential: nullable(credential),
    model: nullable(ModelId),
    effort: nullable(Effort),
    back: words(KEPT_REFUSAL_BACKS),
  });
  return struct<KeptLadder<C>>({
    name: LadderName,
    rungs: list(routeCodec(credential)),
    onWarning: words(KEPT_WARNINGS),
    returnOnReset: flag,
    onRefusal: nullable(refusal),
    serves: list(RoleId),
  });
};

export const isKeptLadder = (item: unknown): boolean =>
  isRecord(item) && "rungs" in item;

export const reachedFrom = <
  L extends { readonly from: CardId; readonly to: CardId },
>(
  lines: readonly L[],
  from: CardId,
  takes: (line: L) => boolean,
): readonly CardId[] => {
  const seen = new Set<CardId>([from]);
  const found: CardId[] = [];
  const visit = (at: CardId): void => {
    for (const line of lines) {
      if (line.from === at && takes(line) && !seen.has(line.to)) {
        seen.add(line.to);
        found.push(line.to);
        visit(line.to);
      }
    }
  };
  visit(from);
  return found;
};

export type ModelWant = { readonly card: CardId; readonly locked: boolean };

type ModelsKept = {
  readonly start: CardId | null;
  readonly cards: readonly ModelCard[];
  readonly lines: readonly ModelLine[];
};

export const modelRunBy = (
  map: ModelsKept,
  serves: readonly ModelTarget[],
  want: ModelWant | null,
  allowed: (card: ModelCard) => boolean,
): ModelCard | null => {
  const first = want?.card ?? map.start;
  if (first === null) return null;
  const kept = [
    ...map.cards.filter((card) => card.id === map.start),
    ...map.cards.filter((card) => card.id !== map.start),
  ].map((card) => card.id);
  const order =
    want !== null && want.locked
      ? [first, ...reachedFrom(map.lines, first, () => true)]
      : [first, ...kept];
  const cards = order.flatMap((id) =>
    map.cards.filter((card) => card.id === id),
  );
  return (
    cards.find(
      (card) =>
        serves.some((target) => sameTarget(target, card.target)) &&
        allowed(card),
    ) ?? null
  );
};

export const securityMoveOf = (
  map: ModelsKept,
  serves: readonly ModelTarget[],
  from: CardId,
  allowed: (card: ModelCard) => boolean,
): ModelCard | null =>
  map.lines
    .filter((line) => line.from === from)
    .map((line) =>
      modelRunBy(map, serves, { card: line.to, locked: true }, allowed),
    )
    .find((card) => card !== null) ?? null;

export const machineStartOf = <Card extends { readonly id: CardId }>(
  map: { readonly start: CardId | null; readonly cards: readonly Card[] },
  runsThere: (card: Card) => boolean,
): CardId | null => {
  const there = map.cards.filter(runsThere);
  return (
    there.find((card) => card.id === map.start)?.id ?? there[0]?.id ?? null
  );
};

export const LIMIT_KINDS = ["five-hour", "weekly", "budget", "usage"] as const;

export type LimitKind = (typeof LIMIT_KINDS)[number];

const LIMIT_PATTERNS: readonly (readonly [RegExp, LimitKind])[] = [
  [/(?<![0-9a-z])(?:5|five)[- _]?hours?(?![0-9a-z])/i, "five-hour"],
  [/(?<![0-9a-z])(?:weekly|(?:7|seven)[- _]?days?)(?![0-9a-z])/i, "weekly"],
  [/(?<![0-9a-z])budget(?![0-9a-z])/i, "budget"],
];

export const limitOf = (window: string): LimitKind =>
  LIMIT_PATTERNS.find(([pattern]) => pattern.test(window))?.[1] ?? "usage";

export const LIMITS_REPORTED = {
  "claude-code": ["five-hour", "weekly", "usage"],
  pi: ["budget", "usage"],
  opencode: [],
  antigravity: ["usage"],
} as const satisfies Readonly<Record<string, readonly LimitKind[]>>;

export const limitsReportedBy = (kind: string): readonly LimitKind[] =>
  Object.hasOwn(LIMITS_REPORTED, kind)
    ? LIMITS_REPORTED[kind as keyof typeof LIMITS_REPORTED]
    : [];

export const ACCOUNT_CONDITIONS = [
  ...LIMIT_KINDS,
  "rate-limited",
  "overloaded",
  "server-error",
  "signed-out",
  "warned",
  "any-refusal",
] as const;

export type AccountCondition = (typeof ACCOUNT_CONDITIONS)[number];

const isLimit = (on: AccountCondition): boolean =>
  (LIMIT_KINDS as readonly AccountCondition[]).includes(on);

const tiersOf = (
  exact: readonly AccountCondition[],
): readonly (readonly AccountCondition[])[] => [
  exact,
  ...(exact.some(isLimit) ? [["usage"] as const] : []),
  ["any-refusal"],
];

export const refusalTakes = (
  lines: readonly AccountLine[],
  exact: readonly AccountCondition[],
) => {
  const tiers = tiersOf(exact);
  return (line: AccountLine): boolean =>
    tiers
      .find((tier) =>
        lines.some((one) => one.from === line.from && tier.includes(one.on)),
      )
      ?.includes(line.on) ?? false;
};

export const MODEL_CONDITIONS = ["security-blocker"] as const;

export type ModelCondition = (typeof MODEL_CONDITIONS)[number];

export type MapApplies =
  | { readonly kind: "everything" }
  | { readonly kind: "roles"; readonly roles: readonly RoleId[] }
  | { readonly kind: "gardens"; readonly gardens: readonly TendyId[] };

export type ModelTarget =
  | { readonly kind: "model"; readonly model: ModelId }
  | { readonly kind: "default" };

export type AccountCard<C> = {
  readonly id: CardId;
  readonly program: ProgramName;
  readonly credential: C;
  readonly serves: readonly ModelTarget[];
  readonly restore: boolean;
  readonly at: Place;
};

export type ModelCard = {
  readonly id: CardId;
  readonly target: ModelTarget;
  readonly effort: Effort | null;
  readonly at: Place;
};

export type LineOn<On> = {
  readonly from: CardId;
  readonly on: On;
  readonly to: CardId;
};

export type AccountLine = LineOn<AccountCondition>;

export type ModelLine = LineOn<ModelCondition>;

export type AccountsMap<C> = {
  readonly kind: "accounts";
  readonly name: LadderName;
  readonly applies: MapApplies;
  readonly start: CardId | null;
  readonly cards: readonly AccountCard<C>[];
  readonly lines: readonly AccountLine[];
};

export type ModelsMap = {
  readonly kind: "models";
  readonly name: LadderName;
  readonly applies: MapApplies;
  readonly start: CardId | null;
  readonly cards: readonly ModelCard[];
  readonly lines: readonly ModelLine[];
};

export type FallbackItem<C> = AccountsMap<C> | ModelsMap;

export type Read<C> = {
  readonly maps: readonly FallbackItem<C>[];
  readonly inexact: string | null;
};

export const MAP_KIND_WORDS: Readonly<
  Record<FallbackItem<unknown>["kind"], string>
> = { accounts: "Accounts", models: "Models" };

export const mapNameKey = (name: string): string => name.replaceAll(" ", "");

export type DuplicateMap<C> = {
  readonly existing: FallbackItem<C>;
  readonly added: FallbackItem<C>;
};

export const duplicateMap = <C>(
  existing: readonly FallbackItem<C>[],
  added: readonly FallbackItem<C>[],
): DuplicateMap<C> | null => {
  for (const [at, one] of added.entries()) {
    const earlier = [...existing, ...added.slice(0, at)].find(
      (other) =>
        other.kind === one.kind &&
        mapNameKey(other.name) === mapNameKey(one.name),
    );
    if (earlier !== undefined) return { existing: earlier, added: one };
  }
  return null;
};

export type DuplicateSaid = "two" | "another";

export const duplicateWords = <C>(
  { existing, added }: DuplicateMap<C>,
  said: DuplicateSaid,
): string => {
  const kind = MAP_KIND_WORDS[added.kind];
  const named =
    said === "two"
      ? `two ${kind} maps are named ${existing.name}`
      : `another ${kind} map is named ${existing.name}`;
  if (existing.name === added.name) return `${named}: give each its own name`;
  return said === "two"
    ? `${named} and ${added.name}, which differ only by spacing: give each its own name`
    : `${named}, which differs only by spacing: give each its own name`;
};

export const LIMIT_WORDS: Readonly<Record<LimitKind, string>> = {
  "five-hour": "5h limit",
  weekly: "weekly limit",
  budget: "budget",
  usage: "limit",
};

export const limitLabel = (kind: LimitKind): string =>
  `${LIMIT_WORDS[kind].charAt(0).toUpperCase()}${LIMIT_WORDS[kind].slice(1)}`;

const reached = (kind: LimitKind): string => `${limitLabel(kind)} reached`;

export const CONDITION_WORDS: Readonly<
  Record<AccountCondition | ModelCondition, string>
> = {
  "five-hour": reached("five-hour"),
  weekly: reached("weekly"),
  budget: reached("budget"),
  usage: "Any other limit reached",
  "rate-limited": "Too many requests (429)",
  overloaded: "Overloaded (529)",
  "server-error": "Server error",
  "signed-out": "Signed out",
  warned: "Nearly at a limit",
  "any-refusal": "Any limit or error",
  "security-blocker": "Security blocker",
};

export const sameTarget = (a: ModelTarget, b: ModelTarget): boolean =>
  a.kind === b.kind &&
  (a.kind === "default" || (b.kind === "model" && a.model === b.model));

export const targetOf = (model: ModelId | null): ModelTarget =>
  model === null ? { kind: "default" } : { kind: "model", model };

export const modelOfTarget = (target: ModelTarget): ModelId | null =>
  target.kind === "model" ? target.model : null;

const accountOnly = <C>(route: RouteOf<C>): RouteOf<C> => ({
  program: route.program,
  credential: route.credential,
  model: null,
  effort: null,
});

const placed = (row: number, step: number): Place => ({
  x: step * CARD_STEP_X,
  y: row * CARD_STEP_Y,
});

const accountId = (at: number): CardId => CardId.spelled(`account-${at + 1}`);

const modelId = (at: number): CardId => CardId.spelled(`model-${at + 1}`);

const appliesOf = (serves: readonly RoleId[]): MapApplies =>
  serves.includes(REST)
    ? { kind: "everything" }
    : { kind: "roles", roles: serves };

type Model = { readonly target: ModelTarget; readonly effort: Effort | null };

const sameModel = (a: Model, b: Model): boolean =>
  sameTarget(a.target, b.target) && a.effort === b.effort;

type Account<C> = {
  readonly route: RouteOf<C>;
  serves: ModelTarget[];
  readonly ranked: boolean;
  readonly restore: boolean;
};

type Gathered<C> = {
  readonly accounts: Account<C>[];
  readonly models: Model[];
  readonly modelOf: (route: RouteOf<C>) => number;
  readonly add: (
    route: RouteOf<C>,
    ranked: boolean,
    restore: boolean,
  ) => number;
  readonly shared: readonly [number, number] | null;
};

const gather = <C>(
  rungs: readonly RouteOf<C>[],
  same: SameRoute<C>,
  restore: boolean,
): Gathered<C> => {
  const accounts: Account<C>[] = [];
  const models: Model[] = [];
  const firstOn: number[] = [];
  const accountOf = (route: RouteOf<C>): number =>
    accounts.findIndex((one) =>
      same(accountOnly(one.route), accountOnly(route)),
    );
  const modelOf = (route: RouteOf<C>): number =>
    models.findIndex((one) =>
      sameModel(one, { target: targetOf(route.model), effort: route.effort }),
    );
  const add = (
    route: RouteOf<C>,
    ranked: boolean,
    restoreHere: boolean,
  ): number => {
    const target = targetOf(route.model);
    const known = accountOf(route);
    if (known < 0)
      accounts.push({ route, serves: [target], ranked, restore: restoreHere });
    if (
      known >= 0 &&
      !accounts[known]!.serves.some((one) => sameTarget(one, target))
    )
      accounts[known]!.serves.push(target);
    if (modelOf(route) < 0) models.push({ target, effort: route.effort });
    return known;
  };
  const shared = rungs.reduce<readonly [number, number] | null>(
    (found, route, at) => {
      const known = add(route, true, restore);
      if (known < 0) firstOn.push(at);
      if (found === null && known >= 0) return [firstOn[known]!, at];
      return found;
    },
    null,
  );
  return { accounts, models, modelOf, add, shared };
};

const chained = (
  ids: readonly CardId[],
  on: AccountCondition,
): readonly AccountLine[] =>
  ids.flatMap((from, at) => [
    ...(at > 0 ? [{ from, on, to: ids[0]! }] : []),
    ...(at + 1 < ids.length ? [{ from, on, to: ids[at + 1]! }] : []),
  ]);

const accountCards = <C>(
  accounts: readonly Account<C>[],
): readonly AccountCard<C>[] =>
  accounts.map((one, at) => ({
    id: accountId(at),
    program: one.route.program,
    credential: one.route.credential,
    serves: one.serves,
    restore: one.restore,
    at: one.ranked ? placed(0, at) : placed(1, at),
  }));

const modelCards = (models: readonly Model[]): readonly ModelCard[] =>
  models.map((one, at) => ({
    id: modelId(at),
    target: one.target,
    effort: one.effort,
    at: placed(0, at),
  }));

const unique = <T>(
  items: readonly T[],
  same: (a: T, b: T) => boolean,
): readonly T[] =>
  items.filter(
    (one, at) => items.findIndex((other) => same(one, other)) === at,
  );

export const sameLine = <On>(a: LineOn<On>, b: LineOn<On>): boolean =>
  a.from === b.from && a.on === b.on && a.to === b.to;

export const pairOfLadder = <C>(
  ladder: KeptLadder<C>,
  same: SameRoute<C>,
): Read<C> => {
  const gathered = gather(ladder.rungs, same, ladder.returnOnReset);
  const ranked = gathered.accounts.map((_, at) => accountId(at));
  const refusal = ladder.onRefusal;
  const security: ModelLine[] = [];
  if (refusal !== null) {
    for (const rung of ladder.rungs) {
      const fallback: RouteOf<C> = {
        program: refusal.program,
        credential: refusal.credential ?? rung.credential,
        model: refusal.model,
        effort: refusal.effort,
      };
      gathered.add(fallback, false, false);
      const from = gathered.modelOf(rung);
      const to = gathered.modelOf(fallback);
      if (from !== to)
        security.push({
          from: modelId(from),
          on: "security-blocker",
          to: modelId(to),
        });
    }
  }
  const lines = [
    ...chained(ranked, "any-refusal"),
    ...(ladder.onWarning === "handOff" ? chained(ranked, "warned") : []),
  ];
  const applies = appliesOf(ladder.serves);
  const accounts: AccountsMap<C> = {
    kind: "accounts",
    name: ladder.name,
    applies,
    start: ranked[0] ?? null,
    cards: accountCards(gathered.accounts),
    lines,
  };
  const models: ModelsMap = {
    kind: "models",
    name: ladder.name,
    applies,
    start: gathered.models.length === 0 ? null : modelId(0),
    cards: modelCards(gathered.models),
    lines: unique(security, sameLine),
  };
  const pair = gathered.shared;
  const sharedWords =
    pair === null
      ? null
      : `steps ${pair[0] + 1} and ${pair[1] + 1} of the old fallback list ${ladder.name} are on one account, so one card serves both models and a usage refusal no longer changes model within it`;
  const blocked = `the old fallback list ${ladder.name} falls back on a refused request, and a security blocker now locks that model for the rest of the session`;
  const comesBack =
    refusal?.back === "nextMessage"
      ? ": it no longer comes back on the next message"
      : "";
  const refusalWords = refusal === null ? null : `${blocked}${comesBack}`;
  const roles = ladder.serves.filter((one) => one !== REST);
  const split = roles.length > 0 && roles.length < ladder.serves.length;
  const inexact = (words: readonly (string | null)[]): string | null =>
    words.filter((one) => one !== null).join("; ") || null;
  if (!split)
    return {
      maps: [accounts, models],
      inexact: inexact([sharedWords, refusalWords]),
    };
  const everything = LadderName.spelled(`${ladder.name} for every other role`);
  const forRoles: MapApplies = { kind: "roles", roles };
  const forEverything: MapApplies = { kind: "everything" };
  const named = roles.join(", ");
  const splitWords = `the old fallback list ${ladder.name} served the role${roles.length > 1 ? "s" : ""} ${named} and every other role, so it reads as two maps: ${ladder.name}, for ${named}, and ${everything}`;
  return {
    maps: [
      { ...accounts, applies: forRoles },
      { ...models, applies: forRoles },
      { ...accounts, name: everything, applies: forEverything },
      { ...models, name: everything, applies: forEverything },
    ],
    inexact: inexact([splitWords, sharedWords, refusalWords]),
  };
};

export const pairOfChain = <C>(
  name: LadderName,
  routes: readonly RouteOf<C>[],
  serves: readonly RoleId[],
  same: SameRoute<C>,
): readonly FallbackItem<C>[] =>
  pairOfLadder(
    {
      name,
      rungs: routes,
      onWarning: "stay",
      returnOnReset: true,
      onRefusal: null,
      serves,
    },
    same,
  ).maps;

type MapShaped = {
  readonly kind: FallbackItem<unknown>["kind"];
  readonly name: LadderName;
  readonly start: CardId | null;
  readonly cards: readonly { readonly id: CardId; readonly words: string }[];
  readonly lines: readonly LineOn<AccountCondition | ModelCondition>[];
};

const NO_CARD = "a card it does not have";

const shapeRefusal = (map: MapShaped): string | null => {
  const called = `the ${MAP_KIND_WORDS[map.kind]} map ${map.name}`;
  const ids = map.cards.map((card) => card.id);
  const twice = ids.findIndex((id, at) => ids.indexOf(id) !== at);
  if (twice !== -1)
    return `${called} gives two cards one id: ${map.cards[ids.indexOf(ids[twice]!)]!.words} and ${map.cards[twice]!.words}`;
  if (map.start === null && ids.length > 0)
    return `${called} has cards and no start`;
  if (map.start !== null && !ids.includes(map.start))
    return `${called} starts on ${NO_CARD}`;
  for (const [at, line] of map.lines.entries()) {
    const named = (id: CardId): string =>
      map.cards.find((card) => card.id === id)?.words ?? NO_CARD;
    if ([line.from, line.to].some((id) => !ids.includes(id)))
      return `${called} has a line from ${named(line.from)} to ${named(line.to)}`;
    if (line.from === line.to)
      return `${called} has a line from ${named(line.from)} to itself`;
    if (map.lines.findIndex((other) => sameLine(other, line)) !== at)
      return `${called} has the line from ${named(line.from)} on ${CONDITION_WORDS[line.on]} to ${named(line.to)} twice`;
  }
  return null;
};

export const accountCardWords = (
  card: {
    readonly program: ProgramName;
    readonly credential: PickedCredential;
  },
  shown: string,
): string => `${shown} · ${credentialWords(card.credential)}`;

const modelCardWords = (card: ModelCard): string =>
  `${card.target.kind === "default" ? "the program's default" : card.target.model} · ${card.effort ?? "default effort"}`;

const accountsRefusal =
  <C extends PickedCredential>(
    same: SameRoute<C>,
    shown: (program: ProgramName) => string,
  ) =>
  (map: AccountsMap<C>): string | null => {
    const shape = shapeRefusal({
      ...map,
      cards: map.cards.map((card) => ({
        id: card.id,
        words: accountCardWords(card, shown(card.program)),
      })),
    });
    if (shape !== null) return shape;
    const route = (card: AccountCard<C>): RouteOf<C> => ({
      program: card.program,
      credential: card.credential,
      model: null,
      effort: null,
    });
    for (const [at, card] of map.cards.entries()) {
      const other = map.cards
        .slice(0, at)
        .find((one) => same(route(one), route(card)));
      if (other !== undefined)
        return `the Accounts map ${map.name} has two cards on ${accountCardWords(card, shown(card.program))}`;
      if (card.serves.length === 0)
        return `the card ${accountCardWords(card, shown(card.program))} of the Accounts map ${map.name} serves no model: tick at least one`;
    }
    return null;
  };

const modelsRefusal = (map: ModelsMap): string | null => {
  const shape = shapeRefusal({
    ...map,
    cards: map.cards.map((card) => ({
      id: card.id,
      words: modelCardWords(card),
    })),
  });
  if (shape !== null) return shape;
  for (const [at, card] of map.cards.entries()) {
    const other = map.cards.slice(0, at).find((one) => sameModel(one, card));
    if (other !== undefined)
      return `the Models map ${map.name} has two cards for ${modelCardWords(card)}`;
  }
  return null;
};

const place = struct<Place>({ x: whole, y: whole });

const applies = union<MapApplies>({
  everything: {},
  roles: { roles: list(RoleId) },
  gardens: { gardens: list(TendyId) },
});

export const modelTarget = union<ModelTarget>({
  model: { model: ModelId },
  default: {},
});

export const fallbackItemCodec = <C extends PickedCredential>(
  credential: Shaped<C>,
  same: SameRoute<C>,
  shown: (program: ProgramName) => string,
): Shaped<FallbackItem<C>> => {
  const accountCard = struct<AccountCard<C>>({
    id: CardId,
    program: ProgramName,
    credential,
    serves: list(modelTarget),
    restore: flag,
    at: place,
  });
  const modelCard = struct<ModelCard>({
    id: CardId,
    target: modelTarget,
    effort: nullable(Effort),
    at: place,
  });
  const accountLine = struct<AccountLine>({
    from: CardId,
    on: words(ACCOUNT_CONDITIONS),
    to: CardId,
  });
  const modelLine = struct<ModelLine>({
    from: CardId,
    on: words(MODEL_CONDITIONS),
    to: CardId,
  });
  const item = union<FallbackItem<C>>({
    accounts: {
      name: LadderName,
      applies,
      start: nullable(CardId),
      cards: list(accountCard),
      lines: list(accountLine),
    },
    models: {
      name: LadderName,
      applies,
      start: nullable(CardId),
      cards: list(modelCard),
      lines: list(modelLine),
    },
  });
  return refined(item, (map) =>
    map.kind === "accounts"
      ? accountsRefusal(same, shown)(map)
      : modelsRefusal(map),
  );
};

const APPLIES_WORDS = {
  role: "a role takes one",
  garden: "a garden takes one",
  everything: "one map of a kind applies to everything",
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

export type AppliesNamer = {
  readonly role: (role: RoleId) => string;
  readonly garden: (garden: TendyId) => string;
};

export const appliesClash = <C>(
  maps: readonly FallbackItem<C>[],
  named: AppliesNamer,
): string | null => {
  const clashes = maps.flatMap((map, at) =>
    maps
      .slice(0, at)
      .filter((other) => other.kind === map.kind)
      .flatMap((other) => {
        const theirs = appliedTo(other.applies, named).map((one) => one.key);
        const both = appliedTo(map.applies, named).find((one) =>
          theirs.includes(one.key),
        );
        return both === undefined
          ? []
          : [
              `the ${MAP_KIND_WORDS[map.kind]} maps ${other.name} and ${map.name} both apply to ${both.words}: ${both.rule}`,
            ];
      }),
  );
  return clashes[0] ?? null;
};

export const repeatsNearer = <C>(
  map: FallbackItem<C>,
  nearer: readonly FallbackItem<C>[],
): boolean => nearer.some((other) => sameJson(other as Json, map as Json));

export const isMapOfAKind = (item: unknown): boolean =>
  isRecord(item) && "kind" in item;

const NEITHER =
  "it is neither an old fallback list nor an Accounts map or a Models map";

export const keptFallbacksOf =
  <C extends PickedCredential>(
    credential: Shaped<C>,
    same: SameRoute<C>,
    shown: (program: ProgramName) => string,
  ) =>
  (item: unknown): Decoded<Read<C>> => {
    if (isMapOfAKind(item)) {
      const read = decodeWith(fallbackItemCodec(credential, same, shown), item);
      return read.kind === "refused"
        ? read
        : { kind: "decoded", value: { maps: [read.value], inexact: null } };
    }
    if (isKeptLadder(item)) {
      const read = decodeWith(keptLadderCodec(credential), item);
      return read.kind === "refused"
        ? read
        : { kind: "decoded", value: pairOfLadder(read.value, same) };
    }
    return { kind: "refused", why: NEITHER };
  };
