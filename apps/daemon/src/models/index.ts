import {
  SETTINGS_TOPICS,
  providerDefaults,
  providerId,
  modelIdentity,
  matchModelOffer,
  SAFETY_REVIEWER,
  filledSince,
  shaped,
  isRecord,
  type ProviderView,
  type ProviderChoice,
  type ModelDefault,
  type ModelMatch,
  accountCardWords,
  at,
  banScopeWords,
  closest,
  CREDENTIAL_WORDS,
  decodeWith,
  dict,
  flag,
  hand,
  idRefusalWords,
  landing as landingCodec,
  limitKindWords,
  modelChoiceWords,
  modelOfTarget,
  list,
  pinnedOn,
  nullable,
  poolsOfKept,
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
  type QuotaSnapshot,
  type LimitShown,
  type LandingReason,
  modelTarget,
  OWN_SIGN_IN,
  REST,
  Effort,
  type ModelBan,
  type ModelChoice,
  type ModelId,
  type ModelOrder,
  type ModelAccount,
  type Pickable,
  targetOf,
  sameCredential as samePickedCredential,
  sameJson,
  sameModelAccount,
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
  olderReset,
  sameRoute,
  routePick,
  WindowName,
  type Credential,
  type LimitAllowed,
  type ModelRefusal,
  type Route,
} from "../../../../packages/programs/src/index";
import {
  doneAll,
  refusal,
  refused,
} from "../../../../packages/tend/src/answers";
import { tokenOf, type World } from "../../../../packages/world/src/index";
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
  storedAccount,
  withMark,
  type Account,
  type CredentialSetup,
  type Free,
  type Ledger,
  type Mark,
  type Reset,
  type RunAccount,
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
  type BanOn,
  type Fence,
  type RoutingEvent,
  type Standing,
  type Wanted,
  type Why,
} from "./routing";
import {
  banIn,
  decideOnPool,
  orderOnPool,
  poolAccountOf,
  poolCrossesFence,
  routesOn,
  servingPoolsOf,
  type Pool,
  type PoolAccountLive,
  type PoolWalk,
  type ServingPools,
} from "./pools";
import {
  keepsPools,
  laddersIn,
  poolsIn,
  servingIn,
  previousProviders,
} from "./ladders";
import {
  providerDecision,
  providerRecovery,
  publicKeys,
  resolveProviders,
  type ProviderEntry,
  type ProviderPlan,
} from "./providers";

export * from "./ledger";
export * from "./retry";
export * from "./routing";
export * from "./pools";
export * from "./timer";
export * from "./ladders";

