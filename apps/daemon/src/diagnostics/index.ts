import type { Clock, Gauges } from "../../../../packages/world/src/index";
import type { Report } from "../scope/task";

const BEAT_MS = 250;
const BLOCKED_MS = 1_000;
const WINDOW_MS = 60_000;
const BUSY_SHARE = 0.5;
const NAMED = 5;
const GROUPS_KEPT = 200;
const REWRITE_MS = 60_000;
const UNREADABLE_WARN_MS = 3_600_000;
const MB = 1_000_000;
const MAIN_THREAD = "the main thread";

export type Entry = {
  readonly kind: string;
  readonly reason: string;
  readonly subject: string;
  readonly words: string;
};

export type LogGroup = Entry & {
  readonly count: number;
  readonly firstSeen: number;
  readonly lastSeen: number;
};

export type Stamp = {
  readonly name: string;
  readonly ms: number;
};

export type Diagnostics = {
  log(entry: Entry): void;
  groups(): readonly LogGroup[];
  readonly report: Report;
  phase<A>(name: string, work: () => Promise<A>): Promise<A>;
  stamps(): readonly Stamp[];
  held<A>(name: string, work: () => A): A;
  watch(signal: AbortSignal): void;
};

export type DiagnosticsWorld = {
  readonly clock: Clock;
  readonly gauges: Gauges;
  readonly write: (line: string) => void;
};

type Kept = { group: LogGroup; writtenAt: number; unwritten: number };

type Running = {
  readonly name: string;
  readonly startedAt: number;
  endedAt: number | null;
};

const UNREADABLE = {
  heap: {
    kind: "gauge",
    reason: "unreadable",
    subject: "the heap in use",
    words:
      "the heap in use could not be read; blocked-beat lines leave out what garbage collection freed until it can be",
  },
  cpu: {
    kind: "gauge",
    reason: "unreadable",
    subject: "the main thread's CPU time",
    words:
      "the main thread's CPU time could not be read; the busy-minute line is left out until it can be",
  },
} as const satisfies Record<string, Entry>;

const errorWords = (error: unknown): string => {
  try {
    if (error === undefined) return "no error was given";
    if (error instanceof Error) return error.message;
    return String(error);
  } catch {
    return "an error that could not be put in words";
  }
};

const percent = (share: number): string => `${Math.round(share * 100)}%`;

const longest = (
  spans: ReadonlyMap<string, number>,
): readonly (readonly [string, number])[] =>
  [...spans]
    .map(([name, ms]) => [name, Math.round(ms)] as const)
    .filter(([, ms]) => ms >= 1)
    .sort((left, right) => right[1] - left[1])
    .slice(0, NAMED);

const spansLine = (spans: readonly (readonly [string, number])[]): string =>
  spans.map(([name, ms]) => `${name} (${ms} ms)`).join(", ");

const blockedLine = (
  blockedMs: number,
  holders: ReturnType<typeof longest>,
  phases: ReturnType<typeof longest>,
  freedMb: number | null,
): string => {
  const who = holders.length === 0 ? "no named call" : spansLine(holders);
  const during = phases.length === 0 ? "" : `, in ${spansLine(phases)}`;
  const freed =
    freedMb === null
      ? ""
      : `; garbage collection freed ${freedMb} MB meanwhile`;
  return `the main thread was blocked for ${blockedMs} ms while ${who} ran${during}${freed}`;
};

const busyLine = (
  busy: number,
  windowMs: number,
  tallies: ReadonlyMap<string, number>,
): string => {
  const holders = longest(tallies).map(
    ([name, ms]) => `${name} (${percent(ms / windowMs)})`,
  );
  const who =
    holders.length === 0
      ? "no named call held it"
      : `held longest by ${holders.join(", ")}`;
  return `the main thread was busy ${percent(busy)} of the last ${WINDOW_MS / 1_000} s; ${who}`;
};

