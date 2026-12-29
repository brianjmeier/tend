import {
  TEND_HAND,
  BuildId,
  closest,
  decodeWith,
  placingBuild,
  type Answer,
  type Json,
  type MachineEntry,
  type MachineLink,
  type MachinePress,
  type MachineStart,
  type MachineVerb,
  type OwnHandOff,
} from "../../../../packages/protocol/src/index";
import type { Pipe } from "../../../../packages/pipe/src/index";
import { done, refused } from "../../../../packages/tend/src/answers";
import {
  nowAt,
  sleep,
  type MachineId,
  type World,
} from "../../../../packages/world/src/index";
import type { Entry } from "../diagnostics/index";
import type { Link, LinkCredential, LinkState, Served } from "../link/index";
import type { Report } from "../scope/task";
import { serially } from "../scope/serial";
import { heardOver, type Heard, type HeardKept } from "./heard";
import { linksServing } from "./index";
import type { Listings } from "./listings";
import { MACHINES_LINKED, namedOnce, readLinked, twiceWords } from "./linked";
import { press, wireLink } from "./press";
import {
  keepStarted,
  lookFar,
  startFar,
  type FarCommand,
  type Started,
} from "./start";
import {
  parkedPipe,
  parking,
  stateOfDaemon,
  stopFar,
  type Parking,
  type Stopping,
  type StopHow,
} from "./stop";
import { TAKE_OVER_MS } from "./take-over";

export type Ready =
  | { readonly kind: "ready"; readonly far: FarCommand }
  | { readonly kind: "refused"; readonly why: string };

export type Swept =
  | { readonly kind: "done" }
  | { readonly kind: "refused"; readonly why: string };

export type Reached = {
  readonly pipe: Pipe;
  readonly otherBuild: "logged" | "replaced";
  ready(
    doing: (start: MachineStart) => void,
    signal: AbortSignal,
  ): Promise<Ready>;
  stopping(signal: AbortSignal): Promise<Stopping>;
  linked(signal: AbortSignal): Promise<Swept>;
  handOwn(signal: AbortSignal): Promise<Swept>;
  ownHandOff(): OwnHandOff;
};

export const toldReach =
  (reach: (alias: string) => Pipe, far: FarCommand) =>
  (_machine: MachineId, alias: string): Reached => ({
    pipe: reach(alias),
    otherBuild: "logged",
    ready: async () => ({ kind: "ready", far }),
    stopping: async () => {
      const read = stateOfDaemon(far.daemon);
      return read.kind === "read"
        ? { kind: "ready", stopper: { helper: far.helper, state: read.state } }
        : read;
    },
    linked: async () => ({ kind: "done" }),
    handOwn: async () => ({ kind: "done" }),
    ownHandOff: () => ({ kind: "clear" }),
  });

export type LinkingOptions = {
  readonly credential: LinkCredential;
  readonly serves: Served;
  readonly reach: (machine: MachineId, alias: string) => Reached;
  readonly world: Pick<World, "clock" | "ids">;
  readonly report: Report;
  readonly life: AbortSignal;
  readonly listings: Pick<Listings, "follow" | "keepOnly" | "tendies">;
  readonly heard: HeardKept;
  readonly build: BuildId;
  readonly log: (entry: Entry) => void;
  readonly touched: () => void;
};

export const FAR_BUILD = "daemon.build";

export type Linking = {
  follow(value: Json): Promise<Answer>;
  link(machine: MachineId): Link | null;
  links(): readonly MachineLink[];
  entries(): readonly MachineEntry[];
  press(pressed: MachinePress): Promise<Answer>;
  connected(heard: () => void, signal: AbortSignal): void;
  codeReloaded(): void;
};

export const hearing = (): {
  readonly connected: Linking["connected"];
  readonly tell: () => void;
} => {
  const hearers = new Set<() => void>();
  return {
    connected: (heard, signal) => {
      if (signal.aborted) return;
      hearers.add(heard);
      signal.addEventListener("abort", () => hearers.delete(heard), {
        once: true,
      });
    },
    tell: () => hearers.forEach((heard) => heard()),
  };
};

type Kept = {
  readonly alias: string;
  readonly link: Link;
  readonly keeping: AbortController;
  readonly parked: Parking;
  start(signal: AbortSignal): Promise<Answer>;
  look(signal: AbortSignal): Promise<Started>;
  stop(how: StopHow): Promise<Answer>;
  mark(stopped: boolean): Promise<void>;
  starting: boolean;
  readonly heard: Heard;
  updating(): boolean;
  readonly handOwn: () => void;
  readonly ownHandOff: () => OwnHandOff;
  build: BuildId | null;
  doing: MachineStart;
  replacedFrom: BuildId | null;
};

