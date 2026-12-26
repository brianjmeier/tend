import {
  filledSince,
  refined,
  struct,
  text,
  union,
  type Shaped,
  type Json,
} from "./decode";
import { Effort, LadderName, ModelId, ProgramName } from "./ids";
import { shortModel } from "./model-names";
import type { ModelOffer, PickedCredential } from "./picks";
import type { ModelTarget } from "./fallback-maps";

const EFFORT_SCALE = [
  "off",
  "none",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
] as const;

const FAMILY_ALIASES = ["opus", "sonnet", "haiku"] as const;

type FamilyAlias = (typeof FAMILY_ALIASES)[number];

const isFamilyAlias = (value: string): value is FamilyAlias =>
  (FAMILY_ALIASES as readonly string[]).includes(value);

const DATE_SUFFIX = /-(?:20\d{6}|20\d{2}-\d{2}-\d{2})$/;
const CONTEXT_BRACKET = /\[\d+[km]\]$/i;

export const canonicalModel = (id: string): string =>
  shortModel(id)
    .toLowerCase()
    .replace(CONTEXT_BRACKET, "")
    .replace(DATE_SUFFIX, "")
    .replace(/:latest$/i, "")
    .replace(/(\d)\.(?=\d)/g, "$1-")
    .trim();

const familyOf = (canonical: string): FamilyAlias | null => {
  if (isFamilyAlias(canonical)) return canonical;
  for (const family of FAMILY_ALIASES) {
    if (
      canonical.startsWith(`claude-${family}-`) ||
      canonical === `claude-${family}`
    )
      return family;
  }
  return null;
};

export const escapeRegex = (value: string): string =>
  value.replace(/[*.+?^${}()|[\]\\]/g, "\\$&");

const wildcardMatch = (pattern: string, candidate: string): boolean => {
  const regex = new RegExp(
    `^${pattern.split("*").map(escapeRegex).join(".*")}$`,
    "i",
  );
  return regex.test(candidate);
};

export const modelPatternMatches = (
  pattern: string,
  id: string,
  displayName: string | null,
): boolean => {
  const trimmed = pattern.trim();
  if (trimmed === "") return false;
  if (trimmed.includes("/")) return wildcardMatch(trimmed, id);
  if (wildcardMatch(trimmed, id)) return true;
  const canonPattern = canonicalModel(trimmed);
  const canonId = canonicalModel(id);
  if (wildcardMatch(canonPattern, canonId)) return true;
  if (isFamilyAlias(canonPattern) && familyOf(canonId) === canonPattern)
    return true;
  if (displayName !== null && wildcardMatch(trimmed, displayName)) return true;
  return false;
};

export type BanScope<C = PickedCredential> =
  | { readonly kind: "everywhere" }
  | { readonly kind: "pool"; readonly pool: LadderName }
  | { readonly kind: "program"; readonly program: ProgramName }
  | {
      readonly kind: "account";
      readonly program: ProgramName;
      readonly credential: C;
    };

export type ModelBan<C = PickedCredential> = {
  readonly model: string;
  readonly on: BanScope<C>;
};

export const EVERYWHERE_BAN: BanScope<never> = { kind: "everywhere" };

export const banScopeCodec = <C>(credential: Shaped<C>): Shaped<BanScope<C>> =>
  union<BanScope<C>>({
    everywhere: {},
    pool: { pool: LadderName },
    program: { program: ProgramName },
    account: { program: ProgramName, credential },
  });

const banPattern: Shaped<string> = refined(text, (value) => {
  const trimmed = value.trim();
  if (trimmed === "") return "a banned model pattern cannot be blank";
  if (/\s/.test(trimmed)) return "a banned model pattern cannot contain spaces";
  return null;
});

export const modelBanCodec = <C>(
  credential: Shaped<C>,
): Shaped<ModelBan<C>> => {
  const scope = banScopeCodec(credential);
  return filledSince(
    { on: EVERYWHERE_BAN },
    struct<ModelBan<C>>({ model: banPattern, on: scope }),
  );
};

const sameCred = (a: PickedCredential, b: PickedCredential): boolean =>
  a.kind === b.kind &&
  (a.kind === "own" || (b.kind !== "own" && a.name === b.name));

export type BanContext<C = PickedCredential> = {
  readonly pool: LadderName | null;
  readonly program: ProgramName;
  readonly credential: C;
};

export const banScopeMatches = <C extends PickedCredential>(
  scope: BanScope<C>,
  context: BanContext<C>,
): boolean => {
  if (scope.kind === "everywhere") return true;
  if (scope.kind === "pool")
    return context.pool !== null && context.pool === scope.pool;
  if (scope.kind === "program") return context.program === scope.program;
  return (
    context.program === scope.program &&
    sameCred(context.credential, scope.credential)
  );
};