export const diagnostics = ({
  clock,
  gauges,
  write: sink,
}: DiagnosticsWorld): Diagnostics => {
  const kept = new Map<string, Kept>();
  const unwritten = new Set<string>();
  const finished: Stamp[] = [];
  const phases = new Set<Running>();
  let heldSinceBeat = new Map<string, number>();
  let heldInWindow = new Map<string, number>();
  const warnedAt = new Map<keyof typeof UNREADABLE, number>();
  let beating = false;

  const write = (line: string): void => {
    try {
      sink(line);
    } catch {
      return;
    }
  };

  const drop = (key: string): void => {
    kept.delete(key);
    unwritten.delete(key);
  };

  const writeDue = (now: number): void => {
    for (const key of [...unwritten]) {
      const one = kept.get(key);
      if (one !== undefined && now - one.writtenAt >= REWRITE_MS) {
        unwritten.delete(key);
        kept.set(key, { group: one.group, writtenAt: now, unwritten: 0 });
        write(
          one.unwritten > 1
            ? `${one.group.words} (${one.unwritten} times since it was last written)`
            : one.group.words,
        );
      }
    }
  };

  const log = (entry: Entry): void => {
    const key = JSON.stringify([entry.kind, entry.reason, entry.subject]);
    const now = clock.now();
    const before = kept.get(key);
    kept.delete(key);
    if (before === undefined) {
      kept.set(key, {
        group: { ...entry, count: 1, firstSeen: now, lastSeen: now },
        writtenAt: now,
        unwritten: 0,
      });
      if (kept.size > GROUPS_KEPT) drop(kept.keys().next().value ?? key);
      write(entry.words);
      return;
    }
    const group = {
      ...before.group,
      words: entry.words,
      count: before.group.count + 1,
      lastSeen: now,
    };
    kept.set(key, {
      group,
      writtenAt: before.writtenAt,
      unwritten: before.unwritten + 1,
    });
    unwritten.add(key);
    writeDue(now);
  };

  const read = (
    gauge: keyof typeof UNREADABLE,
    reading: () => number | null,
  ): number | null => {
    const value = reading();
    if (value !== null) return value;
    const now = clock.monotonic();
    const warned = warnedAt.get(gauge);
    if (warned === undefined || now - warned >= UNREADABLE_WARN_MS) {
      warnedAt.set(gauge, now);
      log(UNREADABLE[gauge]);
    }
    return null;
  };

  const report: Report = (what, error) => {
    try {
      log({
        kind: "error",
        reason: "failed",
        subject: what,
        words: `${what}: ${errorWords(error)}`,
      });
    } catch {
      return;
    }
  };

  const phase = async <A>(name: string, work: () => Promise<A>): Promise<A> => {
    const running: Running = {
      name,
      startedAt: clock.monotonic(),
      endedAt: null,
    };
    phases.add(running);
    try {
      return await work();
    } finally {
      running.endedAt = clock.monotonic();
      finished.push({ name, ms: running.endedAt - running.startedAt });
    }
  };

  let heldInside = 0;

  const held = <A>(name: string, work: () => A): A => {
    const startedAt = clock.monotonic();
    const outside = heldInside;
    heldInside = 0;
    try {
      return work();
    } finally {
      const ms = clock.monotonic() - startedAt;
      const own = ms - heldInside;
      heldInside = outside + ms;
      heldSinceBeat.set(name, (heldSinceBeat.get(name) ?? 0) + own);
      heldInWindow.set(name, (heldInWindow.get(name) ?? 0) + own);
    }
  };

  const phasesWithin = (
    armedAt: number,
    now: number,
    blockedMs: number,
  ): ReturnType<typeof longest> =>
    longest(
      new Map(
        [...phases].map((running) => [
          running.name,
          Math.min(
            blockedMs,
            (running.endedAt ?? now) - Math.max(armedAt, running.startedAt),
          ),
        ]),
      ),
    );

  const watch = (signal: AbortSignal): void => {
    if (signal.aborted || beating) return;
    beating = true;
    let heapBefore = read("heap", gauges.heapBytes);
    let windowAt = clock.monotonic();
    let windowCpu = read("cpu", gauges.cpuMs);
    let handle: unknown = null;

    const closeWindow = (now: number): void => {
      const cpu = read("cpu", gauges.cpuMs);
      const windowMs = now - windowAt;
      if (
        cpu !== null &&
        windowCpu !== null &&
        (cpu - windowCpu) / windowMs > BUSY_SHARE
      ) {
        log({
          kind: "busy",
          reason: "over half a core",
          subject: MAIN_THREAD,
          words: busyLine((cpu - windowCpu) / windowMs, windowMs, heldInWindow),
        });
      }
      heldInWindow = new Map();
      windowAt = now;
      windowCpu = cpu;
    };

    const beat = (armedAt: number): void => {
      const now = clock.monotonic();
      const blockedMs = Math.round(now - armedAt - BEAT_MS);
      const heap = read("heap", gauges.heapBytes);
      if (blockedMs > BLOCKED_MS) {
        const freedMb =
          heap === null || heapBefore === null
            ? null
            : Math.max(0, Math.round((heapBefore - heap) / MB));
        const holders = longest(heldSinceBeat);
        const during = phasesWithin(armedAt, now, blockedMs);
        log({
          kind: "blocked",
          reason: "over a second",
          subject: MAIN_THREAD,
          words: blockedLine(blockedMs, holders, during, freedMb),
        });
      }
      writeDue(clock.now());
      heapBefore = heap ?? heapBefore;
      heldSinceBeat = new Map();
      for (const running of [...phases].filter((one) => one.endedAt !== null))
        phases.delete(running);
      if (now - windowAt >= WINDOW_MS) closeWindow(now);
      arm(now);
    };

    const arm = (armedAt: number): void => {
      handle = clock.setTimeout(() => {
        beat(armedAt);
      }, BEAT_MS);
    };

    signal.addEventListener(
      "abort",
      () => {
        clock.clearTimeout(handle);
        beating = false;
      },
      { once: true },
    );
    arm(clock.monotonic());
  };

  return {
    log,
    groups: () => [...kept.values()].map((one) => one.group).reverse(),
    report,
    phase,
    stamps: () => [...finished],
    held,
    watch,
  };
};
