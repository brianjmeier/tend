import {
  decodeWith,
  list,
  refined,
  nullable,
  sameJson,
  text,
  type Json,
} from "./decode";
import {
  ModelId,
  ProgramName,
  SettingId,
  type RoleId,
  type Effort,
} from "./ids";
import { message, type MessageOf } from "./message";
import type {
  ModelOffer,
  ModelRoute,
  PickedCredential,
  ProviderLock,
  MapCard,
  ProviderChoice,
  ModelDefault,
} from "./picks";
import type { ModelProvider } from "./model-choice";
import { markOf } from "./marked";
import { namesARegion, regionless } from "./served-by";
import { resolveEffort } from "./model-match";

export const providerId = (
  machine: string,
  {
    account: { program, credential },
    instance,
  }: { readonly account: MapCard; readonly instance: string | null },
) =>
  JSON.stringify([
    machine,
    program,
    credential.kind,
    credential.kind === "own" ? null : credential.name,
    instance,
  ]);

const ownListing = (provider: string): string => {
  const [machine, program]: readonly string[] = provider.startsWith("[")
    ? JSON.parse(provider)
    : [];
  return machine === undefined || program === undefined
    ? provider
    : JSON.stringify([machine, program, "own", null, null]);
};

export const MODEL_MATCHES = SettingId.spelled("models.matches");
export const modelMatch = message({
  program: ProgramName,
  provider: text,
  id: ModelId,
  evidence: text,
  model: nullable(ModelId),
});
export type ModelMatch = MessageOf<typeof modelMatch>;
export const readModelMatches = (value: Json) =>
  decodeWith(list(modelMatch), value);
const evidences = new WeakMap<ModelOffer, string>();
export const matchEvidence = (m: ModelOffer): string => {
  const known = evidences.get(m);
  if (known !== undefined) return known;
  const evidence = markOf([
    m.name,
    m.route,
    m.context,
    m.output,
    m.reasoning,
    m.images,
    [...m.efforts].sort(),
  ]);
  evidences.set(m, evidence);
  return evidence;
};

const claudeId = (family: string, major: string, minor?: string): ModelId =>
  ModelId.spelled(
    ["claude", family.toLowerCase(), major, ...(minor ? [minor] : [])].join(
      "-",
    ),
  );

export function releaseId(id: ModelId): ModelId {
  if (namesARegion(id)) return id;
  const anthropic =
    /^(?:(?:[^/]+\/)*anthropic\/)?claude-(opus|sonnet|haiku|fable)-(\d{1,2})(?:[.-](\d+))?$/i.exec(
      id,
    );
  if (anthropic) return claudeId(anthropic[1]!, anthropic[2]!, anthropic[3]);
  const openai =
    /^(?:[^/]+\/)*openai\/(gpt-\d+(?:\.\d+)?(?:-mini|-nano)?)$/i.exec(id);
  return openai ? ModelId.spelled(openai[1]!.toLowerCase()) : id;
}

const releaseServed = (id: ModelId): ModelId => {
  const plain = ModelId.spelled(regionless(id));
  const release = releaseId(plain);
  return release === plain ? id : release;
};

export function reportedIdentity(m: ModelOffer): ModelId {
  const alias =
    /^(?:claude )?(opus|sonnet|haiku|fable) (\d+)(?:\.(\d+))?$/i.exec(
      m.name.trim(),
    );
  if (alias && alias[1]!.toLowerCase() === m.id && m.route === null)
    return claudeId(alias[1]!, alias[2]!, alias[3]);
  return releaseId(m.id);
}

export const isProgramDefault = (m: ModelOffer): boolean =>
  m.preferred && m.id === "default";

