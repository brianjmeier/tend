import {
  accountCardWords,
  CardId,
  LadderName,
  limitOf,
  machineStartOf,
  modelOfTarget,
  modelRunBy,
  securityMoveOf,
  type ModelWant,
  type TendyId,
  pairOfLadder,
  reachedFrom,
  refusalTakes,
  REST,
  sameTarget,
  targetOf,
  type ModelTarget,
  type AccountCard as KeptAccountCard,
  type AccountCondition,
  type AccountLine,
  type AccountsMap as KeptAccountsMap,
  type FallbackItem as KeptItem,
  type KeptLadder,
  type ModelBan,
  type ModelCard,
  type ModelId,
  type ModelLine,
  type ModelsMap,
  type ProgramName,
  type RoleId,
} from "../../../../packages/protocol/src/index";
import {
  sameRoute,
  type Credential,
  type Effort,
  type ModelRefusal,
  type Route,
} from "../../../../packages/programs/src/index";
import {
  accountOf,
  freeAt,
  isFree,
  sameAccount,
  type Account,
  type Free,
  type Ledger,
  type Mark,
} from "./ledger";

export { CardId, LadderName, REST };

export type CredentialKind = Credential["kind"];

export type FencedProgram = {
  readonly program: ProgramName;
  readonly kinds: readonly CredentialKind[];
};

export type Fence = {
  readonly programs: readonly ProgramName[] | null;
  readonly kinds: readonly FencedProgram[];
  readonly denyProviders: readonly string[];
};

export const ANYTHING: Fence = { programs: null, kinds: [], denyProviders: [] };

export type Ladder = KeptLadder<Credential>;

const KIND_WORDS: Readonly<Record<CredentialKind, string>> = {
  home: "an account home",
  tag: "a key tag",
  own: "its own sign-in",
};

const providerOf = (model: ModelId): string | null => {
  const slash = model.indexOf("/");
  return slash < 0 ? null : model.slice(0, slash);
};

type Fenced =
  | { readonly kind: "program" }
  | { readonly kind: "credential" }
  | { readonly kind: "provider"; readonly provider: string };

export const fencedBy = (fence: Fence, route: Route): Fenced | null => {
  if (fence.programs !== null && !fence.programs.includes(route.program))
    return { kind: "program" };
  const kinds =
    fence.kinds.find((fenced) => fenced.program === route.program)?.kinds ??
    null;
  if (kinds !== null && !kinds.includes(route.credential.kind))
    return { kind: "credential" };
  const provider = route.model === null ? null : providerOf(route.model);
  if (provider !== null && fence.denyProviders.includes(provider))
    return { kind: "provider", provider };
  return null;
};

const fencedWords = (
  fenced: Fenced,
  route: Route,
  shown: (program: ProgramName) => string,
): string => {
  if (fenced.kind === "program")
    return `the program ${shown(route.program)} is outside its fence`;
  if (fenced.kind === "credential")
    return `${shown(route.program)} on ${KIND_WORDS[route.credential.kind]} is outside its fence`;
  return `the provider ${fenced.provider} is outside its fence`;
};

export const fenceRefuses = (
  fence: Fence,
  route: Route,
  shown: (program: ProgramName) => string,
): string | null => {
  const fenced = fencedBy(fence, route);
  return fenced === null ? null : fencedWords(fenced, route, shown);
};

export type AccountsMap = KeptAccountsMap<Credential>;

export type AccountCard = KeptAccountCard<Credential>;

export type FallbackItem = KeptItem<Credential>;

export type Pair = {
  readonly accounts: AccountsMap;
  readonly models: ModelsMap;
};

export const noModels = (name: LadderName): ModelsMap => ({
  kind: "models",
  name,
  applies: { kind: "everything" },
  start: null,
  cards: [],
  lines: [],
});

export const isAccounts = (item: FallbackItem): item is AccountsMap =>
  item.kind === "accounts";

export const isModels = (item: FallbackItem): item is ModelsMap =>
  item.kind === "models";

export const pairIn = (items: readonly FallbackItem[]): Pair => {
  const accounts = items.find(isAccounts);
  if (accounts === undefined)
    throw new Error("no Accounts map among the items");
  return { accounts, models: items.find(isModels) ?? noModels(accounts.name) };
};

export const itemsOf = (ladder: Ladder): readonly FallbackItem[] =>
  pairOfLadder(ladder, sameRoute).maps;

