import {
  isRecord,
  MODEL_DEFAULTS,
  REVIEWER_CHOICE,
  OWN_SIGN_IN,
  ProgramName,
  SAFETY_REVIEWER,
  type At,
  type Json,
  type ProviderChoice,
} from "../../../../packages/protocol/src/index";
import type { Change, Doc, PartKey } from "../state/index";

type Lock = NonNullable<ProviderChoice["lock"]>;
type ProgramEntry = { readonly name: string; readonly machine: string };
type ReviewerPlan = "restrict" | "auto" | "none" | { readonly lock: Lock };

const ACCOUNTS_KEY = "models/accounts" as PartKey;

const unavailable: ProviderChoice = {
  model: null,
  effort: null,
  lock: {
    machine: "unconfigured",
    instance: "retired",
    account: {
      program: ProgramName.spelled("choose-provider"),
      credential: OWN_SIGN_IN,
    },
  },
};

const widenScope = (item: Json): Json =>
  isRecord(item) && isRecord(item.on) && item.on.kind === "pool"
    ? { ...item, on: { kind: "everywhere" } }
    : item;

const isOwn = (value: unknown): boolean =>
  isRecord(value) && value.kind === "own";

const isDefaultTarget = (value: unknown): boolean =>
  isRecord(value) && value.kind === "default";

const isDefaultModelCard = (value: unknown): boolean =>
  isRecord(value) &&
  isDefaultTarget(value.target) &&
  (value.effort === null || value.effort === undefined);

const isDefaultAccountCard = (value: unknown): value is { program: string } =>
  isRecord(value) &&
  typeof value.program === "string" &&
  isOwn(value.credential) &&
  (value.serves === undefined ||
    (Array.isArray(value.serves) && value.serves.every(isDefaultTarget)));

const isLegacyItem = (
  value: unknown,
): value is Record<string, Json> & {
  kind: "accounts" | "models" | "fallbacks";
  applies: Record<string, Json>;
} =>
  isRecord(value) &&
  (value.kind === "accounts" ||
    value.kind === "models" ||
    value.kind === "fallbacks") &&
  isRecord(value.applies);

const isEverything = (applies: Record<string, Json>): boolean =>
  applies.kind === "everything";

const isReviewerOnly = (applies: Record<string, Json>): boolean =>
  applies.kind === "roles" &&
  Array.isArray(applies.roles) &&
  applies.roles.length === 1 &&
  applies.roles[0] === SAFETY_REVIEWER;

const itemPrograms = (
  items: readonly (Record<string, Json> & {
    kind: "accounts" | "models" | "fallbacks";
  })[],
): readonly string[] | null => {
  const programs: string[] = [];
  for (const item of items) {
    if (item.kind === "models") {
      if (!Array.isArray(item.cards) || !item.cards.every(isDefaultModelCard))
        return null;
      continue;
    }
    if (item.kind === "accounts") {
      if (!Array.isArray(item.cards) || !item.cards.every(isDefaultAccountCard))
        return null;
      for (const card of item.cards) programs.push(card.program);
      continue;
    }
    if (
      !Array.isArray(item.accounts) ||
      !item.accounts.every(isDefaultAccountCard) ||
      !Array.isArray(item.models) ||
      !item.models.every(isDefaultModelCard)
    )
      return null;
    for (const card of item.accounts) programs.push(card.program);
  }
  return programs;
};

const enabledProgramsIn = (value: unknown): readonly ProgramEntry[] => {
  if (!Array.isArray(value)) return [];
  const entries: ProgramEntry[] = [];
  for (const one of value) {
    if (
      isRecord(one) &&
      typeof one.name === "string" &&
      typeof one.machine === "string" &&
      one.on !== false
    )
      entries.push({ name: one.name, machine: one.machine });
  }
  return entries;
};

