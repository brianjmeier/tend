import {
  decodedOr,
  decodeWith,
  factKey,
  filledSince,
  isRecord,
  resourcePools as pool,
  type Lease as Resource,
  list,
  MINUTE,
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

const { leaseDecoderOf, durationWords, unremovedWords, LIVE_WAIT_MS, gaveUp } =
  pool;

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

export type State = pool.State<Connect>;
export type Asking = pool.Asking;
type Generic = Resource<Needs, Connect, Built>;
export type Lease = Omit<Generic, "spec"> & { readonly needs: Needs };
export type Leases = { readonly [owner: string]: Lease };
export type Waits = pool.Waits;

// Only the Supabase store uses the historical "needs" key. Convert at
// the boundary so every driver uses the SDK's record and retry rules.
function generic({ needs, ...fields }: Lease): Generic {
  return { ...fields, spec: needs };
}
function database({ spec, ...fields }: Generic): Lease {
  return { ...fields, needs: spec };
}
const asResources = (all: Leases) =>
  Object.fromEntries(
    Object.entries(all).map(([owner, one]) => [owner, generic(one)]),
  );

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

const lease = leaseDecoderOf(needs, connectCodec, builtCodec);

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
  // Keep the on-disk "needs" field and the conservative unreadable-record fallback.
  if (
    !isRecord(value) ||
    Object.hasOwn(value, "spec") ||
    !Object.hasOwn(value, "envFile")
  )
    return unreadOf(value);
  const { needs: spec, ...rest } = value;
  const read = decodeWith(lease, { ...rest, spec });
  if (read.kind !== "decoded") return unreadOf(value);
  const { spec: kind, ...fields } = read.value;
  const held = { ...fields, needs: kind };
  // Before the resume flag, only a watcher failure kept both a build and its block.
  if (
    held.state.kind === "failed" &&
    held.built !== null &&
    held.block !== null &&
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

export { durationWords, MINUTE, LIVE_WAIT_MS };
export const isWaiting = (
  held: Lease,
): held is Lease & { state: Extract<State, { kind: "asked" }> } =>
  held.state.kind === "asked" && !held.state.building;
export const released = (held: Lease) => database(pool.released(generic(held)));
export const claimedToLeave = (held: Lease, now: number) => {
  const claim = pool.claimedToLeave(generic(held), now);
  return claim === null ? null : database(claim);
};
export const dueToLeave = (held: Lease, now: number) =>
  pool.dueToLeave(generic(held), now);
const sinceOf = (one: Lease) =>
  one.state.kind === "asked" ? one.state.since : Number.MAX_SAFE_INTEGER;

const retainsSlot = (held: Lease): boolean =>
  held.built?.admission != null &&
  (held.state.kind === "leaving" ||
    (held.state.kind === "failed" && held.state.resume));

export const isRunning = (held: Lease): boolean =>
  held.state.kind === "ready" ||
  (held.state.kind === "asked" && held.state.building) ||
  retainsSlot(held);

export const aheadOf = (leases: Leases, held: Lease, now: number): number =>
  pool.aheadOf(asResources(leases), generic(held), now);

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
  const others = Object.values(leases).filter(
    (one) => one.tendy !== held.tendy && isRunning(one),
  );
  const waits = {
    running: others.length,
    kept: others.filter((one) => one.kept).length,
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
): number | null => pool.freeBlock(asResources(leases), tendy, BLOCKS, tried);

export const sameBuild = (built: Built | null, held: Lease): boolean =>
  built !== null && built.digest === held.wanted && built.needs === held.needs;

export const asked = (before: Lease | null, ask: Ask): Lease => {
  const { needs, ...request } = ask;
  const next = database(
    pool.asked(before ? generic(before) : null, { ...request, spec: needs }),
  );
  // A resumed Supabase admission already owns a running slot.
  if (
    before?.state.kind !== "failed" ||
    !retainsSlot(before) ||
    !next.built?.admission ||
    next.state.kind !== "asked"
  )
    return next;
  return {
    ...next,
    built: {
      ...next.built,
      admission: { ...next.built.admission, attempts: 0 },
    },
    state: { ...next.state, building: true },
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

export type Unremoved = { readonly lease: Lease; readonly words: string };

export const unremoved = (
  held: Lease,
  now: number,
  why: string,
): Unremoved | null => {
  const result = pool.unremoved(generic(held), now, why);
  return result ? { lease: database(result.lease), words: result.words } : null;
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
