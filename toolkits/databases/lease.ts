import {
  decodedOr,
  decodeWith,
  factKey,
  filledSince,
  flag,
  isRecord,
  list,
  nullable,
  standingOf,
  standingWords,
  struct,
  text,
  whole,
  words,
  type Decoder,
  type Fact,
  type Json,
  type Seen,
  type Standing,
} from "tend";

import {
  BLOCKS,
  NEEDS,
  type Connect,
  type Missing,
  type Needs,
} from "./supabase";

type Admission = { readonly login: string; readonly attempts: number };

export type Built = {
  readonly admission: Admission | null;
  readonly apiSeed: string | null;
  readonly login: string | null;
  readonly digest: string;
  readonly needs: Needs;
  readonly seeded: readonly string[] | null;
};

export type Checkout = {
  readonly envFile: string | null;
  readonly seeded: readonly string[] | null;
};

export type State =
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

type Leaving = Extract<State, { readonly kind: "leaving" }>;

export type Asking = {
  readonly who: "holder" | "gardener" | "person";
  readonly for: string;
  readonly at: number;
};

export type Lease = {
  readonly tendy: string;
  readonly needs: Needs;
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
  readonly state: State;
};

export type Leases = { readonly [tendy: string]: Lease };

export type Waits = {
  readonly running: number;
  readonly kept: number;
  readonly ahead: number;
  readonly most: number;
};

export type Held =
  | { readonly kind: "none" }
  | {
      readonly kind: "building";
      readonly needs: Needs;
      readonly waits: Waits | null;
    }
  | {
      readonly kind: "ready";
      readonly needs: Needs;
      readonly connect: Connect;
      readonly checkout: Checkout;
    }
  | {
      readonly kind: "stopped";
      readonly needs: Needs;
      readonly unusedFor: number;
    }
  | { readonly kind: "failed"; readonly needs: Needs; readonly why: string }
  | { readonly kind: "leaving"; readonly needs: Needs };

export type Ask = {
  readonly tendy: string;
  readonly needs: Needs;
  readonly wanted: string;
  readonly workdir: string;
  readonly at: number;
};

const needs = words<Needs>(NEEDS);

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

const dbOnly = struct<Extract<Connect, { readonly needs: "db" }>>({
  needs: words(["db"]),
  dbUrl: text,
});

const withApi = struct<Extract<Connect, { readonly needs: "auth" | "full" }>>({
  needs: words(["auth", "full"]),
  dbUrl: text,
  apiUrl: text,
  anonKey: text,
  serviceRoleKey: text,
});

const connectCodec: Decoder<Connect> = {
  decode: (value, where, refuse) =>
    (value as { readonly needs?: unknown } | null)?.needs === "db"
      ? dbOnly.decode(value, where, refuse)
      : withApi.decode(value, where, refuse),
};

