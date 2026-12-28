import {
  isRecord,
  type GateAnswer,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import type { ResourceClient } from "../../../../packages/tend/src/tend";
import {
  sleep,
  thrownWords,
  within,
  type Clock,
} from "../../../../packages/world/src/index";
import { heavyIn, worksElsewhere } from "../../../../toolkits/commands/heavy";
import type { Report } from "../scope/task";
import { beneath, type Running } from "./running";

/** How long a command is held before its Tendy is told to go on without it. */
export const HELD_AT_MOST_MS = 40_000;
/** How long a Tendy that was told it is its turn has to run its command. */
export const CALLED_FOR_MS = 3 * 60_000;
const STARTS_WITHIN_MS = 5_000;
const SETTLES_MS = 3_000;
const LOOKS_WITHIN_MS = 5_000;
const LOOK_BUSY_MS = 5_000;
const LOOK_QUIET_MS = 10_000;
const ONE_WAIT_MS = 5_000;
const ASK_AGAIN_MS = 200;
const FAILS_AT_MOST = 2;

// A watcher or a command that hangs keeps no slot. One that works again later is counted by what it uses.
const QUIET_AFTER_MS = 2 * 60_000;
// Docker and Gradle work outside the command, which then looks quiet for longer.
const QUIET_ELSEWHERE_MS = 15 * 60_000;
// Whatever a command is, it keeps others waiting no longer than this.
const SLOT_AT_MOST_MS = 30 * 60_000;
const QUIET_CORES = 0.5;
const FILLS_AFTER_MS = 15_000;
const FILLS_CORES = 1.5;

const NO_SLOT = "Leasehold could not make a slot";

const DAY_MS = 24 * 60 * 60_000;

/** The CPU seconds used since a moment. */
type Worked = { since: number; seconds: number };

/** Where a Tendy stands with its heavy commands. */
type Place =
  | { readonly kind: "waiting"; readonly named: readonly string[] }
  | {
      readonly kind: "called";
      readonly named: readonly string[];
      readonly at: number;
    }
  | {
      readonly kind: "running";
      readonly line: string;
      readonly named: string;
      /** Its other commands that were told to wait. */
      readonly waiting: readonly string[];
      /** What ran before it was allowed. Null until that is read. */
      before: ReadonlySet<number> | null;
      at: number;
      /** The processes that came right after it was allowed, which are the command. */
      readonly roots: Set<number>;
      /** Whether the command is known by now, so what starts later is something else. */
      known: boolean;
      worked: Worked;
    };

type RunningPlace = Extract<Place, { readonly kind: "running" }>;

type Lease = { readonly state: string; readonly position: number | null };

export type TurnsOptions = {
  readonly clock: Clock;
  readonly client: ResourceClient;
  /** Every process of this machine. */
  readonly running: (signal: AbortSignal) => Promise<readonly Running[]>;
  /** The processes Tend runs a Tendy's program as, for each Tendy that has any. */
  readonly programs: () => ReadonlyMap<TendyId, readonly number[]>;
  readonly living: (owner: string) => TendyId | null;
  /** Whether the person lets this Tendy's commands be held at all. */
  readonly holds: (tendy: TendyId) => Promise<boolean>;
  readonly mostAtOnce: (tendy: TendyId) => Promise<number>;
  /** The Tendy waits from now on. */
  readonly waits: (tendy: TendyId) => Promise<void>;
  /** It waits no longer, and reads these words if there are any. */
  readonly waitsNoMore: (tendy: TendyId, words: string | null) => Promise<void>;
  readonly report: Report;
};

export type Turns = {
  /** Allows a command, once it has a slot if it is a heavy one. */
  take(tendy: TendyId, line: string, signal: AbortSignal): Promise<GateAnswer>;
  /** Gives slots back and hands them on, for as long as Tend runs. */
  keep(signal: AbortSignal): Promise<void>;
};

const ALLOW: GateAnswer = { kind: "allow" };

const STANDS = new Set(["queued", "starting", "ready"]);

const leaseOf = (value: unknown): Lease => {
  const row = Array.isArray(value) ? value.at(-1) : value;
  if (!isRecord(row)) throw new Error("Leasehold gave no slot");
  return {
    state: String(row.state),
    position: typeof row.position === "number" ? row.position : null,
  };
};

const inLineWords = (named: string, position: number | null): string =>
  `This machine already runs as many heavy commands as it may, so \`${named}\` has not run. It is ${position === null ? "" : `number ${position} `}in line. Go on with work that needs no build or test run, or end your turn: Tend writes to you when it is your turn, and then you run it again. Asking again before that changes nothing.`;

const ownWords = (own: string): string =>
  `Your \`${own}\` still runs, and one Tendy runs one heavy command at a time, so this one has not run. Run it once that one has ended.`;

const calledWords = ([first, ...others]: readonly string[]): string =>
  `It is your turn: run \`${first}\` now. The place is yours for ${CALLED_FOR_MS / 60_000} minutes. If you no longer need it, do nothing.${others.length === 0 ? "" : ` Once it has ended, Tend writes to you again for ${others.map((one) => `\`${one}\``).join(" and ")}.`}`;

const forgottenWords = (named: string): string =>
  `Tend started again, and your place for \`${named}\` went with it. Run it again if you still need it.`;

export const commandTurns = ({
  clock,
  client,
  running,
  programs,
  living,
  holds,
  mostAtOnce,
  waits,
  waitsNoMore,
  report,
}: TurnsOptions): Turns => {
  const places = new Map<TendyId, Place>();
  const asking = new Map<TendyId, number>();
  const busy = new Map<TendyId, Worked & { fills: boolean }>();
  let usedBefore: ReadonlyMap<number, number> | null = null;
  let lookedAt = 0;
  // Without a look at what runs no slot would come back, so nothing is held.
  let blind = false;
  // Leasehold keeps the line over a restart of Tend, and what stood in it is known only here.
  let knowsTheLine = false;
  const over = new AbortController();
  const faults = new Map<string, string>();

  const faulted = (what: string, error: unknown): void => {
    const why = thrownWords(error);
    if (faults.get(what) !== why) report(what, error);
    faults.set(what, why);
  };
  const LINE = "keeping heavy commands in line";
  const LOOK = "looking at what the heavy commands do";

  const now = (): number => clock.monotonic();

  // A command nobody knew to be heavy takes the room of one while it fills the machine.
  const roomFor = async (tendy: TendyId): Promise<number> =>
    Math.max(
      1,
      (await mostAtOnce(tendy)) -
        [...busy.values()].filter((one) => one.fills).length,
    );

  const ask = async (
    tendy: TendyId,
    named: string,
    waitMs: number,
  ): Promise<Lease> => {
    const lease = leaseOf(
      await client(
        "lease",
        { variant: "slot", waitMs },
        {
          owner: tendy,
          limit: await roomFor(tendy),
          launch: { workspace: "/", idleMs: DAY_MS, label: named },
        },
      ),
    );
    if (lease.state !== "failed") faults.delete(LINE);
    return lease;
  };

  const giveBack = async (owner: string): Promise<void> => {
    places.delete(owner as TendyId);
    await client("release", { all: true }, { owner });
  };

  const seen = async (): Promise<readonly Running[]> => {
    try {
      const late = new AbortController();
      const all = await within(
        clock,
        LOOKS_WITHIN_MS,
        running(AbortSignal.any([over.signal, late.signal])),
        () => {
          late.abort();
          throw new Error(
            `the list of processes did not come within ${LOOKS_WITHIN_MS / 1_000} s`,
          );
        },
      );
      blind = false;
      faults.delete(LOOK);
      return all;
    } catch (error) {
      if (over.signal.aborted) throw error;
      blind = true;
      faulted(LOOK, error);
      return [];
    }
  };

  // What was used since the look before. A process that is new since then used all it has.
  const usedIn = (these: readonly Running[]): number =>
    usedBefore === null
      ? 0
      : these.reduce(
          (sum, one) =>
            sum + Math.max(0, one.used - (usedBefore?.get(one.pid) ?? 0)),
          0,
        );

  const isNew = ({ pid }: Running): boolean =>
    usedBefore !== null && !usedBefore.has(pid);

  // The command is what comes first after it was allowed, with all beneath it. A server or a tool started later is not.
  const commandOf = (
    place: RunningPlace,
    before: ReadonlySet<number>,
    under: readonly Running[],
    all: readonly Running[],
    at: number,
  ): readonly Running[] => {
    if (!place.known) {
      const came = new Set(
        under.map((one) => one.pid).filter((pid) => !before.has(pid)),
      );
      for (const one of under)
        if (came.has(one.pid) && !came.has(one.parent))
          place.roots.add(one.pid);
      const since = at - place.at;
      place.known =
        since >= STARTS_WITHIN_MS ||
        (since >= SETTLES_MS && place.roots.size > 0);
      if (place.known) place.worked = { since: at, seconds: 0 };
    }
    const roots = under.filter((one) => place.roots.has(one.pid));
    return [
      ...roots,
      ...beneath(
        roots.map((one) => one.pid),
        all,
      ),
    ];
  };

  const ended = (
    place: RunningPlace,
    command: readonly Running[],
    at: number,
  ): boolean => {
    if (!place.known) return false;
    if (command.length === 0 || at - place.at >= SLOT_AT_MOST_MS) return true;
    // What is over between two looks is not in what they used, so a look that finds a new program counts as one busy core.
    place.worked.seconds += Math.max(
      usedIn(command),
      command.some(isNew) ? (at - lookedAt) / 1_000 : 0,
    );
    const lasted = at - place.worked.since;
    const quietAfter = worksElsewhere(place.named)
      ? QUIET_ELSEWHERE_MS
      : QUIET_AFTER_MS;
    if (lasted < quietAfter) return false;
    const quiet = place.worked.seconds < (QUIET_CORES * lasted) / 1_000;
    place.worked = { since: at, seconds: 0 };
    return quiet;
  };

  // It counts once it was busy for a while, and no longer than the first look that finds it quiet.
  const counts = (
    tendy: TendyId,
    others: readonly Running[],
    at: number,
  ): void => {
    const used = usedIn(others);
    const fillsFor = (seconds: number, since: number): boolean =>
      seconds >= (FILLS_CORES * (at - since)) / 1_000;
    const was = busy.get(tendy);
    if (was === undefined || was.fills) {
      const still = was !== undefined && fillsFor(used, lookedAt);
      busy.set(tendy, { since: at, seconds: 0, fills: still });
      return;
    }
    const seconds = was.seconds + used;
    busy.set(
      tendy,
      at - was.since < FILLS_AFTER_MS
        ? { ...was, seconds }
        : { since: at, seconds: 0, fills: fillsFor(seconds, was.since) },
    );
  };

  const lookAtCommands = async (): Promise<void> => {
    const at = now();
    const of = new Map<TendyId, readonly number[]>();
    for (const [tendy, leads] of programs())
      if (await holds(tendy)) of.set(tendy, leads);
    const all = of.size === 0 ? [] : await seen();
    const done: [TendyId, RunningPlace][] = [];
    for (const tendy of new Set([...of.keys(), ...places.keys()])) {
      const under = beneath(of.get(tendy) ?? [], all);
      const place = places.get(tendy);
      if (place?.kind !== "running" || place.before === null) {
        counts(tendy, under, at);
        continue;
      }
      const command = commandOf(place, place.before, under, all, at);
      if (blind || ended(place, command, at)) done.push([tendy, place]);
      const own = new Set(command.map((one) => one.pid));
      counts(
        tendy,
        under.filter((one) => !own.has(one.pid)),
        at,
      );
    }
    for (const tendy of busy.keys()) if (!of.has(tendy)) busy.delete(tendy);
    lookedAt = at;
    usedBefore = blind ? null : new Map(all.map((one) => [one.pid, one.used]));
    for (const [tendy, place] of done) {
      if (places.get(tendy) !== place) continue;
      await giveBack(tendy);
      if (place.waiting.length > 0 && !places.has(tendy))
        await waitsFor(tendy, place.waiting);
    }
  };

  const waitsFor = async (
    tendy: TendyId,
    named: readonly string[],
  ): Promise<void> => {
    places.set(tendy, { kind: "waiting", named });
    await ask(tendy, named[0]!, 0);
    await waits(tendy);
  };

  const called = async (
    tendy: TendyId,
    named: readonly string[],
  ): Promise<void> => {
    places.set(tendy, { kind: "called", named, at: now() });
    await waitsNoMore(tendy, calledWords(named));
  };

  const handOn = async (): Promise<void> => {
    const first = [...places.keys()].find((one) => living(one) !== null);
    const rows = await client(
      "held",
      {},
      {
        owner: "board",
        summary: true,
        ...(first === undefined ? {} : { limit: await roomFor(first) }),
      },
    );
    if (!Array.isArray(rows)) throw new Error("Expected a list of leases");
    const states = new Map<string, string>();
    for (const row of rows) {
      if (!isRecord(row) || typeof row.owner !== "string") continue;
      states.set(row.owner, String(row.state));
      const tendy = living(row.owner);
      if (tendy === null) await giveBack(row.owner);
      else if (!places.has(tendy) && !asking.has(tendy)) {
        await giveBack(tendy);
        if (!knowsTheLine)
          await waitsNoMore(tendy, forgottenWords(String(row.label)));
      }
    }
    knowsTheLine = true;
    for (const [tendy, place] of [...places]) {
      if (asking.has(tendy) || places.get(tendy) !== place) continue;
      if (living(tendy) === null) {
        places.delete(tendy);
        continue;
      }
      if (place.kind === "waiting" && !(await holds(tendy))) {
        await called(tendy, place.named);
        continue;
      }
      const state = states.get(tendy) ?? "gone";
      if (place.kind === "called") {
        if (!STANDS.has(state) || now() - place.at >= CALLED_FOR_MS)
          await giveBack(tendy);
      } else if (!STANDS.has(state)) {
        // Its slot was lost, as when Leasehold started again.
        const lease = await ask(
          tendy,
          place.kind === "waiting" ? place.named[0]! : place.named,
          0,
        );
        // Leasehold can make none, so nobody waits for one.
        if (lease.state === "failed" && place.kind === "waiting") {
          faulted(LINE, new Error(NO_SLOT));
          await called(tendy, place.named);
        }
      } else if (place.kind === "waiting" && state === "ready")
        await called(tendy, place.named);
    }
  };

  let looking: Promise<void> | null = null;
  const look = (): Promise<void> => {
    looking ??= lookAtCommands()
      .then(handOn)
      .finally(() => {
        looking = null;
      });
    return looking;
  };

  const starts = async (
    tendy: TendyId,
    line: string,
    named: string,
    signal: AbortSignal,
  ): Promise<GateAnswer> => {
    const was = places.get(tendy);
    // Called for one command, it may run another spelling of it.
    const told =
      was === undefined || was.kind === "running"
        ? []
        : was.kind === "called"
          ? was.named.slice(1)
          : was.named;
    const waiting = told.filter((one) => one !== named);
    const place: RunningPlace = {
      kind: "running",
      line,
      named,
      waiting,
      before: null,
      at: now(),
      roots: new Set(),
      known: false,
      worked: { since: 0, seconds: 0 },
    };
    places.set(tendy, place);
    if (was?.kind === "waiting")
      await waitsNoMore(tendy, null).catch((error: unknown) =>
        faulted(LINE, error),
      );
    const before = new Set((await seen()).map((one) => one.pid));
    if (blind || signal.aborted) {
      await giveBack(tendy);
      signal.throwIfAborted();
      return ALLOW;
    }
    place.at = now();
    place.before = before;
    // Looks right after the command started, to know it from what starts later.
    void sleep(clock, SETTLES_MS, over.signal)
      .then(look)
      .catch((error: unknown) => {
        if (!over.signal.aborted) faulted(LINE, error);
      });
    return ALLOW;
  };

  const refused = async (
    tendy: TendyId,
    named: string,
    position: number | null,
  ): Promise<GateAnswer> => {
    const place = places.get(tendy);
    if (place?.kind === "running")
      return { kind: "refuse", reason: ownWords(place.named) };
    const others = place?.kind === "waiting" ? place.named : [];
    places.set(tendy, {
      kind: "waiting",
      named: others.includes(named) ? others : [...others, named],
    });
    if (place?.kind !== "waiting") await waits(tendy);
    return { kind: "refuse", reason: inLineWords(named, position) };
  };

  // It ran without its place, so it is not called for it later.
  const letThrough = async (
    tendy: TendyId,
    named: string,
  ): Promise<GateAnswer> => {
    const place = places.get(tendy);
    if (place?.kind !== "waiting") return ALLOW;
    const left = place.named.filter((one) => one !== named);
    if (left.length > 0) places.set(tendy, { ...place, named: left });
    else {
      places.delete(tendy);
      await waitsNoMore(tendy, null);
    }
    return ALLOW;
  };

  const held = async (
    tendy: TendyId,
    line: string,
    named: string,
    signal: AbortSignal,
  ): Promise<GateAnswer> => {
    const until = now() + HELD_AT_MOST_MS;
    let position: number | null = null;
    let failures = 0;
    for (;;) {
      signal.throwIfAborted();
      if (blind || !(await holds(tendy))) return letThrough(tendy, named);
      const place = places.get(tendy);
      if (place?.kind === "running") {
        const since = now() - place.at;
        // A program may ask about one command twice before it starts it.
        if (place.line === line && !place.known && place.roots.size === 0)
          return ALLOW;
        if (since >= SETTLES_MS) await look();
        if (places.get(tendy) !== place) continue;
      } else {
        const left = Math.max(0, until - now());
        const lease = await ask(tendy, named, Math.min(ONE_WAIT_MS, left));
        signal.throwIfAborted();
        if (places.get(tendy)?.kind === "running") continue;
        if (lease.state === "ready") return starts(tendy, line, named, signal);
        ({ position } = lease);
        failures = lease.state === "failed" ? failures + 1 : 0;
        if (failures >= FAILS_AT_MOST) throw new Error(NO_SLOT);
      }
      if (now() >= until) return refused(tendy, named, position);
      await sleep(
        clock,
        place?.kind === "running" ? SETTLES_MS : ASK_AGAIN_MS,
        signal,
      );
    }
  };

  return {
    take: async (tendy, line, signal) => {
      const ran = heavyIn(line);
      if (ran.length === 0) return ALLOW;
      const named = ran.join(" && ");
      asking.set(tendy, (asking.get(tendy) ?? 0) + 1);
      try {
        return await held(tendy, line, named, signal);
      } catch (error) {
        if (signal.aborted)
          return { kind: "refuse", reason: "the call was stopped" };
        // A queue that does not work holds nobody back.
        faulted(LINE, error);
        return letThrough(tendy, named).catch(() => ALLOW);
      } finally {
        const left = asking.get(tendy)! - 1;
        if (left > 0) asking.set(tendy, left);
        else asking.delete(tendy);
        if (signal.aborted && left === 0 && !places.has(tendy))
          await giveBack(tendy).catch((error: unknown) => faulted(LINE, error));
      }
    },
    keep: async (signal) => {
      signal.addEventListener("abort", () => over.abort(), { once: true });
      while (!signal.aborted) {
        await look().catch((error: unknown) => {
          if (!signal.aborted) faulted(LINE, error);
        });
        await sleep(
          clock,
          places.size > 0 ? LOOK_BUSY_MS : LOOK_QUIET_MS,
          signal,
        ).catch(() => undefined);
      }
    },
  };
};
