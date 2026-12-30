import {
  accountNamed,
  groupModels,
  type KeyInfo,
  type MapCard,
  groupOf,
  providerId,
  connectionOffer,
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
  const { model, account, program, effort } = change;
  if (!model && !program && !account && !effort) return null;
  const view = options.providers;
  const current = providerSelection(view.personal, view.defaults);
  const eligible = view.connections.filter((c) => {
    const a = c.account;
    if (program && a.program !== program) return false;
    if (account && !namesOf(a, view.keys).includes(account)) return false;
    if ((account || program) && !c.lockable) return false;
    return options.available.some((l) => same(l.account, a) && !l.reason);
  });
  const catalog = groupModels(
    eligible.map((c) => ({
      program: c.account.program,
      provider: providerId(options.machine, c),
      models: c.offers,
    })),
    view.matches,
  );
  const aliases = model
    ? catalog.filter((row) => row.offers.some((o) => o.offer.id === model))
    : [];
  const requested = model
    ? (catalog.find((row) => row.id === model)?.id ??
      (aliases.length === 1 ? aliases[0]!.id : null) ??
      (groupOf(catalog, model, view.matches) ? model : null))
    : current.model;
  if (model && !requested) return null;
  if (!requested && !account && !program) return null;
  const level = effort ?? (requested === current.model ? current.effort : null);
  if (!requested && level) return null;
  const match = eligible.find((c) =>
    connectionOffer(
      c,
      options.machine,
      { model: requested, effort: level, lock: current.lock },
      view.matches,
    ),
  );
  if (!match) return null;
  const lock =
    !current.lock && (program || account)
      ? {
          machine: options.machine,
          account: match.account,
          instance: match.instance,
        }
      : (view.personal?.lock ?? null);
  return { kind: "choice" as const, model: requested, effort: level, lock };
}

export type ModelPorts = {
  readonly machine: string;
  readonly models: Models;
  readonly roster: Pick<
    Tendies,
    "hosting" | "pin" | "unpin" | "layOver" | "takeOff"
  >;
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
      current: runsOn,
      custom: p.models.pinned(tendy) !== null,
      temporary: p.models.temporary(tendy),
      ...options,
      issue: p.models.blocked(tendy, role) ?? p.issue(tendy),
    };
  };
  type Assignment = Extract<PickChange, { kind: "choice" }>;
  const controls = (tendy: TendyId, by: Hand) => {
    const pin = (on: Assignment) => p.roster.pin({ tendy, on }, by);
    const turn = (on: Assignment) => p.roster.pin({ tendy, on }, by, true);
    return by.kind === "person"
      ? {
          inherit: () => p.roster.unpin(tendy, by),
          choice: pin,
          tendy: pin,
          turn,
        }
      : {
          inherit: () => p.roster.takeOff(tendy, by),
          choice: () =>
            refused("denied", "Only the person changes a provider lock."),
          tendy: (on: Assignment) => p.roster.layOver({ tendy, on }, by),
          turn,
        };
  };
  return {
    options: (tendy: TendyId, by: Hand): Answer => {
      const v = read(tendy, by);
      return "kind" in v ? v : done("options", v);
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
      const apply = controls(tendy, by);
      if (change.kind === "choice") return apply.choice(change);
      if (change.kind === "inherit") return apply.inherit();
      if (change.duration === "inherit")
        return change.program || change.account || change.model || change.effort
          ? refused("invalid", "Leave the other choices empty to inherit.")
          : apply.inherit();
      const on = selection(change, v);
      return on
        ? apply[change.duration](on)
        : refused(
            "invalid",
            "No approved, available account matches that choice. Read tendy.options again.",
          );
    },
  };
}