const state = kinded<State>({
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
    connect: connectCodec,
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

const builtCodec = filledSince(
  { admission: null, apiSeed: null, login: null },
  struct<Built>({
    admission: nullable(struct<Admission>({ login: text, attempts: whole })),
    apiSeed: nullable(text),
    login: nullable(text),
    digest: text,
    needs,
    seeded: nullable(list(text)),
  }),
);

const leaseStruct = struct<Lease>({
  tendy: text,
  needs,
  wanted: text,
  built: nullable(builtCodec),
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
  state,
});

const lease: Decoder<Lease> = filledSince(
  { kept: false, touchedAt: 0, asking: null, askedTimes: 0, sparedUntil: 0 },
  leaseStruct,
);

const UNREAD =
  "its record was written by another version of Tend and could not be read, so its database is left as it is until it is released";

const UNKNOWN_DIGEST = "";

const unreadOf = (value: unknown): Lease | null => {
  if (!isRecord(value)) return null;
  const tendy = decodedOr(nullable(text), value.tendy ?? null, null);
  const kind = decodedOr(nullable(needs), value.needs ?? null, null);
  const workdir = decodedOr(nullable(text), value.workdir ?? null, null);
  if (tendy === null || kind === null || workdir === null) return null;
  const built =
    value.built === null || value.built === undefined
      ? null
      : decodedOr(builtCodec, value.built, {
          admission: null,
          apiSeed: null,
          login: null,
          digest: UNKNOWN_DIGEST,
          needs: kind,
          seeded: null,
        });
  return {
    tendy,
    needs: kind,
    wanted: UNKNOWN_DIGEST,
    built,
    block: decodedOr(nullable(whole), value.block ?? null, null),
    workdir,
    envFile: decodedOr(nullable(text), value.envFile ?? null, null),
    usedAt: 0,
    touchedAt: 0,
    kept: false,
    asking: null,
    askedTimes: 0,
    sparedUntil: 0,
    state: { kind: "failed", why: UNREAD, resume: false },
  };
};

const readLease = (value: unknown): Lease | null => {
  const read = decodeWith(lease, value);
  if (read.kind !== "decoded") return unreadOf(value);
  const held = read.value;
  // Before the resume flag, only a watcher failure kept both a build and its block.
  if (
    held.state.kind === "failed" &&
    held.built !== null &&
    held.block !== null &&
    isRecord(value) &&
    isRecord(value.state) &&
    !Object.hasOwn(value.state, "resume")
  ) {
    return { ...held, state: { ...held.state, resume: true } };
  }
  return held;
};

export const leasesOf = (kept: Json | null): Leases =>
  isRecord(kept)
    ? Object.fromEntries(
        Object.entries(kept).flatMap(([tendy, value]) => {
          const one = readLease(value);
          return one === null ? [] : [[tendy, one] as const];
        }),
      )
    : {};

export const asJson = (leases: Leases): Json =>
  JSON.parse(JSON.stringify(leases)) as Json;

export const isBuilding = (held: Lease): boolean =>
  held.state.kind === "asked" && held.state.building;

const retainsSlot = (held: Lease): boolean =>
  held.built?.admission != null &&
  (held.state.kind === "leaving" ||
    (held.state.kind === "failed" && held.state.resume));

export const isRunning = (held: Lease): boolean =>
  held.state.kind === "ready" || isBuilding(held) || retainsSlot(held);

export const runningBesides = (leases: Leases, tendy: string): number =>
  Object.values(leases).filter((one) => one.tendy !== tendy && isRunning(one))
    .length;

export const isWaiting = (
  held: Lease,
): held is Lease & {
  readonly state: Extract<State, { readonly kind: "asked" }>;
} => held.state.kind === "asked" && !held.state.building;

const sinceOf = (held: Lease): number =>
  held.state.kind === "asked" ? held.state.since : Number.MAX_SAFE_INTEGER;

const isAheadOf = (one: Lease, held: Lease): boolean =>
  sinceOf(one) < sinceOf(held) ||
  (sinceOf(one) === sinceOf(held) && one.tendy < held.tendy);

export const MINUTE = 60_000;

export const LIVE_WAIT_MS = MINUTE;

const isLive = (one: Lease, now: number): boolean =>
  one.state.kind === "asked" && now - one.state.lookedAt <= LIVE_WAIT_MS;

export const aheadOf = (leases: Leases, held: Lease, now: number): number =>
  Object.values(leases).filter(
    (one) =>
      one.tendy !== held.tendy &&
      isWaiting(one) &&
      isLive(one, now) &&
      isAheadOf(one, held),
  ).length;

const ROOM_SOURCE = "databases.leases";

type Room = { readonly standing: Standing; readonly waits: Waits };

const FREE: Standing = { kind: "free" };

const roomFact = (held: Lease): Fact => ({
  source: ROOM_SOURCE,
  key: held.tendy,
  generation: String(sinceOf(held)),
});

// What an asked lease waits for before it builds is room. The leases are the observation, read where this toolkit keeps them: the build, the ask for room and the row all decide from this one standing.
export const roomOf = (
  leases: Leases,
  held: Lease,
  most: number,
  now: number,
): Room => {
  const running = runningBesides(leases, held.tendy);
  const waits: Waits = {
    running,
    kept: Object.values(leases).filter(
      (one) => one.tendy !== held.tendy && isRunning(one) && one.kept,
    ).length,
    ahead: aheadOf(leases, held, now),
    most,
  };
  if (!isWaiting(held)) return { standing: FREE, waits };
  const fact = roomFact(held);
  const seen: Seen =
    waits.running + waits.ahead < most
      ? { kind: "met", at: now }
      : {
          kind: "pending",
          at: now,
          resume: { kind: "look", every: LIVE_WAIT_MS },
        };
  return {
    standing: standingOf(
      [{ fact, waitsFor: roomWords(waits) }],
      new Map([[factKey(fact), seen]]),
      now,
      Number.POSITIVE_INFINITY,
    ),
    waits,
  };
};

export const roomLine = (room: Room, now: number): string | null =>
  standingWords(room.standing, now)[0] ?? null;

export const freeBlock = (
  leases: Leases,
  tendy: string,
  tried: readonly number[],
): number | null => {
  const held = new Set(
    Object.values(leases).flatMap((one) =>
      one.tendy === tendy || one.block === null ? [] : [one.block],
    ),
  );
  const free = Array.from({ length: BLOCKS }, (_, block) => block).find(
    (block) => !held.has(block) && !tried.includes(block),
  );
  return free === undefined ? null : free;
};

export const sameBuild = (built: Built | null, held: Lease): boolean =>
  built !== null && built.digest === held.wanted && built.needs === held.needs;

export const asked = (before: Lease | null, ask: Ask): Lease => {
  const waiting: State = {
    kind: "asked",
    building: false,
    since: ask.at,
    lookedAt: ask.at,
    toldStuck: false,
  };
  const fresh: Lease = {
    tendy: ask.tendy,
    needs: ask.needs,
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
    const retained = before.state.resume ? before.built : null;
    const built = retained?.admission
      ? { ...retained, admission: { ...retained.admission, attempts: 0 } }
      : retained;
    return {
      ...fresh,
      built,
      block: before.block,
      workdir: before.workdir,
      envFile: before.envFile,
      kept: before.kept,
      state: { ...waiting, building: retainsSlot(before) },
    };
  }
  const same = before.wanted === ask.wanted && before.needs === ask.needs;
  if (same && before.state.kind === "stopped")
    return {
      ...before,
      usedAt: ask.at,
      touchedAt: ask.at,
      asking: null,
      state: waiting,
    };
  if (same) return before;
  const state: State = before.state.kind === "asked" ? before.state : waiting;
  return {
    ...before,
    needs: ask.needs,
    wanted: ask.wanted,
    usedAt: ask.at,
    state,
  };
};

export const heldOf = (
  held: Lease | null,
  leases: Leases,
  most: number,
  now: number,
): Held => {
  if (held === null) return { kind: "none" };
  const state = held.state;
  if (state.kind === "ready")
    return {
      kind: "ready",
      needs: held.needs,
      connect: state.connect,
      checkout: { envFile: held.envFile, seeded: held.built?.seeded ?? null },
    };
  if (state.kind === "stopped")
    return { kind: "stopped", needs: held.needs, unusedFor: state.unusedFor };
  if (state.kind === "failed")
    return { kind: "failed", needs: held.needs, why: state.why };
  if (state.kind === "leaving")
    return gaveUp(state)
      ? {
          kind: "failed",
          needs: held.needs,
          why: `it ${unremovedWords(state)}`,
        }
      : { kind: "leaving", needs: held.needs };
  const room = roomOf(leases, held, most, now);
  return {
    kind: "building",
    needs: held.needs,
    waits: room.standing.kind === "waits" ? room.waits : null,
  };
};

export const nextToAsk = (candidates: readonly Lease[]): Lease | null =>
  [...candidates].sort(
    (left, right) =>
      left.touchedAt - right.touchedAt || left.tendy.localeCompare(right.tendy),
  )[0] ?? null;

const HOUR = 3_600_000;

export const durationWords = (ms: number): string =>
  ms >= HOUR
    ? `${Math.round(ms / HOUR)} h`
    : `${Math.max(1, Math.round(ms / MINUTE))} min`;

const LEAVING: Leaving = { kind: "leaving", tried: 0, nextAt: 0, why: null };

const REMOVE_TRIES = 6;

const TRY_LIMIT_MS = 10 * MINUTE;

const waitAfter = (tried: number): number => MINUTE * 2 ** (tried - 1);

const gaveUp = (state: Leaving): boolean =>
  state.tried >= REMOVE_TRIES && state.why !== null;

const unremovedWords = (state: Leaving): string =>
  gaveUp(state)
    ? `could not be removed after ${state.tried} tries, so Tend stopped trying until it is released again: ${state.why}`
    : `could not be removed, and it is tried again in ${durationWords(waitAfter(state.tried))}: ${state.why}`;

export const dueToLeave = (held: Lease, now: number): boolean =>
  held.state.kind === "leaving" &&
  !gaveUp(held.state) &&
  held.state.nextAt <= now;

export const released = (held: Lease): Lease =>
  held.state.kind === "leaving" && held.state.why === null
    ? held
    : { ...held, state: LEAVING };

export const claimedToLeave = (held: Lease, now: number): Lease | null =>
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

export type Unremoved = { readonly lease: Lease; readonly words: string };

export const unremoved = (
  held: Lease,
  now: number,
  why: string,
): Unremoved | null => {
  if (held.state.kind !== "leaving") return null;
  const state: Leaving = {
    ...held.state,
    nextAt: now + waitAfter(held.state.tried),
    why,
  };
  return { lease: { ...held, state }, words: unremovedWords(state) };
};

const roomWords = (waits: Waits): string => {
  const running = `room: ${waits.running} of ${waits.most} are running`;
  const kept =
    waits.kept === 0 ? running : `${running}, ${waits.kept} of them kept`;
  return waits.ahead === 0
    ? kept
    : `${kept}, ${waits.ahead} waiting ahead of it`;
};

export const heldWords = (held: Held, waiting: string | null): string => {
  if (held.kind === "none") return "no database";
  if (held.kind === "building") return waiting ?? "being built";
  if (held.kind === "ready") return "ready";
  if (held.kind === "stopped")
    return `stopped after ${durationWords(held.unusedFor)} unused`;
  if (held.kind === "failed") return held.why;
  return "being removed";
};

const NEEDS_WORDS: { readonly [N in Needs]: string } = {
  db: "database only",
  auth: "database, API and sign-in",
  full: "database, API, sign-in and realtime",
};

export const needsWords = (needs: Needs): string => NEEDS_WORDS[needs];

export const connectWords = (connect: Connect): string => {
  if (connect.needs === "db") return `Database: ${connect.dbUrl}`;
  return [
    `Database: ${connect.dbUrl}`,
    `API: ${connect.apiUrl}`,
    `Anon key: ${connect.anonKey}`,
    `Service role key: ${connect.serviceRoleKey}`,
  ].join("\n");
};

export type EnvWrite =
  | { readonly kind: "none" }
  | { readonly kind: "written"; readonly path: string }
  | { readonly kind: "unwritten"; readonly path: string; readonly why: string };

const envWords = (env: EnvWrite): readonly string[] => {
  if (env.kind === "written")
    return [
      `${env.path} now points at it: the toolkit keeps its own lines there and takes them out when the database goes.`,
    ];
  if (env.kind === "unwritten")
    return [`${env.path} could not be written to point at it: ${env.why}`];
  return [];
};

const seededWords = (seeded: readonly string[] | null): readonly string[] =>
  seeded === null
    ? []
    : [`It is seeded with ${seeded.join(" ")}: do not seed it again.`];

export const readyLetter = (
  connect: Connect,
  env: EnvWrite,
  seeded: readonly string[] | null,
): string =>
  [
    `Your ${connect.needs} database is ready.\n${connectWords(connect)}`,
    [...envWords(env), ...seededWords(seeded)].join("\n"),
    "Check any environment files you generated against these ports before using them. databases.held answers it again whenever you need it.",
  ]
    .filter((part) => part !== "")
    .join("\n\n");

export type Mend =
  | { readonly kind: "yours" }
  | { readonly kind: "the person's"; readonly machine: string };

export const missingWords = (
  missing: Missing,
  cli: string,
  machine: string,
): string => {
  if (missing === "program")
    return `the Supabase program ${cli} is not installed on ${machine}, or databases.cli names the wrong program, so no database can be built there`;
  if (missing === "denied")
    return `Tend's user on ${machine} may not use the container runtime there, so no database can be built: a person gives it that right`;
  if (missing === "runtime")
    return `no container runtime answers on ${machine}: Docker, or the runtime Supabase builds with, is not installed or not running there, so no database can be built`;
  return `${machine} has no room left on its disk, so no database can be built there`;
};

const mendWords = (mend: Mend): string =>
  mend.kind === "yours"
    ? "Fix what it says, then ask again with databases.lease."
    : `Ask the person with messages.ask to mend this on ${mend.machine}, then ask again with databases.lease. Never start, stop or reconfigure a database stack yourself, and never use the repository's shared one.`;

export const failedLetter = (
  why: string,
  cleared: string | null,
  mend: Mend,
): string =>
  [
    `Your database could not be built: ${why}`,
    cleared === null ? "" : cleared,
    mendWords(mend),
  ]
    .filter((part) => part !== "")
    .join("\n\n");

export const withLease = (
  leases: Leases,
  tendy: string,
  lease: Lease | null,
): Leases => {
  const { [tendy]: _gone, ...others } = leases;
  return lease === null ? others : { ...others, [tendy]: lease };
};
