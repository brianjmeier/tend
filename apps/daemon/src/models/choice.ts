import {
  offersChoice,
  connectionOffer,
  providerSelection,
  orderChange,
  sameModelAccount as same,
  type Answer,
  type Hand,
  type ModelOptions,
  type ModelPreference,
  type PickChange,
  type Pickable,
  type RoleId,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { done, refused } from "../../../../packages/tend/src/answers";
import type { Models } from "./index";
import type { Tendies } from "../tendies/index";

type Select = Extract<PickChange, { kind: "select" }>;

export function selection(change: Select, options: ModelOptions) {
  const { model, account, program, effort } = change;
  if (!model && !program && !account && !effort) return null;
  const current = options.order;
  const approved = options.approved ?? current;
  const accounts = (current.accounts ?? []).filter((a) =>
    approved.accounts?.some((b) => same(a, b)),
  );
  const chosen = accounts.filter(
    (a) =>
      (program === null || a.program === program) &&
      (account === null ||
        (a.credential.kind === "own" ? "own" : a.credential.name) === account),
  );
  if (account !== null && chosen.length > 1 && (program || account !== "own"))
    return null;
  const allowed = approved.models ?? [];
  const restricted = allowed.some((m) => m.model !== null);
  const view = options.providers;
  if (view && !view.legacy) {
    const current = providerSelection(view.personal, view.defaults);
    const requested = model ?? current.model;
    if (
      !requested ||
      (restricted && !allowed.some((r) => r.model === requested))
    )
      return null;
    const level =
      effort ?? (requested === current.model ? current.effort : null);
    const match = view.connections.find((connection) => {
      const a = connection.account;
      return (
        chosen.some((c) => same(c, a)) &&
        options.available.some((l) => same(l.account, a) && !l.reason) &&
        connectionOffer(
          connection,
          options.machine,
          { model: requested, effort: level, lock: current.lock },
          view.matches,
        )
      );
    });
    if (!match) return null;
    return {
      kind: "choice" as const,
      model: requested,
      effort: level,
      lock:
        !current.lock && (program || account)
          ? {
              machine: options.machine,
              account: match.account,
              instance: match.instance,
            }
          : (view.personal?.lock ?? null),
    };
  }
  const previous = (current.models ?? []).filter(
    (m) => !restricted || allowed.some((a) => a.model === m.model),
  );
  const requested =
    previous.find(
      (step) =>
        step.model === model && step.effort === effort && effort !== null,
    ) ?? previous.find((step) => step.model === model);
  if (model && restricted && !allowed.some((a) => a.model === model))
    return null;
  const steps: readonly ModelPreference[] = model
    ? [{ model, effort: effort ?? requested?.effort ?? null }]
    : previous.length
      ? previous
      : [{ model: null, effort: null }];
  for (const step of steps) {
    const first = { ...step, effort: effort ?? step.effort };
    const match = chosen.find((a) => {
      const live = options.available.find((x) => same(x.account, a));
      const entry = options.catalog.entries.find((e) => e.name === a.program);
      if (!live || !offersChoice(entry, live, first)) return false;
      const listed = entry?.models?.listed?.models ?? [];
      if (model && !requested && !live.models.includes(model)) return false;
      return (
        !effort ||
        listed.some(
          (m) =>
            (first.model === null ? m.preferred : m.id === first.model) &&
            m.efforts.includes(effort),
        )
      );
    });
    if (!match) continue;
    const reordered =
      program || account
        ? [match, ...accounts.filter((a) => !same(a, match))]
        : accounts;
    const models =
      model || effort || (step !== previous[0] && previous.length)
        ? [
            first,
            ...previous.filter(
              (m) =>
                m !== (model ? requested : step) &&
                (m.model !== first.model || m.effort !== first.effort),
            ),
          ]
        : previous;
    const changed = orderChange(
      { accounts: reordered, models },
      options.inherited,
    );
    // An explicit choice can already be first, e.g. when retrying after a fault.
    if (changed.kind === "order") return changed;
    return {
      kind: "order" as const,
      accounts: program || account ? reordered : null,
      models: model || effort ? models : null,
    };
  }
  return null;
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
    const options = p.models.options(garden, tendy, role, catalog);
    return {
      machine: p.machine,
      catalog,
      current: runsOn,
      custom: p.models.pinned(tendy) !== null,
      temporary: p.models.temporary(tendy),
      ...options,
      issue: p.issue(tendy),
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
      if (
        change.kind === "inherit" ||
        (change.kind === "select" && change.duration === "inherit")
      ) {
        if (
          change.kind === "select" &&
          (change.program || change.account || change.model || change.effort)
        )
          return refused(
            "invalid",
            "Leave the other choices empty to inherit.",
          );
        return by.kind === "tendy"
          ? p.roster.takeOff(tendy, by)
          : p.roster.unpin(tendy, by);
      }
      if (change.kind === "choice") {
        if (by.kind !== "person")
          return refused("denied", "Only the person changes a provider lock.");
        return p.roster.pin({ tendy, on: change }, by);
      }
      if (change.kind === "order" && by.kind !== "person")
        return refused("denied", "Only the person chooses a new order.");
      const on = change.kind === "order" ? change : selection(change, v);
      if (!on)
        return refused(
          "invalid",
          "No approved, available account matches that choice. Read tendy.options again.",
        );
      // A Gardener may change the preference, never the underlying permission.
      if (
        by.kind === "tendy" &&
        change.kind === "select" &&
        change.duration === "tendy"
      )
        return p.roster.layOver({ tendy, on }, by);
      return p.roster.pin(
        { tendy, on },
        by,
        change.kind === "select" && change.duration === "turn",
      );
    },
  };
}
