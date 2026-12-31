import type { Route } from "../../../../packages/programs/src/index";
import {
  accountNamed,
  providerId,
  groupModels,
  providerListings,
  providerLabel,
  chosenProvider,
  isProgramDefault,
  modelIdentity,
  matchEvidence,
  servedBy,
  type ProviderChoice,
  type KeyInfo,
  type MapCard,
  groupOf,
  providerRoutes,
  legacyLock,
  firstModel,
  providerSelection,
  sameModelAccount as same,
  type Answer,
  type Hand,
  type ModelOptions,
  type PickChange,
  type Pickable,
  type RoleId,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { done, refused } from "../../../../packages/tend/src/answers";
import type { Models } from "./index";
import type { Tendies } from "../tendies/index";

type Select = Extract<PickChange, { kind: "select" }>;

const namesOf = (
  { program, credential }: MapCard,
  keys: readonly KeyInfo[],
): readonly string[] =>
  credential.kind === "own"
    ? ["own"]
    : [
        credential.name,
        accountNamed(credential) ?? "",
        ...keys.flatMap((key) =>
          key.program === program && key.tag === credential.name
            ? [key.label]
            : [],
        ),
      ];

export function selection(change: Select, options: ModelOptions) {
  if ("routes" in change) {
    const { catalog, matches, families } = options.providers;
    const choice = { kind: "choice" as const, routes: change.routes };
    return providerRoutes(catalog, choice, matches, families).length
      ? choice
      : null;
  }
  const { model, account, program, effort } = change;
  if (!model && !program && !account && !effort) return null;
  const view = options.providers;
  const current = providerSelection(view.personal, view.defaults);
  const eligible = view.catalog.filter((c) => {
    if (c.reason) return false;
    if (program && c.program !== program) return false;
    if (account && !namesOf(c, view.keys).includes(account)) return false;
    return (!account && !program) || c.lockable;
  });
  const catalog = groupModels(providerListings(eligible), view.matches);
  const aliases = model
    ? catalog.filter((row) => row.offers.some((o) => o.offer.id === model))
    : [];
  const requested = model
    ? (catalog.find((row) => row.id === model)?.id ??
      (aliases.length === 1 ? aliases[0]!.id : null) ??
      (groupOf(catalog, model, view.matches) ? model : null))
    : firstModel(current);
  if (model && !requested) return null;
  if (!requested && !account && !program) return null;
  if ("routes" in current && !model) {
    if (program || account || !effort) return null;
    return {
      kind: "choice" as const,
      routes: current.routes.map((r, i) => (i === 0 ? { ...r, effort } : r)),
    };
  }
  const level =
    effort ??
    ("model" in current && requested === current.model ? current.effort : null);
  if (!requested && level) return null;
  const choice = { model: requested, effort: level };
  const required = legacyLock(view.defaults);
  const route = providerRoutes(
    eligible,
    {
      ...choice,
      lock: required ?? (program || account ? null : legacyLock(view.personal)),
    },
    view.matches,
  )[0];
  const match = route && eligible.find((c) => same(c, route));
  if (!match) return null;
  const lock =
    !required && (program || account)
      ? {
          machine: options.machine,
          account: { program: match.program, credential: match.credential },
          instance: match.instance,
        }
      : legacyLock(view.personal);
  return { kind: "choice" as const, ...choice, lock };
}

export function offeredProviders(options: ModelOptions) {
  return options.providers.catalog.map((p) => ({
    id: p.id,
    program: p.program,
    name: providerLabel(options, p).via,
    billing: p.billing,
    lockable: p.lockable,
    defaultAllowed: p.defaultAllowed,
    reason: p.reason,
    until: p.until,
    models: p.offers
      .filter((m) => !isProgramDefault(m))
      .map((m) => ({
        id: modelIdentity(p.program, m, options.providers.matches, p.id),
        name: m.name,
        servedBy: servedBy(m.id),
        efforts: m.efforts,
        offer: m.id,
        evidence: matchEvidence(m),
      })),
  }));
}

function forTool(options: ModelOptions, live: Route | null) {
  const { machine, custom, temporary, issue, providers, current, next } =
    options;
  const choice = (pick: ProviderChoice | null) =>
    !pick || "routes" in pick || !pick.lock
      ? pick
      : {
          model: pick.model,
          effort: pick.effort,
          provider: chosenProvider(pick),
        };
  const route = (
    on: ModelOptions["current"] | ModelOptions["next"],
    provider: string | null,
  ) => {
    if (!on) return null;
    const { credential: _, ...rest } = on;
    return { ...rest, provider };
  };
  return {
    machine,
    custom,
    temporary,
    issue,
    current: route(
      current,
      live &&
        providerId(machine, { account: live, instance: live.instance ?? null }),
    ),
    next: route(
      next,
      next && (providers.catalog.find((p) => same(p, next))?.id ?? null),
    ),
    providers: {
      catalog: offeredProviders(options).filter((p) => p.lockable),
      personal: choice(providers.personal),
      defaults: choice(providers.defaults),
      families: providers.families,
      source: providers.source,
    },
  };
}

export type ModelPorts = {
  readonly machine: string;
  readonly models: Models;
  readonly live: (tendy: TendyId) => Route | null;
  readonly roster: Pick<Tendies, "hosting" | "pin" | "unpin">;
  readonly catalog: (garden: TendyId, role: RoleId | null) => Pickable;
  readonly standing: (tendy: TendyId) => TendyId;
  readonly above: (tendy: TendyId) => readonly TendyId[];
  readonly issue: (tendy: TendyId) => string | null;
};

export function modelChoices(p: ModelPorts) {
  const read = (tendy: TendyId, by: Hand): ModelOptions | Answer => {
    if (
      by.kind !== "person" &&
      (by.kind !== "tendy" ||
        (by.tendy !== tendy && !p.above(tendy).includes(by.tendy)))
    )
      return refused("denied", "Choose a Tendy in your own garden.");
    const found = p.roster.hosting(tendy);
    if (found.kind !== "hosting")
      return { kind: "refused", refusal: found.refusal };
    const { role, runsOn } = found.hosting;
    const garden = p.standing(tendy);
    const catalog = p.catalog(garden, role);
    const options = p.models.options(garden, tendy, role);
    return {
      machine: p.machine,
      catalog,
      current: found.hosting.alive ? runsOn : null,
      custom: p.models.pinned(tendy) !== null,
      temporary: p.models.temporary(tendy),
      ...options,
      issue: p.models.blocked(tendy, role) ?? p.issue(tendy),
    };
  };
  return {
    options: (tendy: TendyId, by: Hand): Answer => {
      const v = read(tendy, by);
      return "kind" in v
        ? v
        : done("options", by.kind === "tendy" ? forTool(v, p.live(tendy)) : v);
    },
    pick: async (
      tendy: TendyId,
      change: PickChange,
      by: Hand,
    ): Promise<Answer> => {
      if (by.kind === "tendy" && tendy === by.tendy)
        return refused(
          "denied",
          "Choose a Tendy below you. You cannot change your own program.",
        );
      const v = read(tendy, by);
      if ("kind" in v) return v;
      if (change.kind === "choice")
        return p.roster.pin({ tendy, on: change }, by);
      if (change.kind === "inherit") return p.roster.unpin(tendy, by);
      if (change.duration === "inherit")
        return "routes" in change ||
          change.program ||
          change.account ||
          change.model ||
          change.effort
          ? refused("invalid", "Leave the other choices empty to inherit.")
          : p.roster.unpin(tendy, by);
      const on = selection(change, v);
      return on
        ? p.roster.pin({ tendy, on }, by, change.duration === "turn")
        : refused(
            "invalid",
            "No approved, available provider matches that choice. Read tendy.options again.",
          );
    },
  };
}
