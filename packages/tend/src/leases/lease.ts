import {
  capacity,
  failedRemoval,
  gaveUp,
  hasRoom as roomAvailable,
  isRunning,
  requested,
  waitAfter,
  type Asking,
  type LeaseFields,
  type Leaving,
  type State,
  type Waits,
} from "leasehold/managed";
import { leastRecentlyUsed, MINUTE } from "leasehold/policy";
import {
  decodeWith,
  filledSince,
  flag,
  isRecord,
  nullable,
  struct,
  text,
  whole,
  words,
  type Decoder,
  type Json,
} from "../../../protocol/src/index";

export {
  claimedToLeave,
  dueToLeave,
  freeBlock,
  gaveUp,
  isBuilding,
  isRunning,
  isWaiting,
  released,
  type Asking,
  type Leaving,
  type State,
  type Waits,
} from "leasehold/managed";
export { LIVE_WAIT_MS, MINUTE } from "leasehold/policy";

export type Lease<
  Spec extends Json,
  Connect extends Json,
  Built extends Json,
> = LeaseFields<Connect, Built> & {
  readonly tendy: string;
  readonly spec: Spec;
};

export type Leases<
  Spec extends Json,
  Connect extends Json,
  Built extends Json,
> = { readonly [tendy: string]: Lease<Spec, Connect, Built> };

export type Held<Spec extends Json, Connect extends Json> =
  | { readonly kind: "none" }
  | {
      readonly kind: "building";
      readonly spec: Spec;
      readonly waits: Waits | null;
    }
  | { readonly kind: "ready"; readonly spec: Spec; readonly connect: Connect }
  | {
      readonly kind: "stopped";
      readonly spec: Spec;
      readonly unusedFor: number;
    }
  | { readonly kind: "failed"; readonly spec: Spec; readonly why: string }
  | { readonly kind: "leaving"; readonly spec: Spec };

export type Ask<Spec extends Json> = {
  readonly tendy: string;
  readonly spec: Spec;
  readonly wanted: string;
  readonly workdir: string;
  readonly at: number;
};

const HOUR = 3_600_000;

const kinded = <T extends { readonly kind: string }>(variants: {
  readonly [K in T["kind"]]: Decoder<Extract<T, { readonly kind: K }>>;
}): Decoder<T> => ({
  decode: (value, where, refuse) => {
    const kind = isRecord(value) ? value.kind : undefined;
    const variant =
      typeof kind === "string" && Object.hasOwn(variants, kind)
        ? variants[kind as T["kind"]]
        : undefined;
    if (variant === undefined)
      return refuse(
        `${where}.kind is none of ${Object.keys(variants).join(", ")}`,
      );
    return variant.decode(value, where, refuse);
  },
});

export const leaseDecoderOf = <
  Spec extends Json,
  Connect extends Json,
  Built extends Json,
>(
  specDecoder: Decoder<Spec>,
  connectDecoder: Decoder<Connect>,
  builtDecoder: Decoder<Built>,
): Decoder<Lease<Spec, Connect, Built>> => {
  const stateCodec = kinded<State<Connect>>({
    asked: filledSince(
      { since: 0, lookedAt: 0, toldStuck: false },
      struct({
        kind: words(["asked"]),
        building: flag,
        since: whole,
        lookedAt: whole,
        toldStuck: flag,
      }),
    ),
    ready: struct({
      kind: words(["ready"]),
      connect: connectDecoder,
      counted: nullable(whole),
    }),
    stopped: struct({ kind: words(["stopped"]), unusedFor: whole }),
    failed: filledSince(
      { resume: false },
      struct({ kind: words(["failed"]), why: text, resume: flag }),
    ),
    leaving: filledSince(
      { tried: 0, nextAt: 0, why: null },
      struct({
        kind: words(["leaving"]),
        tried: whole,
        nextAt: whole,
        why: nullable(text),
      }),
    ),
  });
  return filledSince(
    {
      kept: false,
      touchedAt: 0,
      asking: null,
      askedTimes: 0,
      sparedUntil: 0,
      envFile: null,
    },
    struct<Lease<Spec, Connect, Built>>({
      tendy: text,
      spec: specDecoder,
      wanted: text,
      built: nullable(builtDecoder),
      block: nullable(whole),
      workdir: text,
      envFile: nullable(text),
      usedAt: whole,
      touchedAt: whole,
      kept: flag,
      asking: nullable(
        struct<Asking>({
          who: words(["holder", "gardener", "person"]),
          for: text,
          at: whole,
        }),
      ),
      askedTimes: whole,
      sparedUntil: whole,
      state: stateCodec,
    }),
  );
};

export const leasesOf = <
  Spec extends Json,
  Connect extends Json,
  Built extends Json,
>(
  kept: Json | null,
  decoder: Decoder<Lease<Spec, Connect, Built>>,
): Leases<Spec, Connect, Built> =>
  isRecord(kept)
    ? Object.fromEntries(
        Object.entries(kept).flatMap(([tendy, value]) => {
          const read = decodeWith(decoder, value);
          return read.kind === "decoded" ? [[tendy, read.value] as const] : [];
        }),
      )
    : {};

