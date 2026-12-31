import { message, variants, type MessageOf } from "./message";
import {
  at,
  eitherShape,
  isRecord,
  filledSince,
  flag,
  list,
  nullable,
  real,
  refined,
  shaped,
  shapeNamed,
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
  ModelId,
  ProgramName,
  RoleId,
  SettingId,
  TendyId,
} from "./ids";
import { heldBy, providerName, sameCredential } from "./sign-ins";
import { providerId } from "./provider-models";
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
  home: "provider",
  tag: "key",
};

export const accountNamed = (credential: PickedCredential): string | null => {
  const held = heldBy(credential);
  switch (held.kind) {
    case "program":
      return null;
    case "folder":
      return held.name;
    case "signIn":
      return providerName(held.provider);
    case "key":
      return "an API key";
    case "name":
      return `${CREDENTIAL_WORDS.tag} ${held.name}`;
  }
};

export const credentialWords = (credential: PickedCredential): string =>
  credential.kind === "home"
    ? `${CREDENTIAL_WORDS.home} ${credential.name}`
    : (accountNamed(credential) ?? OWN_SIGN_IN_WORDS);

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
export const mapCardFields = {
  program: ProgramName,
  credential: pickedCredential,
};
export const mapCard = message(mapCardFields);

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
const toggle = { ...flag, schema: { type: "boolean" } };
const routeParts = {
  model: nullable(ModelId),
  family: toggle,
  effort: nullable(Effort),
  nearest: toggle,
};
const modelRoute = message({ provider: text, ...routeParts });
const savedRoute = message({
  provider: shaped(
    eitherShape([text, providerLock]),
    (value, where, refuse) => {
      if (!isRecord(value)) return text.decode(value, where, refuse);
      const lock = providerLock.decode(value, where, refuse);
      const { machine, account, instance } = lock;
      if (
        !machine.trim() ||
        (instance !== null && !instance.trim()) ||
        (account.credential.kind !== "own" && !account.credential.name.trim())
      )
        return refuse(`${where}: Choose a provider on a machine.`);
      return providerId(machine, lock);
    },
  ),
  ...routeParts,
});
export type ModelRoute = MessageOf<typeof modelRoute>;
const routesOf = (row: Shaped<ModelRoute>) =>
  refined(list(row), (routes) => {
    if (!routes.length) return "Choose at least one route.";
    const seen = new Set<string>();
    for (const route of routes) {
      if (!route.provider.trim()) return "Choose a provider on a machine.";
      if (
        route.model === null &&
        (route.family || route.nearest || route.effort !== null)
      )
        return "A program default takes no family or effort.";
      const key = JSON.stringify(route);
      if (seen.has(key)) return "Choose each route once.";
      seen.add(key);
    }
    return null;
  });
export const modelRoutes = shapeNamed("model-routes", routesOf(modelRoute));
export const routeFields = { routes: modelRoutes };
const savedRouteFields = {
  routes: shapeNamed("saved-model-routes", routesOf(savedRoute)),
};
export const routeSchema = {
  type: "array",
  minItems: 1,
  items: modelRoute.schema,
};
export const choiceShape = <T, U>(legacy: Shaped<T>, ordered: Shaped<U>) =>
  shaped<T | U>(eitherShape([legacy, ordered]), (value, where, refuse) =>
    (isRecord(value) && "routes" in value ? ordered : legacy).decode(
      value,
      where,
      refuse,
    ),
  );
export const providerChoice = choiceShape(
  message(providerChoiceFields),
  message(savedRouteFields),
);
export type ProviderChoice = MessageOf<typeof providerChoice>;
export const modelDefault = choiceShape(
  message({ role: nullable(RoleId), ...providerChoiceFields }),
  message({ role: nullable(RoleId), ...savedRouteFields }),
);
export type ModelDefault = MessageOf<typeof modelDefault>;
export const REVIEWER_CHOICE = SettingId.spelled("gate.reviewer");
export const MODEL_DEFAULTS = SettingId.spelled("models.defaults");
export const pinnedOn = shapeNamed(
  "pinned-on",
  choiceShape(
    variants({ choice: providerChoiceFields, route: { route: picked } }),
    variants({ choice: savedRouteFields }),
  ),
);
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

export type Pickable = {
  readonly entries: readonly PickEntry[];
  readonly banned: readonly ModelId[];
  readonly bans?: readonly ModelBan[];
};
const BEFORE_BANS: Pick<Pickable, "banned"> = { banned: [] };
const basePickable = filledSince(
  BEFORE_BANS,
  struct<Omit<Pickable, "bans">>({
    entries: list(pickEntry),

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
  runs: { program: ProgramName },

  refused: { why: text },
  unserved: {},
});

export type StartsAsked = MessageOf<typeof startsAsked>;
export const startsAsked = message({
  parent: TendyId,
  role: RoleId,
  machine: text,
});