export const pairOf = (ladder: Ladder): Pair => pairIn(itemsOf(ladder));

const accountOfCard = (card: AccountCard): Account => ({
  program: card.program,
  credential: card.credential,
});

const servedRoute = (
  card: AccountCard,
  model: ModelId | null,
  effort: Effort | null,
): Route => ({
  program: card.program,
  credential: card.credential,
  model,
  effort,
});

const crossingIn = (
  accounts: AccountsMap,
  fence: Fence,
): {
  readonly card: AccountCard;
  readonly route: Route;
  readonly fenced: Fenced;
} | null =>
  accounts.cards.flatMap((card) =>
    card.serves.flatMap((target) => {
      const route = servedRoute(card, modelOfTarget(target), null);
      const fenced = fencedBy(fence, route);
      return fenced === null ? [] : [{ card, route, fenced }];
    }),
  )[0] ?? null;

export const crossesFence = (accounts: AccountsMap, fence: Fence): boolean =>
  crossingIn(accounts, fence) !== null;

export const crossingOfAccounts = (
  accounts: AccountsMap,
  fence: Fence,
  shown: (program: ProgramName) => string,
): string | null => {
  const crossing = crossingIn(accounts, fence);
  return crossing === null
    ? null
    : `the card ${accountCardWords(crossing.card, shown(crossing.card.program))}: ${fencedWords(crossing.fenced, crossing.route, shown)}`;
};

export const malformed = (ladder: Ladder): string | null => {
  const onRefusal = ladder.onRefusal;
  if (onRefusal === null || onRefusal.credential !== null) return null;
  if (ladder.rungs.every((rung) => rung.program === onRefusal.program))
    return null;
  return `the old fallback list ${ladder.name}'s refusal route names no credential on ${onRefusal.program}, another program than its steps'`;
};

const appliesToRole = (item: FallbackItem, role: RoleId): boolean =>
  item.applies.kind === "roles" && item.applies.roles.includes(role);

const appliesToEverything = (item: FallbackItem): boolean =>
  item.applies.kind === "everything";

const appliesToGarden = (item: FallbackItem, garden: TendyId): boolean =>
  item.applies.kind === "gardens" && item.applies.gardens.includes(garden);

const nearest = <M extends FallbackItem>(
  maps: readonly M[],
  around: readonly TendyId[],
  fits: (map: M) => boolean,
): M | null =>
  around.flatMap((garden) =>
    maps.filter((map) => appliesToGarden(map, garden) && fits(map)),
  )[0] ?? null;

export type Serving = {
  readonly accounts: AccountsMap | null;
  readonly models: ModelsMap | null;
};

export const servingOf = (
  items: readonly FallbackItem[],
  role: RoleId,
  around: readonly TendyId[],
  fence: Fence,
): Serving => {
  const accounts = items.filter(isAccounts);
  const models = items.filter(isModels);
  const uncrossed = (map: AccountsMap): boolean => !crossesFence(map, fence);
  return {
    accounts:
      accounts.find((map) => appliesToRole(map, role)) ??
      nearest(accounts, around, uncrossed) ??
      accounts.find((map) => appliesToEverything(map) && uncrossed(map)) ??
      null,
    models:
      models.find((map) => appliesToRole(map, role)) ??
      nearest(models, around, () => true) ??
      models.find(appliesToEverything) ??
      null,
  };
};

/** The ban that keeps a route from running, if there is one. Every choice of a model asks it. */
export type BanOn = (route: Route) => ModelBan<Credential> | null;

export type WalkAccount = AccountCard & { readonly usable: boolean };

export type Walk = {
  readonly accounts: {
    readonly start: CardId | null;
    readonly cards: readonly WalkAccount[];
    readonly lines: readonly AccountLine[];
  };
  readonly models: {
    readonly name: LadderName | null;
    readonly start: CardId | null;
    readonly cards: readonly ModelCard[];
    readonly lines: readonly ModelLine[];
  };
  readonly fence: Fence;
  readonly ban: BanOn;
};

export const NOWHERE = (fence: Fence): Walk => ({
  accounts: { start: null, cards: [], lines: [] },
  models: { name: null, start: null, cards: [], lines: [] },
  fence,
  ban: () => null,
});

