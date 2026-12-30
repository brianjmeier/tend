import {
  SETTINGS_TOPICS,
  isModelBanned,
  providerId,
  modelIdentity,
  awaitsAChoice,
  placeWordsOf,
  SAFETY_REVIEWER,
  shaped,
  isRecord,
  type ProviderView,
  type ModelDefault,
  type ModelMatch,
  at,
  banScopeWords,
  CREDENTIAL_WORDS,
  programHolds,
  heldBy,
  providerName,
  type HeldBy,
  decodeWith,
  dict,
  hand,
  idRefusalWords,
  landing as landingCodec,
  limitKindWords,
  modelChoiceWords,
  list,
  pinnedOn,
  filledSince,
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
  type QuotaSnapshot,
  type LimitShown,
  type LandingReason,
  REST,
  type ModelBan,
  type ModelChoice,
  type ModelAccount,
  sameJson,
  sameModelAccount,
  type Picked,
  type PickedCredential,
  type PinnedOn,
  type Refusal,
  type RoleId,
  type StartsOn,
  type StepState,
  type TendyId,
  type Until,
  type ModelId,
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
  withMark,
  type Account,
  type CredentialSetup,
  type Free,
  type Ledger,
  type Mark,
  type Reset,
  type RunAccount,
  marksHolding,
} from "./ledger";
import { jitterOf, retryOf, type Retry, type RetryRecord } from "./retry";
import {
  fencedBy,
  fenceRefuses,
  type BanOn,
  type Decision,
  type Fence,
  type RoutingEvent,
  type Why,
} from "./routing";
import {
  providerDecision,
  providerRecovery,
  publicKeys,
  firstFree,
  namesADefault,
  resolveProviders,
  type ProviderEntry,
  type ProviderPlan,
} from "./providers";

export * from "./ledger";
export * from "./retry";
export * from "./routing";

export * from "./timer";

