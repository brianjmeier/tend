import {
  filledSince,
  accountCardWords,
  at,
  banScopeWords,
  closest,
  CREDENTIAL_WORDS,
  decodeWith,
  flag,
  hand,
  idRefusalWords,
  isModelBanned,
  landing as landingCodec,
  limitKindWords,
  modelChoiceWords,
  modelOfTarget,
  list,
  pinnedOn,
  nullable,
  ProgramName,
  struct,
  text,
  union,
  whole,
  type Answer,
  type At,
  type Decoder,
  type Hand,
  type Json,
  type Landing,
  type LimitShown,
  type LandingReason,
  modelTarget,
  OWN_SIGN_IN,
  Effort,
  type ModelBan,
  type ModelChoice,
  type ModelId,
  type ModelTarget,
  type Picked,
  type PickedCredential,
  type PinnedOn,
  type Refusal,
  type RoleId,
  type StartsOn,
  type StepState,
  type TendyId,
  type Until,
} from "../../../../packages/protocol/src/index";
import {
  CredentialName,
  sameRoute,
  WindowName,
  type Credential,
  type ModelRefusal,
  type Route,
} from "../../../../packages/programs/src/index";
import {
  doneAll,
  refusal,
  refused,
} from "../../../../packages/tend/src/answers";
import type { World } from "../../../../packages/world/src/index";
import type { Listing } from "../catalogs/index";
import { partKey } from "../runtime/stores";
import type { Doc, PartKey, Writer } from "../state/index";
import {
  accountOf,
  endedBy,
  FIRST_GUESS_MS,
  freeAt,
  guessAfter,
  isFree,
  markOf,
  untilOf,
  sameAccount,
  SIGNED_OUT,
  stampOf,
  withMark,
  type Account,
  type CredentialSetup,
  type Evidence,
  type Free,
  type Ledger,
  type Mark,
  type Reset,
} from "./ledger";
import { jitterOf, retryOf, type Retry, type RetryRecord } from "./retry";
import {
  ANYTHING,
  crossesFence,
  crossingOfAccounts,
  decide as decideOn,
  fencedBy,
  fenceRefuses,
  isAccounts,
  isModels,
  LadderName,
  noModels,
  NOWHERE,
  onMachine,
  orderOf,
  pairOf,
  servingOf,
  type Serving,
  walkOf,
  type AccountsMap,
  type Decision,
  type FallbackItem,
  type Pair,
  type Walk,
  type Fence,
  type RoutingEvent,
  type Standing,
  type Wanted,
  type Why,
} from "./routing";
import {
  decideOnPool,
  orderOnPool,
  poolAccountOf,
  poolCrossesFence,
  servingPoolsOf,
  type Pool,
  type PoolAccountLive,
  type PoolWalk,
} from "./pools";

export * from "./ledger";
export * from "./retry";
export * from "./routing";
export * from "./pools";
export * from "./timer";
export * from "./ladders";

export type ModelsOptions = {
  readonly world: Pick<World, "clock" | "random">;
  readonly writer: Writer;
  readonly ladders: (garden: TendyId) => readonly FallbackItem[];
  readonly pools: (garden: TendyId) => readonly Pool[];
  readonly gardensAround: (garden: TendyId) => readonly TendyId[];
  readonly gardenOf: (tendy: TendyId) => TendyId;
  readonly usable: (garden: TendyId, program: ProgramName) => Usable;
  readonly toolsRefusal: (
    garden: TendyId,
    role: RoleId,
    program: ProgramName,
  ) => string | null;
  readonly fenceOf: (role: RoleId) => Fence;
  readonly bans: (garden: TendyId) => readonly ModelBan[];
  readonly credentials: () => readonly CredentialSetup[];
  readonly listings: (garden: TendyId) => readonly Listing[];
  readonly offered: (
    garden: TendyId,
    program: ProgramName,
  ) => Listing["models"];
  readonly words: ModelWords;
};

export type ModelWords = {
  readonly here: () => string;
  readonly role: (role: RoleId) => string;
  readonly program: (garden: TendyId, program: ProgramName) => string;
};

export type Usable =
  | { readonly kind: "here" }
  | { readonly kind: "elsewhere"; readonly why: string }
  | { readonly kind: "refused"; readonly why: string };

export type Spawn =
  | { readonly kind: "route"; readonly route: Route }
  | { readonly kind: "refused"; readonly refusal: Refusal };

export type Asker =
  | { readonly kind: "person" }
  | { readonly kind: "tendy"; readonly runsOn: ProgramName | null };

type Unstarted<K extends string> = {
  readonly kind: K;
  readonly map: LadderName;
  readonly why: string;
};

type Start =
  | { readonly kind: "runs"; readonly map: LadderName; readonly route: Route }
  | Unstarted<"empty">
  | Unstarted<"none">
  | Unstarted<"held">
  | { readonly kind: "unserved" };

export type NextStart =
  | { readonly kind: "on"; readonly order: readonly Route[] }
  | { readonly kind: "cannot"; readonly why: string };

export type Pinned = {
  readonly on: PinnedOn;
  readonly by: Hand;
  readonly at: At;
};

export type Chosen = Pick<Pinned, "on" | "by">;

export type Placed = Omit<Standing, "warnedOff" | "wanted">;

export type Crossing = {
  readonly role: RoleId;
  readonly ladder: LadderName;
  readonly why: string;
};

export type Unfree =
  | { readonly kind: "limited"; readonly until: Until }
  | { readonly kind: "elsewhere" }
  | { readonly kind: "unserved" }
  | { readonly kind: "unled" };

export type HeldOn = { readonly route: Route; readonly why: Unfree };

export type Rung = {
  readonly route: Route;
  readonly state: StepState;
  readonly frees: At | null;
};

export const knownEnd = (free: Free | null): At | null =>
  free === null || free.end !== "known" ? null : free.at;

const crossingWords = (crossing: Crossing): string =>
  `The Accounts map ${crossing.ladder} crosses the fence of the role ${crossing.role}: ${crossing.why}. Take the role off the map or change the card.`;

export const BANNED_MODELS_TITLE = "Banned models";

const bannedWords = (model: string, named: boolean, where: string): string =>
  named
    ? `Picking ${model} was refused: it is listed under ${BANNED_MODELS_TITLE}${where}. Pick another model.`
    : `Picking the program's default was refused: its default is ${model}, which is listed under ${BANNED_MODELS_TITLE}${where}. Name another model.`;

export const NO_PROGRAM_CHOSEN =
  "No program is chosen for this garden: pick a program when starting the Tendy, or list one under Programs and put it on an Accounts map under Fallbacks, in the garden's settings.";

const pickedCredential = (credential: PickedCredential): Credential =>
  credential.kind === "own"
    ? credential
    : { kind: credential.kind, name: CredentialName.spelled(credential.name) };

const pickedRoute = (picked: Picked): Route => ({
  program: picked.program,
  credential: pickedCredential(picked.credential),
  model: picked.model,
  effort: picked.effort,
});

export type Added = Exclude<Credential, { readonly kind: "own" }>;

const missingAccountWords = (program: string, credential: Added): string =>
  `this machine has no ${program} ${CREDENTIAL_WORDS[credential.kind]} named ${credential.name}: add it under Accounts in this machine's settings`;