const classifyOrders = (
  orders: Json,
  enabledPrograms: readonly ProgramEntry[],
  hasAddedAccounts: boolean,
): {
  readonly general: "open" | "restrict";
  readonly reviewer: ReviewerPlan;
} => {
  if (!Array.isArray(orders))
    return { general: "restrict", reviewer: "restrict" };
  if (orders.length === 0) return { general: "open", reviewer: "none" };
  if (!orders.every(isLegacyItem))
    return { general: "restrict", reviewer: "restrict" };

  const reviewerItems = orders.filter((item) => isReviewerOnly(item.applies));
  const otherItems = orders.filter((item) => !isReviewerOnly(item.applies));

  let general: "open" | "restrict" = "restrict";
  if (otherItems.length === 0) {
    general = "open";
  } else if (
    !hasAddedAccounts &&
    enabledPrograms.length > 0 &&
    otherItems.every((item) => isEverything(item.applies))
  ) {
    const covered = itemPrograms(otherItems);
    if (
      covered !== null &&
      enabledPrograms.every((entry) => covered.includes(entry.name))
    )
      general = "open";
  }

  let reviewer: ReviewerPlan = "restrict";
  if (reviewerItems.length === 0) {
    if (
      otherItems.length > 0 &&
      otherItems.every((item) => isEverything(item.applies))
    )
      reviewer = general === "open" ? "auto" : "restrict";
    else reviewer = "none";
  } else {
    const covered = itemPrograms(reviewerItems);
    const unique = covered === null ? null : [...new Set(covered)];
    const only = unique?.length === 1 ? unique[0]! : null;
    const match =
      only === null
        ? null
        : (enabledPrograms.find((entry) => entry.name === only) ?? null);
    if (match !== null) {
      const parsed = ProgramName.parse(match.name);
      if (parsed.kind === "id")
        reviewer = {
          lock: {
            machine: match.machine,
            account: { program: parsed.id, credential: OWN_SIGN_IN },
            instance: null,
          },
        };
    }
  }

  return { general, reviewer };
};

function retiredSettings(
  data: Record<string, Json>,
  hasAddedAccounts: boolean,
) {
  const { "models.ladders": orders, ...rest } = data;
  const bans = rest["models.banned"];
  if (Array.isArray(bans) && bans.some((b) => widenScope(b) !== b))
    rest["models.banned"] = bans.map(widenScope);
  else if (orders === undefined) return null;
  if (orders !== undefined) {
    const { general, reviewer } = classifyOrders(
      orders,
      enabledProgramsIn(rest.programs),
      hasAddedAccounts,
    );
    if (general === "restrict")
      rest[MODEL_DEFAULTS] ??= [{ role: null, ...unavailable }];
    if (reviewer === "restrict") rest[REVIEWER_CHOICE] ??= unavailable;
    else if (reviewer === "auto")
      rest[REVIEWER_CHOICE] ??= { model: null, effort: null, lock: null };
    else if (typeof reviewer === "object")
      rest[REVIEWER_CHOICE] ??= {
        model: null,
        effort: null,
        lock: reviewer.lock,
      };
  }
  return rest;
}

export function retireOrders(doc: Doc, at: At): Change {
  const accounts = doc.part(ACCOUNTS_KEY);
  const hasAddedAccounts = Array.isArray(accounts) && accounts.length > 0;
  const changes = new Map<PartKey, Json | null>();
  for (const key of doc.keys()) {
    if (key === "settings/home" || key.startsWith("settings/gardens/")) {
      const data = doc.part(key);
      const next = isRecord(data)
        ? retiredSettings(data, hasAddedAccounts)
        : null;
      if (next) changes.set(key, next);
      continue;
    }
    if (!key.startsWith("models/tendies/")) continue;
    if (key.endsWith("/choices")) {
      changes.set(key, null);
      continue;
    }
    const data = doc.part(key);
    if (!isRecord(data) || "turn" in data) continue;
    const restricted =
      data.pin ||
      data.over ||
      data.wanted ||
      doc.part(`${key}/choices` as PartKey);
    const pin = restricted
      ? { on: { kind: "choice", ...unavailable }, by: { kind: "person" }, at }
      : null;
    changes.set(key, {
      pin,
      over: null,
      turn: null,
      retry: data.retry ?? null,
      landing: data.landing ?? null,
    });
  }
  return changes;
}