export function compatibleAlias(offer: ModelOffer, target: ModelId): boolean {
  const identity = reportedIdentity(offer);
  if (
    identity === target ||
    identity === releaseServed(target) ||
    releaseServed(offer.id) === target
  )
    return true;
  if (
    identity !== offer.id ||
    /\d+[.-]\d+|\d{8}|\[|:latest|^(?:default|latest)$/.test(identity)
  )
    return false;
  const family =
    /(?:^|[\s/._-])(sonnet|opus|haiku|gpt|gemini)(?:$|[\s/._-])/i.exec(
      offer.id + " " + offer.name,
    );
  return (
    !family ||
    target.toLowerCase().split(/[-./]/).includes(family[1]!.toLowerCase())
  );
}

const namesItsProvider = (m: ModelOffer): boolean =>
  !!m.route && m.id.startsWith(m.route + "/");

export const listingOf = (provider: string, m: ModelOffer): string =>
  namesItsProvider(m) ? ownListing(provider) : provider;

const separates = new WeakMap<ModelOffer, Map<string, ModelId>>();
export const separateFrom = (listing: string, m: ModelOffer): ModelId => {
  const known = separates.get(m) ?? new Map<string, ModelId>();
  separates.set(m, known);
  const id =
    known.get(listing) ??
    ModelId.spelled("separate." + markOf([listing, m.id, matchEvidence(m)]));
  known.set(listing, id);
  return id;
};

const reviewOf = (
  program: ProgramName,
  m: ModelOffer,
  matches: readonly ModelMatch[],
  provider: string,
): ModelMatch | undefined => {
  const of = (listing: string) =>
    matches.find(
      (r) => r.provider === listing && r.program === program && r.id === m.id,
    );
  return of(provider) ?? of(listingOf(provider, m));
};

export function modelIdentity(
  program: ProgramName,
  m: ModelOffer,
  matches: readonly ModelMatch[] = [],
  provider: string = program,
): ModelId {
  const listing = listingOf(provider, m);
  const review = reviewOf(program, m, matches, provider);
  const pending = () =>
    ModelId.spelled("review." + markOf([listing, m.id, matchEvidence(m)]));
  if (review && review.evidence !== matchEvidence(m)) return pending();
  if (review?.model === null) return separateFrom(listing, m);
  if (review && compatibleAlias(m, review.model)) return review.model;
  const identity = reportedIdentity(m);
  if (
    identity === m.id &&
    (/(?:^|[./_-])(?:prod|latest|deployment|stable)(?:$|[./_-])/i.test(m.id) ||
      /^(opus|sonnet|haiku)$/i.test(m.id))
  )
    return pending();
  if (
    identity === m.id &&
    !namesItsProvider(m) &&
    !/(?:\d+[.-]\d+|\d{8}|^gpt-\d+(?:-mini|-nano)?$|^claude-[a-z]+-\d+$)/i.test(
      identity,
    )
  )
    return separateFrom(provider, m);
  return identity;
}

export type ProviderListing = {
  readonly program: ProgramName;
  readonly provider?: string;
  readonly models: readonly ModelOffer[];
};
export const providerListings = (
  providers: readonly ModelProvider[],
): readonly ProviderListing[] =>
  providers.map(({ program, id, offers }) => ({
    program,
    provider: id,
    models: offers,
  }));
export const namesProgramDefault = (
  listings: readonly ProviderListing[],
  model: ModelId,
): boolean =>
  listings.some(({ program, provider = program, models }) =>
    models.some(
      (m) => isProgramDefault(m) && separateFrom(provider, m) === model,
    ),
  );
export type ModelGroup = {
  readonly id: ModelId;
  readonly name: string;
  readonly efforts: readonly Effort[];
  readonly offers: readonly {
    program: ProgramName;
    provider: string;
    offer: ModelOffer;
  }[];
};

export function groupModels(
  listings: readonly ProviderListing[],
  matches: readonly ModelMatch[] = [],
): readonly ModelGroup[] {
  const rows = new Map<
    ModelId,
    {
      id: ModelId;
      name: string;
      efforts: Effort[];
      offers: { program: ProgramName; provider: string; offer: ModelOffer }[];
    }
  >();
  for (const { program, provider = program, models } of listings) {
    for (const offer of models) {
      if (isProgramDefault(offer)) continue;
      const id = modelIdentity(program, offer, matches, provider);
      if (id.startsWith("review.")) continue;
      const row = rows.get(id) ?? {
        id,
        name: offer.name,
        efforts: [],
        offers: [],
      };
      row.offers.push({ program, provider, offer });
      for (const effort of offer.efforts)
        if (!row.efforts.includes(effort)) row.efforts.push(effort);
      rows.set(id, row);
    }
  }
  return [...rows.values()];
}

export function answersTo(
  program: ProgramName,
  m: ModelOffer,
  matches: readonly ModelMatch[],
  provider: string,
): readonly ModelId[] {
  const identity = modelIdentity(program, m, matches, provider);
  if (identity.startsWith("review.")) return [];
  const served = releaseServed(m.id);
  const reviewed = reviewOf(program, m, matches, provider);
  return [
    identity,
    ...(namesItsProvider(m) ? [m.id] : []),
    separateFrom(listingOf(provider, m), m),
    separateFrom(provider, m),
    ...(reviewed || served === m.id ? [] : [served]),
  ];
}

export const groupOf = (
  groups: readonly ModelGroup[],
  model: ModelId | null,
  matches: readonly ModelMatch[],
): ModelGroup | null =>
  groups.find((group) => group.id === model) ??
  groups.find((group) =>
    group.offers.some(
      ({ program, provider, offer }) =>
        model !== null &&
        answersTo(program, offer, matches, provider).includes(model),
    ),
  ) ??
  null;

export function exactOffer(
  program: ProgramName,
  offers: readonly ModelOffer[],
  model: ModelId,
  effort: Effort | null,
  matches: readonly ModelMatch[] = [],
  provider: string = program,
): ModelOffer | null {
  const answering = offers
    .filter((m) => !effort || m.efforts.includes(effort))
    .map((m) => ({ m, names: answersTo(program, m, matches, provider) }))
    .filter(({ names }) => names.includes(model));
  const same = answering.filter(({ names }) => names[0] === model);
  return (
    (same.find(({ m }) => m.id === model) ?? same[0] ?? answering[0])?.m ?? null
  );
}

export const MODEL_FAMILIES = SettingId.spelled("models.families");
export const modelFamily = refined(
  message({ id: ModelId, name: text, members: list(text) }),
  (row) => {
    if (
      !row.name.trim() ||
      row.name !== row.name.trim() ||
      row.name.length > 80
    )
      return "Name the family in 1 to 80 characters.";
    if (!row.members.length) return "Add at least one model to the family.";
    if (new Set(row.members).size !== row.members.length)
      return "Choose each member once.";
    for (const id of row.members) {
      if (
        id === "*" ||
        id.split("*").length > 2 ||
        ModelId.parse(id.replace("*", "1")).kind !== "id"
      )
        return "Choose a model ID or a pattern with one * and some fixed text.";
    }
    return null;
  },
);
export type ModelFamily = MessageOf<typeof modelFamily>;
const modelFamilies = refined(list(modelFamily), (rows) =>
  new Set(rows.map((r) => r.id)).size !== rows.length ||
  new Set(rows.map((r) => r.name.toLowerCase())).size !== rows.length
    ? "Choose a different name and ID for each family."
    : null,
);
export const readModelFamilies = (value: Json) =>
  decodeWith(modelFamilies, value);
export const familyName = (families: readonly ModelFamily[], id: ModelId) =>
  families.find((f) => f.id === id)?.name ?? "Missing family: " + id;
export const chosenProvider = (choice: ProviderChoice) =>
  "routes" in choice
    ? choice.routes[0]!.provider
    : choice.lock
      ? providerId(choice.lock.machine, choice.lock)
      : null;
const collator = new Intl.Collator("en", { numeric: true });
const latestMatching = (pattern: string, ids: readonly ModelId[]) => {
  const [prefix, suffix] = pattern.split("*");
  return ids
    .filter(
      (id) =>
        !id.startsWith("separate.") &&
        !id.startsWith("review.") &&
        id.startsWith(prefix!) &&
        id.endsWith(suffix!) &&
        id.length >= pattern.length - 1,
    )
    .sort(
      (a, b) =>
        collator.compare(
          b.replace(/-20\d{6}$/, ""),
          a.replace(/-20\d{6}$/, ""),
        ) ||
        collator.compare(b, a) ||
        (a === b ? 0 : a < b ? -1 : 1),
    );
};
const familyIds = (identity: ModelId, offer: ModelOffer) => {
  if (identity.startsWith("review.") || identity.startsWith("separate."))
    return [identity];
  const release = releaseServed(identity);
  const listed = namesItsProvider(offer) ? offer.id : identity;
  return listed === release ? [release] : [listed, release];
};
const memberIds = (member: string, ids: readonly ModelId[]) =>
  member.includes("*")
    ? latestMatching(member, ids)
    : [ModelId.spelled(member)];
export function familyRows(
  rows: readonly ModelGroup[],
  families: readonly ModelFamily[],
): readonly ModelGroup[] {
  if (!families.length) return [];
  const listings = rows.flatMap((row) =>
    row.offers.map((listing) => ({
      listing,
      identity: row.id,
      names: familyIds(row.id, listing.offer),
    })),
  );
  const ids = [...new Set(listings.flatMap((l) => l.names))];
  return families.map(({ id, name, members }) => {
    const allowed = new Set(members.flatMap((m) => memberIds(m, ids)));
    const offers = listings.flatMap(({ identity, names, listing }) =>
      allowed.has(identity) || names.some((id) => allowed.has(id))
        ? [listing]
        : [],
    );
    return {
      id,
      name,
      offers,
      efforts: [...new Set(offers.flatMap(({ offer }) => offer.efforts))],
    };
  });
}

export const legacyLock = (pick: ProviderChoice | null) =>
  pick && "lock" in pick ? pick.lock : null;
export const firstModel = (choice: ProviderChoice) =>
  "routes" in choice ? choice.routes[0]!.model : choice.model;
export const hasModelChoice = (choice: ProviderChoice) =>
  "routes" in choice || choice.model !== null;
export const choiceOnly = (choice: ProviderChoice): ProviderChoice =>
  "routes" in choice
    ? { routes: choice.routes }
    : { model: choice.model, effort: choice.effort, lock: choice.lock };

type Request = Omit<ModelRoute, "provider"> & {
  readonly provider: string | null;
};
function requests(choice: ProviderChoice): readonly Request[] {
  return "routes" in choice
    ? choice.routes
    : [
        {
          provider: chosenProvider(choice),
          model: choice.model,
          effort: choice.effort,
          nearest: false,
          family: false,
        },
      ];
}

type OfferedBy<A extends PickedCredential> = Pick<
  ModelProvider,
  "id" | "program" | "instance" | "lockable" | "defaultAllowed" | "offers"
> & { readonly credential: A };
export function routeCandidates<A extends PickedCredential>(
  providers: readonly OfferedBy<A>[],
  choice: ProviderChoice,
  matches: readonly ModelMatch[],
  families: readonly ModelFamily[],
) {
  return requests(choice).flatMap((row, index) =>
    providers.flatMap((c) => {
      const provider = c.id;
      if (row.provider !== null && (!c.lockable || row.provider !== provider))
        return [];
      const route = (model: ModelId | null, effort: Effort | null) => ({
        index,
        provider,
        route: {
          program: c.program,
          credential: c.credential,
          model,
          effort,
          ...(c.instance ? { instance: c.instance } : {}),
        },
      });
      if (row.model === null)
        return c.defaultAllowed ? [route(null, null)] : [];
      const members = row.family
        ? (families.find((f) => f.id === row.model)?.members ?? [])
        : [row.model];
      const ids = members.some((m) => m.includes("*"))
        ? c.offers.flatMap((m) =>
            familyIds(modelIdentity(c.program, m, matches, provider), m),
          )
        : [];
      const seen = new Set<ModelId>();
      return members.flatMap((member) => {
        for (const id of memberIds(member, ids)) {
          const exact = exactOffer(
            c.program,
            c.offers,
            id,
            row.effort,
            matches,
            provider,
          );
          const offered =
            exact ??
            (row.nearest
              ? exactOffer(
                  c.program,
                  c.offers.filter((m) => m.efforts.length),
                  id,
                  null,
                  matches,
                  provider,
                )
              : null);
          if (!offered) continue;
          const effort = exact
            ? row.effort
            : resolveEffort(row.effort, offered);
          if (row.effort && (!effort || !offered.efforts.includes(effort)))
            continue;
          if (seen.has(offered.id)) return [];
          seen.add(offered.id);
          return [route(offered.id, effort)];
        }
        return [];
      });
    }),
  );
}
export function providerRoutes<A extends PickedCredential>(
  providers: readonly OfferedBy<A>[],
  choice: ProviderChoice,
  matches: readonly ModelMatch[],
  families: readonly ModelFamily[] = [],
) {
  return routeCandidates(providers, choice, matches, families).map(
    (hit) => hit.route,
  );
}
export const EMPTY_PROVIDER_CHOICE = {
  model: null,
  effort: null,
  lock: null,
};
export const AWAITS_A_CHOICE = {
  model: null,
  effort: null,
  lock: {
    machine: "unconfigured",
    instance: "retired",
    account: {
      program: ProgramName.spelled("choose-provider"),
      credential: { kind: "own" },
    },
  },
} satisfies ProviderChoice;

export const awaitsAChoice = (choice: ProviderChoice | null): boolean =>
  choice !== null &&
  "model" in choice &&
  choice.model === null &&
  standsIn(choice.lock);

const standsIn = (lock: ProviderLock | null): boolean =>
  sameJson(lock, AWAITS_A_CHOICE.lock);

const chosen = <C extends ProviderChoice>(choice: C, settled: boolean): C =>
  "lock" in choice &&
  standsIn(choice.lock) &&
  (settled || choice.model !== null)
    ? { ...choice, lock: null }
    : choice;

export const withoutStandIn = <C extends ProviderChoice>(choice: C): C =>
  chosen(choice, false);

export const providerSelection = (
  own: ProviderChoice | null,
  base: ProviderChoice,
): ProviderChoice => {
  if (!own) return choiceOnly(base);
  if ("routes" in own) return choiceOnly(own);
  if ("routes" in base) {
    if (!own.model && !own.lock) return choiceOnly(base);
    return choiceOnly(own);
  }
  const { model, effort } = own.model ? own : base;
  return withoutStandIn({ model, effort, lock: own.lock ?? base.lock });
};

export function providerDefaults(
  defaults: readonly ModelDefault[],
  role: RoleId | null,
) {
  const theirs = defaults.filter((d) => d.role === null || d.role === role);
  const settled = theirs.some((d) => !awaitsAChoice(d));
  const forScope = (scope: RoleId | null) =>
    defaults
      .filter((d) => d.role === scope)
      .map((d) => chosen(d, settled))
      .reduceRight<ProviderChoice>(
        (base, item) => providerSelection(item, base),
        EMPTY_PROVIDER_CHOICE,
      );
  const shared = forScope(null);
  const byRole = role ? forScope(role) : null;
  const waits = !settled && theirs.length > 0;
  return {
    settled,
    waits,
    personal: (own: ProviderChoice | null) => own && chosen(own, !waits),
    inherited: providerSelection(byRole, shared),
    source:
      byRole && hasModelChoice(byRole)
        ? ("role" as const)
        : hasModelChoice(shared)
          ? ("garden" as const)
          : ("home" as const),
  };
}
