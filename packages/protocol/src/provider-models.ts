import {
  decodeWith,
  list,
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
  MapCard,
  ProviderChoice,
  ModelDefault,
} from "./picks";
import type { ProviderConnection } from "./model-choice";
import { markOf } from "./marked";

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
export const matchEvidence = (m: ModelOffer) =>
  markOf([
    m.name,
    m.route,
    m.context,
    m.output,
    m.reasoning,
    m.images,
    [...m.efforts].sort(),
  ]);

export function releaseId(id: ModelId): ModelId {
  const anthropic =
    /^(?:(?:[^/]+\/)*anthropic\/)?claude-(opus|sonnet|haiku)-(\d+)[.-](\d+)$/i.exec(
      id,
    );
  if (anthropic)
    return ModelId.spelled(
      "claude-" +
        anthropic[1]!.toLowerCase() +
        "-" +
        anthropic[2] +
        "-" +
        anthropic[3],
    );
  const openai =
    /^(?:[^/]+\/)*openai\/(gpt-\d+(?:\.\d+)?(?:-mini|-nano)?)$/i.exec(id);
  return openai ? ModelId.spelled(openai[1]!.toLowerCase()) : id;
}

export function reportedIdentity(m: ModelOffer): ModelId {
  const alias = /^claude (opus|sonnet|haiku) (\d+)\.(\d+)$/i.exec(
    m.name.trim(),
  );
  if (alias && alias[1]!.toLowerCase() === m.id && m.route === null) {
    const id = ModelId.parse(
      "claude-" + m.id + "-" + alias[2] + "-" + alias[3],
    );
    if (id.kind === "id") return id.id;
  }
  return releaseId(m.id);
}

export function compatibleAlias(offer: ModelOffer, target: ModelId): boolean {
  const identity = reportedIdentity(offer);
  if (identity === target) return true;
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

export function modelIdentity(
  program: ProgramName,
  m: ModelOffer,
  matches: readonly ModelMatch[] = [],
  provider: string = program,
): ModelId {
  const review = matches.find(
    (r) => r.provider === provider && r.program === program && r.id === m.id,
  );
  const pending = () =>
    ModelId.spelled("review." + markOf([provider, m.id, matchEvidence(m)]));
  if (review && review.evidence !== matchEvidence(m)) return pending();
  if (review?.model === null)
    return ModelId.spelled(
      "separate." + markOf([provider, m.id, review.evidence]),
    );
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
    !/(?:\d+[.-]\d+|\d{8}|^gpt-\d+(?:-mini|-nano)?$)/i.test(identity)
  )
    return ModelId.spelled(
      "separate." + markOf([provider, m.id, matchEvidence(m)]),
    );
  return identity;
}

export type ProviderListing = {
  readonly program: ProgramName;
  readonly provider?: string;
  readonly models: readonly ModelOffer[];
};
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

export function exactOffer(
  program: ProgramName,
  offers: readonly ModelOffer[],
  model: ModelId,
  effort: Effort | null,
  matches: readonly ModelMatch[] = [],
  provider: string = program,
): ModelOffer | null {
  if (model.startsWith("review.")) return null;
  const match = (m: ModelOffer) =>
    modelIdentity(program, m, matches, provider) === model &&
    (!effort || m.efforts.includes(effort));
  return (
    offers.find((m) => m.id === model && match(m)) ?? offers.find(match) ?? null
  );
}

export function connectionOffer(
  connection: ProviderConnection,
  machine: string,
  pick: ProviderChoice,
  matches: readonly ModelMatch[],
): { model: ModelId | null; effort: Effort | null } | null {
  const id = providerId(machine, connection);
  if (
    pick.lock &&
    (!connection.lockable || id !== providerId(pick.lock.machine, pick.lock))
  )
    return null;
  if (!pick.model)
    return connection.defaultAllowed ? { model: null, effort: null } : null;
  const offered = exactOffer(
    connection.account.program,
    connection.offers,
    pick.model,
    pick.effort,
    matches,
    id,
  );
  return offered ? { model: offered.id, effort: pick.effort } : null;
}

export const EMPTY_PROVIDER_CHOICE: ProviderChoice = {
  model: null,
  effort: null,
  lock: null,
};
export const AWAITS_A_CHOICE: ProviderChoice = {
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
};

export const awaitsAChoice = (choice: ProviderChoice | null): boolean =>
  choice !== null && choice.model === null && standsIn(choice.lock);

const standsIn = (lock: ProviderChoice["lock"]): boolean =>
  sameJson(lock, AWAITS_A_CHOICE.lock);

export const withoutStandIn = <C extends ProviderChoice>(choice: C): C =>
  standsIn(choice.lock) && choice.model !== null
    ? { ...choice, lock: null }
    : choice;

const chosen = <C extends ProviderChoice>(choice: C, settled: boolean): C =>
  standsIn(choice.lock) && (settled || choice.model !== null)
    ? { ...choice, lock: null }
    : choice;

export const providerSelection = (
  own: ProviderChoice | null,
  base: ProviderChoice,
): ProviderChoice => {
  const model = own?.model ?? base.model;
  return chosen(
    {
      model,
      effort: own?.model ? own.effort : base.effort,
      lock: own?.lock ?? base.lock,
    },
    false,
  );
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
    source: byRole?.model
      ? ("role" as const)
      : shared.model
        ? ("garden" as const)
        : ("home" as const),
  };
}
