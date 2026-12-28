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
import { heavyIn } from "../../../../toolkits/commands/heavy";
import type { Report } from "../scope/task";
import { CALLED_FOR_MS, letters, type LetterPorts } from "./letters";
import type { Running } from "./running";
import { SETTLES_MS, workSeen, type Command } from "./work";

/** How long a command is held before its Tendy is told to go on without it. */
export const HELD_AT_MOST_MS = 40_000;
const LOOKS_WITHIN_MS = 5_000;
const ANSWERS_WITHIN_MS = 5_000;
const LOOK_BUSY_MS = 5_000;
const LOOK_QUIET_MS = 10_000;
const ONE_WAIT_MS = 5_000;
const ASK_AGAIN_MS = 200;
const FAILS_AT_MOST = 2;

const NO_SLOT = "Leasehold could not make a slot";

const DAY_MS = 24 * 60 * 60_000;

/** What a Tendy's slot is used for: a command that runs, or one it was called for. */
type Slot =
  | { readonly kind: "called"; readonly at: number }
  | { readonly kind: "starting"; readonly line: string; readonly named: string }
  | { readonly kind: "running"; readonly command: Command };

type Lease = { readonly state: string; readonly position: number | null };

export type TurnsOptions = LetterPorts & {
  readonly clock: Clock;
  readonly client: ResourceClient;
  /** Every process of this machine. */
  readonly running: (signal: AbortSignal) => Promise<readonly Running[]>;
  /** The processes Tend runs a Tendy's program as, for each Tendy that has any. */
  readonly programs: () => ReadonlyMap<TendyId, readonly number[]>;
  /** The Tendy with this id while it lives on this machine. */
  readonly living: (owner: string) => TendyId | null;
  /** Whether the person lets this Tendy's commands be held at all. */
  readonly holds: (tendy: TendyId) => boolean;
  readonly mostAtOnce: (tendy: TendyId) => Promise<number>;
  readonly report: Report;
};

