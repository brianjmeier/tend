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

export type PickAccount = {
  readonly kind: "home" | "tag";
  readonly name: string;
};
export const pickAccount = struct<PickAccount>({
  kind: words<"home" | "tag">(["home", "tag"]),
  name: text,
});

export type RecentModel = {
  readonly program: ProgramName;
  readonly model: ModelId;
};
export const recentModel = struct<RecentModel>({
  program: ProgramName,
  model: ModelId,
});

export const RECENT_AT_MOST = 5;

export type PinnedOn =
  | { readonly kind: "ladder"; readonly ladder: LadderName }
  | {
      readonly kind: "model";
      readonly pool: LadderName | null;
      readonly model: ModelId;
      readonly effort: Effort | null;
    }
  | { readonly kind: "route"; readonly route: Picked };
export const pinnedOn = union<PinnedOn>({
  ladder: { ladder: LadderName },
  model: {
    pool: nullable(LadderName),
    model: ModelId,
    effort: nullable(Effort),
  },
  route: { route: picked },
});

export const pickedModelBan: Shaped<ModelBan<PickedCredential>> =
  modelBanCodec(pickedCredential);

export type ModelPrice = { readonly input: number; readonly output: number };

const amount = refined(real, (value) =>
  value >= 0 ? null : "a price is never below nothing",
);

export const modelPrice = struct<ModelPrice>({ input: amount, output: amount });

export type ModelOffer = {
  readonly id: ModelId;
  readonly name: string;
  readonly efforts: readonly Effort[];
  readonly defaultEffort: Effort | null;
  readonly preferred: boolean;
  readonly route: string | null;
  readonly price: ModelPrice | null;
  readonly context: number | null;
  readonly output: number | null;
  readonly reasoning: boolean | null;
  readonly images: boolean | null;
};
export const modelOffer = struct<ModelOffer>({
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

export type PickEntry = {
  readonly name: ProgramName;
  readonly kind: string;
  readonly shown: string;
  readonly on: boolean;
  readonly models: KeptModels | null;
  readonly accounts: readonly PickAccount[];
};
export const pickEntry = struct<PickEntry>({
  name: ProgramName,
  kind: text,
  shown: text,
  on: flag,
  models: nullable(keptModels),
  accounts: list(pickAccount),
});

export const REST: RoleId = RoleId.spelled("rest");

export type MapCard = {
  readonly program: ProgramName;
  readonly credential: PickedCredential;
};
export const mapCard = struct<MapCard>({
  program: ProgramName,
  credential: pickedCredential,
});

export type PickMap = {
  readonly name: LadderName;
  readonly cards: readonly MapCard[];
};
export const pickMap = struct<PickMap>({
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

export type PicksOf =
  | { readonly kind: "tendy"; readonly tendy: TendyId }
  | {
      readonly kind: "start";
      readonly parent: TendyId;
      readonly role: RoleId;
      readonly machine: string;
    }
  | {
      readonly kind: "garden";
      readonly garden: TendyId;
      readonly machine: string;
    };
export const picksOf = union<PicksOf>({
  tendy: { tendy: TendyId },
  start: { parent: TendyId, role: RoleId, machine: text },
  garden: { garden: TendyId, machine: text },
});

export type ModelsAskedAgain = {
  readonly of: PicksOf;
  readonly program: ProgramName;
};
export const modelsAskedAgain = struct<ModelsAskedAgain>({
  of: picksOf,
  program: ProgramName,
});

export type ModelsAskAgain = {
  readonly machine: string;
  readonly garden: TendyId;
  readonly program: ProgramName;
};
export const modelsAskAgain = struct<ModelsAskAgain>({
  machine: text,
  garden: TendyId,
  program: ProgramName,
});

export const ASK_MODELS_AGAIN_SAYS =
  "Asks a program for its models again, now. Tend asks each program by itself once an hour, so call this when a model the person expects is missing from what settings.read lists under machines. machine, garden and program are the ones settings.read gives there. The answer is the ids of the models the program offers now, as models, or why it could not list them. settings.read gives the new list from then on.";

export type StartsOn =
  | {
      readonly kind: "runs";
      readonly map: LadderName;
      readonly program: ProgramName;
    }
  | { readonly kind: "none"; readonly map: LadderName }
  | { readonly kind: "refused"; readonly map: LadderName; readonly why: string }
  | { readonly kind: "unserved" };
export const startsOn = union<StartsOn>({
  runs: { map: LadderName, program: ProgramName },
  none: { map: LadderName },
  refused: { map: LadderName, why: text },
  unserved: {},
});

export type StartsAsked = {
  readonly parent: TendyId;
  readonly role: RoleId;
  readonly machine: string;
};
export const startsAsked = struct<StartsAsked>({
  parent: TendyId,
  role: RoleId,
  machine: text,
});