export type ModelsOptions = {
  readonly providers: {
    readonly machine: string;
    readonly entries: (
      garden: TendyId,
      setups: readonly CredentialSetup[],
    ) => readonly ProviderEntry[];
    readonly defaults: (garden: TendyId) => readonly ModelDefault[];
    readonly matches: (garden: TendyId) => readonly ModelMatch[];
  };
  readonly world: Pick<World, "clock" | "random">;
  readonly writer: Writer;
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

export type Pinned = {
  readonly on: PinnedOn;
  readonly by: Hand;
  readonly at: At;
};

export type Chosen = Pick<Pinned, "on" | "by">;

export type Placed = { readonly route: Route };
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

const AWAITS_A_CHOICE_WORDS =
  "An update replaced your account order, so work waits until you choose a model. Choose one under Programs and models in Settings. At Home it covers every garden.";

export type Added = Exclude<Credential, { readonly kind: "own" }>;

const missingAccountWords = (program: string, credential: Added): string =>
  `this machine has no ${program} ${CREDENTIAL_WORDS[credential.kind]} named ${credential.name}: add it under ${SETTINGS_TOPICS.accounts} in this machine's settings`;

export type TurnLimits = {
  answered(account: RunAccount): Promise<boolean>;
  allowed(account: RunAccount, report: LimitAllowed): Promise<boolean>;
};

export type Models = {
  blocked(tendy: TendyId, role: RoleId): string | null;
  isDefault(garden: TendyId, model: ModelId): boolean;
  freeFrom(tendy: TendyId, role: RoleId): At | null;
  providerStart(tendy: TendyId, role: RoleId): Spawn;
  canDeliver(
    tendy: TendyId,
    role: RoleId,
    on: Route,
    steering: boolean,
  ): boolean;
  resumes(tendy: TendyId, role: RoleId, on: Route): boolean;
  recovery(tendy: TendyId, role: RoleId, on: Route): { at: At | null } | null;
  choiceForRoute(
    garden: TendyId,
    role: RoleId,
    route: Picked,
    by: Hand,
  ):
    | Extract<PinnedOn, { kind: "choice" }>
    | { kind: "refused"; refusal: Refusal };
  initialChoice(
    tendy: TendyId,
    on: Extract<PinnedOn, { kind: "choice" }>,
    by: Hand,
  ): ReadonlyMap<PartKey, Json | null>;
  resolveSpawn(garden: TendyId, role: RoleId, chosen: Chosen | null): Spawn;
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
  ): {
    readonly providers: ProviderView;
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
  startsOn(garden: TendyId, role: RoleId): StartsOn;
  moved(
    tendy: TendyId,
    from: Route,
    to: Route,
    why: Why,
    picked?: Pinned | null,
  ): Promise<boolean>;
  land(tendy: TendyId, route: Route): Landing;
  retry(tendy: TendyId, refusal: ModelRefusal, retried: number): Promise<Retry>;
  refusedOn(tendy: TendyId, account: RunAccount, refusal: ModelRefusal): void;
  limit(tendy: TendyId, on: Route): LimitShown | null;
  lastRetry(tendy: TendyId): RetryRecord | null;
  forget(tendy: TendyId): Promise<void>;
  holdKey(
    of: Account,
    api: NonNullable<CredentialSetup["api"]>,
  ): Promise<Answer>;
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
  connections(): readonly CredentialSetup[];
  accounts(): readonly CredentialSetup[];
  marksOf(account: Account): readonly Mark[];
  signedOut(account: Account): boolean;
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
  api: filledSince(
    { provider: null },
    struct({
      label: text,
      provider: nullable(text),
      endpoint: text,
      executable: text,
    }),
  ),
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

type LaidOver = { readonly pin: Pinned | null };

type KeptTendy = {
  readonly turn: Pinned | null;
  readonly pin: Pinned | null;
  readonly over: LaidOver | null;
  readonly retry: RetryRecord | null;
  readonly landing: Landing | null;
};
const pinFields = {
  pin: nullable(pinned),
  over: nullable(struct<LaidOver>({ pin: nullable(pinned) })),
};
const keptTendy = struct<KeptTendy>({
  turn: nullable(pinned),
  ...pinFields,
  retry: nullable(retryRecord),
  landing: nullable(landingCodec),
});
const NOTHING_KEPT: KeptTendy = {
  turn: null,
  pin: null,
  over: null,
  retry: null,
  landing: null,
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

const heldWords = (held: HeldBy, program: string): string => {
  switch (held.kind) {
    case "program":
      return program;
    case "signIn":
      return `${program} · ${providerName(held.provider)}`;
    case "folder":
    case "name":
      return held.name;
    case "key":
      return `an API key of ${program}`;
  }
};

export const accountShown = (
  account: Account,
  program: (program: ProgramName) => string,
): string => heldWords(heldBy(account.credential), program(account.program));

export const models = (options: ModelsOptions): Models => {
  const {
    world,
    writer,
    gardenOf,
    usable,
    toolsRefusal,
    fenceOf,
    bans: bansOf,
    credentials,
    listings,

    words,
  } = options;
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

  const banOn = (garden: TendyId): BanOn => {
    const bans = bansOf(garden);
    return (route, offers) => isModelBanned(bans, route.model, offers, route);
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
  const kept = (tendy: TendyId) =>
    read(doc(), tendyKey(tendy), keptTendy, NOTHING_KEPT);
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
    const supplied = credentials(),
      saved = accountsIn(from);
    return [
      ...supplied.map(
        (given) =>
          saved.find((item) => sameAccount(item.account, given.account)) ??
          given,
      ),
      ...saved.filter(
        (item) =>
          !supplied.some((given) => sameAccount(item.account, given.account)),
      ),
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
    programHolds(wanted.credential) ||
    setups().some((setup) => sameAccount(setup.account, wanted));
  const choiceParts = (tendy: TendyId, next: KeptTendy) =>
    new Map<PartKey, Json | null>([
      [tendyKey(tendy), sameJson(next, NOTHING_KEPT) ? null : next],
    ]);
  const keep = async (
    tendy: TendyId,
    change: (was: KeptTendy) => KeptTendy,
  ) => {
    await writer.commit((doc) =>
      choiceParts(
        tendy,
        change(read(doc, tendyKey(tendy), keptTendy, NOTHING_KEPT)),
      ),
    );
  };
  const banRefusal = (garden: TendyId, picked: Picked): Refusal | null => {
    const offers =
      port
        .entries(garden, setups())
        .find((entry) => sameModelAccount(entry.account, picked))?.catalog ??
      [];
    const hit = banOn(garden)(pickedRoute(picked), offers);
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
    return banRefusal(garden, picked);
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
  const port = options.providers;
  const planFor = (
    garden: TendyId,
    role: RoleId | null,
    pin: PinnedOn | null,
  ) => {
    const fence = fenceOf(role ?? REST);
    const prefs = port.defaults(garden);
    const defaults =
      role === SAFETY_REVIEWER
        ? prefs.filter((row) => row.role === role)
        : prefs;
    const matches = port.matches(garden);
    const needsReviewer = role === SAFETY_REVIEWER && !defaults.length;
    const personal =
      pin?.kind === "choice"
        ? { model: pin.model, effort: pin.effort, lock: pin.lock }
        : null;
    const plan = resolveProviders({
      machine: port.machine,
      role,
      defaults,
      personal,
      matches,
      entries: port.entries(garden, setups()),
      fence,
      restriction: (account) =>
        needsReviewer
          ? "Choose a provider for the Safety reviewer."
          : (accountRestriction(garden, role, account, fence)?.why ?? null),
      ban: banOn(garden),
    });
    return { ...plan, matches };
  };
  const unavailable = (plan: ProviderPlan, role: RoleId | null) => {
    const pick =
      [plan.pick.model, plan.pick.effort].filter(Boolean).join(" · ") ||
      "the default model";
    const reasons = [...new Set(plan.providers.flatMap((c) => c.why ?? []))];
    if (
      !plan.pick.lock &&
      !plan.pick.model &&
      reasons.length === 1 &&
      plan.providers.every((c) => c.why)
    )
      return reasons[0]!;
    if (awaitsAChoice(plan.pick) && role !== SAFETY_REVIEWER)
      return AWAITS_A_CHOICE_WORDS;
    const lockedOn = plan.pick.lock?.machine;
    if (
      lockedOn !== undefined &&
      lockedOn !== port.machine &&
      role !== SAFETY_REVIEWER
    )
      return `This work is locked to a provider on ${placeWordsOf(lockedOn)}, and this Tendy runs on ${words.here()}. No other provider will be used. ${plan.personal?.lock ? "Change it in this Tendy's model picker" : "Change it under Programs and models in Settings"}.`;
    if (plan.pick.lock)
      return role === SAFETY_REVIEWER
        ? `The locked provider cannot run ${pick} on this machine. No other provider will be used. Choose a provider and model for the reviewer under Safety and permissions in Settings, or connect or turn on a provider for this machine under Programs and models in Settings.`
        : `The locked provider cannot run ${pick} on this machine. No other provider will be used.`;
    return `No connected provider can run ${pick} here. Check Providers under Programs and models in Settings.`;
  };
  const startProvider = (
    plan: ProviderPlan,
    role: RoleId | null,
    tendy?: TendyId,
  ): Spawn => {
    if (!plan.providers.length && !plan.pick.lock && !plan.pick.model)
      return {
        kind: "refused",
        refusal: refusal("invalid", NO_PROGRAM_CHOSEN),
      };
    const now = ledger(tendy);
    const first = plan.routes.find((r) => isFree(now, accountOf(r)));
    return first
      ? { kind: "route", route: first }
      : {
          kind: "refused",
          refusal: refusal("denied", unavailable(plan, role)),
        };
  };
  const allowedChoice = (tendy: TendyId) => {
    const state = kept(tendy);
    const original = state.over ? state.over.pin : state.pin;
    return original?.by.kind === "person" && original.on.kind === "choice"
      ? original.on
      : null;
  };
  const planOf = (tendy: TendyId, role: RoleId) =>
    planFor(gardenOf(tendy), role, activePin(tendy)?.on ?? null);
  const freeFrom: Models["freeFrom"] = (tendy, role) =>
    firstFree(planOf(tendy, role), ledger(tendy))?.at ?? null;
  const isDefault: Models["isDefault"] = (garden, model) =>
    namesADefault(port.machine, port.entries(garden, setups()))(model);
  const blocked: Models["blocked"] = (tendy, role) => {
    const plan = planOf(tendy, role);
    return plan.routes.length ? null : unavailable(plan, role);
  };
  const providerStart: Models["providerStart"] = (tendy, role) =>
    startProvider(planOf(tendy, role), role, tendy);
  const choicesFor: Models["options"] = (garden, tendy, role) => {
    const pin = tendy === null ? null : activePin(tendy);
    const plan = planFor(garden, role, pin?.on ?? null);
    const now = ledger(tendy);
    const next = plan.routes.find((r) => isFree(now, accountOf(r)));
    return {
      providers: {
        connections: plan.connections,
        personal: plan.personal,
        defaults: plan.inherited,
        source: plan.source,
        matches: plan.matches,
        keys: publicKeys(setups()),
      },
      available: plan.providers.map(({ account, offers, why }) => ({
        account,
        models: offers.map((m) => m.id),
        reason:
          why ??
          (isFree(now, account)
            ? null
            : marksHolding(now.marks, account).some(
                  (m) => m.window === SIGNED_OUT,
                )
              ? "Signed out"
              : "Account limit"),
        until: isFree(now, account) ? null : knownEnd(freeAt(now, account)),
      })),
      next: next ? routePick(next) : null,
    };
  };
  const choiceForRoute: Models["choiceForRoute"] = (
    garden,
    role,
    route,
    by,
  ) => {
    const invalid = pickRefusal(garden, role, route, by);
    if (invalid) return { kind: "refused", refusal: invalid };
    const plan = planFor(garden, role, null);
    const connection = plan.connections.find((c) =>
      sameModelAccount(c.account, route),
    );
    const denied = (why: string) => ({
      kind: "refused" as const,
      refusal: refusal("denied", why),
    });
    if (!connection || !connection.lockable)
      return denied("This provider cannot be locked here.");
    const id = providerId(port.machine, connection);
    const required = plan.inherited.lock;
    if (required && id !== providerId(required.machine, required))
      return denied("The selected route is outside the locked provider.");
    const offer = connection.offers.find((m) => m.id === route.model);
    const model = offer
      ? modelIdentity(
          route.program,
          offer,
          plan.matches,
          providerId(port.machine, connection),
        )
      : route.model;
    return {
      kind: "choice",
      model,
      effort: route.effort,
      lock: {
        machine: port.machine,
        account: connection.account,
        instance: connection.instance,
      },
    };
  };
  const resolveSpawn: Models["resolveSpawn"] = (garden, role, chosen) => {
    const on =
      chosen?.on.kind === "route"
        ? choiceForRoute(garden, role, chosen.on.route, chosen.by)
        : (chosen?.on ?? null);
    if (on?.kind === "refused") return on;

    if (
      role === SAFETY_REVIEWER &&
      !port.defaults(garden).some((row) => row.role === role)
    )
      return {
        kind: "refused",
        refusal: refusal(
          "denied",
          "Choose a provider for the Safety reviewer.",
        ),
      };
    return startProvider(planFor(garden, role, on), role);
  };
  const heldWhy: Models["held"] = (garden, role) => {
    const spawn = resolveSpawn(garden, role, null);
    return spawn.kind === "refused" ? spawn.refusal.why : null;
  };
  const decide: Models["decide"] = (tendy, role, standing, event) =>
    providerDecision(planOf(tendy, role), standing.route, event, ledger(tendy));
  const heldOn = (
    tendy: TendyId,
    role: RoleId,
    on: Route,
  ): readonly HeldOn[] => {
    const garden = gardenOf(tendy);
    const now = ledger(tendy);
    const limited = (account: Account): Unfree => ({
      kind: "limited",
      until: untilOf(
        freeAt(now, account),
        marksOf(account).some((mark) => mark.window === SIGNED_OUT),
        accountShown(account, (program) => words.program(garden, program)),
      ),
    });
    const plan = planOf(tendy, role);
    return (plan.routes.length ? plan.routes : [on]).map((route) => ({
      route,
      why: plan.routes.length
        ? limited(accountOf(route))
        : { kind: "unserved" },
    }));
  };
  const steps = (
    tendy: TendyId,
    role: RoleId,
    on: Route | null,
  ): readonly Rung[] => {
    const now = ledger(tendy);
    const plan = planOf(tendy, role);
    return plan.routes.map((route) => ({
      route,
      state:
        on && sameRoute(route, on)
          ? "now"
          : isFree(now, accountOf(route))
            ? "free"
            : "spent",
      frees: isFree(now, route)
        ? null
        : knownEnd(freeAt(now, accountOf(route))),
    }));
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

  const pinWords = (on: PinnedOn): Json =>
    on.kind === "choice" ? (on.model ?? "provider") : "model";
  const pinOver = async (
    tendy: TendyId,
    role: RoleId,
    on: PinnedOn,
    by: Hand,
    over: (was: KeptTendy) => LaidOver | null,
    temporary = false,
  ): Promise<Answer> => {
    if (on.kind === "route") {
      const choice = choiceForRoute(gardenOf(tendy), role, on.route, by);
      if (choice.kind === "refused") return choice;
      on = choice;
    }
    if ((!on.model && !on.lock) || (!on.model && on.effort))
      return refused("invalid", "Choose a model or lock a provider.");
    const plan = planFor(gardenOf(tendy), role, on);
    const kept = allowedChoice(tendy);
    const allowed = kept && planFor(gardenOf(tendy), role, kept).personal;
    if (by.kind === "tendy" && allowed?.model && allowed.model !== on.model)
      return refused(
        "denied",
        "Only the person can replace their model choice.",
      );
    if (
      by.kind === "tendy" &&
      allowed?.lock &&
      !sameJson(allowed.lock, plan.pick.lock)
    )
      return refused(
        "denied",
        "Only the person can replace their provider lock.",
      );
    if (!plan.routes.length) return refused("denied", unavailable(plan, role));
    const at = now();
    await keep(tendy, (was) =>
      temporary
        ? { ...was, turn: { on, by, at } }
        : {
            ...was,
            turn: null,
            pin: { on, by, at },
            over: over(was),
          },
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
    if (was === null) return doneAll({ unpinned: null, by });
    await keep(tendy, (kept) => ({
      ...kept,
      pin: null,
      turn: null,
      over: null,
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

  const startsOn: Models["startsOn"] = (garden, role) => {
    if (
      role === SAFETY_REVIEWER &&
      !port.defaults(garden).some((row) => row.role === role)
    )
      return { kind: "unserved" };
    const start = resolveSpawn(garden, role, null);

    return start.kind === "route"
      ? { kind: "runs", program: start.route.program }
      : { kind: "refused", why: start.refusal.why };
  };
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

  const moved = async (
    tendy: TendyId,
    from: Route,
    to: Route,
    why: Why,
    picked: Pinned | null = activePin(tendy),
  ): Promise<boolean> => {
    let current = true;
    await keep(tendy, (was) => {
      current = sameJson(was.turn ?? was.pin, picked);
      return {
        ...was,
        landing: landingAfter(tendy, was.landing, from, to, why),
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

  const holdKey = async (
    of: Account,
    api: NonNullable<CredentialSetup["api"]>,
  ): Promise<Answer> => {
    await writer.commit(
      (doc) =>
        new Map<PartKey, Json | null>([
          [
            ACCOUNTS,
            accountsIn(doc).map(({ account, resets, ...rest }) =>
              sameAccount(account, of)
                ? { account, resets, api }
                : { account, resets, ...rest },
            ),
          ],
        ]),
    );
    return doneAll({ added: api.label, program: of.program });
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

  return {
    resolveSpawn,
    choiceForRoute,
    providerStart,
    canDeliver: (tendy, role, on, steering) => {
      const plan = planOf(tendy, role);
      const next = startProvider(plan, role, tendy);
      if (next.kind !== "route") return false;
      if (sameRoute(on, next.route)) return true;
      return (
        steering &&
        plan.pick.lock === null &&
        on.model === null &&
        on.credential.kind === "own" &&
        heldBy(next.route.credential).kind === "signIn" &&
        sameRoute(on, { ...next.route, credential: on.credential })
      );
    },
    blocked,
    isDefault,
    freeFrom,
    resumes: (tendy, role, on) =>
      planOf(tendy, role).routes.some((route) => sameRoute(route, on)),
    recovery: (tendy, role, on) =>
      providerRecovery(planOf(tendy, role), on, ledger(tendy)),
    initialChoice: (tendy, on, by) =>
      choiceParts(tendy, { ...NOTHING_KEPT, pin: { on, by, at: now() } }),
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
      await keep(tendy, (was) => (was.turn ? { ...was, turn: null } : was));
      return true;
    },
    options: choicesFor,
    startsOn,
    moved,
    land,
    retry,
    lastRetry: (tendy) => kept(tendy).retry,
    refusedOn: (tendy, refused, refusal) => {
      refusals.set(tendy, { account: refused, refusal });
    },
    limit,
    forget: async (tendy) => {
      refusals.delete(tendy);
      failedThisTurn.delete(tendy);
      await writer.commit(
        () => new Map<PartKey, Json | null>([[tendyKey(tendy), null]]),
      );
    },
    addAccount,
    holdKey,
    removeAccount,
    schedule,
    connections: setups,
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
  };
};
