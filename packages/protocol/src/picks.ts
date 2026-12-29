import { message, variants, type MessageOf } from "./message";
import {
  at,
  filledSince,
  flag,
  list,
  nullable,
  real,
  refined,
  shaped,
  struct,
  text,
  union,
  whole,
  words,
  type At,
  type Shaped,
} from "./decode";
import {
  Effort,
  LadderName,
  ModelId,
  ProgramName,
  RoleId,
  SettingId,
  TendyId,
} from "./ids";
import { modelBanCodec, type ModelBan } from "./model-match";

export type PickedCredential =
  | { readonly kind: "own" }
  | { readonly kind: "home"; readonly name: string }
  | { readonly kind: "tag"; readonly name: string };
export const pickedCredential = union<PickedCredential>({
  own: {},
  home: { name: text },
  tag: { name: text },
});

export const OWN_SIGN_IN: PickedCredential = { kind: "own" };

export const OWN_SIGN_IN_WORDS = "The machine's own sign-in";

export const CREDENTIAL_WORDS: Readonly<Record<"home" | "tag", string>> = {
  home: "account",
  tag: "key tag",
};

export const credentialWords = (credential: PickedCredential): string =>
  credential.kind === "own"
    ? OWN_SIGN_IN_WORDS
    : `${CREDENTIAL_WORDS[credential.kind]} ${credential.name}`;

export const accountNamed = (credential: PickedCredential): string | null => {
  if (credential.kind === "own") return null;
  return credential.kind === "home"
    ? credential.name
    : `${CREDENTIAL_WORDS.tag} ${credential.name}`;
};

export const standsOnWords = (credential: PickedCredential): string =>
  accountNamed(credential) ?? OWN_SIGN_IN_WORDS.toLowerCase();

export type Picked = {
  readonly program: ProgramName;
  readonly credential: PickedCredential;
  readonly model: ModelId | null;
  readonly effort: Effort | null;
};
export const picked = struct<Picked>({
  program: ProgramName,
  credential: pickedCredential,
  model: nullable(ModelId),
  effort: nullable(Effort),
});

export const sameCredential = (
  a: PickedCredential,
  b: PickedCredential,
): boolean =>
  a.kind === b.kind &&
  (a.kind === "own" || (b.kind !== "own" && a.name === b.name));

export const samePicked = (a: Picked, b: Picked): boolean =>
  a.program === b.program &&
  a.model === b.model &&
  a.effort === b.effort &&
  sameCredential(a.credential, b.credential);

export type PickAccount = MessageOf<typeof pickAccount>;
export const pickAccount = message({
  kind: words<"home" | "tag">(["home", "tag"]),
  name: text,
});

export type RecentModel = MessageOf<typeof recentModel>;
export const recentModel = message({
  program: ProgramName,
  model: ModelId,
});

export const RECENT_AT_MOST = 5;

export type MapCard = MessageOf<typeof mapCard>;
export const mapCard = message({
  program: ProgramName,
  credential: pickedCredential,
});

export const modelPreference = message({
  model: nullable(ModelId),
  effort: nullable(Effort),
});
export type ModelPreference = MessageOf<typeof modelPreference>;
export const providerLock = message({
  machine: text,
  account: mapCard,
  instance: nullable(text),
});
export type ProviderLock = MessageOf<typeof providerLock>;
export const providerChoiceFields = {
  model: nullable(ModelId),
  effort: nullable(Effort),
  lock: nullable(providerLock),
};
export const providerChoice = message(providerChoiceFields);
export type ProviderChoice = MessageOf<typeof providerChoice>;
export const modelDefault = message({
  role: nullable(RoleId),
  ...providerChoiceFields,
});
export type ModelDefault = MessageOf<typeof modelDefault>;
export const MODEL_DEFAULTS = SettingId.spelled("models.defaults");
export const orderFields = {
  accounts: nullable(list(mapCard)),
  models: nullable(list(modelPreference)),
};
export const modelOrder = message(orderFields);
export type ModelOrder = MessageOf<typeof modelOrder>;

const hostingPins = {
  ladder: { ladder: LadderName },
  model: {
    pool: nullable(LadderName),
    model: ModelId,
    effort: nullable(Effort),
  },
  route: { route: picked },
};

// The older hosting procedure exposes only the effective route of an order.
// The full order belongs to tendy.options and the stored pin.
export const hostingPin = variants(hostingPins);
export type HostingPin = MessageOf<typeof hostingPin>;
export const pinnedOn = variants({
  choice: providerChoiceFields,
  order: orderFields,
  ...hostingPins,
});
export type PinnedOn = MessageOf<typeof pinnedOn>;