export const walkOf = (
  pair: Pair,
  fence: Fence,
  has: (account: Account) => boolean,
  ban: BanOn,
): Walk => ({
  accounts: {
    start: pair.accounts.start,
    cards: pair.accounts.cards.map((card) => ({
      ...card,
      usable: has(accountOfCard(card)),
    })),
    lines: pair.accounts.lines,
  },
  models: {
    name: pair.models.name,
    start: pair.models.start,
    cards: pair.models.cards,
    lines: pair.models.lines,
  },
  fence,
  ban,
});

export const onMachine = (
  walk: Walk,
  runsHere: (card: AccountCard) => boolean,
): Walk => {
  const cards = walk.accounts.cards;
  const here = (id: CardId): boolean =>
    cards.some((card) => card.id === id && runsHere(card));
  return {
    ...walk,
    accounts: {
      start: machineStartOf(walk.accounts, runsHere),
      cards: cards.map((card) => ({
        ...card,
        usable: card.usable && runsHere(card),
      })),
      lines: walk.accounts.lines.filter(
        (line) => here(line.from) === here(line.to),
      ),
    },
  };
};

export type Wanted = {
  readonly map: LadderName;
  readonly target: ModelTarget;
  readonly effort: Effort | null;
  readonly locked: boolean;
};

export type Standing = {
  readonly route: Route;
  readonly wanted: Wanted | null;
  readonly startedHere: boolean;
  readonly warnedOff: Account | null;
};

export type RoutingEvent =
  | { readonly kind: "refused"; readonly refusal: ModelRefusal }
  | { readonly kind: "warned" }
  | { readonly kind: "wake" }
  | { readonly kind: "idle" }
  | { readonly kind: "pinned"; readonly restoreModel?: boolean };

export type Why =
  | { readonly kind: "left"; readonly refusal: ModelRefusal }
  | { readonly kind: "warned" }
  | { readonly kind: "returned" }
  | { readonly kind: "freed" }
  | { readonly kind: "pinned" };

export type Decision =
  | { readonly kind: "stay" }
  | {
      readonly kind: "move";
      readonly to: Route;
      readonly wanted: Wanted | null;
      readonly why: Why;
    }
  | { readonly kind: "hold"; readonly until: Free | null };

const STAY: Decision = { kind: "stay" };

const earliest = (ends: readonly Free[]): Free | null =>
  ends.reduce<Free | null>(
    (first, end) =>
      first === null || Date.parse(end.at) < Date.parse(first.at) ? end : first,
    null,
  );

const every = (): boolean => true;

const walkedFrom = <L extends { readonly from: CardId; readonly to: CardId }>(
  start: CardId | null,
  lines: readonly L[],
): readonly CardId[] =>
  start === null ? [] : [start, ...reachedFrom(lines, start, every)];

const inMapOrder = <
  L extends { readonly from: CardId; readonly to: CardId },
>(map: {
  readonly start: CardId | null;
  readonly lines: readonly L[];
  readonly cards: readonly { readonly id: CardId }[];
}): readonly CardId[] =>
  [
    ...walkedFrom(map.start, map.lines),
    ...map.cards.map((card) => card.id),
  ].filter((id, at, all) => all.indexOf(id) === at);

export const cardsInOrder = (map: AccountsMap): readonly AccountCard[] =>
  inMapOrder(map).flatMap((id) => map.cards.filter((card) => card.id === id));

const onTheWay = <L extends { readonly from: CardId; readonly to: CardId }>(
  start: CardId | null,
  lines: readonly L[],
  to: CardId,
): readonly CardId[] => {
  if (start === null || start === to) return [];
  const before = walkedFrom(
    start,
    lines.filter((line) => line.from !== to && line.to !== to),
  );
  return walkedFrom(start, lines).filter(
    (one) =>
      before.includes(one) && reachedFrom(lines, one, every).includes(to),
  );
};

const modelOfRoute = (
  models: Walk["models"],
  route: Route,
): ModelCard | null => {
  const matches = (card: ModelCard): boolean =>
    sameTarget(card.target, targetOf(route.model));
  return (
    models.cards.find(
      (card) => matches(card) && card.effort === route.effort,
    ) ??
    models.cards.find(matches) ??
    null
  );
};