export type Models = {
  resolveSpawn(garden: TendyId, role: RoleId, chosen: Chosen | null): Spawn;
  startSpawn(
    garden: TendyId,
    role: RoleId,
    chosen: Chosen | null,
    asker: Asker,
  ): Spawn;
  pickRefusal(
    garden: TendyId,
    role: RoleId,
    picked: Picked,
    by: Hand,
  ): Refusal | null;
  held(garden: TendyId, role: RoleId): string | null;
  decide(
    tendy: TendyId,
    role: RoleId,
    standing: Placed,
    event: RoutingEvent,
  ): Decision;
  heldOn(tendy: TendyId, role: RoleId, on: Route): readonly HeldOn[];
  steps(tendy: TendyId, role: RoleId, on: Route | null): readonly Rung[];
  mark(account: Account, refusal: ModelRefusal): Promise<void>;
  freeAt(account: Account): Free | null;
  pin(tendy: TendyId, role: RoleId, on: PinnedOn, by: Hand): Promise<Answer>;
  unpin(tendy: TendyId, role: RoleId, by: Hand): Promise<Answer>;
  layOver(
    tendy: TendyId,
    role: RoleId,
    on: PinnedOn,
    by: Hand,
  ): Promise<Answer>;
  takeOff(tendy: TendyId, role: RoleId, by: Hand): Promise<Answer>;
  laidOver(tendy: TendyId): boolean;
  pinned(tendy: TendyId): Pinned | null;
  pinnable(garden: TendyId, role: RoleId): readonly LadderName[];
  serving(garden: TendyId, role: RoleId): LadderName | null;
  served(
    garden: TendyId,
    role: RoleId,
    items: readonly FallbackItem[],
  ): Serving;
  nextStart(
    garden: TendyId,
    role: RoleId,
    items: readonly FallbackItem[],
  ): NextStart;
  startsOn(garden: TendyId, role: RoleId): StartsOn;
  moved(
    tendy: TendyId,
    from: Route,
    to: Route,
    why: Why,
    wanted: Wanted | null,
  ): Promise<void>;
  land(tendy: TendyId, route: Route): Landing;
  retry(tendy: TendyId, refusal: ModelRefusal, retried: number): Promise<Retry>;
  refusedOn(tendy: TendyId, account: Account, refusal: ModelRefusal): void;
  limit(tendy: TendyId, on: Route): LimitShown | null;
  lastRetry(tendy: TendyId): RetryRecord | null;
  forget(tendy: TendyId): Promise<void>;
  startedAnew(tendy: TendyId): Promise<void>;
  addAccount(program: ProgramName, credential: Added): Promise<Answer>;
  removeAccount(account: Account): Promise<Answer>;
  signedIn(account: Account): Promise<void>;
  answered(account: Account): Promise<void>;
  schedule(account: Account, resets: readonly Reset[]): Promise<Answer>;
  accounts(): readonly CredentialSetup[];
  marksOf(account: Account): readonly Mark[];
  signedOut(account: Account): boolean;
  crossings(garden: TendyId): readonly Crossing[];
};

const credential = union<Credential>({
  home: { name: CredentialName },
  tag: { name: CredentialName },
  own: {},
});

const account = struct<Account>({ program: ProgramName, credential });

type KeptGuess = Omit<Mark, "end" | "until"> & { readonly until: At };

const keptMark = struct<Omit<Mark, "end">>({
  account,
  window: WindowName,
  until: nullable(at),
  reason: nullable(text),
});

const keptGuess = struct<KeptGuess>({
  account,
  window: WindowName,
  until: at,
  reason: nullable(text),
});

const reset = struct<Reset>({ window: WindowName, at: text, zone: text });

const credentialSetup = struct<CredentialSetup>({
  account,
  resets: list(reset),
});

const modelRefusal = union<ModelRefusal>({
  spent: { window: WindowName, resets: nullable(at), reason: nullable(text) },
  "spend-limit": {},
  "rate-limited": { resets: nullable(at) },
  overloaded: {},
  "server-error": {},
  "signed-out": {},
  "content-refused": {},
});

const retryCodec = union<Retry>({ at: { at }, never: { why: text } });

const retryRecord = struct<RetryRecord>({
  at,
  refusal: modelRefusal,
  retried: whole,
  decision: retryCodec,
});

const pinned = struct<Pinned>({ on: pinnedOn, by: hand, at });

export type WarnedOff = { readonly account: Account; readonly at: At };

const warnedOff = struct<WarnedOff>({ account, at });

type LaidOver = { readonly pin: Pinned | null };

type KeptTendy = {
  readonly pin: Pinned | null;
  readonly over: LaidOver | null;
  readonly retry: RetryRecord | null;
  readonly landing: Landing | null;
  readonly warnedOff: WarnedOff | null;
  readonly wanted: Wanted | null;
};

const wantedCodec = struct<Wanted>({
  map: LadderName,
  target: modelTarget,
  effort: nullable(Effort),
  locked: flag,
});

const keptTendy: Decoder<KeptTendy> = filledSince(
  { wanted: null, over: null },
  struct<KeptTendy>({
    pin: nullable(pinned),
    over: nullable(struct<LaidOver>({ pin: nullable(pinned) })),
    retry: nullable(retryRecord),
    landing: nullable(landingCodec),
    warnedOff: nullable(warnedOff),
    wanted: nullable(wantedCodec),
  }),
);

const NOTHING_KEPT: KeptTendy = {
  pin: null,
  over: null,
  retry: null,
  landing: null,
  warnedOff: null,
  wanted: null,
};

const MARKS = partKey(["models", "marks"]);
const GUESSES = partKey(["models", "guesses"]);

const keptAs = (marks: readonly Mark[]): ReadonlyMap<PartKey, Json | null> => {
  const known = marks.flatMap(({ end, ...kept }) =>
    end === "known" ? [kept] : [],
  );
  const guesses = marks.flatMap(({ end, until, ...kept }) =>
    end === "guessed" && until !== null ? [{ ...kept, until }] : [],
  );
  return new Map<PartKey, Json | null>([
    [MARKS, known],
    [GUESSES, guesses.length === 0 ? null : guesses],
  ]);
};
const ACCOUNTS = partKey(["models", "accounts"]);
const tendyKey = (tendy: TendyId): PartKey =>
  partKey(["models", "tendies", tendy]);

const read = <T>(
  doc: Doc,
  key: PartKey,
  decoder: Decoder<T>,
  otherwise: T,
): T => {
  const value = doc.part(key);
  if (value === null) return otherwise;
  const decoded = decodeWith(decoder, value);
  if (decoded.kind === "refused")
    throw new Error(`the models part ${key} does not read: ${decoded.why}`);
  return decoded.value;
};

const choiceOf = (route: Route): ModelChoice => ({
  program: route.program,
  model: route.model,
});

const sameChoice = (a: ModelChoice, b: ModelChoice): boolean =>
  a.program === b.program && a.model === b.model;

const REASONS: Readonly<Record<ModelRefusal["kind"], LandingReason>> = {
  spent: "budgetSpent",
  "spend-limit": "budgetSpent",
  "rate-limited": "rateLimited",
  "signed-out": "signedOut",
  "content-refused": "contentRefused",
  overloaded: "unavailable",
  "server-error": "unavailable",
};

const credentialWords = (credential: Credential): string =>
  credential.kind === "own" ? "own" : credential.name;

export const accountShown = (
  account: Account,
  program: (program: ProgramName) => string,
): string =>
  account.credential.kind === "own"
    ? program(account.program)
    : account.credential.name;

const heldKey = (garden: TendyId, role: RoleId): string => `${garden}\n${role}`;

