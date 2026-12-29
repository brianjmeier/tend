import {
  beforeQuiet,
  beforeStalls,
  isRecord,
  type Json,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { ListenerId } from "../../../../packages/tend/src/ids";
import type {
  LastLook,
  ListenerHeld,
  ListenerSource,
} from "../../../../packages/tend/src/work";
import { stampOf } from "../../../../packages/world/src/index";
import { directKeysUnder, type Doc, type PartKey } from "../state/index";
import { partKey, unsegment } from "./stores";

export const LISTENERS_AT_MOST = 16;

export const LOOKS_AT_LEAST_MS = 1_000;

export const writtenPart = (tendy: TendyId, id: ListenerId): PartKey =>
  partKey(["listeners", "written", tendy, id]);

export const lookPart = (tendy: TendyId, id: ListenerId): PartKey =>
  partKey(["listeners", "looks", tendy, id]);

export const writtenRanPart = (tendy: TendyId, id: ListenerId): PartKey =>
  partKey(["listeners", "ran", tendy, "written", id]);

export const tendyStoreScope = (tendy: TendyId): readonly string[] => [
  "listeners",
  "store",
  tendy,
];

export type Failed = {
  readonly at: number;
  readonly what: string;
  readonly why: string;
};

export type Ran = {
  readonly looked: number | null;
  readonly acted: number | null;
  readonly failed: Failed | null;
  readonly looks: number;
};

const NOTHING_RAN: Ran = { looked: null, acted: null, failed: null, looks: 0 };

const instantIn = (value: Json | undefined): number | null =>
  typeof value === "number" ? value : null;

const failedIn = (value: Json | undefined): Failed | null => {
  if (
    value === undefined ||
    !isRecord(value) ||
    typeof value.at !== "number" ||
    typeof value.what !== "string" ||
    typeof value.why !== "string"
  )
    return null;
  return { at: value.at, what: value.what, why: value.why };
};

export const ranIn = (value: Json | null): Ran =>
  isRecord(value)
    ? {
        looked: instantIn(value.looked),
        acted: instantIn(value.acted),
        failed: failedIn(value.failed),
        looks: instantIn(value.looks) ?? 0,
      }
    : NOTHING_RAN;

export const ranJson = (ran: Ran): Json => ({
  looked: ran.looked,
  acted: ran.acted,
  failed: ran.failed,
  looks: ran.looks,
});

const lastOf = (ran: Ran): LastLook | null => {
  if (ran.looked === null) return null;
  const at = stampOf(ran.looked);
  if (ran.failed !== null && ran.failed.at >= ran.looked)
    return {
      answered: "threw",
      at,
      error: `${ran.failed.what}: ${ran.failed.why}`,
    };
  if (ran.acted !== null && ran.acted >= ran.looked)
    return { answered: "fired", at, thenRan: stampOf(ran.acted) };
  return { answered: "nothing", at };
};

const sourceOf = (id: string, kept: unknown): ListenerSource | null => {
  const parsed = ListenerId.parse(id);
  if (parsed.kind === "refused" || !isRecord(kept)) return null;
  const { every, when, then } = kept;
  if (
    typeof every !== "number" ||
    typeof when !== "string" ||
    typeof then !== "string"
  )
    return null;
  return { id: parsed.id, every, when, then };
};

export const STALLS_SINCE_SDK = 49;

export const QUIET_SINCE_SDK = 52;

export const stateAsWrittenFor =
  (sdk: number) =>
  (state: unknown): unknown => {
    if (sdk >= QUIET_SINCE_SDK) return state;
    return sdk >= STALLS_SINCE_SDK
      ? beforeQuiet(state)
      : beforeStalls(beforeQuiet(state));
  };

export const writtenForIn = (
  doc: Doc,
  tendy: TendyId,
  id: ListenerId,
): number => {
  const kept = doc.part(writtenPart(tendy, id));
  return isRecord(kept) && typeof kept.sdk === "number"
    ? kept.sdk
    : STALLS_SINCE_SDK - 1;
};

export const writtenBy = (
  doc: Doc,
  tendy: TendyId,
): readonly ListenerSource[] => {
  const prefix = `${partKey(["listeners", "written", tendy])}/`;
  const keys = directKeysUnder(doc, prefix);
  if (keys.length === 0) return [];
  const out: ListenerSource[] = [];
  for (const part of keys) {
    const source = sourceOf(
      unsegment(part.slice(prefix.length)),
      doc.part(part),
    );
    if (source !== null) out.push(source);
  }
  return out;
};

export const writtenHeld = (
  source: ListenerSource,
  ran: Ran,
  due: number | null,
  looking: boolean,
): ListenerHeld => ({
  ...source,
  looks: ran.looks,
  last: lastOf(ran),
  next: looking && due !== null ? stampOf(due + source.every) : null,
});