const STOPS: readonly MachineVerb[] = ["stop", "start", "restart", "forceStop"];

const startAgain = async (machine: MachineId, one: Kept): Promise<Answer> => {
  if (one.starting)
    return refused("invalid", `${machine}'s daemon is being started already`);
  await one.mark(false);
  return one.start(one.keeping.signal);
};

const pressOn = (
  machine: MachineId,
  verb: MachineVerb,
  one: Kept,
): Promise<Answer> => {
  const stopped = one.parked.parked();
  if (one.doing.kind === "stopping" && STOPS.includes(verb))
    return Promise.resolve(
      refused("invalid", `${machine}'s daemon is being stopped already`),
    );
  if (verb === "stop")
    return one.starting && one.doing.kind !== "placing"
      ? Promise.resolve(
          refused(
            "invalid",
            `${machine}'s daemon is being started: stop it once it has started`,
          ),
        )
      : one.stop({ kind: "ask" });
  if (verb === "forceStop")
    return one.doing.kind === "stillHeld"
      ? one.stop({ kind: "kill", pid: one.doing.pid })
      : Promise.resolve(
          refused(
            "invalid",
            `Force stop ends a daemon that would not stop when asked, and ${machine}'s was not refused a stop: press Stop first`,
          ),
        );
  if (verb === "start")
    return stopped
      ? startAgain(machine, one)
      : Promise.resolve(
          refused(
            "invalid",
            `${machine}'s daemon was not stopped: Restart starts it again`,
          ),
        );
  if (verb === "restart" && stopped) return startAgain(machine, one);
  if (verb === "reconnect" && stopped)
    return Promise.resolve(
      refused(
        "invalid",
        `${machine} is stopped, so its link is not dialled: Start starts it`,
      ),
    );
  return press(verb, {
    machine,
    link: one.link,
    starting: one.starting,
    restart: () => one.start(one.keeping.signal),
  });
};

export const OWN_RETRY_MS = 30_000;

export const OWN_RETRY_MOST_MS = 5 * 60_000;

const ownWaitOf = (failures: number): number =>
  Math.min(OWN_RETRY_MS * 2 ** (failures - 1), OWN_RETRY_MOST_MS);

type Twice = {
  readonly host: string;
  readonly since: string;
  readonly why: string;
};