const allOf = (words: readonly string[]): string =>
  words.length < 2
    ? words.join("")
    : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;

const cardsWords = (
  cards: readonly AccountsMap["cards"][number][],
  shown: (program: ProgramName) => string,
): string =>
  `${cards.length === 1 ? "the card" : "the cards"} ${allOf(cards.map((card) => accountCardWords(card, shown(card.program))))}`;

const unlistedWords = (unlisted: readonly string[], asked: number): string => {
  if (unlisted.length === 0) return "";
  if (unlisted.length === asked) return ", which no program lists now";
  return `, and no program lists ${allOf(unlisted)} now`;
};

const listsTarget = (listing: Listing, target: ModelTarget): boolean =>
  target.kind === "default" ||
  listing.models.some((offer) => offer.id === target.model);

const fenceStep = (
  step: string,
  ticked: number,
  fencedOnly: number,
): string => {
  if (ticked > 0 && fencedOnly > 0) return `${step}, or change the fence.`;
  if (ticked > 0) return `${step}.`;
  if (fencedOnly > 0) return "Change the fence.";
  return `${step}, and change the fence too.`;
};

export const models = (options: ModelsOptions): Models => {
  const {
    world,
    writer,
    ladders: maps,
    pools: poolsOf,
    gardensAround,
    gardenOf,
    usable,
    toolsRefusal,
    fenceOf,
    bans: bansOf,
    credentials,
    listings,
    offered,
    words,
  } = options;
  const held = new Map<
    string,
    { readonly why: string; readonly settings: string }
  >();
  const refusals = new Map<
    TendyId,
    { readonly account: Account; readonly refusal: ModelRefusal }
  >();
  const guessed = new Map<string, number>();

  const allBans = (garden: TendyId): readonly ModelBan<Credential>[] => {
    return bansOf(garden).map((ban): ModelBan<Credential> =>
      ban.on.kind === "account"
        ? {
            model: ban.model,
            on: {
              kind: "account",
              program: ban.on.program,
              credential: pickedCredential(ban.on.credential),
            },
          }
        : { model: ban.model, on: ban.on },
    );
  };

  const now = (): At => stampOf(world.clock.now());
  const doc = (): Doc => writer.doc();
  const marksIn = (from: Doc): readonly Mark[] => [
    ...read(from, MARKS, list(keptMark), []).map((kept): Mark => ({
      ...kept,
      end: "known",
    })),
    ...read(from, GUESSES, list(keptGuess), []).map((kept): Mark => ({
      ...kept,
      end: "guessed",
    })),
  ];
  const marks = (): readonly Mark[] => marksIn(doc());
  const accountsIn = (from: Doc): readonly CredentialSetup[] =>
    read(from, ACCOUNTS, list(credentialSetup), []);
  const added = (): readonly CredentialSetup[] => accountsIn(doc());
  const kept = (tendy: TendyId): KeptTendy =>
    read(doc(), tendyKey(tendy), keptTendy, NOTHING_KEPT);
  const ledger = (): Ledger => ({ at: now(), marks: marks() });

  const setups = (): readonly CredentialSetup[] => {
    const ours = added();
    return [
      ...credentials().filter(
        (given) => !ours.some((one) => sameAccount(one.account, given.account)),
      ),
      ...ours,
    ];
  };
  const has = (wanted: Account): boolean =>
    wanted.credential.kind === "own" ||
    setups().some((setup) => sameAccount(setup.account, wanted));
  const settingsOf = (garden: TendyId, role: RoleId): string =>
    JSON.stringify({
      ladders: maps(garden),
      fence: fenceOf(role),
      setups: setups(),
    });

  const keep = async (
    tendy: TendyId,
    change: (was: KeptTendy) => KeptTendy,
  ): Promise<void> => {
    const key = tendyKey(tendy);
    await writer.commit((now) => {
      const next = change(read(now, key, keptTendy, NOTHING_KEPT));
      const empty =
        next.pin === null &&
        next.retry === null &&
        next.landing === null &&
        next.warnedOff === null &&
        next.wanted === null;
      return new Map<PartKey, Json | null>([[key, empty ? null : next]]);
    });
  };

  const keepHeld = (garden: TendyId, role: RoleId, why: string): void => {
    held.set(heldKey(garden, role), {
      why,
      settings: settingsOf(garden, role),
    });
  };

  const hold = (garden: TendyId, role: RoleId, why: string): Spawn => {
    keepHeld(garden, role, why);
    return { kind: "refused", refusal: refusal("invalid", why) };
  };

  const banRefusal = (
    garden: TendyId,
    picked: Picked,
    pool: LadderName | null,
  ): Refusal | null => {
    const bans = allBans(garden);
    if (bans.length === 0) return null;
    const offers = offered(garden, picked.program);
    const hit = isModelBanned(bans, picked.model, offers, {
      pool,
      program: picked.program,
      credential: pickedCredential(picked.credential),
    });
    if (hit === null) return null;
    const where =
      hit.on.kind === "everywhere" ? "" : ` (${banScopeWords(hit.on)})`;
    const named =
      picked.model ?? offers.find((one) => one.preferred)?.id ?? hit.model;
    return refusal("denied", bannedWords(named, picked.model !== null, where));
  };

  const pickRefusal = (
    garden: TendyId,
    role: RoleId,
    picked: Picked,
    _by: Hand,
  ): Refusal | null => {
    const shown = words.program(garden, picked.program);
    const use = usable(garden, picked.program);
    if (use.kind !== "here")
      return refusal("invalid", `Picking ${shown} was refused: ${use.why}.`);
    const unfit = toolsRefusal(garden, role, picked.program);
    if (unfit !== null)
      return refusal("invalid", `Picking ${shown} was refused: ${unfit}.`);
    const credential = picked.credential;
    if (credential.kind !== "own") {
      const named = CredentialName.parse(credential.name);
      const picking = `Picking ${shown} with the ${CREDENTIAL_WORDS[credential.kind]} ${credential.name} was refused`;
      if (named.kind === "refused")
        return refusal(
          "invalid",
          `${picking}: ${idRefusalWords(named.refusal)}.`,
        );
      const added: Added = { kind: credential.kind, name: named.id };
      if (!has({ program: picked.program, credential: added }))
        return refusal(
          "invalid",
          `${picking}: ${missingAccountWords(shown, added)}.`,
        );
    }
    const fenced = fenceRefuses(fenceOf(role), pickedRoute(picked), (program) =>
      words.program(garden, program),
    );
    if (fenced !== null)
      return refusal(
        "denied",
        `Picking ${shown} was refused: for ${words.role(role)}, ${fenced}.`,
      );
    return banRefusal(garden, picked, null);
  };

  const accountsNamed = (
    items: readonly FallbackItem[],
    name: LadderName,
  ): AccountsMap | null =>
    items.filter(isAccounts).find((one) => one.name === name) ?? null;

  const aroundOf = (tendy: TendyId): readonly TendyId[] => [
    tendy,
    ...gardensAround(gardenOf(tendy)).filter((one) => one !== tendy),
  ];

  const ladderOf = (
    items: readonly FallbackItem[],
    around: readonly TendyId[],
    role: RoleId,
    fence: Fence,
    pin: Extract<PinnedOn, { readonly kind: "ladder" }> | null,
  ): Pair | null => {
    const serving = servingOf(items, role, around, fence);
    const accounts =
      pin === null ? serving.accounts : accountsNamed(items, pin.ladder);
    if (accounts === null) return null;
    const pinnedModels =
      pin === null
        ? null
        : (items.filter(isModels).find((one) => one.name === pin.ladder) ??
          null);
    return {
      accounts,
      models: pinnedModels ?? serving.models ?? noModels(accounts.name),
    };
  };

  const unstartedWhy = (
    garden: TendyId,
    pair: Pair,
    fence: Fence,
    role: RoleId,
  ): string => {
    const here = listings(garden);
    const offers = here.flatMap((listing) => listing.models);
    const nameOf = (model: ModelId): string | null =>
      offers.find((offer) => offer.id === model)?.name ?? null;
    const targetWords = (target: ModelTarget): string =>
      target.kind === "default"
        ? "the program's default"
        : (nameOf(target.model) ?? target.model);
    const map = pair.accounts.name;
    const served = orderOf(
      walkOf(pair, ANYTHING, () => true),
      null,
    );
    const servesNone = pair.accounts.cards.filter(
      (card) => !served.some((route) => sameAccount(accountOf(route), card)),
    );
    if (servesNone.length === 0)
      return `Every card of the Accounts map ${map} is refused on this machine for ${words.role(role)}: the role's fence refuses them. Change the map under Fallbacks, or the fence.`;
    const fenced = pair.accounts.cards.filter(
      (card) =>
        !servesNone.includes(card) ||
        pair.models.cards.every(
          (asked) =>
            fencedBy(fence, {
              program: card.program,
              credential: card.credential,
              model: modelOfTarget(asked.target),
              effort: null,
            }) !== null,
        ),
    );
    const names = [
      ...new Set(pair.models.cards.map((card) => targetWords(card.target))),
    ];
    const unlisted = [
      ...new Set(
        pair.models.cards
          .filter(
            (card) =>
              card.target.kind === "model" &&
              nameOf(card.target.model) === null,
          )
          .map((card) => targetWords(card.target)),
      ),
    ];
    const asked = `${names.length === 1 ? `${names.join("")}, the model` : `any of ${allOf(names)}, the models`} the Models map ${pair.models.name} asks for${unlistedWords(unlisted, names.length)}`;
    const ticked = servesNone.filter((card) => !fenced.includes(card));
    const certain = (
      card: AccountsMap["cards"][number],
      target: ModelTarget,
    ): boolean =>
      here.some(
        (one) => one.program === card.program && listsTarget(one, target),
      ) &&
      fencedBy(fence, {
        program: card.program,
        credential: card.credential,
        model: modelOfTarget(target),
        effort: null,
      }) === null;
    const tick = servesNone.flatMap((card) =>
      pair.models.cards
        .filter((asked) => certain(card, asked.target))
        .map((asked) => ({ card, target: asked.target })),
    )[0];
    const step =
      tick === undefined
        ? "Change which models a card serves, or the Models map, under Fallbacks"
        : `Tick ${targetWords(tick.target)} under "Models served…" on ${cardsWords([tick.card], (program) => words.program(garden, program))}, or change the Models map, under Fallbacks`;
    if (fenced.length === 0)
      return `No card of the Accounts map ${map} serves ${asked}, so ${words.role(role)} cannot start. ${step}.`;
    const facts = `Every card of the Accounts map ${map} is refused on this machine for ${words.role(role)}: ${cardsWords(servesNone, (program) => words.program(garden, program))} ${servesNone.length === 1 ? "does" : "do"} not serve ${asked}, and the role's fence refuses ${cardsWords(fenced, (program) => words.program(garden, program))}.`;
    return `${facts} ${fenceStep(step, ticked.length, fenced.filter((card) => !servesNone.includes(card)).length)}`;
  };

  const runsHere =
    (garden: TendyId) =>
    (card: { readonly program: ProgramName }): boolean =>
      usable(garden, card.program).kind !== "elsewhere";

  const firstForStart = (
    routes: readonly Route[],
    configured: (route: Route) => boolean = () => true,
  ): Route | undefined => {
    const first = routes[0];
    if (first === undefined) return undefined;
    const current = ledger();
    const free = (route: Route) => isFree(current, accountOf(route));
    // A misconfigured first card still needs its usual start error.
    if (free(first) || !configured(first)) return first;
    return routes.find((route) => free(route) && configured(route)) ?? first;
  };

  const startOf = (
    garden: TendyId,
    role: RoleId,
    pin: Extract<PinnedOn, { readonly kind: "ladder" }> | null,
    items: readonly FallbackItem[],
  ): Start => {
    const fence = fenceOf(role);
    const pair = ladderOf(items, gardensAround(garden), role, fence, pin);
    if (pair === null) return { kind: "unserved" };
    const map = pair.accounts.name;
    if (pair.accounts.cards.length === 0)
      return {
        kind: "empty",
        map,
        why: `The Accounts map ${map} has no card yet: add an account to it under Fallbacks.`,
      };
    const fenced = orderOf(
      walkOf(pair, fence, () => true),
      null,
    );
    if (fenced.length === 0)
      return {
        kind: "held",
        map,
        why: unstartedWhy(garden, pair, fence, role),
      };
    const here = orderOf(
      onMachine(
        walkOf(pair, fence, () => true),
        runsHere(garden),
      ),
      null,
    );
    const first = here[0];
    if (first === undefined)
      return {
        kind: "none",
        map,
        why: `The Accounts map ${map} has no account that runs on ${words.here()}, where this Tendy runs: add one for ${words.here()} to it under Fallbacks.`,
      };
    const fits = firstForStart(
      here.filter((rung) => toolsRefusal(garden, role, rung.program) === null),
      (route) =>
        usable(garden, route.program).kind === "here" && has(accountOf(route)),
    );
    if (fits === undefined)
      return {
        kind: "held",
        map,
        why: `No card of the Accounts map ${map} can run ${words.role(role)}: ${toolsRefusal(garden, role, first.program)}.`,
      };
    return { kind: "runs", map, route: fits };
  };

  const poolWalkFor = (
    garden: TendyId,
    around: readonly TendyId[],
    role: RoleId,
    on: PinnedOn | null,
  ): PoolWalk | null => {
    const fence = fenceOf(role);
    const bans = allBans(garden);
    if (on !== null && on.kind === "route") {
      const route = pickedRoute(on.route);
      const acct = accountOf(route);
      const live: PoolAccountLive = {
        account: acct,
        usable:
          runsHere(garden)({ program: route.program }) &&
          has(acct) &&
          toolsRefusal(garden, role, route.program) === null,
        offers: offered(garden, route.program),
      };
      return {
        name: null,
        accounts: [live],
        models: [],
        pinnedModel:
          route.model === null
            ? { target: { kind: "default" }, effort: route.effort }
            : {
                target: { kind: "model", model: route.model },
                effort: route.effort,
              },
        bans,
        fence,
      };
    }
    const pools = poolsOf(garden);
    const serving = servingPoolsOf(pools, role, around, fence);
    const namedPool =
      on !== null && (on.kind === "ladder" ? on.ladder : on.pool);
    const accountsPool = namedPool
      ? (pools.find((one) => one.name === namedPool) ?? null)
      : serving.accounts;
    if (accountsPool === null) return null;
    const modelsPool =
      (accountsPool.models.length > 0 ? accountsPool : null) ?? serving.models;
    const liveAccounts: readonly PoolAccountLive[] = accountsPool.accounts.map(
      (step) => {
        const acct = poolAccountOf(step);
        return {
          account: acct,
          usable:
            runsHere(garden)(step) &&
            has(acct) &&
            toolsRefusal(garden, role, step.program) === null,
          offers: offered(garden, step.program),
        };
      },
    );
    return {
      name: accountsPool.name,
      accounts: liveAccounts,
      models: modelsPool?.models ?? [],
      pinnedModel:
        on !== null && on.kind === "model"
          ? { target: { kind: "model", model: on.model }, effort: on.effort }
          : null,
      bans,
      fence,
    };
  };

  const unstartedOnPool = (
    garden: TendyId,
    walk: PoolWalk,
    role: RoleId,
  ): string => {
    if (!walk.accounts.some((one) => runsHere(garden)(one.account)))
      return `The fallback pool ${walk.name} has no account that runs on ${words.here()}, where this Tendy runs: add one for ${words.here()} to it under Fallbacks.`;
    return orderOnPool({ ...walk, bans: [] }, null).length > 0
      ? `Every model the fallback pool ${walk.name} runs ${words.role(role)} on here is banned: change ${BANNED_MODELS_TITLE}, or the pool under Fallbacks, in Settings.`
      : `No account in the fallback pool ${walk.name} can run ${words.role(role)} on ${words.here()}.`;
  };

  const usesPools = (garden: TendyId): boolean =>
    maps(garden).length === 0 && poolsOf(garden).length > 0;

  const resolveModelPinSpawn = (
    garden: TendyId,
    role: RoleId,
    pin: Extract<PinnedOn, { readonly kind: "model" }>,
  ): Spawn => {
    const walk = poolWalkFor(garden, gardensAround(garden), role, pin);
    if (walk === null) {
      return pin.pool !== null
        ? {
            kind: "refused",
            refusal: refusal(
              {
                kind: "unknown",
                closest: closest(
                  pin.pool,
                  poolsOf(garden).map((one) => one.name),
                ),
              },
              `There is no fallback pool named ${pin.pool}.`,
            ),
          }
        : { kind: "refused", refusal: refusal("invalid", NO_PROGRAM_CHOSEN) };
    }
    const first = firstForStart(orderOnPool(walk, null));
    if (first !== undefined) return { kind: "route", route: first };
    const poolLabel =
      walk.name !== null
        ? `the fallback pool ${walk.name}`
        : "this garden's fallback pool";
    return {
      kind: "refused",
      refusal: refusal(
        "denied",
        `No account in ${poolLabel} can run ${pin.model} (it may be banned, unlisted, or outside the role's fence).`,
      ),
    };
  };

  const ownRoute = (program: ProgramName): Picked => ({
    program,
    credential: OWN_SIGN_IN,
    model: null,
    effort: null,
  });

  const routeWay = (garden: TendyId, role: RoleId, asker: Asker): string => {
    if (asker.kind === "person") return "";
    const runsOn = asker.runsOn;
    if (
      runsOn !== null &&
      pickRefusal(garden, role, ownRoute(runsOn), { kind: "tend" }) === null
    )
      return ` To start it anyway, give garden.start the route ${JSON.stringify(ownRoute(runsOn))}: ${words.program(garden, runsOn)}, the program you run on, with its own sign-in.`;
    return ` To start it anyway, give garden.start a route: a program kept and turned on in this garden that fits ${words.role(role)}, with the credential ${JSON.stringify(OWN_SIGN_IN)} for its own sign-in, and model and effort null for the program's own.`;
  };

  const resolveSpawn = (
    garden: TendyId,
    role: RoleId,
    chosen: Chosen | null,
  ): Spawn => startSpawn(garden, role, chosen, { kind: "person" });

  const startSpawn = (
    garden: TendyId,
    role: RoleId,
    chosen: Chosen | null,
    asker: Asker,
  ): Spawn => {
    if (chosen !== null && chosen.on.kind === "route") {
      const refusing = pickRefusal(garden, role, chosen.on.route, chosen.by);
      return refusing === null
        ? { kind: "route", route: pickedRoute(chosen.on.route) }
        : { kind: "refused", refusal: refusing };
    }
    if (chosen !== null && chosen.on.kind === "model") {
      return resolveModelPinSpawn(garden, role, chosen.on);
    }
    if (usesPools(garden)) {
      const on =
        chosen !== null && chosen.on.kind === "ladder" ? chosen.on : null;
      const walk = poolWalkFor(garden, gardensAround(garden), role, on);
      if (walk === null)
        return {
          kind: "refused",
          refusal: refusal("invalid", NO_PROGRAM_CHOSEN),
        };
      if (walk.accounts.length === 0)
        return hold(
          garden,
          role,
          `The fallback pool ${walk.name} has no accounts yet: add an account to it under Fallbacks.`,
        );
      const first = firstForStart(orderOnPool(walk, null));
      if (first !== undefined) return { kind: "route", route: first };
      const why = unstartedOnPool(garden, walk, role);
      keepHeld(garden, role, why);
      return {
        kind: "refused",
        refusal: refusal("invalid", `${why}${routeWay(garden, role, asker)}`),
      };
    }
    const start = startOf(
      garden,
      role,
      chosen !== null && chosen.on.kind === "ladder" ? chosen.on : null,
      maps(garden),
    );
    if (start.kind === "unserved")
      return {
        kind: "refused",
        refusal: refusal("invalid", NO_PROGRAM_CHOSEN),
      };
    if (start.kind === "held" || start.kind === "empty")
      return hold(garden, role, start.why);
    if (start.kind === "none")
      return {
        kind: "refused",
        refusal: refusal(
          "invalid",
          `${start.why}${routeWay(garden, role, asker)}`,
        ),
      };
    const first = start.route;
    const use = usable(garden, first.program);
    if (use.kind !== "here")
      return {
        kind: "refused",
        refusal: refusal(
          "invalid",
          `The Accounts map ${start.map} starts ${words.role(role)} on ${words.program(garden, first.program)}, and ${use.why}.`,
        ),
      };
    const credential = first.credential;
    if (credential.kind !== "own" && !has(accountOf(first))) {
      return {
        kind: "refused",
        refusal: refusal(
          "invalid",
          `The Accounts map ${start.map} starts ${words.role(role)} on ${words.program(garden, first.program)} with the ${CREDENTIAL_WORDS[credential.kind]} ${credential.name}, and ${missingAccountWords(words.program(garden, first.program), credential)}, or change the card.`,
        ),
      };
    }
    return { kind: "route", route: first };
  };

  const heldWhy = (garden: TendyId, role: RoleId): string | null => {
    const key = heldKey(garden, role);
    const found = held.get(key) ?? null;
    if (found === null) return null;
    if (found.settings === settingsOf(garden, role)) return found.why;
    held.delete(key);
    return null;
  };

  const hereOnly = (garden: TendyId, role: RoleId, walk: Walk): Walk => {
    const fits = (program: ProgramName): boolean =>
      toolsRefusal(garden, role, program) === null;
    const machine = onMachine(walk, runsHere(garden));
    return {
      ...machine,
      accounts: {
        ...machine.accounts,
        cards: machine.accounts.cards.map((card) => ({
          ...card,
          usable: card.usable && fits(card.program),
        })),
      },
    };
  };

  const oneRung = (picked: Picked): Pair =>
    pairOf({
      name: LadderName.spelled(picked.program),
      rungs: [pickedRoute(picked)],
      onWarning: "stay",
      returnOnReset: true,
      onRefusal: null,
      serves: [],
    });

  const resetSince = (warned: WarnedOff): boolean =>
    marks().some(
      (one) =>
        sameAccount(one.account, warned.account) &&
        one.until !== null &&
        one.until > warned.at &&
        Date.parse(one.until) <= world.clock.now(),
    );

  const walkFor = (tendy: TendyId, role: RoleId): Walk => {
    const fence = fenceOf(role);
    const garden = gardenOf(tendy);
    const on = kept(tendy).pin?.on ?? null;
    if (on !== null && on.kind === "model") return NOWHERE(fence);
    const map =
      on !== null && on.kind === "route"
        ? oneRung(on.route)
        : ladderOf(maps(garden), aroundOf(tendy), role, fence, on);
    return map === null
      ? NOWHERE(fence)
      : hereOnly(garden, role, walkOf(map, fence, has));
  };

  const decide = (
    tendy: TendyId,
    role: RoleId,
    standing: Placed,
    event: RoutingEvent,
  ): Decision => {
    const { pin, warnedOff: warned, wanted } = kept(tendy);
    const garden = gardenOf(tendy);
    if (pin?.on.kind === "model" || usesPools(garden)) {
      const poolWalk = poolWalkFor(
        garden,
        aroundOf(tendy),
        role,
        pin?.on ?? null,
      );
      if (poolWalk === null) return { kind: "stay" };
      return decideOnPool(
        {
          ...standing,
          wanted,
          startedHere: standing.startedHere && pin === null,
          warnedOff: null,
        },
        event,
        poolWalk,
        ledger(),
      );
    }
    const off = warned === null || resetSince(warned) ? null : warned.account;
    const walk = walkFor(tendy, role);
    const decided = decideOn(
      {
        ...standing,
        wanted,
        startedHere: standing.startedHere && pin === null,
        warnedOff: off,
      },
      event,
      walk,
      ledger(),
    );
    if (
      event.kind !== "pinned" ||
      pin === null ||
      pin.on.kind !== "route" ||
      decided.kind === "move"
    )
      return decided;
    const picked = pickedRoute(pin.on.route);
    const usable = walk.accounts.cards.some(
      (card) =>
        card.usable &&
        sameAccount(
          { program: card.program, credential: card.credential },
          accountOf(picked),
        ),
    );
    if (!usable || sameRoute(standing.route, picked)) return decided;
    return { kind: "move", to: picked, wanted: null, why: { kind: "pinned" } };
  };

  const heldOn = (
    tendy: TendyId,
    role: RoleId,
    on: Route,
  ): readonly HeldOn[] => {
    const garden = gardenOf(tendy);
    const pin = kept(tendy).pin?.on ?? null;
    const now = ledger();
    const limited = (account: Account): Unfree => ({
      kind: "limited",
      until: untilOf(
        freeAt(now, account),
        marksOf(account).some((mark) => mark.window === SIGNED_OUT),
        accountShown(account, (program) => words.program(garden, program)),
      ),
    });
    if (pin?.kind === "model" || usesPools(garden)) {
      const poolWalk = poolWalkFor(garden, aroundOf(tendy), role, pin);
      if (poolWalk === null)
        return [{ route: on, why: limited(accountOf(on)) }];
      const runnable = orderOnPool(poolWalk, kept(tendy).wanted);
      const others = poolWalk.accounts
        .filter((one) => !sameAccount(one.account, accountOf(on)))
        .map((one): HeldOn => {
          const route: Route = {
            program: one.account.program,
            credential: one.account.credential,
            model: null,
            effort: null,
          };
          if (!one.usable) return { route, why: { kind: "elsewhere" } };
          if (!runnable.some((r) => sameAccount(accountOf(r), one.account)))
            return { route, why: { kind: "unserved" } };
          return {
            route,
            why: isFree(now, one.account)
              ? { kind: "unled" }
              : limited(one.account),
          };
        });
      return [{ route: on, why: limited(accountOf(on)) }, ...others];
    }
    const walk = walkFor(tendy, role);
    const runnable = orderOf(walk, kept(tendy).wanted);
    const onMap = walk.accounts.cards.filter(
      (card, at, all) =>
        !sameAccount(card, accountOf(on)) &&
        all.findIndex((one) => sameAccount(one, card)) === at,
    );
    const others = onMap.map((card): HeldOn => {
      const route: Route = {
        program: card.program,
        credential: card.credential,
        model: null,
        effort: null,
      };
      if (!card.usable) return { route, why: { kind: "elsewhere" } };
      if (!runnable.some((one) => sameAccount(accountOf(one), card)))
        return { route, why: { kind: "unserved" } };
      return {
        route,
        why: isFree(now, card) ? { kind: "unled" } : limited(card),
      };
    });
    return [{ route: on, why: limited(accountOf(on)) }, ...others];
  };

  const steps = (
    tendy: TendyId,
    role: RoleId,
    on: Route | null,
  ): readonly Rung[] => {
    const walk = walkFor(tendy, role);
    const now = ledger();
    const ordered = orderOf(walk, kept(tendy).wanted);
    const nowAt =
      on === null
        ? -1
        : ordered.findIndex((route) =>
            sameAccount(accountOf(route), accountOf(on)),
          );
    const rungOf = (route: Route, at: number): Rung => {
      if (on !== null && at === nowAt)
        return { route: on, state: "now", frees: null };
      if (isFree(now, accountOf(route)))
        return { route, state: "free", frees: null };
      return {
        route,
        state: "spent",
        frees: knownEnd(freeAt(now, accountOf(route))),
      };
    };
    const runnable = ordered.map(rungOf);
    const away = walk.accounts.cards.filter(
      (card, at, all) =>
        !card.usable &&
        all.findIndex((one) => sameAccount(one, card)) === at &&
        !runnable.some((rung) => sameAccount(accountOf(rung.route), card)),
    );
    const elsewhere = away.map((card): Rung => ({
      route: {
        program: card.program,
        credential: card.credential,
        model: null,
        effort: null,
      },
      state: "elsewhere",
      frees: null,
    }));
    const unlisted: readonly Rung[] =
      on === null || runnable.some((rung) => rung.state === "now")
        ? []
        : [{ route: on, state: "now", frees: null }];
    return [...unlisted, ...runnable, ...elsewhere];
  };

  const markAccount = async (
    marked: Account,
    refused: ModelRefusal,
  ): Promise<void> => {
    const resets =
      setups().find((setup) => sameAccount(setup.account, marked))?.resets ??
      [];
    const window = refused.kind === "spent" ? refused.window : null;
    const key = JSON.stringify([marked, window]);
    const guess = guessAfter(
      marks().find(
        (one) => sameAccount(one.account, marked) && one.window === window,
      ) ?? null,
      guessed.get(key) ?? FIRST_GUESS_MS,
      now(),
    );
    const left = markOf(marked, refused, now(), resets, guess);
    if (left === null) return;
    if (left.end === "guessed") guessed.set(key, guess);
    await writer.commit((doc) => keptAs(withMark(marksIn(doc), left)));
  };

  const ladderRefusal = (
    tendy: TendyId,
    role: RoleId,
    name: LadderName,
  ): Answer | null => {
    const garden = gardenOf(tendy);
    if (usesPools(garden)) {
      const all = poolsOf(garden).filter((one) => one.accounts.length > 0);
      const found = all.find((pool) => pool.name === name) ?? null;
      if (found === null)
        return refused(
          {
            kind: "unknown",
            closest: closest(
              name,
              all.map((one) => one.name),
            ),
          },
          `There is no fallback pool named ${name}.`,
        );
      return poolCrossesFence(found, fenceOf(role))
        ? refused(
            "denied",
            `The fallback pool ${name} crosses the fence of ${words.role(role)}.`,
          )
        : null;
    }
    const all = maps(garden).filter(isAccounts);
    const found = all.find((ladder) => ladder.name === name) ?? null;
    if (found === null)
      return refused(
        {
          kind: "unknown",
          closest: closest(
            name,
            all.map((ladder) => ladder.name),
          ),
        },
        `There is no Accounts map named ${name}.`,
      );
    const why = crossingOfAccounts(found, fenceOf(role), (program) =>
      words.program(garden, program),
    );
    return why === null
      ? null
      : refused("denied", crossingWords({ role, ladder: name, why }));
  };

  const modelPinRefusal = (
    tendy: TendyId,
    role: RoleId,
    on: Extract<PinnedOn, { readonly kind: "model" }>,
  ): Answer | null => {
    const spawned = resolveModelPinSpawn(gardenOf(tendy), role, on);
    return spawned.kind === "route"
      ? null
      : { kind: "refused", refusal: spawned.refusal };
  };

  const routeRefusal = (
    tendy: TendyId,
    role: RoleId,
    picked: Picked,
    by: Hand,
  ): Answer | null => {
    const refusing = pickRefusal(gardenOf(tendy), role, picked, by);
    return refusing === null ? null : { kind: "refused", refusal: refusing };
  };

  const pinWords = (on: PinnedOn): Json =>
    on.kind === "ladder"
      ? on.ladder
      : on.kind === "model"
        ? on.model
        : on.route.program;

  const pinOver = async (
    tendy: TendyId,
    role: RoleId,
    on: PinnedOn,
    by: Hand,
    over: (was: KeptTendy) => LaidOver | null,
  ): Promise<Answer> => {
    const refusing =
      on.kind === "ladder"
        ? ladderRefusal(tendy, role, on.ladder)
        : on.kind === "model"
          ? modelPinRefusal(tendy, role, on)
          : routeRefusal(tendy, role, on.route, by);
    if (refusing !== null) return refusing;
    const at = now();
    await keep(tendy, (was) => ({
      ...was,
      pin: { on, by, at },
      over: over(was),
      wanted: null,
    }));
    return doneAll({ pinned: pinWords(on), at });
  };

  const pin = (
    tendy: TendyId,
    role: RoleId,
    on: PinnedOn,
    by: Hand,
  ): Promise<Answer> => pinOver(tendy, role, on, by, () => null);

  const layOver = (
    tendy: TendyId,
    role: RoleId,
    on: PinnedOn,
    by: Hand,
  ): Promise<Answer> =>
    pinOver(tendy, role, on, by, (was) => was.over ?? { pin: was.pin });

  const unpin = async (
    tendy: TendyId,
    role: RoleId,
    by: Hand,
  ): Promise<Answer> => {
    const was = kept(tendy).pin;
    if (was === null) return refused("invalid", `${tendy} is not pinned.`);
    const garden = gardenOf(tendy);
    const hasServing = usesPools(garden)
      ? servingPoolsOf(poolsOf(garden), role, aroundOf(tendy), fenceOf(role))
          .accounts !== null
      : servingOf(maps(garden), role, aroundOf(tendy), fenceOf(role))
          .accounts !== null;
    if (!hasServing) {
      return refused(
        "invalid",
        `${tendy} stays pinned: no fallback pool in this garden serves ${words.role(role)}, so unpinned it would have no route. Apply a fallback pool to the role under Fallbacks first, or pin it on another route.`,
      );
    }
    await keep(tendy, (kept) => ({
      ...kept,
      pin: null,
      over: null,
      wanted: null,
    }));
    return doneAll({ unpinned: pinWords(was.on), by });
  };

  const takeOff = async (
    tendy: TendyId,
    role: RoleId,
    by: Hand,
  ): Promise<Answer> => {
    const { over } = kept(tendy);
    if (over === null)
      return refused("invalid", `${tendy}'s pin was laid over nothing.`);
    return over.pin === null
      ? unpin(tendy, role, by)
      : pin(tendy, role, over.pin.on, over.pin.by);
  };

  const pinnable = (garden: TendyId, role: RoleId): readonly LadderName[] => {
    const fence = fenceOf(role);
    if (usesPools(garden)) {
      return poolsOf(garden).flatMap((pool) =>
        pool.accounts.length > 0 && !poolCrossesFence(pool, fence)
          ? [pool.name]
          : [],
      );
    }
    return maps(garden).flatMap((map) =>
      map.kind === "accounts" && !crossesFence(map, fence) ? [map.name] : [],
    );
  };

  const startsOn = (garden: TendyId, role: RoleId): StartsOn => {
    if (usesPools(garden)) {
      const walk = poolWalkFor(garden, gardensAround(garden), role, null);
      if (walk === null || walk.name === null) return { kind: "unserved" };
      const first = firstForStart(orderOnPool(walk, null));
      return first === undefined
        ? {
            kind: "refused",
            map: walk.name,
            why: unstartedOnPool(garden, walk, role),
          }
        : { kind: "runs", map: walk.name, program: first.program };
    }
    const start = startOf(garden, role, null, maps(garden));
    if (start.kind === "unserved") return start;
    if (start.kind === "empty") return { kind: "none", map: start.map };
    if (start.kind === "none" || start.kind === "held")
      return { kind: "refused", map: start.map, why: start.why };
    return { kind: "runs", map: start.map, program: start.route.program };
  };

  const served = (
    garden: TendyId,
    role: RoleId,
    items: readonly FallbackItem[],
  ): Serving => servingOf(items, role, gardensAround(garden), fenceOf(role));

  const nextStart = (
    garden: TendyId,
    role: RoleId,
    items: readonly FallbackItem[],
  ): NextStart => {
    const start = startOf(garden, role, null, items);
    if (start.kind === "unserved")
      return {
        kind: "cannot",
        why: `no Accounts map serves ${words.role(role)}`,
      };
    if (start.kind === "empty" || start.kind === "held")
      return { kind: "cannot", why: start.why };
    const pair = ladderOf(
      items,
      gardensAround(garden),
      role,
      fenceOf(role),
      null,
    );
    return pair === null
      ? { kind: "cannot", why: `no Accounts map serves ${words.role(role)}` }
      : {
          kind: "on",
          order: orderOf(
            walkOf(pair, fenceOf(role), () => true),
            null,
          ),
        };
  };

  const serving = (garden: TendyId, role: RoleId): LadderName | null =>
    (usesPools(garden)
      ? servingPoolsOf(
          poolsOf(garden),
          role,
          gardensAround(garden),
          fenceOf(role),
        ).accounts
      : served(garden, role, maps(garden)).accounts
    )?.name ?? null;

  const landingAfter = (
    tendy: TendyId,
    was: Landing | null,
    from: Route,
    to: Route,
    why: Why,
  ): Landing | null => {
    const reason: LandingReason =
      why.kind === "left" ? REASONS[why.refusal.kind] : "asAsked";
    const landed = choiceOf(to);
    if (was !== null && sameChoice(was.requested, landed)) return null;
    if (reason === "asAsked") return was === null ? null : { ...was, landed };
    return {
      requested: was?.requested ?? choiceOf(from),
      landed,
      reason,
      until: untilOf(
        freeAt(ledger(), accountOf(from)),
        reason === "signedOut",
        accountShown(accountOf(from), (program) =>
          words.program(gardenOf(tendy), program),
        ),
      ),
    };
  };

  const warnedAfter = (
    was: WarnedOff | null,
    from: Route,
    to: Route,
    why: Why,
  ): WarnedOff | null => {
    if (why.kind === "warned") return { account: accountOf(from), at: now() };
    return was !== null && sameAccount(was.account, accountOf(to)) ? null : was;
  };

  const moved = async (
    tendy: TendyId,
    from: Route,
    to: Route,
    why: Why,
    wanted: Wanted | null,
  ): Promise<void> => {
    await keep(tendy, (was) => ({
      ...was,
      wanted,
      landing: landingAfter(tendy, was.landing, from, to, why),
      warnedOff: warnedAfter(was.warnedOff, from, to, why),
    }));
  };

  const land = (tendy: TendyId, route: Route): Landing =>
    kept(tendy).landing ?? {
      requested: choiceOf(route),
      landed: choiceOf(route),
      reason: "asAsked",
      until: { kind: "checking" },
    };

  const retry = async (
    tendy: TendyId,
    refused: ModelRefusal,
    retried: number,
  ): Promise<Retry> => {
    const at = now();
    const decision = retryOf(refused, retried, at, jitterOf(world.random));
    await keep(tendy, (was) => ({
      ...was,
      retry: { at, refusal: refused, retried, decision },
    }));
    return decision;
  };

  const limit = (tendy: TendyId, on: Route): LimitShown | null => {
    const heard = refusals.get(tendy);
    if (heard === undefined || heard.refusal.kind === "signed-out") return null;
    const window =
      markOf(heard.account, heard.refusal, now(), [], FIRST_GUESS_MS)?.window ??
      null;
    if (window === null) return null;
    const found = marks().find(
      (one) => sameAccount(one.account, heard.account) && one.window === window,
    );
    if (
      found === undefined ||
      (found.until !== null && Date.parse(found.until) <= world.clock.now())
    )
      return null;
    const reason = heard.refusal.kind === "spent" ? heard.refusal.reason : null;
    const until: Until =
      found.until === null || found.end === "guessed"
        ? { kind: "checking" }
        : { kind: "at", at: found.until };
    return {
      kind: "spent",
      account: accountShown(heard.account, (program) =>
        words.program(gardenOf(tendy), program),
      ),
      limit: limitKindWords(window, reason),
      frees: until.kind === "at" ? until.at : null,
      reason,
      then: sameAccount(heard.account, accountOf(on))
        ? { kind: "held", until }
        : {
            kind: "moved",
            to: modelChoiceWords(
              { program: on.program, model: on.model },
              words.program(gardenOf(tendy), on.program),
              listings(gardenOf(tendy))
                .filter((listing) => listing.program === on.program)
                .flatMap((listing) => listing.models),
            ),
          },
    };
  };

  const addAccount = async (
    program: ProgramName,
    credential: Added,
  ): Promise<Answer> => {
    const name = credential.name;
    if (
      added().some(
        (setup) =>
          setup.account.program === program &&
          setup.account.credential.kind !== "own" &&
          setup.account.credential.name === name,
      )
    ) {
      return refused(
        "invalid",
        `${program} already has an account named ${name}.`,
      );
    }
    await writer.commit(
      (doc) =>
        new Map<PartKey, Json | null>([
          [
            ACCOUNTS,
            [
              ...accountsIn(doc),
              { account: { program, credential }, resets: [] },
            ],
          ],
        ]),
    );
    return doneAll({ added: name, program });
  };

  const removeAccount = async (gone: Account): Promise<Answer> => {
    if (!added().some((setup) => sameAccount(setup.account, gone)))
      return refused(
        "invalid",
        `${gone.program} has no account ${credentialWords(gone.credential)} that Tend added.`,
      );
    await writer.commit(
      (doc) =>
        new Map<PartKey, Json | null>([
          [
            ACCOUNTS,
            accountsIn(doc).filter(
              (setup) => !sameAccount(setup.account, gone),
            ),
          ],
          ...keptAs(
            marksIn(doc).filter((one) => !sameAccount(one.account, gone)),
          ),
        ]),
    );
    return doneAll({
      removed: credentialWords(gone.credential),
      program: gone.program,
    });
  };

  const ended = async (evidence: Evidence, account: Account): Promise<void> => {
    const ends = endedBy(evidence, account);
    if (!marks().some(ends)) return;
    await writer.commit((doc) =>
      keptAs(marksIn(doc).filter((one) => !ends(one))),
    );
  };

  const marksOf = (wanted: Account): readonly Mark[] =>
    marks().filter(
      (one) =>
        sameAccount(one.account, wanted) &&
        (one.until === null || Date.parse(one.until) > world.clock.now()),
    );

  const schedule = async (
    scheduled: Account,
    resets: readonly Reset[],
  ): Promise<Answer> => {
    if (!added().some((setup) => sameAccount(setup.account, scheduled))) {
      return refused(
        "invalid",
        `Only an account Tend added declares when it resets; ${scheduled.program} has no account ${credentialWords(scheduled.credential)} that Tend added.`,
      );
    }
    await writer.commit(
      (doc) =>
        new Map<PartKey, Json | null>([
          [
            ACCOUNTS,
            accountsIn(doc).map((setup) =>
              sameAccount(setup.account, scheduled)
                ? { ...setup, resets }
                : setup,
            ),
          ],
        ]),
    );
    return doneAll({
      scheduled: credentialWords(scheduled.credential),
      program: scheduled.program,
    });
  };

  const crossingsOf = (
    garden: TendyId,
    ladder: FallbackItem,
  ): readonly Crossing[] => {
    if (ladder.kind !== "accounts" || ladder.applies.kind !== "roles")
      return [];
    return ladder.applies.roles.flatMap((role) => {
      const why = crossingOfAccounts(ladder, fenceOf(role), (program) =>
        words.program(garden, program),
      );
      return why === null ? [] : [{ role, ladder: ladder.name, why }];
    });
  };

  const crossings = (garden: TendyId): readonly Crossing[] =>
    maps(garden).flatMap((ladder) => crossingsOf(garden, ladder));

  return {
    resolveSpawn,
    startSpawn,
    pickRefusal,
    held: heldWhy,
    decide,
    heldOn,
    steps,
    mark: markAccount,
    freeAt: (wanted) => freeAt(ledger(), wanted),
    pin,
    unpin,
    layOver,
    takeOff,
    laidOver: (tendy) => kept(tendy).over !== null,
    pinned: (tendy) => kept(tendy).pin,
    pinnable,
    serving,
    served,
    nextStart,
    startsOn,
    moved,
    land,
    retry,
    lastRetry: (tendy) => kept(tendy).retry,
    refusedOn: (tendy, refused, refusal) => {
      refusals.set(tendy, { account: refused, refusal });
    },
    limit,
    startedAnew: (tendy) => keep(tendy, (was) => ({ ...was, wanted: null })),
    forget: async (tendy) => {
      refusals.delete(tendy);
      await writer.commit(
        () => new Map<PartKey, Json | null>([[tendyKey(tendy), null]]),
      );
    },
    addAccount,
    removeAccount,
    schedule,
    accounts: added,
    marksOf,
    signedOut: (account) =>
      marksOf(account).some((mark) => mark.window === SIGNED_OUT),
    signedIn: (account) => ended("signedIn", account),
    answered: (account) => ended("answered", account),
    crossings,
  };
};