export const pickedModelBan: Shaped<ModelBan<PickedCredential>> =
  modelBanCodec(pickedCredential);

export type ModelPrice = { readonly input: number; readonly output: number };

const amount = refined(real, (value) =>
  value >= 0 ? null : "a price is never below nothing",
);

export const modelPrice = struct<ModelPrice>({ input: amount, output: amount });

export type ModelOffer = MessageOf<typeof modelOffer>;
export const modelOffer = message({
  id: ModelId,
  name: text,
  efforts: list(Effort),
  defaultEffort: nullable(Effort),
  preferred: flag,
  route: nullable(text),
  price: nullable(modelPrice),
  context: nullable(whole),
  output: nullable(whole),
  reasoning: nullable(flag),
  images: nullable(flag),
});

export type KeptModels = {
  readonly listed: {
    readonly models: readonly ModelOffer[];
    readonly at: At;
  } | null;
  readonly failed: { readonly why: string; readonly at: At } | null;
};
export const keptModels = struct<KeptModels>({
  listed: nullable(struct({ models: list(modelOffer), at })),
  failed: nullable(struct({ why: text, at })),
});

export type PickEntry = MessageOf<typeof pickEntry>;
export const pickEntry = message({
  name: ProgramName,
  kind: text,
  shown: text,
  on: flag,
  models: nullable(keptModels),
  accounts: list(pickAccount),
});

export const REST: RoleId = RoleId.spelled("rest");

export type PickMap = MessageOf<typeof pickMap>;
export const pickMap = message({
  name: LadderName,
  cards: list(mapCard),
});

export type Pickable = {
  readonly entries: readonly PickEntry[];
  readonly ladders: readonly LadderName[];
  readonly maps: readonly PickMap[];
  readonly banned: readonly ModelId[];
  readonly bans?: readonly ModelBan[];
};
const BEFORE_BANS: Pick<Pickable, "maps" | "banned"> = { maps: [], banned: [] };
const basePickable = filledSince(
  BEFORE_BANS,
  struct<Omit<Pickable, "bans">>({
    entries: list(pickEntry),
    ladders: list(LadderName),
    maps: list(pickMap),
    banned: list(ModelId),
  }),
);
export const pickable: Shaped<Pickable> = shaped(
  {
    either: [
      basePickable.shape,
      { with: basePickable.shape, bans: list(pickedModelBan).shape },
    ],
  },
  (value, where, refuse) => {
    if (
      typeof value === "object" &&
      value !== null &&
      !Array.isArray(value) &&
      "bans" in value
    ) {
      const { bans, ...rest } = value as Record<string, unknown>;
      const base = basePickable.decode(rest, where, refuse);
      const decodedBans = list(pickedModelBan).decode(
        bans,
        `${where}.bans`,
        refuse,
      );
      return { ...base, bans: decodedBans };
    }
    return basePickable.decode(value, where, refuse);
  },
);

export const bannedPick = (
  banned: readonly ModelId[],
  offers: readonly ModelOffer[],
  model: ModelId | null,
): ModelId | null => {
  const picked = model ?? offers.find((offer) => offer.preferred)?.id ?? null;
  return picked !== null && banned.includes(picked) ? picked : null;
};

export type PicksOf = MessageOf<typeof picksOf>;
export const picksOf = variants({
  tendy: { tendy: TendyId },
  start: { parent: TendyId, role: RoleId, machine: text },
  garden: { garden: TendyId, machine: text },
});

export type ModelsAskedAgain = MessageOf<typeof modelsAskedAgain>;
export const modelsAskedAgain = message({
  of: picksOf,
  program: ProgramName,
});

export type ModelsAskAgain = MessageOf<typeof modelsAskAgain>;
export const modelsAskAgain = message({
  machine: text,
  garden: TendyId,
  program: ProgramName,
});

export const ASK_MODELS_AGAIN_SAYS =
  "Asks a program for its models again, now. Tend asks each program by itself once an hour, so call this when a model the person expects is missing from what settings.read lists under machines. machine, garden and program are the ones settings.read gives there. The answer is the ids of the models the program offers now, as models, or why it could not list them. settings.read gives the new list from then on.";

export type StartsOn = MessageOf<typeof startsOn>;
export const startsOn = variants({
  runs: { map: LadderName, program: ProgramName },
  none: { map: LadderName },
  refused: { map: LadderName, why: text },
  unserved: {},
});

export type StartsAsked = MessageOf<typeof startsAsked>;
export const startsAsked = message({
  parent: TendyId,
  role: RoleId,
  machine: text,
});