export const linking = (options: LinkingOptions): Linking => {
  const {
    credential,
    serves,
    reach,
    world,
    report,
    life,
    listings,
    heard,
    build,
    log,
    touched,
  } = options;
  const links = linksServing(credential, serves, world, report, life);
  const kept = new Map<MachineId, Kept>();
  const twice = new Map<MachineId, Twice>();
  const connects = hearing();
  const inTurn = serially();

  const unlink = (machine: MachineId, was: Kept): void => {
    was.keeping.abort();
    links.remove(machine);
    kept.delete(machine);
  };

  const linkNew = (machine: MachineId, alias: string): void => {
    const reached = reach(machine, alias);
    const { pipe } = reached;
    const parked = parking(heard.stopped(machine) !== null);
    const added = links.add(machine, parkedPipe(pipe, parked));
    const keeping = new AbortController();
    const signal = AbortSignal.any([life, keeping.signal]);
    const stopped = async (how: StopHow): Promise<Answer> => {
      const read = await reached.stopping(signal);
      if (read.kind === "refused") return refused("invalid", read.why);
      const answer = await stopFar(
        pipe,
        machine,
        read.stopper,
        how,
        world.clock,
        signal,
      );
      if (answer.kind === "stillHeld") {
        doing({ kind: "stillHeld", pid: answer.pid });
        const verb = how.kind === "ask" ? "was asked to stop" : "was killed";
        return refused(
          "invalid",
          `${machine}'s daemon, pid ${answer.pid}, ${verb} and still holds its folder after ${TAKE_OVER_MS / 1000} s${how.kind === "ask" ? ": Force stop ends it" : ""}`,
        );
      }
      if (answer.kind === "refused") return refused("invalid", answer.why);
      return done(answer.kind, machine);
    };
    const handing = serially();
    let latest = new AbortController();
    const landed = (): Promise<boolean> =>
      reached.handOwn(signal).then(
        (put) => put.kind === "done",
        (error: unknown) => {
          report(`putting your folder on ${machine} failed`, error);
          return false;
        },
      );
    const keepHanding = async (by: AbortSignal): Promise<void> => {
      let failures = 0;
      while (one.build === build && !by.aborted) {
        if (!one.starting) {
          const done = await landed();
          touched();
          if (done) return;
          failures += 1;
        }
        await sleep(world.clock, ownWaitOf(failures), by).catch(
          () => undefined,
        );
      }
    };
    const handOwn = (): void => {
      latest.abort();
      latest = new AbortController();
      const by = AbortSignal.any([signal, latest.signal]);
      void handing(() => keepHanding(by)).catch((error: unknown) =>
        report(`keeping your folder on ${machine} failed`, error),
      );
    };
    let placing = new AbortController();
    const begun = async <A extends Started>(
      by: AbortSignal,
      run: (far: FarCommand) => Promise<A>,
    ): Promise<A | Answer> => {
      one.starting = true;
      const stop = new AbortController();
      placing = stop;
      try {
        doing({ kind: "asking" });
        const ready = await reached
          .ready(
            (start) => {
              if (!stop.signal.aborted) doing(start);
            },
            AbortSignal.any([by, stop.signal]),
          )
          .catch((error: unknown) => {
            if (stop.signal.aborted || by.aborted) return null;
            return {
              kind: "refused" as const,
              why: error instanceof Error ? error.message : String(error),
            };
          });
        if (ready === null || stop.signal.aborted)
          return refused(
            "invalid",
            `${machine} was stopped before Tend was put there`,
          );
        if (ready.kind === "refused") {
          doing({ kind: "failed", why: ready.why });
          return refused("invalid", ready.why);
        }
        doing({ kind: "starting" });
        const answer = await run(ready.far);
        doing(
          answer.kind === "refused"
            ? { kind: "failed", why: answer.refusal.why }
            : { kind: "steady" },
        );
        if (answer.kind === "done") added.redial();
        return answer;
      } finally {
        one.starting = false;
      }
    };
    const one: Kept = {
      alias,
      link: added,
      keeping,
      parked,
      mark: async (stop) => {
        if (stop) parked.park();
        else parked.unpark();
        await heard.markStopped(machine, stop ? nowAt(world.clock) : null);
        if (!stop) added.redial();
        touched();
      },
      stop: async (how) => {
        doing({ kind: "stopping" });
        touched();
        try {
          if (how.kind === "ask") {
            const marked = one.mark(true);
            placing.abort();
            await marked;
          }
          return await stopped(how);
        } finally {
          if (one.doing.kind === "stopping") doing({ kind: "steady" });
          touched();
        }
      },
      starting: false,
      heard: heardOver(machine, added, touched, signal, heard, report, true),
      updating: () => {
        if (connection !== 0 || !placingBuild(one.doing)) return false;
        const entry = one.heard.entry();
        return (
          entry.kind === "notConnected" &&
          (entry.reach.kind === "down" || entry.reach.kind === "trying")
        );
      },
      handOwn,
      ownHandOff: () => reached.ownHandOff(),
      build: null,
      doing: { kind: "steady" },
      replacedFrom: null,
      start: (by) =>
        begun(by, (far) =>
          startFar(pipe, machine, far, credential, world.clock, by),
        ),
      look: (by) =>
        begun(by, (far) =>
          lookFar(pipe, machine, far, credential, world.clock, by),
        ),
    };
    const doing = (start: MachineStart): void => {
      const updating = one.updating();
      one.doing = start;
      if (updating !== one.updating()) touched();
    };
    const replace = (other: BuildId): void => {
      if (reached.otherBuild !== "replaced" || one.starting || parked.parked())
        return;
      if (one.replacedFrom === other) {
        report(
          `the build of the machine you sit at did not take the place of another on ${machine}`,
          new Error(
            `${machine} still runs build ${other} after the machine you sit at put ${build} there and started it`,
          ),
        );
        return;
      }
      one.replacedFrom = other;
      void one.start(signal).then(
        (answer) => {
          if (answer.kind === "refused" && !signal.aborted && !parked.parked())
            report(
              `the build of the machine you sit at was not put in place of another on ${machine}`,
              new Error(answer.refusal.why),
            );
        },
        (error: unknown) =>
          report(
            `putting the build of the machine you sit at in place of another on ${machine} failed`,
            error,
          ),
      );
    };
    const sweep = (): void => {
      void reached.linked(signal).then(
        (swept) => {
          if (swept.kind === "refused" && !signal.aborted)
            report(
              `the builds the machine you sit at no longer runs were left on ${machine}`,
              new Error(swept.why),
            );
        },
        (error: unknown) =>
          report(
            `removing the builds the machine you sit at no longer runs from ${machine} failed`,
            error,
          ),
      );
    };
    let was: LinkState = added.state();
    let connection = 0;
    const hear = async (heard: number): Promise<void> => {
      const asked = await added.request(
        world.ids.mint(),
        TEND_HAND,
        FAR_BUILD,
        {},
        signal,
      );
      if (heard !== connection || signal.aborted) return;
      const read =
        asked.kind === "fault"
          ? ({ kind: "refused", why: asked.fault.reason } as const)
          : decodeWith(BuildId, asked.value);
      if (read.kind === "refused") {
        report(
          `${machine} did not say which build it runs`,
          new Error(read.why),
        );
        return;
      }
      one.build = read.value;
      if (read.value === build) {
        one.replacedFrom = null;
        sweep();
        one.handOwn();
        return;
      }
      log({
        kind: "link",
        reason: "another build",
        subject: machine,
        words: `${machine} runs build ${read.value}, and the machine you sit at runs ${build}`,
      });
      replace(read.value);
    };
    added.watch((next) => {
      if (next.kind === "connected" && was.kind !== "connected") {
        connection += 1;
        void hear(connection).catch((error: unknown) =>
          report(`hearing which build ${machine} runs failed`, error),
        );
        connects.tell();
      }
      if (next.kind !== "connected") one.build = null;
      was = next;
    }, signal);
    kept.set(machine, one);
    listings.follow(machine, added, signal);
    void keepStarted(
      machine,
      added,
      { start: one.start, look: one.look, starting: () => one.starting },
      parked,
      world.clock,
      log,
      report,
      signal,
    ).catch((error: unknown) =>
      report(`keeping the daemon on ${machine} started failed`, error),
    );
  };

  const followNow = async (value: Json): Promise<Answer> => {
    const read = readLinked(value);
    if (read.kind === "refused") return refused("invalid", read.why);
    const lists = new Set(listings.tendies().map((one) => one.machine));
    const named = namedOnce(read.linked, (name) => lists.has(name));
    for (const [machine, was] of [...kept]) {
      if (named.linked.get(machine) !== was.alias) unlink(machine, was);
    }
    const before = new Map(twice);
    twice.clear();
    for (const [machine, holder] of named.twice) {
      const host = read.linked.get(machine)!;
      const why = twiceWords(machine, host, holder);
      const since = before.get(machine)?.since ?? nowAt(world.clock);
      twice.set(machine, { host, since, why });
      if (before.get(machine)?.why !== why)
        report(`${MACHINES_LINKED}: ${machine} is not linked`, new Error(why));
    }
    await listings.keepOnly([...named.linked.keys()]);
    await heard.keepOnly([...named.linked.keys()]);
    for (const [machine, alias] of named.linked) {
      if (!kept.has(machine)) linkNew(machine, alias);
    }
    return done("linked", [...named.linked.keys()]);
  };

  return {
    follow: (value) => inTurn(() => followNow(value)),
    link: (machine) => links.get(machine),
    links: () => [
      ...[...kept].map(([machine, one]) => ({
        machine,
        host: one.alias,
        link: one.updating()
          ? { kind: "updating" as const }
          : wireLink(one.link.state()),
        seen: one.heard.seen(),
        build: one.build,
        start: one.doing,
        ownHandOff: one.ownHandOff(),
      })),
      ...[...twice].map(([machine, { host, since, why }]): MachineLink => ({
        machine,
        host,
        link: { kind: "down", since },
        seen: null,
        build: null,
        start: { kind: "failed", why },
        ownHandOff: { kind: "clear" },
      })),
    ],
    entries: () =>
      [...kept.values()].map((one): MachineEntry => {
        const entry = one.heard.entry();
        return entry.kind === "notConnected" && one.updating()
          ? { ...entry, reach: { kind: "trying" } }
          : entry;
      }),
    press: async (pressed) => {
      const machine = pressed.machine as MachineId;
      const one = kept.get(machine);
      const other = twice.get(machine);
      if (other !== undefined) return refused("invalid", other.why);
      if (one === undefined)
        return refused(
          { kind: "unknown", closest: closest(pressed.machine, kept.keys()) },
          `Tend links no machine ${pressed.machine}`,
        );
      return pressOn(machine, pressed.verb, one);
    },
    connected: connects.connected,
    codeReloaded: () => {
      for (const one of kept.values()) if (one.build === build) one.handOwn();
    },
  };
};
