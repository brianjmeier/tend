import {
  isRecord,
  MODEL_DEFAULTS,
  REVIEWER_CHOICE,
  OWN_SIGN_IN,
  ProgramName,
  type At,
  type Json,
  type ProviderChoice,
} from "../../../../packages/protocol/src/index";
import type { Change, Doc, PartKey } from "../state/index";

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
function retiredSettings(data: Record<string, Json>) {
  const { "models.ladders": orders, ...rest } = data;
  const bans = rest["models.banned"];
  if (Array.isArray(bans) && bans.some((b) => widenScope(b) !== b))
    rest["models.banned"] = bans.map(widenScope);
  else if (orders === undefined) return null;
  if (orders !== undefined) {
    rest[MODEL_DEFAULTS] ??= [{ role: null, ...unavailable }];
    rest[REVIEWER_CHOICE] ??= unavailable;
  }
  return rest;
}

export function retireOrders(doc: Doc, at: At): Change {
  const changes = new Map<PartKey, Json | null>();
  for (const key of doc.keys()) {
    if (key === "settings/home" || key.startsWith("settings/gardens/")) {
      const data = doc.part(key);
      const next = isRecord(data) ? retiredSettings(data) : null;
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
