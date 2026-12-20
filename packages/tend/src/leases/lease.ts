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

export type State<Connect extends Json> =
  | {
      readonly kind: "asked";
      readonly building: boolean;
      readonly since: number;
      readonly lookedAt: number;
      readonly toldStuck: boolean;
    }
  | {
      readonly kind: "ready";
      readonly connect: Connect;
      readonly counted: number | null;
    }
  | { readonly kind: "stopped"; readonly unusedFor: number }
  | { readonly kind: "failed"; readonly why: string; readonly resume: boolean }
  | {
      readonly kind: "leaving";
      readonly tried: number;
      readonly nextAt: number;
      readonly why: string | null;
    };

export type Leaving = Extract<State<Json>, { readonly kind: "leaving" }>;

export type Asking = {
  readonly who: "holder" | "gardener" | "person";
  readonly for: string;
  readonly at: number;
};

export type Lease<
  Spec extends Json,
  Connect extends Json,
  Built extends Json,
> = {
  readonly tendy: string;
  readonly spec: Spec;
  readonly wanted: string;
  readonly built: Built | null;
  readonly block: number | null;
  readonly workdir: string;
  readonly envFile: string | null;
  readonly usedAt: number;
  readonly touchedAt: number;
  readonly kept: boolean;
  readonly asking: Asking | null;
  readonly askedTimes: number;
  readonly sparedUntil: number;
  readonly state: State<Connect>;
};

export type Leases<
  Spec extends Json,
  Connect extends Json,
  Built extends Json,
> = { readonly [tendy: string]: Lease<Spec, Connect, Built> };

export type Waits = {
  readonly running: number;
  readonly kept: number;
  readonly ahead: number;
  readonly most: number;
};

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

export const MINUTE = 60_000;

const HOUR = 3_600_000;

export const LIVE_WAIT_MS = MINUTE;

const REMOVE_TRIES = 6;

const TRY_LIMIT_MS = 10 * MINUTE;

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

export const isBuilding = <S extends Json, C extends Json, B extends Json>(
  held: Lease<S, C, B>,
): boolean => held.state.kind === "asked" && held.state.building;

export const isRunning = <S extends Json, C extends Json, B extends Json>(
  held: Lease<S, C, B>,
): boolean => held.state.kind === "ready" || isBuilding(held);

export const runningBesides = <S extends Json, C extends Json, B extends Json>(
  leases: Leases<S, C, B>,
  tendy: string,
): number =>
  Object.values(leases).filter((one) => one.tendy !== tendy && isRunning(one))
    .length;

export const isWaiting = <S extends Json, C extends Json, B extends Json>(
  held: Lease<S, C, B>,
): held is Lease<S, C, B> & {
  readonly state: Extract<State<C>, { readonly kind: "asked" }>;
} => held.state.kind === "asked" && !held.state.building;

const sinceOf = <S extends Json, C extends Json, B extends Json>(
  held: Lease<S, C, B>,
): number =>
  held.state.kind === "asked" ? held.state.since : Number.MAX_SAFE_INTEGER;

const isAheadOf = <S extends Json, C extends Json, B extends Json>(
  one: Lease<S, C, B>,
  held: Lease<S, C, B>,
): boolean =>
  sinceOf(one) < sinceOf(held) ||
  (sinceOf(one) === sinceOf(held) && one.tendy < held.tendy);

const isLive = <S extends Json, C extends Json, B extends Json>(
  one: Lease<S, C, B>,
  now: number,
): boolean =>
  one.state.kind === "asked" && now - one.state.lookedAt <= LIVE_WAIT_MS;

export const aheadOf = <S extends Json, C extends Json, B extends Json>(
  leases: Leases<S, C, B>,
  held: Lease<S, C, B>,
  now: number,
): number =>
  Object.values(leases).filter(
    (one) =>
      one.tendy !== held.tendy &&
      isWaiting(one) &&
      isLive(one, now) &&
      isAheadOf(one, held),
  ).length;

export const hasRoom = <S extends Json, C extends Json, B extends Json>(
  leases: Leases<S, C, B>,
  held: Lease<S, C, B>,
  most: number,
  now: number,
): boolean =>
  runningBesides(leases, held.tendy) + aheadOf(leases, held, now) < most;

export const freeBlock = <S extends Json, C extends Json, B extends Json>(
  leases: Leases<S, C, B>,
  tendy: string,
  blocks: number,
  tried: readonly number[],
): number | null => {
  const held = new Set(
    Object.values(leases).flatMap((one) =>
      one.tendy === tendy || one.block === null ? [] : [one.block],
    ),
  );
  const free = Array.from({ length: blocks }, (_, block) => block).find(
    (block) => !held.has(block) && !tried.includes(block),
  );
  return free === undefined ? null : free;
};