const wantOf = (
  models: Walk["models"],
  wanted: Wanted | null,
): ModelWant | null => {
  const kept =
    wanted === null || wanted.map !== models.name
      ? undefined
      : models.cards.find(
          (card) =>
            sameTarget(card.target, wanted.target) &&
            card.effort === wanted.effort,
        );
  if (kept !== undefined && wanted !== null)
    return { card: kept.id, locked: wanted.locked };
  return models.start === null ? null : { card: models.start, locked: false };
};

const wantedOf = (
  models: Walk["models"],
  want: ModelWant | null,
): Wanted | null => {
  const card =
    want === null
      ? undefined
      : models.cards.find((one) => one.id === want.card);
  return card === undefined || want === null || models.name === null
    ? null
    : {
        map: models.name,
        target: card.target,
        effort: card.effort,
        locked: want.locked,
      };
};

const mayRun = (walk: Walk, route: Route): boolean =>
  fencedBy(walk.fence, route) === null && walk.ban(route) === null;

const allowedOn =
  (walk: Walk, card: WalkAccount) =>
  (model: ModelCard): boolean =>
    mayRun(walk, servedRoute(card, modelOfTarget(model.target), model.effort));

const runner = (walk: Walk) => {
  const models = walk.models;
  return (card: WalkAccount, want: ModelWant | null): Route | null => {
    if (!card.usable) return null;
    if (models.cards.length === 0 || want === null) {
      const target = card.serves[0] ?? null;
      const route =
        target === null ? null : servedRoute(card, modelOfTarget(target), null);
      return route !== null && mayRun(walk, route) ? route : null;
    }
    const model = modelRunBy(models, card.serves, want, allowedOn(walk, card));
    return model === null
      ? null
      : servedRoute(card, modelOfTarget(model.target), model.effort);
  };
};

type Placed = { readonly card: WalkAccount; readonly route: Route };

export const orderOf = (
  walk: Walk,
  wanted: Wanted | null,
): readonly Route[] => {
  const runs = runner(walk);
  const want = wantOf(walk.models, wanted);
  return inMapOrder(walk.accounts).flatMap((id) => {
    const card = walk.accounts.cards.find((one) => one.id === id);
    const route = card === undefined ? null : runs(card, want);
    return route === null ? [] : [route];
  });
};

const conditionsOf = (refusal: ModelRefusal): readonly AccountCondition[] => {
  if (refusal.kind === "spent") return [limitOf(refusal.window)];
  if (refusal.kind === "spend-limit") return ["budget"];
  if (refusal.kind === "content-refused") return [];
  return [refusal.kind];
};

const MARKED: Readonly<Record<string, AccountCondition>> = {
  signed_out: "signed-out",
  rate_limited: "rate-limited",
  spend_limit: "budget",
};

const conditionOfMark = (mark: Mark): AccountCondition =>
  MARKED[mark.window] ?? limitOf(mark.window);