export const asJson = <
  Spec extends Json,
  Connect extends Json,
  Built extends Json,
>(
  leases: Leases<Spec, Connect, Built>,
): Json => JSON.parse(JSON.stringify(leases)) as Json;

export const withLease = <
  Spec extends Json,
  Connect extends Json,
  Built extends Json,
>(
  leases: Leases<Spec, Connect, Built>,
  tendy: string,
  lease: Lease<Spec, Connect, Built>,
): Leases<Spec, Connect, Built> => ({ ...leases, [tendy]: lease });

export const withoutLease = <
  Spec extends Json,
  Connect extends Json,
  Built extends Json,
>(
  leases: Leases<Spec, Connect, Built>,
  tendy: string,
): Leases<Spec, Connect, Built> =>
  Object.fromEntries(Object.entries(leases).filter(([key]) => key !== tendy));

export const runningBesides = <S extends Json, C extends Json, B extends Json>(
  leases: Leases<S, C, B>,
  tendy: string,
): number =>
  Object.values(leases).filter((one) => one.tendy !== tendy && isRunning(one))
    .length;

export const aheadOf = <S extends Json, C extends Json, B extends Json>(
  leases: Leases<S, C, B>,
  held: Lease<S, C, B>,
  now: number,
): number => capacity(leases, held.tendy, held, 0, now).ahead;

export const hasRoom = <S extends Json, C extends Json, B extends Json>(
  leases: Leases<S, C, B>,
  held: Lease<S, C, B>,
  most: number,
  now: number,
): boolean => roomAvailable(capacity(leases, held.tendy, held, most, now));

export const durationWords = (ms: number): string =>
  ms >= HOUR
    ? `${Math.round(ms / HOUR)} h`
    : `${Math.max(1, Math.round(ms / MINUTE))} min`;

export const unremovedWords = (state: Leaving): string =>
  gaveUp(state)
    ? `could not be removed after ${state.tried} tries, so Tend stopped trying until it is released again: ${state.why}`
    : `could not be removed, and it is tried again in ${durationWords(waitAfter(state.tried))}: ${state.why}`;

export const asked = <S extends Json, C extends Json, B extends Json>(
  before: Lease<S, C, B> | null,
  ask: Ask<S>,
): Lease<S, C, B> =>
  requested<{ readonly tendy: string; readonly spec: S }, C, B>(
    before,
    { tendy: ask.tendy, spec: ask.spec },
    ask,
    JSON.stringify(before?.spec) === JSON.stringify(ask.spec),
  );

export const heldOf = <S extends Json, C extends Json, B extends Json>(
  held: Lease<S, C, B> | null,
  leases: Leases<S, C, B>,
  most: number,
  now: number,
): Held<S, C> => {
  if (held === null) return { kind: "none" };
  const state = held.state;
  if (state.kind === "ready")
    return { kind: "ready", spec: held.spec, connect: state.connect };
  if (state.kind === "stopped")
    return { kind: "stopped", spec: held.spec, unusedFor: state.unusedFor };
  if (state.kind === "failed")
    return { kind: "failed", spec: held.spec, why: state.why };
  if (state.kind === "leaving")
    return gaveUp(state)
      ? { kind: "failed", spec: held.spec, why: `it ${unremovedWords(state)}` }
      : { kind: "leaving", spec: held.spec };
  const waits = capacity(leases, held.tendy, held, most, now);
  return {
    kind: "building",
    spec: held.spec,
    waits: state.building || roomAvailable(waits) ? null : waits,
  };
};

export const heldWords = <S extends Json, C extends Json>(
  held: Held<S, C>,
): string => {
  if (held.kind === "none") return "none";
  if (held.kind === "ready") return "ready";
  if (held.kind === "stopped")
    return `stopped after ${durationWords(held.unusedFor)} unused`;
  if (held.kind === "leaving") return "leaving";
  if (held.kind === "failed") return `failed: ${held.why}`;
  if (held.waits === null) return "starting";
  const { running, kept, ahead, most } = held.waits;
  const keptNote = kept === 0 ? "" : `, ${kept} kept`;
  const line = ahead === 0 ? "next in line" : `${ahead} ahead`;
  return `waiting (${running} of ${most} running${keptNote}; ${line})`;
};

export const nextToAsk = <S extends Json, C extends Json, B extends Json>(
  candidates: readonly Lease<S, C, B>[],
): Lease<S, C, B> | null =>
  leastRecentlyUsed(
    candidates,
    (one) => one.touchedAt,
    (one) => one.tendy,
  );

export type Unremoved<S extends Json, C extends Json, B extends Json> = {
  readonly lease: Lease<S, C, B>;
  readonly words: string;
};

export const unremoved = <S extends Json, C extends Json, B extends Json>(
  held: Lease<S, C, B>,
  now: number,
  why: string,
): Unremoved<S, C, B> | null => {
  const lease = failedRemoval(held, now, why);
  return lease === null ? null : { lease, words: unremovedWords(lease.state) };
};
