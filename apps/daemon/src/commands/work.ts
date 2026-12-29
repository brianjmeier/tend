import type { TendyId } from "../../../../packages/protocol/src/index";
import { worksElsewhere } from "../../../../toolkits/resources/heavy";
import { beneath, type Running } from "./running";

/** How long after it was allowed the first process of a command may come. */
export const STARTS_WITHIN_MS = 5_000;
export const SETTLES_MS = 3_000;

// A watcher or a command that hangs keeps no slot. One that works again later is counted by what it uses.
const QUIET_AFTER_MS = 2 * 60_000;
// Docker and Gradle work outside the command, which then looks quiet for longer.
const QUIET_ELSEWHERE_MS = 15 * 60_000;
// Whatever a command is, it keeps others waiting no longer than this.
const SLOT_AT_MOST_MS = 30 * 60_000;
const QUIET_CORES = 0.5;
const FILLS_AFTER_MS = 15_000;
const FILLS_CORES = 1.5;

/** The CPU seconds used since a moment. */
type Worked = { readonly since: number; readonly seconds: number };

export type Command = {
  readonly line: string;
  readonly named: string;
  /** What ran before it was allowed. */
  readonly before: ReadonlySet<number>;
  readonly at: number;
  /** The processes that came right after it was allowed, which are the command. */
  readonly roots: Set<number>;
  /** Whether the command is known by now, so what starts later is something else. */
  known: boolean;
  worked: Worked;
};

/** Reads, from one look at the processes to the next, which commands go on and which Tendies fill the machine. */
export const workSeen = () => {
  const busy = new Map<TendyId, Worked & { readonly fills: boolean }>();
  let usedBefore: ReadonlyMap<number, number> | null = null;
  let lookedAt = 0;

  // What was used since the look before. A process that is new since then used all it has.
  const usedIn = (these: readonly Running[]): number => {
    const before = usedBefore;
    return before === null
      ? 0
      : these.reduce(
          (sum, one) =>
            sum + Math.max(0, one.used - (before.get(one.pid) ?? 0)),
          0,
        );
  };

  const isNew = ({ pid }: Running): boolean =>
    usedBefore !== null && !usedBefore.has(pid);

  // The command is what comes first after it was allowed, with all beneath it. A server or a tool started later is not, nor is what Tend itself runs there, such as the hook of the next command.
  const processesOf = (
    command: Command,
    under: readonly Running[],
    all: readonly Running[],
    at: number,
  ): readonly Running[] => {
    if (!command.known) {
      const came = new Set(
        under.map((one) => one.pid).filter((pid) => !command.before.has(pid)),
      );
      for (const one of under)
        if (came.has(one.pid) && !came.has(one.parent) && !one.isTends)
          command.roots.add(one.pid);
      const since = at - command.at;
      command.known =
        since >= STARTS_WITHIN_MS ||
        (since >= SETTLES_MS && command.roots.size > 0);
      if (command.known) command.worked = { since: at, seconds: 0 };
    }
    const roots = under.filter((one) => command.roots.has(one.pid));
    return [
      ...roots,
      ...beneath(
        roots.map((one) => one.pid),
        all,
      ),
    ];
  };

  const isOver = (
    command: Command,
    processes: readonly Running[],
    at: number,
  ): boolean => {
    if (!command.known) return false;
    if (processes.length === 0 || at - command.at >= SLOT_AT_MOST_MS)
      return true;
    // What is over between two looks is not in what they used, so a look that finds a new program counts as one busy core.
    const used = Math.max(
      usedIn(processes),
      processes.some(isNew) ? (at - lookedAt) / 1_000 : 0,
    );
    const { since } = command.worked;
    const seconds = command.worked.seconds + used;
    const lasted = at - since;
    const quietAfter = worksElsewhere(command.named)
      ? QUIET_ELSEWHERE_MS
      : QUIET_AFTER_MS;
    const isRead = lasted >= quietAfter;
    command.worked = isRead ? { since: at, seconds: 0 } : { since, seconds };
    return isRead && seconds < (QUIET_CORES * lasted) / 1_000;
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

  return {
    /** How many Tendies fill the machine with something nobody knew to be heavy. */
    fillers: (): number => [...busy.values()].filter((one) => one.fills).length,

    /** The Tendies whose command is over, by this look. */
    look: (
      at: number,
      all: readonly Running[],
      programs: ReadonlyMap<TendyId, readonly number[]>,
      commands: ReadonlyMap<TendyId, Command>,
    ): readonly TendyId[] => {
      const over: TendyId[] = [];
      for (const tendy of new Set([...programs.keys(), ...commands.keys()])) {
        const under = beneath(programs.get(tendy) ?? [], all);
        const command = commands.get(tendy);
        const processes =
          command === undefined ? [] : processesOf(command, under, all, at);
        if (command !== undefined && isOver(command, processes, at))
          over.push(tendy);
        const own = new Set(processes.map((one) => one.pid));
        counts(
          tendy,
          under.filter((one) => !own.has(one.pid)),
          at,
        );
      }
      for (const tendy of busy.keys())
        if (!programs.has(tendy)) busy.delete(tendy);
      lookedAt = at;
      usedBefore = new Map(all.map((one) => [one.pid, one.used]));
      return over;
    },

    /** The processes could not be read, so nothing is known of what runs. */
    blind: (): void => {
      busy.clear();
      usedBefore = null;
    },
  };
};