export const decide = (
  standing: Standing,
  event: RoutingEvent,
  walk: Walk,
  ledger: Ledger,
): Decision => {
  const current = standing.route;
  const here = accountOf(current);
  const wanted = wantOf(walk.models, standing.wanted);
  const runs = runner(walk);
  const freed = (route: Route): boolean => isFree(ledger, accountOf(route));
  const warnedOff = (route: Route): boolean =>
    standing.warnedOff !== null &&
    sameAccount(standing.warnedOff, accountOf(route));
  const accountCard = (id: CardId): WalkAccount | null =>
    walk.accounts.cards.find((one) => one.id === id) ?? null;
  const placedAll = (
    ids: readonly CardId[],
    want: ModelWant | null,
  ): readonly Placed[] =>
    ids.flatMap((id) => {
      const card = accountCard(id);
      const route = card === null ? null : runs(card, want);
      return card === null || route === null ? [] : [{ card, route }];
    });
  const ranked = placedAll(
    walkedFrom(walk.accounts.start, walk.accounts.lines),
    wanted,
  );
  const routes = ranked.map((one) => one.route);
  const rankOf = (route: Route): number => {
    const rank = routes.findIndex((rung) =>
      sameAccount(accountOf(rung), accountOf(route)),
    );
    return rank < 0 ? routes.length : rank;
  };
  const card =
    walk.accounts.cards.find(
      (one) =>
        sameAccount(accountOfCard(one), here) && runs(one, wanted) !== null,
    ) ?? null;
  const along = (takes: (line: AccountLine) => boolean): readonly Route[] =>
    card === null
      ? routes
      : placedAll(reachedFrom(walk.accounts.lines, card.id, takes), wanted).map(
          (one) => one.route,
        );
  const otherIn = (
    candidates: readonly Route[],
    takes: (route: Route) => boolean,
  ): Route | null =>
    candidates.find(
      (route) => !sameAccount(accountOf(route), here) && takes(route),
    ) ?? null;
  const firstIn = (
    candidates: readonly Route[],
    takes: (route: Route) => boolean,
  ): Route | null =>
    candidates.find((route) => takes(route) && !warnedOff(route)) ?? null;
  const spentEnds = [...routes, current]
    .filter((route) => !freed(route))
    .map((route) => freeAt(ledger, accountOf(route)))
    .filter((end) => end !== null);
  const hold: Decision = { kind: "hold", until: earliest(spentEnds) };
  const move = (to: Route, why: Why): Decision => ({
    kind: "move",
    to,
    wanted: wantedOf(walk.models, wanted),
    why,
  });
  const followed = (exact: readonly AccountCondition[]) =>
    refusalTakes(walk.accounts.lines, exact);
  const live = ledger.marks.filter(
    (mark) =>
      sameAccount(mark.account, here) &&
      (mark.until === null || Date.parse(mark.until) > Date.parse(ledger.at)),
  );
  if (event.kind === "refused") {
    const why: Why = { kind: "left", refusal: event.refusal };
    if (event.refusal.kind === "content-refused") {
      const running = modelOfRoute(walk.models, current);
      const from = running?.id ?? wanted?.card ?? null;
      const staysOn =
        card !== null && from !== null && freed(current)
          ? securityMoveOf(
              walk.models,
              card.serves,
              from,
              allowedOn(walk, card),
            )
          : null;
      const stays: ModelWant | null =
        staysOn === null ? null : { card: staysOn.id, locked: true };
      const staysRoute =
        card === null || stays === null ? null : runs(card, stays);
      if (staysRoute !== null)
        return {
          kind: "move",
          to: staysRoute,
          wanted: wantedOf(walk.models, stays),
          why,
        };
      const everyAccount = inMapOrder(walk.accounts);
      const blocked = walk.models.lines
        .filter((line) => line.from === from)
        .flatMap((line) => {
          const locked: ModelWant = { card: line.to, locked: true };
          const onward =
            placedAll(everyAccount, locked).find((one) => freed(one.route))
              ?.route ?? null;
          return onward === null ? [] : [{ to: onward, wanted: locked }];
        })[0];
      if (blocked !== undefined)
        return {
          kind: "move",
          to: blocked.to,
          wanted: wantedOf(walk.models, blocked.wanted),
          why,
        };
    }
    const other = otherIn(along(followed(conditionsOf(event.refusal))), freed);
    if (other !== null) return move(other, why);
    return freed(current) ? STAY : hold;
  }
  if (event.kind === "warned") {
    const warns =
      card !== null &&
      walk.accounts.lines.some(
        (line) => line.from === card.id && line.on === "warned",
      );
    const other = warns
      ? otherIn(
          along((line) => line.on === "warned"),
          freed,
        )
      : null;
    return other !== null && !warnedOff(other)
      ? move(other, { kind: "warned" })
      : STAY;
  }
  if (event.kind === "pinned") {
    const best = firstIn(routes, freed);
    if (best === null)
      return card !== null && firstIn([current], freed) !== null ? STAY : hold;
    return !freed(current) ||
      rankOf(best) < rankOf(current) ||
      (event.restoreModel &&
        sameAccount(accountOf(best), here) &&
        !sameRoute(best, current))
      ? move(best, { kind: "pinned" })
      : STAY;
  }
  if (event.kind === "wake" && !freed(current)) {
    const onward = firstIn(along(followed(live.map(conditionOfMark))), freed);
    return onward === null ? hold : move(onward, { kind: "freed" });
  }
  const best = firstIn(routes, freed);
  if (card === null)
    return best !== null && !standing.startedHere
      ? move(best, { kind: "freed" })
      : STAY;
  if (standing.startedHere) return STAY;
  const restored = placedAll(
    onTheWay(walk.accounts.start, walk.accounts.lines, card.id),
    wanted,
  ).filter((one) => one.card.restore);
  const back = firstIn(
    restored.map((one) => one.route),
    freed,
  );
  return back === null ? STAY : move(back, { kind: "freed" });
};