export const isModelBanned = <C extends PickedCredential>(
  bans: readonly ModelBan<C>[],
  model: ModelId | null,
  offers: readonly ModelOffer[],
  context: BanContext<C>,
): ModelBan<C> | null => {
  const offer =
    model === null
      ? (offers.find((one) => one.preferred) ?? null)
      : (offers.find((one) => one.id === model) ?? null);
  const id = model ?? offer?.id ?? null;
  if (id === null) return null;
  const name = offer?.name ?? null;
  return (
    bans.find(
      (ban) =>
        banScopeMatches(ban.on, context) &&
        modelPatternMatches(ban.model, id, name),
    ) ?? null
  );
};

export const isGloballyBanned = (
  bans: readonly ModelBan[],
  id: string,
  displayName: string | null,
): boolean =>
  bans.some(
    (ban) =>
      ban.on.kind === "everywhere" &&
      modelPatternMatches(ban.model, id, displayName),
  );

export const resolveEffort = (
  requested: Effort | null,
  offer: ModelOffer | null,
): Effort | null => {
  if (requested === null || offer === null || offer.efforts.length === 0)
    return null;
  if (offer.efforts.includes(requested)) return requested;
  const wantedIndex = EFFORT_SCALE.indexOf(
    requested as (typeof EFFORT_SCALE)[number],
  );
  if (wantedIndex < 0) return offer.defaultEffort;
  let best: Effort | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const candidate of offer.efforts) {
    const candidateIndex = EFFORT_SCALE.indexOf(
      candidate as (typeof EFFORT_SCALE)[number],
    );
    if (candidateIndex < 0) continue;
    const distance = Math.abs(candidateIndex - wantedIndex);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = candidate;
    }
  }
  return best ?? offer.defaultEffort;
};

export type MatchedModel = {
  readonly model: ModelId | null;
  readonly effort: Effort | null;
  readonly offer: ModelOffer | null;
};

export const matchModelOffer = (
  target: ModelTarget,
  requestedEffort: Effort | null,
  offers: readonly ModelOffer[],
): MatchedModel | null => {
  if (target.kind === "default") {
    const preferred = offers.find((offer) => offer.preferred) ?? null;
    return {
      model: null,
      effort: resolveEffort(requestedEffort, preferred),
      offer: preferred,
    };
  }
  const wanted = target.model;
  const exact = offers.find((offer) => offer.id === wanted);
  if (exact !== undefined)
    return {
      model: exact.id,
      effort: resolveEffort(requestedEffort, exact),
      offer: exact,
    };

  const lower = wanted.toLowerCase();
  const caseInsensitive = offers.find(
    (offer) => offer.id.toLowerCase() === lower,
  );
  if (caseInsensitive !== undefined)
    return {
      model: caseInsensitive.id,
      effort: resolveEffort(requestedEffort, caseInsensitive),
      offer: caseInsensitive,
    };

  const wantedCanon = canonicalModel(wanted);
  const canonicalMatches = offers.filter(
    (offer) => canonicalModel(offer.id) === wantedCanon,
  );
  if (canonicalMatches.length > 0) {
    const chosen =
      canonicalMatches.find((offer) => offer.preferred) ?? canonicalMatches[0]!;
    return {
      model: chosen.id,
      effort: resolveEffort(requestedEffort, chosen),
      offer: chosen,
    };
  }

  const wantedFamily = familyOf(wantedCanon);
  if (wantedFamily !== null) {
    if (isFamilyAlias(wantedCanon)) {
      const familyMatches = offers.filter(
        (offer) => familyOf(canonicalModel(offer.id)) === wantedFamily,
      );
      if (familyMatches.length > 0) {
        const chosen =
          familyMatches.find((offer) => offer.preferred) ?? familyMatches[0]!;
        return {
          model: chosen.id,
          effort: resolveEffort(requestedEffort, chosen),
          offer: chosen,
        };
      }
    } else {
      const aliasOffer = offers.find(
        (offer) => canonicalModel(offer.id) === wantedFamily,
      );
      if (aliasOffer !== undefined)
        return {
          model: aliasOffer.id,
          effort: resolveEffort(requestedEffort, aliasOffer),
          offer: aliasOffer,
        };
    }
  }

  return null;
};

export const banScopeWords = (scope: BanScope): string => {
  if (scope.kind === "everywhere") return "everywhere";
  if (scope.kind === "pool") return `on pool ${scope.pool}`;
  if (scope.kind === "program") return `on ${scope.program}`;
  const cred =
    scope.credential.kind === "own" ? "own sign-in" : scope.credential.name;
  return `on ${scope.program} (${cred})`;
};

export const banJson = <C extends PickedCredential>(ban: ModelBan<C>): Json =>
  ban.on.kind === "everywhere"
    ? { model: ban.model }
    : { model: ban.model, on: ban.on as unknown as Json };