export type ModelsOptions = {
  readonly providers?: {
    readonly machine: string;
    readonly entries: (garden: TendyId) => readonly ProviderEntry[];
    readonly defaults: (garden: TendyId) => readonly ModelDefault[];
    readonly matches: (garden: TendyId) => readonly ModelMatch[];
  };
  readonly world: Pick<World, "clock" | "random">;
  readonly writer: Writer;
  readonly defaults: (garden: TendyId) => Json;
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
  "No provider is available for this garden. Connect one in Settings under Programs and models.";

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

function priorChoice(
  pin: Exclude<PinnedOn, { kind: "choice" }>,
): ProviderChoice | null {
  const pick =
    pin.kind === "route"
      ? pin.route
      : pin.kind === "model"
        ? pin
        : pin.kind === "order"
          ? pin.models?.[0]
          : null;
  return pick ? { model: pick.model, effort: pick.effort, lock: null } : null;
}

export type Added = Exclude<Credential, { readonly kind: "own" }>;

const missingAccountWords = (program: string, credential: Added): string =>
  `this machine has no ${program} ${CREDENTIAL_WORDS[credential.kind]} named ${credential.name}: add it under ${SETTINGS_TOPICS.accounts} in this machine's settings`;

export type BanLeft = {
  readonly set: LadderName;
  readonly model: ModelId | null;
};

export type TurnLimits = {
  answered(account: RunAccount): Promise<boolean>;
  allowed(account: RunAccount, report: LimitAllowed): Promise<boolean>;
};

export type Models = {
  providerStart(tendy: TendyId, role: RoleId): Spawn | null;
  lockedModel(
    tendy: TendyId,
    role: RoleId,
    model: ModelId,
  ):
    | Extract<PinnedOn, { kind: "choice" }>
    | { kind: "none"; why: string }
    | null;
  recovery(
    tendy: TendyId,
    role: RoleId,
    on: Route,
  ): { at: At | null } | null | "saved";
  initialChoice(
    tendy: TendyId,
    on: Extract<PinnedOn, { kind: "choice" }>,
    by: Hand,
    route: Route,
  ): ReadonlyMap<PartKey, Json | null>;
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
  mark(account: RunAccount, refusal: ModelRefusal): Promise<void>;
  freeAt(account: Account): Free | null;
  forTurn(
    tendy: TendyId,
    role: RoleId,
    on: PinnedOn,
    by: Hand,
  ): Promise<Answer>;
  finishTurn(tendy: TendyId): Promise<boolean>;
  temporary(tendy: TendyId): boolean;
  options(
    garden: TendyId,
    tendy: TendyId | null,
    role: RoleId | null,
    catalog: Pickable,
  ): {
    readonly order: ModelOrder;
    readonly providers?: ProviderView;
    readonly approved: ModelOrder | null;
    readonly inherited: ModelOrder;
    readonly available: readonly ModelAccount[];
    readonly next: Picked | null;
  };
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
  runsOn(garden: TendyId, role: RoleId, kept: Json): ServingPools;
  bansLeft(
    garden: TendyId,
    role: RoleId,
    was: Json,
    next: Json,
  ): readonly BanLeft[];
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
    picked?: Pinned | null,
  ): Promise<boolean>;
  land(tendy: TendyId, route: Route): Landing;
  retry(tendy: TendyId, refusal: ModelRefusal, retried: number): Promise<Retry>;
  refusedOn(tendy: TendyId, account: RunAccount, refusal: ModelRefusal): void;
  limit(tendy: TendyId, on: Route): LimitShown | null;
  lastRetry(tendy: TendyId): RetryRecord | null;
  forget(tendy: TendyId): Promise<void>;
  startedAnew(tendy: TendyId): Promise<void>;
  addAccount(
    program: ProgramName,
    credential: Added,
    api?: CredentialSetup["api"],
  ): Promise<Answer>;
  removeAccount(account: Account): Promise<Answer>;
  signedIn(account: Account): Promise<void>;
  turnLimits(): TurnLimits;
  spent(account: Account): QuotaSnapshot | null;
  retryQuota(account: Account, spent: QuotaSnapshot): Promise<boolean>;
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

const accountFields = { account, resets: list(reset) };
const signInSetup = struct(accountFields);
const namedSetup = struct({ ...accountFields, instance: text });
const apiSetup = struct({
  ...accountFields,
  api: struct({ label: text, endpoint: text, executable: text }),
});
const credentialSetup = shaped<CredentialSetup>(
  { either: [signInSetup.shape, namedSetup.shape, apiSetup.shape] },
  (value, where, refuse) =>
    (!isRecord(value)
      ? signInSetup
      : "api" in value
        ? apiSetup
        : "instance" in value
          ? namedSetup
          : signInSetup
    ).decode(value, where, refuse),
);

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
  readonly turn: Pinned | null;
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

const pinFields = {
  pin: nullable(pinned),
  over: nullable(struct<LaidOver>({ pin: nullable(pinned) })),
};
const storedOrders = nullable(
  struct({
    visible: struct(pinFields),
    choices: struct({ ...pinFields, turn: nullable(pinned) }),
  }),
);

const keptTendy: Decoder<KeptTendy> = filledSince(
  { wanted: null, over: null, turn: null },
  struct<KeptTendy>({
    turn: nullable(pinned),
    ...pinFields,
    retry: nullable(retryRecord),
    landing: nullable(landingCodec),
    warnedOff: nullable(warnedOff),
    wanted: nullable(wantedCodec),
  }),
);

const NOTHING_KEPT: KeptTendy = {
  turn: null,
  pin: null,
  over: null,
  retry: null,
  landing: null,
  warnedOff: null,
  wanted: null,
};

const MARKS = partKey(["models", "marks"]);
const GUESSES = partKey(["models", "guesses"]);

const OCCURRENCES = partKey(["models", "occurrences"]);
const occurrences = dict(text, whole);

const keptAs = (
  marks: readonly Mark[],
  versions: Readonly<Record<string, number>>,
): ReadonlyMap<PartKey, Json | null> => {
  const known = marks.flatMap(({ end, ...kept }) =>
    end === "known" ? [kept] : [],
  );
  const guesses = marks.flatMap(({ end, until, ...kept }) =>
    end === "guessed" && until !== null ? [{ ...kept, until }] : [],
  );
  return new Map<PartKey, Json | null>([
    [MARKS, known],
    [OCCURRENCES, Object.keys(versions).length === 0 ? null : versions],
    [GUESSES, guesses.length === 0 ? null : guesses],
  ]);
};
const ACCOUNTS = partKey(["models", "accounts"]);
const tendyKey = (tendy: TendyId): PartKey =>
  partKey(["models", "tendies", tendy]);

const ordersKey = (tendy: TendyId): PartKey =>
  partKey(["models", "tendies", tendy, "choices"]);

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
    defaults,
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
  const maps = (garden: TendyId): readonly FallbackItem[] =>
    laddersIn(defaults(garden));
  const poolsOf = (garden: TendyId): readonly Pool[] =>
    poolsIn(defaults(garden));
  const held = new Map<
    string,
    { readonly why: string; readonly settings: string }
  >();
  const refusals = new Map<
    TendyId,
    { readonly account: RunAccount; readonly refusal: ModelRefusal }
  >();
  const guessed = new Map<string, number>();
  const markKey = (
    { program, credential }: Account,
    window: WindowName | null,
  ): string =>
    JSON.stringify([
      program,
      credential.kind,
      credentialWords(credential),
      window,
    ]);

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

  const banOn = (garden: TendyId, set: LadderName | null): BanOn =>
    banIn(allBans(garden), set, (program) => offered(garden, program));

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
  const versionsOf = (from: Doc) => read(from, OCCURRENCES, occurrences, {});
  const keepMarks = (
    from: Doc,
    marks: readonly Mark[],
    changed: Mark | null,
  ) => {
    const versions = versionsOf(from);
    const next: Record<string, number> = {};
    for (const mark of marks) {
      const key = markKey(mark.account, mark.window);
      const occurrence = mark === changed ? from.revision + 1 : versions[key];
      if (occurrence !== undefined) next[key] = occurrence;
    }
    return keptAs(marks, next);
  };
  const accountsIn = (from: Doc): readonly CredentialSetup[] =>
    read(from, ACCOUNTS, list(credentialSetup), []);
  const added = (): readonly CredentialSetup[] => accountsIn(doc());
  const withOrders = (now: Doc, tendy: TendyId, base: KeptTendy): KeptTendy => {
    if (base === NOTHING_KEPT) return base;
    const extra = read(now, ordersKey(tendy), storedOrders, null);
    return extra && sameJson(extra.visible, { pin: base.pin, over: base.over })
      ? { ...base, ...extra.choices }
      : base;
  };
  const kept = (tendy: TendyId): KeptTendy => {
    const now = doc();
    return withOrders(
      now,
      tendy,
      read(now, tendyKey(tendy), keptTendy, NOTHING_KEPT),
    );
  };
  const activePin = (tendy: TendyId): Pinned | null => {
    const state = kept(tendy);
    return state.turn ?? state.pin;
  };
  const failedThisTurn = new Map<TendyId, readonly Mark[]>();
  const ledger = (tendy?: TendyId | null): Ledger => ({
    at: now(),
    marks:
      tendy && failedThisTurn.has(tendy)
        ? [...marks(), ...failedThisTurn.get(tendy)!]
        : marks(),
  });

  const setups = (from: Doc = doc()): readonly CredentialSetup[] => {
    const ours = accountsIn(from);
    return [
      ...credentials().filter(
        (given) => !ours.some((one) => sameAccount(one.account, given.account)),
      ),
      ...ours,
    ];
  };
  const retired = (from: Doc, source: RunAccount): boolean =>
    source.instance !== undefined &&
    !setups(from).some(
      (setup) =>
        setup.instance === source.instance &&
        sameAccount(setup.account, source),
    );
  const has = (wanted: Account): boolean =>
    wanted.credential.kind === "own" ||
    setups().some((setup) => sameAccount(setup.account, wanted));
  const settingsOf = (garden: TendyId, role: RoleId): string =>
    JSON.stringify({
      defaults: defaults(garden),
      bans: bansOf(garden),
      fence: fenceOf(role),
      setups: setups(),
    });

  const choiceParts = (
    base: KeptTendy,
    was: KeptTendy,
    tendy: TendyId,
    change: (was: KeptTendy) => KeptTendy,
    projected?: Route,
  ) => {
    const key = tendyKey(tendy);

    const next = change(was);
    const empty =
      next.turn === null &&
      next.pin === null &&
      next.retry === null &&
      next.landing === null &&
      next.warnedOff === null &&
      next.wanted === null;
    const { pin, over, turn, ...state } = next;
    const visiblePin = (one: Pinned | null): Pinned | null => {
      if (one?.on.kind !== "order" && one?.on.kind !== "choice") return one;
      if (one === was.pin) return base.pin;
      if (one === was.over?.pin) return base.over?.pin ?? null;
      if (!projected)
        throw new Error("A new model order must include its effective route.");
      return { ...one, on: { kind: "route", route: routePick(projected) } };
    };
    const visible = {
      pin: visiblePin(pin),
      over: over === null ? null : { pin: visiblePin(over.pin) },
    };
    const extra =
      turn ||
      pin?.on.kind === "order" ||
      over?.pin?.on.kind === "order" ||
      pin?.on.kind === "choice" ||
      over?.pin?.on.kind === "choice"
        ? { visible, choices: { turn, pin, over } }
        : null;
    return new Map<PartKey, Json | null>([
      [key, empty ? null : { ...state, ...visible }],
      [ordersKey(tendy), extra],
    ]);
  };

  const keep = async (
    tendy: TendyId,
    change: (was: KeptTendy) => KeptTendy,
    projected?: Route,
  ) => {
    await writer.commit((doc) => {
      const base = read(doc, tendyKey(tendy), keptTendy, NOTHING_KEPT);
      return choiceParts(
        base,
        withOrders(doc, tendy, base),
        tendy,
        change,
        projected,
      );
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

  const banRefusal = (garden: TendyId, picked: Picked): Refusal | null => {
    const hit = banOn(garden, null)(pickedRoute(picked));
    if (hit === null) return null;
    const where =
      hit.on.kind === "everywhere" ? "" : ` (${banScopeWords(hit.on)})`;
    const named =
      picked.model ??
      offered(garden, picked.program).find((one) => one.preferred)?.id ??
      hit.model;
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
    return banRefusal(garden, picked);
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
      walkOf(
        pair,
        ANYTHING,
        () => true,
        () => null,
      ),
      null,
    );
    const servesNone = pair.accounts.cards.filter(
      (card) => !served.some((route) => sameAccount(accountOf(route), card)),
    );
    if (servesNone.length === 0)
      return `Every card of the Accounts map ${map} is refused on this machine for ${words.role(role)}: the role's fence refuses them. Change the map under Model defaults, or the fence.`;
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
        ? "Change which models a card serves, or the Models map, under Model defaults"
        : `Tick ${targetWords(tick.target)} under "Models served…" on ${cardsWords([tick.card], (program) => words.program(garden, program))}, or change the Models map, under Model defaults`;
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
    if (free(first) || !configured(first)) return first;
    return routes.find((route) => free(route) && configured(route)) ?? first;
  };

  const everyModelBanned = (set: LadderName, role: RoleId): string =>
    `Every model ${set} runs ${words.role(role)} on here is banned: change ${BANNED_MODELS_TITLE}, or the choices under Model defaults, in Settings.`;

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
        why: `The Accounts map ${map} has no card yet: add an account to it under Model defaults.`,
      };
    const under = (ban: BanOn): Walk => walkOf(pair, fence, () => true, ban);
    const onHere = (walk: Walk): Walk => onMachine(walk, runsHere(garden));
    const allowed = under(banOn(garden, map));
    const free = under(() => null);
    if (orderOf(free, null).length === 0)
      return {
        kind: "held",
        map,
        why: unstartedWhy(garden, pair, fence, role),
      };
    if (orderOf(onHere(free), null).length === 0)
      return {
        kind: "none",
        map,
        why: `The Accounts map ${map} has no account that runs on ${words.here()}, where this Tendy runs: add one for ${words.here()} to it under Model defaults.`,
      };
    const here = orderOf(onHere(allowed), null);
    const first = here[0];
    if (first === undefined)
      return { kind: "held", map, why: everyModelBanned(map, role) };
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

  const accountRestriction = (
    garden: TendyId,
    role: RoleId | null,
    account: Account,
    fence: Fence,
  ) => {
    const use = usable(garden, account.program);
    if (use.kind !== "here") return { kind: "invalid" as const, why: use.why };
    if (!has(account))
      return {
        kind: "denied" as const,
        why: "This account is no longer available.",
      };
    const why =
      role === null ? null : toolsRefusal(garden, role, account.program);
    if (why !== null) return { kind: "denied" as const, why };
    if (fencedBy(fence, { ...account, model: null, effort: null }))
      return { kind: "denied" as const, why: "Not available to this role." };
    return null;
  };
  const planFor = (
    garden: TendyId,
    around: readonly TendyId[],
    role: RoleId | null,
    pin: PinnedOn | null,
    inspect = false,
  ) => {
    const port = options.providers;
    if (!port) return null;
    const fence = fenceOf(role ?? REST);
    const prefs = port.defaults(garden);
    const required = providerDefaults(prefs, role).inherited.lock;
    if (pin && pin.kind !== "choice" && !required) return null;
    const previous = previousProviders(
      defaults(garden),
      role ?? REST,
      around,
      fence,
    );
    if (
      !inspect &&
      !pin &&
      !prefs.some((d) => d.role === null || d.role === role) &&
      previous.configured
    )
      return null;
    if (!inspect && !pin && role === SAFETY_REVIEWER) return null;
    const matches = port.matches(garden);
    const personal =
      pin?.kind === "choice"
        ? { model: pin.model, effort: pin.effort, lock: pin.lock }
        : pin
          ? priorChoice(pin)
          : null;
    const plan = resolveProviders({
      machine: port.machine,
      role,
      defaults: prefs,
      personal,
      matches,
      entries: port.entries(garden),
      setups: setups(),
      fence,
      restriction: (account) => {
        if (pin && pin.kind !== "choice") {
          if (pin.kind === "route" && !sameModelAccount(pin.route, account))
            return "Outside the requested provider.";
          if (
            pin.kind === "order" &&
            pin.accounts &&
            !pin.accounts.some((a) => sameModelAccount(a, account))
          )
            return "Outside the requested providers.";
          if (
            pin.kind === "ladder" ||
            (pin.kind === "model" && pin.pool !== null)
          )
            return "Choose the locked provider instead of a saved order.";
        }
        if (
          previous.accounts &&
          !previous.accounts.some((a) => sameAccount(a, account))
        )
          return "Outside the saved provider restrictions";
        return accountRestriction(garden, role, account, fence)?.why ?? null;
      },
      ban: banOn(garden, previous.name),
    });
    return { ...plan, personal, matches };
  };
  const unavailable = (plan: ProviderPlan) => {
    const pick =
      [plan.pick.model, plan.pick.effort].filter(Boolean).join(" · ") ||
      "the default model";
    return plan.pick.lock
      ? `The locked provider cannot run ${pick} on this machine. No other provider will be used.`
      : `No connected provider can run ${pick} here. Check Providers in Settings.`;
  };
  const startProvider = (plan: ProviderPlan, tendy?: TendyId): Spawn => {
    if (!plan.providers.length && !plan.pick.lock && !plan.pick.model)
      return {
        kind: "refused",
        refusal: refusal("invalid", NO_PROGRAM_CHOSEN),
      };
    const now = ledger(tendy);
    const first = plan.routes.find((r) => isFree(now, accountOf(r)));
    return first
      ? { kind: "route", route: first }
      : { kind: "refused", refusal: refusal("denied", unavailable(plan)) };
  };
  const planOf = (tendy: TendyId, role: RoleId) =>
    planFor(
      gardenOf(tendy),
      aroundOf(tendy),
      role,
      activePin(tendy)?.on ?? null,
    );
  const providerStart: Models["providerStart"] = (tendy, role) => {
    const plan = planOf(tendy, role);
    return plan ? startProvider(plan, tendy) : null;
  };
  const lockedModel: Models["lockedModel"] = (tendy, role, model) => {
    const plan = planOf(tendy, role);
    if (!plan?.pick.lock) return null;
    const { lock } = plan.pick;
    const connection = plan.connections.find((one) =>
      sameModelAccount(one.account, lock.account),
    );
    const offer = matchModelOffer(
      { kind: "model", model },
      null,
      connection?.offers ?? [],
    )?.offer;
    const choice = {
      kind: "choice" as const,
      model: offer
        ? modelIdentity(
            lock.account.program,
            offer,
            plan.matches,
            providerId(lock.machine, lock),
          )
        : model,
      effort: null,
      lock,
    };
    const next = planFor(gardenOf(tendy), aroundOf(tendy), role, choice)!;
    const start = startProvider(next, tendy);
    return start.kind === "refused"
      ? { kind: "none", why: start.refusal.why }
      : choice;
  };
  const poolWalkFor = (
    garden: TendyId,
    around: readonly TendyId[],
    role: RoleId | null,
    on: PinnedOn | null,
  ): PoolWalk | null => {
    const fence = fenceOf(role ?? REST);
    const live = (account: Account): PoolAccountLive => ({
      account,
      usable: accountRestriction(garden, role, account, fence) === null,
      offers: offered(garden, account.program),
    });
    if (on !== null && on.kind === "route") {
      const route = pickedRoute(on.route);
      return {
        name: null,
        accounts: [live(accountOf(route))],
        models: [],
        pinnedModel:
          route.model === null
            ? { target: { kind: "default" }, effort: route.effort }
            : {
                target: { kind: "model", model: route.model },
                effort: route.effort,
              },
        ban: banOn(garden, null),
        fence,
      };
    }
    const pools = poolsOf(garden);
    const serving = servingPoolsOf(pools, role ?? REST, around, fence);
    const namedPool =
      on?.kind === "model" ? on.pool : on?.kind === "ladder" ? on.ladder : null;
    const named = pools.filter((p) => p.name === namedPool);
    const accountsPool =
      namedPool === null
        ? serving.accounts
        : (named.find((p) => p.accounts.length > 0) ?? named[0] ?? null);
    const custom = on?.kind === "order" ? on : null;
    if (!accountsPool && !custom?.accounts) return null;
    const sequence =
      custom?.accounts?.map((card) => ({
        program: card.program,
        credential: pickedCredential(card.credential),
      })) ??
      accountsPool?.accounts ??
      [];
    const liveAccounts = sequence.map((step) => live(poolAccountOf(step)));
    const namedModels = [
      ...named,
      ...poolsOfKept(
        maps(garden).filter((one) => isModels(one) && one.name === namedPool),
      ),
    ].find((one) => one.models.length > 0);
    const name = accountsPool?.name ?? LadderName.spelled("Personal");
    return {
      name,
      accounts: liveAccounts,
      models:
        custom?.models?.map((step) => ({
          target: targetOf(step.model),
          effort: step.effort,
        })) ??
        (namedModels ?? serving.models)?.models ??
        [],
      pinnedModel:
        on !== null && on.kind === "model"
          ? { target: { kind: "model", model: on.model }, effort: on.effort }
          : null,
      ban: banOn(garden, name),
      fence,
    };
  };

  const choicesFor: Models["options"] = (garden, tendy, role, catalog) => {
    const around = tendy === null ? gardensAround(garden) : aroundOf(tendy);
    const state = tendy === null ? NOTHING_KEPT : kept(tendy);
    const pin = state.turn ?? state.pin;
    const plan = planFor(garden, around, role, pin?.on ?? null);
    if (plan) {
      const now = ledger(tendy);
      const next = plan.routes.find((r) => isFree(now, accountOf(r)));
      const orderFor = (pick: ProviderChoice): ModelOrder => ({
        accounts: pick.lock
          ? [pick.lock.account]
          : plan.providers.filter((p) => !p.why).map((p) => p.account),
        models: pick.model ? [{ model: pick.model, effort: pick.effort }] : [],
      });
      return {
        providers: {
          connections: plan.connections,
          personal: plan.personal,
          defaults: plan.inherited,
          source: plan.source,
          matches: plan.matches,
          legacy: !!pin && pin.on.kind !== "choice",
          keys: publicKeys(setups()),
        },
        order: orderFor(plan.pick),
        inherited: orderFor(plan.inherited),
        approved: null,
        available: plan.providers.map(({ account, offers, why }) => ({
          account,
          models: offers.map((m) => m.id),
          reason:
            why ??
            (isFree(now, account)
              ? null
              : marksOf(account).some((m) => m.window === SIGNED_OUT)
                ? "Signed out"
                : "Account limit"),
          until: knownEnd(freeAt(now, account)),
        })),
        next: next ? routePick(next) : null,
      };
    }
    const base = poolWalkFor(garden, around, role, null);
    const selected = pin ? poolWalkFor(garden, around, role, pin.on) : base;
    const original = state.over === null ? state.pin : state.over.pin;
    const orderOfWalk = (walk: PoolWalk | null): ModelOrder => ({
      accounts:
        walk?.accounts
          .filter((a) =>
            catalog.entries.some((e) => e.name === a.account.program),
          )
          .map((a) => a.account) ?? [],
      models: (walk?.pinnedModel
        ? [walk.pinnedModel]
        : (walk?.models ?? [])
      ).map((step) => ({
        model: modelOfTarget(step.target),
        effort: step.effort,
      })),
    });
    const now = ledger(),
      fence = fenceOf(role ?? REST),
      ban = banOn(garden, selected?.name ?? null);
    const available = catalog.entries.flatMap((entry) =>
      [OWN_SIGN_IN, ...entry.accounts].map((c): ModelAccount => {
        const account = {
          program: entry.name,
          credential: pickedCredential(c),
        };
        const restriction =
          accountRestriction(garden, role, account, fence)?.why ?? null;
        const reason =
          restriction ??
          (isFree(now, account)
            ? null
            : marksOf(account).some((mark) => mark.window === SIGNED_OUT)
              ? "Signed out"
              : "Account limit");
        const offers = offered(garden, entry.name);
        return {
          account,
          reason,
          until: isFree(now, account) ? null : knownEnd(freeAt(now, account)),
          models: restriction
            ? []
            : offers
                .filter((m) => {
                  const route = { ...account, model: m.id, effort: null };
                  return !fencedBy(fence, route) && !ban(route);
                })
                .map((m) => m.id),
        };
      }),
    );
    const previous = planFor(garden, around, role, null, true);
    const current = orderOfWalk(selected);
    const parent = orderOfWalk(base);
    const priorPick = (order: ModelOrder): ProviderChoice => ({
      model: order.models?.[0]?.model ?? null,
      effort: order.models?.[0]?.effort ?? null,
      lock: null,
    });
    return {
      ...(previous
        ? {
            providers: {
              personal: pin ? priorPick(current) : null,
              defaults: priorPick(parent),
              source: previous.source,
              connections: previous.connections,
              matches: previous.matches,
              keys: publicKeys(setups()),
              legacy: true,
            },
          }
        : {}),
      approved:
        state.turn || state.over
          ? orderOfWalk(
              original ? poolWalkFor(garden, around, role, original.on) : base,
            )
          : null,
      inherited: parent,
      order: current,
      available,
      next: selected
        ? (orderOnPool(selected, state.wanted).find((r) =>
            isFree(now, accountOf(r)),
          ) ?? null)
        : null,
    };
  };
  const unstartedOnPool = (
    garden: TendyId,
    walk: PoolWalk,
    role: RoleId,
  ): string => {
    if (!walk.accounts.some((one) => runsHere(garden)(one.account)))
      return `${walk.name} has no account that runs on ${words.here()}, where this Tendy runs: add one for ${words.here()} to it under Model defaults.`;
    return walk.name !== null &&
      orderOnPool({ ...walk, ban: () => null }, null).length > 0
      ? everyModelBanned(walk.name, role)
      : `No account in ${walk.name} can run ${words.role(role)} on ${words.here()}.`;
  };

  const usesPools = (garden: TendyId): boolean => keepsPools(defaults(garden));

  const resolveModelPinSpawn = (
    garden: TendyId,
    role: RoleId,
    pin: Extract<PinnedOn, { readonly kind: "model" | "order" }>,
  ): Spawn => {
    const walk = poolWalkFor(garden, gardensAround(garden), role, pin);
    if (walk === null) {
      return pin.kind === "model" && pin.pool !== null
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
              `There are no model defaults named ${pin.pool}.`,
            ),
          }
        : { kind: "refused", refusal: refusal("invalid", NO_PROGRAM_CHOSEN) };
    }
    const first = firstForStart(orderOnPool(walk, null));
    if (first !== undefined) return { kind: "route", route: first };
    if (pin.kind === "order")
      return {
        kind: "refused",
        refusal: refusal(
          "denied",
          "None of the chosen accounts can run these models here. Check the program, sign-in and model restrictions.",
        ),
      };
    const poolLabel =
      walk.name !== null
        ? `the defaults for ${walk.name}`
        : "this garden's defaults";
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
    const plan = planFor(
      garden,
      gardensAround(garden),
      role,
      chosen?.on ?? null,
    );
    if (plan) return startProvider(plan);
    if (chosen?.on.kind === "choice")
      return {
        kind: "refused",
        refusal: refusal("invalid", NO_PROGRAM_CHOSEN),
      };
    if (chosen !== null && chosen.on.kind === "route") {
      const refusing = pickRefusal(garden, role, chosen.on.route, chosen.by);
      return refusing === null
        ? { kind: "route", route: pickedRoute(chosen.on.route) }
        : { kind: "refused", refusal: refusing };
    }
    if (
      chosen !== null &&
      (chosen.on.kind === "model" || chosen.on.kind === "order")
    ) {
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
          `${walk.name} has no accounts yet. Add one under Model defaults.`,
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
    const on = activePin(tendy)?.on ?? null;
    if (
      on !== null &&
      (on.kind === "model" || on.kind === "order" || on.kind === "choice")
    )
      return NOWHERE(fence);
    if (on !== null && on.kind === "route")
      return hereOnly(
        garden,
        role,
        walkOf(oneRung(on.route), fence, has, banOn(garden, null)),
      );
    const map = ladderOf(maps(garden), aroundOf(tendy), role, fence, on);
    return map === null
      ? NOWHERE(fence)
      : hereOnly(
          garden,
          role,
          walkOf(map, fence, has, banOn(garden, map.accounts.name)),
        );
  };

  const decide = (
    tendy: TendyId,
    role: RoleId,
    standing: Placed,
    event: RoutingEvent,
  ): Decision => {
    const { pin: base, turn, warnedOff: warned, wanted } = kept(tendy);
    const pin = turn ?? base;
    const garden = gardenOf(tendy);
    const plan = planFor(garden, aroundOf(tendy), role, pin?.on ?? null);
    if (plan)
      return providerDecision(plan, standing.route, event, ledger(tendy));
    if (
      pin?.on.kind === "model" ||
      pin?.on.kind === "order" ||
      usesPools(garden)
    ) {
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
    if (
      !usable ||
      walk.ban(picked) !== null ||
      sameRoute(standing.route, picked)
    )
      return decided;
    return { kind: "move", to: picked, wanted: null, why: { kind: "pinned" } };
  };

  const heldOn = (
    tendy: TendyId,
    role: RoleId,
    on: Route,
  ): readonly HeldOn[] => {
    const garden = gardenOf(tendy);
    const pin = activePin(tendy)?.on ?? null;
    const now = ledger(tendy);
    const limited = (account: Account): Unfree => ({
      kind: "limited",
      until: untilOf(
        freeAt(now, account),
        marksOf(account).some((mark) => mark.window === SIGNED_OUT),
        accountShown(account, (program) => words.program(garden, program)),
      ),
    });
    const plan = planFor(garden, aroundOf(tendy), role, pin);
    if (plan)
      return (plan.routes.length ? plan.routes : [on]).map((route) => ({
        route,
        why: plan.routes.length
          ? limited(accountOf(route))
          : { kind: "unserved" },
      }));
    if (pin?.kind === "model" || pin?.kind === "order" || usesPools(garden)) {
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
    const now = ledger(tendy);
    const pin = activePin(tendy)?.on ?? null;
    const garden = gardenOf(tendy);
    const plan = planFor(garden, aroundOf(tendy), role, pin);
    if (plan)
      return plan.routes.map((route) => ({
        route,
        state:
          on && sameRoute(route, on)
            ? "now"
            : isFree(now, accountOf(route))
              ? "free"
              : "spent",
        frees: knownEnd(freeAt(now, accountOf(route))),
      }));
    const walk = walkFor(tendy, role);
    const chosen =
      pin?.kind === "order" || pin?.kind === "model" || usesPools(garden)
        ? poolWalkFor(garden, aroundOf(tendy), role, pin)
        : null;
    const ordered = chosen
      ? orderOnPool(chosen, kept(tendy).wanted)
      : orderOf(walk, kept(tendy).wanted);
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
    const unusable: readonly Account[] = chosen
      ? chosen.accounts
          .map((one) => one.account)
          .filter((account) => !runsHere(garden)(account))
      : walk.accounts.cards.filter((card) => !card.usable);
    const away = unusable.filter(
      (account, at, all) =>
        all.findIndex((one) => sameAccount(one, account)) === at &&
        !runnable.some((rung) => sameAccount(accountOf(rung.route), account)),
    );
    const elsewhere = away.map(({ program, credential }): Rung => ({
      route: { program, credential, model: null, effort: null },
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
    marked: RunAccount,
    refused: ModelRefusal,
  ): Promise<void> => {
    const resets =
      setups().find((setup) => sameAccount(setup.account, marked))?.resets ??
      [];
    const window = refused.kind === "spent" ? refused.window : null;
    const key = markKey(marked, window);
    const at = now();
    const guess = guessAfter(
      marks().find(
        (one) => sameAccount(one.account, marked) && one.window === window,
      ) ?? null,
      guessed.get(key) ?? FIRST_GUESS_MS,
      at,
    );
    const left = markOf(marked, refused, at, resets, guess);
    if (left === null) return;
    await writer.commit((doc) => {
      if (retired(doc, marked)) return new Map();
      const current = marksIn(doc);
      if (
        (refused.kind === "spent" || refused.kind === "rate-limited") &&
        current.some(
          (one) =>
            sameAccount(one.account, marked) &&
            one.window === left.window &&
            one.end === "known" &&
            one.until !== null &&
            Date.parse(one.until) > Date.parse(at) &&
            olderReset(refused.resets, one.until),
        )
      )
        return new Map();
      if (left.end === "guessed") guessed.set(key, guess);
      return keepMarks(doc, withMark(current, left), left);
    });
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
          `There are no model defaults named ${name}.`,
        );
      return poolCrossesFence(found, fenceOf(role))
        ? refused(
            "denied",
            `The choice ${name} crosses the fence of ${words.role(role)}.`,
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

  const checkedOrder = (
    tendy: TendyId,
    role: RoleId,
    on: Extract<PinnedOn, { kind: "order" }>,
  ): Answer | { kind: "route"; route: Route } => {
    const garden = gardenOf(tendy);
    if (
      (on.accounts === null && on.models === null) ||
      on.accounts?.length === 0 ||
      on.models?.length === 0
    )
      return refused(
        "invalid",
        "Choose at least one account and a model, or inherit.",
      );
    for (const [i, a] of (on.accounts ?? []).entries()) {
      if (
        a.credential.kind !== "own" &&
        CredentialName.parse(a.credential.name).kind !== "id"
      )
        return refused("invalid", "Choose a listed account.");
      if (
        on.accounts
          ?.slice(0, i)
          .some(
            (b) =>
              a.program === b.program &&
              samePickedCredential(a.credential, b.credential),
          )
      )
        return refused("invalid", "Choose each account once.");
      const account = {
        program: a.program,
        credential: pickedCredential(a.credential),
      };
      const blocked = accountRestriction(garden, role, account, fenceOf(role));
      if (blocked) {
        const previous =
          i > 0 &&
          poolWalkFor(
            garden,
            aroundOf(tendy),
            role,
            activePin(tendy)?.on ?? null,
          );
        if (
          !previous ||
          !previous.accounts.some((one) => sameModelAccount(a, one.account))
        )
          return refused(blocked.kind, blocked.why);
      }
    }
    const walk = poolWalkFor(garden, aroundOf(tendy), role, on);
    if (!walk) return refused("invalid", NO_PROGRAM_CHOSEN);
    for (const [i, step] of (on.models ?? []).entries()) {
      if (
        on.models
          ?.slice(0, i)
          .some((m) => m.model === step.model && m.effort === step.effort)
      )
        return refused("invalid", "Choose each model and effort once.");
      const fits = orderOnPool(
        {
          ...walk,
          pinnedModel: { target: targetOf(step.model), effort: step.effort },
        },
        null,
      );
      if (!fits.length)
        return refused(
          "denied",
          `No chosen account can run ${step.model ?? "the default model"} for this role.`,
        );
    }
    const route = firstForStart(orderOnPool(walk, null));
    return route
      ? { kind: "route", route }
      : refused("denied", "No chosen account can run this model.");
  };
  const pinWords = (on: PinnedOn): Json =>
    on.kind === "choice"
      ? (on.model ?? "provider")
      : on.kind === "order"
        ? "model and account order"
        : on.kind === "ladder"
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
    temporary = false,
  ): Promise<Answer> => {
    const checkChoice = (): Answer | { kind: "route"; route: Route } => {
      if (
        on.kind !== "choice" ||
        (!on.model && !on.lock) ||
        (!on.model && on.effort)
      )
        return refused("invalid", "Choose a model or lock a provider.");
      const state = kept(tendy);
      const previous = (state.turn ?? state.pin)?.on;
      if (
        previous &&
        previous.kind !== "choice" &&
        !sameJson(state.over?.pin?.on ?? null, on)
      )
        return refused(
          "denied",
          "Reset the saved model and provider order before choosing a new model.",
        );
      const plan = planFor(gardenOf(tendy), aroundOf(tendy), role, on);
      if (!plan) return refused("invalid", NO_PROGRAM_CHOSEN);
      const start = startProvider(plan);
      return start.kind === "route"
        ? start
        : { kind: "refused", refusal: start.refusal };
    };
    const checked =
      on.kind === "choice"
        ? checkChoice()
        : on.kind === "order"
          ? checkedOrder(tendy, role, on)
          : on.kind === "ladder"
            ? ladderRefusal(tendy, role, on.ladder)
            : on.kind === "model"
              ? modelPinRefusal(tendy, role, on)
              : routeRefusal(tendy, role, on.route, by);
    if (checked !== null && checked.kind !== "route") return checked;
    const at = now();
    await keep(
      tendy,
      (was) =>
        temporary
          ? { ...was, turn: { on, by, at }, wanted: null }
          : {
              ...was,
              turn: null,
              pin: { on, by, at },
              over: over(was),
              wanted: null,
            },
      checked?.route,
    );
    failedThisTurn.delete(tendy);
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
    const was = activePin(tendy);
    if (was === null) return refused("invalid", `${tendy} is not pinned.`);
    const garden = gardenOf(tendy);
    const { accounts } = servingIn(
      defaults(garden),
      role,
      aroundOf(tendy),
      fenceOf(role),
    );
    if (accounts === null && !planFor(garden, aroundOf(tendy), role, null)) {
      return refused(
        "invalid",
        `${tendy} stays pinned: no defaults in this garden serve ${words.role(role)}, so unpinned it would have no route. Choose an account for the role under Model defaults first, or pick another route.`,
      );
    }
    await keep(tendy, (kept) => ({
      ...kept,
      pin: null,
      turn: null,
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
    const state = kept(tendy);
    if (!state.over && !state.turn)
      return refused(
        "denied",
        "Only the person can remove the original choice for this Tendy.",
      );
    const original = state.over ? state.over.pin : state.pin;
    return original === null
      ? unpin(tendy, role, by)
      : pin(tendy, role, original.on, original.by);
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
    const plan = planFor(garden, gardensAround(garden), role, null);
    if (plan) {
      const first = plan.routes.find((r) => isFree(ledger(), accountOf(r))),
        map = LadderName.spelled("Providers");
      return first
        ? { kind: "runs", map, program: first.program }
        : { kind: "refused", map, why: unavailable(plan) };
    }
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
            walkOf(
              pair,
              fenceOf(role),
              () => true,
              banOn(garden, pair.accounts.name),
            ),
            null,
          ),
        };
  };

  const runsOn = (garden: TendyId, role: RoleId, kept: Json): ServingPools =>
    servingIn(kept, role, gardensAround(garden), fenceOf(role));

  const bansLeft: Models["bansLeft"] = (garden, role, was, next) => {
    const left = runsOn(garden, role, was).accounts;
    const { accounts, models: steps } = runsOn(garden, role, next);
    if (left === null || accounts === null || left.name === accounts.name)
      return [];
    const walk: PoolWalk = {
      name: accounts.name,
      accounts: accounts.accounts.map((step) => ({
        account: poolAccountOf(step),
        usable: true,
        offers: offered(garden, step.program),
      })),
      models: steps?.models ?? [],
      pinnedModel: null,
      ban: banOn(garden, accounts.name),
      fence: fenceOf(role),
    };
    const start =
      steps === null && !keepsPools(next)
        ? nextStart(garden, role, laddersIn(next))
        : null;
    const routes =
      start === null ? routesOn(walk) : start.kind === "on" ? start.order : [];
    const kept = banOn(garden, left.name);
    const freed = routes.filter((route) => kept(route) !== null);
    return [...new Set(freed.map((route) => route.model))].map((model) => ({
      set: left.name,
      model,
    }));
  };

  const serving = (garden: TendyId, role: RoleId): LadderName | null =>
    runsOn(garden, role, defaults(garden)).accounts?.name ?? null;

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
    if (why.kind === "warned")
      return { account: storedAccount(from), at: now() };
    return was !== null && sameAccount(was.account, accountOf(to)) ? null : was;
  };

  const moved = async (
    tendy: TendyId,
    from: Route,
    to: Route,
    why: Why,
    wanted: Wanted | null,
    picked: Pinned | null = activePin(tendy),
  ): Promise<boolean> => {
    let current = true;
    await keep(tendy, (was) => {
      current = sameJson(was.turn ?? was.pin, picked);
      return {
        ...was,
        wanted: current ? wanted : was.wanted,
        landing: landingAfter(tendy, was.landing, from, to, why),
        warnedOff: current
          ? warnedAfter(was.warnedOff, from, to, why)
          : was.warnedOff,
      };
    });
    if (
      current &&
      why.kind === "left" &&
      (why.refusal.kind === "overloaded" || why.refusal.kind === "server-error")
    ) {
      const retry = kept(tendy).retry?.decision;
      if (retry?.kind === "at")
        failedThisTurn.set(tendy, [
          ...(failedThisTurn.get(tendy) ?? []),
          {
            account: accountOf(from),
            window: WindowName.spelled("retry"),
            until: retry.at,
            end: "known",
            reason: why.refusal.kind,
          },
        ]);
    }
    return current;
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
    if (
      heard === undefined ||
      heard.refusal.kind === "signed-out" ||
      retired(doc(), heard.account)
    )
      return null;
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
    const reason = found.reason;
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
    api?: CredentialSetup["api"],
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
              {
                account: { program, credential },
                resets: [],
                ...(api ? { api } : { instance: tokenOf(world.random, 16) }),
              },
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
          ...keepMarks(
            doc,
            marksIn(doc).filter((one) => !sameAccount(one.account, gone)),
            null,
          ),
        ]),
    );
    return doneAll({
      removed: credentialWords(gone.credential),
      program: gone.program,
    });
  };

  const ended = async (
    source: RunAccount,
    ends: (mark: Mark, occurrence: number) => boolean,
  ): Promise<boolean> => {
    const matches = (from: Doc) => {
      const versions = versionsOf(from);
      return (mark: Mark) =>
        ends(mark, versions[markKey(mark.account, mark.window)] ?? 0);
    };
    if (!marks().some(matches(doc()))) return false;
    let released = false;
    await writer.commit((doc) => {
      if (retired(doc, source)) return new Map();
      const before = marksIn(doc);
      const remove = matches(doc);
      const after = before.filter((one) => !remove(one));
      released = after.length < before.length;
      return released ? keepMarks(doc, after, null) : new Map();
    });
    return released;
  };

  const turnLimits = (): TurnLimits => {
    const started = doc().revision;
    const release = (
      account: RunAccount,
      evidence: "answered" | LimitAllowed,
    ) => {
      const matches = endedBy(evidence, account);
      return ended(
        account,
        (mark, occurrence) => occurrence <= started && matches(mark),
      );
    };
    return {
      answered: (account) => release(account, "answered"),
      allowed: (account, report) => release(account, report),
    };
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
    providerStart,
    lockedModel,
    recovery: (tendy, role, on) => {
      const plan = planOf(tendy, role);
      return plan ? providerRecovery(plan, on, ledger(tendy)) : "saved";
    },
    initialChoice: (tendy, on, by, route) =>
      choiceParts(
        NOTHING_KEPT,
        NOTHING_KEPT,
        tendy,
        (was) => ({ ...was, pin: { on, by, at: now() } }),
        route,
      ),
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
    pinned: activePin,
    temporary: (tendy) => kept(tendy).turn !== null,
    forTurn: (tendy, role, on, by) =>
      pinOver(tendy, role, on, by, () => null, true),
    finishTurn: async (tendy) => {
      failedThisTurn.delete(tendy);
      if (!kept(tendy).turn) return false;
      await keep(tendy, (was) =>
        was.turn ? { ...was, turn: null, wanted: null } : was,
      );
      return true;
    },
    options: choicesFor,
    pinnable,
    serving,
    runsOn,
    bansLeft,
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
      failedThisTurn.delete(tendy);
      await writer.commit(
        () =>
          new Map<PartKey, Json | null>([
            [tendyKey(tendy), null],
            [ordersKey(tendy), null],
          ]),
      );
    },
    addAccount,
    removeAccount,
    schedule,
    accounts: added,
    marksOf,
    signedOut: (account) =>
      marksOf(account).some((mark) => mark.window === SIGNED_OUT),
    signedIn: async (account) => {
      await ended(account, endedBy("signedIn", account));
    },
    turnLimits,
    spent: (account) => {
      const ends = (mark: Mark) =>
        mark.until === null ? Number.POSITIVE_INFINITY : Date.parse(mark.until);
      const latest = marksOf(account).reduce<Mark | null>(
        (held, mark) =>
          held === null || ends(mark) > ends(held) ? mark : held,
        null,
      );
      return latest === null
        ? null
        : {
            window: latest.window,
            until: latest.end === "guessed" ? null : latest.until,
            reason: latest.reason,
            occurrence: versionsOf(doc())[markKey(account, latest.window)] ?? 0,
          };
    },
    retryQuota: (account, spent) => {
      const matches = endedBy({ kind: "retry", spent }, account);
      return ended(
        account,
        (mark, occurrence) => occurrence === spent.occurrence && matches(mark),
      );
    },
    crossings,
  };
};