export type Turns = {
  /** Allows a command, once it has a slot if it is a heavy one. */
  take(tendy: TendyId, line: string, signal: AbortSignal): Promise<GateAnswer>;
  /** The person stopped it, so it waits for nothing. */
  stopped(tendy: TendyId): Promise<void>;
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

const WAITS_WORDS =
  "Go on with work that needs no build or test run, or end your turn: Tend writes to you when it is your turn, and then you run it. Asking again before that changes nothing.";

const inLineWords = (named: string, position: number | null): string =>
  `This machine already runs as many heavy commands as it may, so \`${named}\` has not run. It is ${position === null ? "" : `number ${position} `}in line. ${WAITS_WORDS}`;

const ownWords = (named: string, own: string): string =>
  `Your \`${own}\` still runs, and one Tendy runs one heavy command at a time, so \`${named}\` has not run. ${WAITS_WORDS}`;

export const commandTurns = ({
  clock,
  client,
  running,
  programs,
  living,
  holds,
  mostAtOnce,
  report,
  ...ports
}: TurnsOptions): Turns => {
  const owed = letters({ clock, ...ports });
  const work = workSeen();
  const slots = new Map<TendyId, Slot>();
  const asking = new Map<TendyId, number>();
  // Without a look at what runs no slot would come back, so nothing is held.
  let blind = false;
  // How often in a row Leasehold did not say who holds a slot. Nobody waits for one that does not answer.
  let misses = 0;
  // Whether Leasehold may keep a slot for someone here. It does after a restart, and from an ask until it lists none.
  let mayKeep = true;
  let asked = 0;
  const over = new AbortController();
  const faults = new Map<string, string>();

  const LINE = "keeping heavy commands in line";
  const LOOK = "looking at what the heavy commands do";
  const LETTER = "writing to a Tendy that waits in line";

  const faulted = (what: string, error: unknown): void => {
    if (over.signal.aborted) return;
    const why = thrownWords(error);
    if (faults.get(what) !== why) report(what, error);
    faults.set(what, why);
  };

  // One that fails stops nothing after it.
  const tried = async (
    what: string,
    work: () => Promise<unknown>,
  ): Promise<void> => {
    try {
      await work();
    } catch (error) {
      faulted(what, error);
    }
  };

  const now = (): number => clock.monotonic();

  const isBroken = (): boolean => misses >= FAILS_AT_MOST;

  // Where nobody turned it on, Leasehold is asked for nothing.
  const isUsed = (): boolean =>
    asked > 0 || [...programs().keys()].some((tendy) => holds(tendy));

  const isHeld = (tendy: TendyId): boolean =>
    !blind && !isBroken() && holds(tendy);

  const answered = async <T>(work: Promise<T>, waitMs: number): Promise<T> => {
    over.signal.throwIfAborted();
    const stop = Promise.withResolvers<never>();
    const stopped = (): void => stop.reject(new Error("Tend stops"));
    over.signal.addEventListener("abort", stopped);
    try {
      return await within(
        clock,
        waitMs + ANSWERS_WITHIN_MS,
        Promise.race([work, stop.promise]),
        () => {
          throw new Error("Leasehold does not answer");
        },
      );
    } finally {
      over.signal.removeEventListener("abort", stopped);
    }
  };

  // A command nobody knew to be heavy takes the room of one while it fills the machine.
  const roomFor = async (tendy: TendyId): Promise<number> =>
    Math.max(1, (await mostAtOnce(tendy)) - work.fillers());

  const ask = async (
    tendy: TendyId,
    named: string,
    waitMs: number,
  ): Promise<Lease> => {
    const limit = await roomFor(tendy);
    asked += 1;
    mayKeep = true;
    const lease = leaseOf(
      await answered(
        client(
          "lease",
          { variant: "slot", waitMs },
          {
            owner: tendy,
            limit,
            launch: { workspace: "/", idleMs: DAY_MS, label: named },
          },
        ),
        waitMs,
      ),
    );
    if (lease.state !== "failed") faults.delete(LINE);
    return lease;
  };

  const giveBack = async (owner: string): Promise<void> => {
    slots.delete(owner as TendyId);
    await answered(client("release", { all: true }, { owner }), 0);
  };

  const processesNow = async (): Promise<readonly Running[]> => {
    const late = new AbortController();
    try {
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
      blind = true;
      work.blind();
      faulted(LOOK, error);
      return [];
    }
  };

  const lookAtCommands = async (): Promise<void> => {
    const at = now();
    const held = new Map<TendyId, readonly number[]>();
    for (const [tendy, leads] of programs())
      if (holds(tendy)) held.set(tendy, leads);
    const commands = new Map(
      [...slots].flatMap(([tendy, slot]) =>
        slot.kind === "running" ? [[tendy, slot.command] as const] : [],
      ),
    );
    const all = held.size === 0 ? [] : await processesNow();
    const done = blind
      ? [...commands.keys()]
      : work.look(at, all, held, commands);
    for (const tendy of done) {
      const slot = slots.get(tendy);
      if (slot?.kind === "running" && slot.command === commands.get(tendy))
        await tried(LINE, () => giveBack(tendy));
    }
  };

  // Whoever waits is written to by this alone: nothing it does depends on Leasehold.
  const freeThoseNotHeld = async (): Promise<void> => {
    for (const tendy of owed.all())
      await tried(LETTER, async () => {
        if (living(tendy) === null) owed.forget(tendy);
        else if (!asking.has(tendy) && !isHeld(tendy)) await owed.free(tendy);
      });
  };

  const rowsNow = async (): Promise<ReadonlyMap<string, string> | null> => {
    const [first] = [...owed.all(), ...slots.keys()];
    try {
      const limit = first === undefined ? null : await roomFor(first);
      const rows = await answered(
        client(
          "held",
          {},
          {
            owner: "board",
            summary: true,
            ...(limit === null ? {} : { limit }),
          },
        ),
        0,
      );
      if (!Array.isArray(rows)) throw new Error("Expected a list of leases");
      misses = 0;
      return new Map(
        rows.flatMap((row) =>
          isRecord(row) && typeof row.owner === "string"
            ? [[row.owner, String(row.state)] as const]
            : [],
        ),
      );
    } catch (error) {
      misses += 1;
      faulted(LINE, error);
      return null;
    }
  };

  const callThoseNext = async (
    states: ReadonlyMap<string, string>,
  ): Promise<void> => {
    for (const owner of states.keys()) {
      const tendy = living(owner);
      if (
        tendy === null ||
        (!slots.has(tendy) && !asking.has(tendy) && owed.of(tendy).length === 0)
      )
        await tried(LINE, () => giveBack(owner));
    }
    for (const [tendy, slot] of [...slots]) {
      const stands = STANDS.has(states.get(tendy) ?? "gone");
      if (asking.has(tendy) || slots.get(tendy) !== slot) continue;
      if (slot.kind === "called") {
        if (!stands || now() - slot.at >= CALLED_FOR_MS)
          await tried(LINE, () => giveBack(tendy));
      } else if (slot.kind === "running" && !stands)
        // Its slot was lost, as when Leasehold started again, and the command goes on.
        await tried(LINE, () => ask(tendy, slot.command.named, 0));
    }
    for (const tendy of owed.all()) {
      if (asking.has(tendy) || slots.has(tendy)) continue;
      await tried(LINE, async () => {
        const state = states.get(tendy) ?? "gone";
        const lease = STANDS.has(state)
          ? { state }
          : await ask(tendy, owed.of(tendy)[0]!, 0);
        if (lease.state === "failed") {
          // Leasehold can make no slot, so nobody waits for one.
          faulted(LINE, new Error(NO_SLOT));
          await owed.free(tendy);
        } else if (lease.state === "ready") {
          slots.set(tendy, { kind: "called", at: now() });
          if (!(await owed.call(tendy))) slots.delete(tendy);
        }
      });
    }
  };

  const lookOnce = async (): Promise<void> => {
    await tried(LOOK, lookAtCommands);
    await freeThoseNotHeld();
    if ((mayKeep && isUsed()) || owed.all().length > 0) {
      const before = asked;
      const states = await rowsNow();
      if (states !== null) {
        if (asked === before) mayKeep = states.size > 0;
        await callThoseNext(states);
      } else if (isBroken()) await freeThoseNotHeld();
    }
    await tried(LETTER, owed.keep);
  };

  let looking: Promise<void> | null = null;
  const look = (): Promise<void> => {
    looking ??= lookOnce().finally(() => {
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
    slots.set(tendy, { kind: "starting", line, named });
    await tried(LETTER, () => owed.runs(tendy, named));
    const before = new Set((await processesNow()).map((one) => one.pid));
    if (blind || signal.aborted) {
      await tried(LINE, () => giveBack(tendy));
      signal.throwIfAborted();
      return ALLOW;
    }
    slots.set(tendy, {
      kind: "running",
      command: {
        line,
        named,
        before,
        at: now(),
        roots: new Set(),
        known: false,
        worked: { since: now(), seconds: 0 },
      },
    });
    // Looks right after the command started, to know it from what starts later.
    void sleep(clock, SETTLES_MS, over.signal)
      .then(look)
      .catch((error: unknown) => faulted(LOOK, error));
    return ALLOW;
  };

  const letThrough = async (
    tendy: TendyId,
    named: string,
  ): Promise<GateAnswer> => {
    await tried(LETTER, () => owed.runs(tendy, named));
    return ALLOW;
  };

  const held = async (
    tendy: TendyId,
    line: string,
    named: string,
    signal: AbortSignal,
  ): Promise<GateAnswer> => {
    const until = now() + HELD_AT_MOST_MS;
    let failures = 0;
    for (;;) {
      signal.throwIfAborted();
      if (!isHeld(tendy)) return letThrough(tendy, named);
      const slot = slots.get(tendy);
      let reason: string;
      if (slot?.kind === "starting" || slot?.kind === "running") {
        const own = slot.kind === "running" ? slot.command : slot;
        // A program may ask about one command twice before it starts it.
        if (
          own.line === line &&
          (slot.kind === "starting" ||
            (!slot.command.known && slot.command.roots.size === 0))
        )
          return ALLOW;
        if (slot.kind === "running" && now() - slot.command.at >= SETTLES_MS)
          await look();
        if (slots.get(tendy) !== slot) continue;
        reason = ownWords(named, own.named);
      } else {
        const left = Math.max(0, until - now());
        const lease = await ask(tendy, named, Math.min(ONE_WAIT_MS, left));
        signal.throwIfAborted();
        const taken = slots.get(tendy)?.kind;
        if (taken === "starting" || taken === "running") continue;
        if (lease.state === "ready") return starts(tendy, line, named, signal);
        failures = lease.state === "failed" ? failures + 1 : 0;
        if (failures >= FAILS_AT_MOST) throw new Error(NO_SLOT);
        reason = inLineWords(named, lease.position);
      }
      if (now() >= until) {
        await owed.promise(tendy, named);
        return { kind: "refuse", reason };
      }
      await sleep(
        clock,
        slot?.kind === "running" ? SETTLES_MS : ASK_AGAIN_MS,
        signal,
      );
    }
  };

  return {
    take: async (tendy, line, signal) => {
      if (!holds(tendy) && owed.of(tendy).length === 0) return ALLOW;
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
        return letThrough(tendy, named);
      } finally {
        const left = asking.get(tendy)! - 1;
        if (left > 0) asking.set(tendy, left);
        else asking.delete(tendy);
        if (
          signal.aborted &&
          left === 0 &&
          !slots.has(tendy) &&
          owed.of(tendy).length === 0
        )
          await tried(LINE, () => giveBack(tendy));
      }
    },
    stopped: async (tendy) => {
      await tried(LETTER, () => owed.drop(tendy));
      if (slots.get(tendy)?.kind === "called") slots.delete(tendy);
    },
    keep: async (signal) => {
      signal.addEventListener("abort", () => over.abort(), { once: true });
      while (!signal.aborted) {
        await look();
        await sleep(
          clock,
          slots.size > 0 || owed.all().length > 0
            ? LOOK_BUSY_MS
            : LOOK_QUIET_MS,
          signal,
        ).catch(() => undefined);
      }
    },
  };
};