export const durationWords = (ms: number): string =>
  ms >= HOUR
    ? `${Math.round(ms / HOUR)} h`
    : `${Math.max(1, Math.round(ms / MINUTE))} min`;

const waitAfter = (tried: number): number => MINUTE * 2 ** (tried - 1);

export const gaveUp = (state: Leaving): boolean =>
  state.tried >= REMOVE_TRIES && state.why !== null;

export const unremovedWords = (state: Leaving): string =>
  gaveUp(state)
    ? `could not be removed after ${state.tried} tries, so Tend stopped trying until it is released again: ${state.why}`
    : `could not be removed, and it is tried again in ${durationWords(waitAfter(state.tried))}: ${state.why}`;

export const asked = <S extends Json, C extends Json, B extends Json>(
  before: Lease<S, C, B> | null,
  ask: Ask<S>,
): Lease<S, C, B> => {
  const waiting: State<C> = {
    kind: "asked",
    building: false,
    since: ask.at,
    lookedAt: ask.at,
    toldStuck: false,
  };
  const fresh: Lease<S, C, B> = {
    tendy: ask.tendy,
    spec: ask.spec,
    wanted: ask.wanted,
    built: null,
    block: null,
    workdir: ask.workdir,
    envFile: null,
    usedAt: ask.at,
    touchedAt: ask.at,
    kept: false,
    asking: null,
    askedTimes: 0,
    sparedUntil: 0,
    state: waiting,
  };
  if (before === null) return fresh;
  if (before.state.kind === "leaving") return before;
  if (before.state.kind === "failed") {
    return {
      ...fresh,
      built: before.state.resume ? before.built : null,
      block: before.block,
      workdir: before.workdir,
      envFile: before.envFile,
      kept: before.kept,
    };
  }
  const same =
    before.wanted === ask.wanted &&
    JSON.stringify(before.spec) === JSON.stringify(ask.spec);
  if (same && before.state.kind === "stopped")
    return {
      ...before,
      usedAt: ask.at,
      touchedAt: ask.at,
      asking: null,
      state: waiting,
    };
  if (same) return before;
  const state: State<C> =
    before.state.kind === "asked" ? before.state : waiting;
  return {
    ...before,
    spec: ask.spec,
    wanted: ask.wanted,
    usedAt: ask.at,
    state,
  };
};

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
  const running = runningBesides(leases, held.tendy);
  const kept = Object.values(leases).filter(
    (one) => one.tendy !== held.tendy && isRunning(one) && one.kept,
  ).length;
  const ahead = aheadOf(leases, held, now);
  return {
    kind: "building",
    spec: held.spec,
    waits:
      !state.building && running + ahead >= most
        ? { running, kept, ahead, most }
        : null,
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
  [...candidates].sort(
    (left, right) =>
      left.touchedAt - right.touchedAt || left.tendy.localeCompare(right.tendy),
  )[0] ?? null;

const LEAVING: Leaving = { kind: "leaving", tried: 0, nextAt: 0, why: null };

export const dueToLeave = <S extends Json, C extends Json, B extends Json>(
  held: Lease<S, C, B>,
  now: number,
): boolean =>
  held.state.kind === "leaving" &&
  !gaveUp(held.state) &&
  held.state.nextAt <= now;

export const released = <S extends Json, C extends Json, B extends Json>(
  held: Lease<S, C, B>,
): Lease<S, C, B> =>
  held.state.kind === "leaving" && held.state.why === null
    ? held
    : { ...held, state: LEAVING };

export const claimedToLeave = <S extends Json, C extends Json, B extends Json>(
  held: Lease<S, C, B>,
  now: number,
): Lease<S, C, B> | null =>
  held.state.kind === "leaving" && dueToLeave(held, now)
    ? {
        ...held,
        state: {
          kind: "leaving",
          tried: held.state.tried + 1,
          nextAt: now + TRY_LIMIT_MS,
          why: null,
        },
      }
    : null;

export type Unremoved<S extends Json, C extends Json, B extends Json> = {
  readonly lease: Lease<S, C, B>;
  readonly words: string;
};

export const unremoved = <S extends Json, C extends Json, B extends Json>(
  held: Lease<S, C, B>,
  now: number,
  why: string,
): Unremoved<S, C, B> | null => {
  if (held.state.kind !== "leaving") return null;
  const state: Leaving = {
    ...held.state,
    nextAt: now + waitAfter(held.state.tried),
    why,
  };
  return { lease: { ...held, state }, words: unremovedWords(state) };
};
