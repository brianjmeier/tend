import { accountHome } from "../../../../packages/programs/src/home";
import type { McpPlace } from "../../../../packages/programs/src/mcp";
import type {
  Hand,
  ProgramName,
  ProgramTools,
  Skill,
  TendyId,
} from "../../../../packages/protocol/src/index";
import { sameCredential } from "../../../../packages/protocol/src/index";
import {
  programOf,
  type Adapters,
  type Made,
} from "../../../../packages/programs/src/adapters";
import type { Judge } from "../../../../packages/programs/src/acp/hook";
import type { SpentSign } from "../../../../packages/programs/src/spent";
import {
  chosenEntry,
  type Here,
  type ProgramEntry,
} from "../../../../packages/programs/src/entries";
import {
  gated,
  programToolsRefusal,
  sameRoute,
  type Capabilities,
  type Handover,
  type Hook,
  type LaunchPlan,
  type McpServer,
  type Program,
  type ProgramEvent,
  type ResumeToken,
  type Route,
  type TurnLimits,
  type Guidance,
} from "../../../../packages/programs/src/index";
import type { ProjectTaken } from "../../../../packages/programs/src/project-settings";
import { answerNeeded } from "../project-settings/card";
import type { ProjectWaits } from "../project-settings/index";
import {
  liveRun,
  RunId,
  type Run,
  type RunEnd,
} from "../../../../packages/programs/src/run";
import { serverName } from "../../../../packages/programs/src/server";
import { isOpening, skillText } from "../../../../packages/tend/src/role";
import {
  nowAt,
  tokenOf,
  nameOf,
  type Files,
  type World,
} from "../../../../packages/world/src/index";
import {
  isRunValues,
  runValues,
  secretsDir,
} from "../../../../packages/world/src/install";
import type { DaemonScope } from "../scope/daemon-runtime";
import { ownTask, type Report } from "../scope/task";
import type { HandOffWhy, WatchedProgram } from "../turns/index";
import { inFlight } from "../scope/serial";
import { endingLeftRunning } from "./left-running";

export type Helper = {
  readonly command: string;
  readonly args: readonly string[];
};

export type RunsOptions = {
  readonly api?: Made["api"];
  readonly withoutMcp: (
    tendy: TendyId,
    kind: Program["kind"],
    place: McpPlace,
  ) => Promise<LaunchPlan["withoutMcp"]>;
  /** The project an agent starts with here. While the person has yet to say, that is the project without what needs their word. */
  readonly project: (
    tendy: TendyId,
    kind: Program["kind"],
    place: { readonly cwd: string; readonly account: string | null },
  ) => Promise<ProjectTaken | ProjectWaits>;
  readonly world: World;
  readonly adapters: Adapters;
  readonly here: Here;
  readonly entries: (tendy: TendyId) => readonly ProgramEntry[];
  readonly spent: (tendy: TendyId) => readonly SpentSign[];
  readonly scope: DaemonScope;
  readonly report: Report;
  readonly under: string;
  readonly socket: string;
  readonly helper: Helper;
  readonly judge: Judge;
  readonly opened: (
    tendy: TendyId,
    run: RunId,
    running: WatchedProgram,
    can: Capabilities,
    limits: TurnLimits,
    on: Route,
  ) => void;
  readonly fresh: (
    tendy: TendyId,
    why: HandOffWhy,
    folder: string,
  ) => Promise<void>;
  readonly carry: (tendy: TendyId) => void;
  readonly answer: (tendy: TendyId) => ProgramTools;
  readonly noSignIn: (route: Route) => Promise<string | null>;
};

export type Holding = {
  readonly token: ResumeToken;
  readonly program: ProgramName;
  readonly server: string | null;
};

export type Launching = {
  readonly tendy: TendyId;
  readonly tools: readonly string[];
  readonly worktree: string | null;
  readonly skills: readonly Skill[];
  readonly brief: string;
  readonly route: Route;
  readonly home: Route;
  readonly resume: Holding | null;
  readonly history: History;
};

export type History = "new" | "kept" | "wentBack" | "forked" | "moved";

export type RunRecord = Run & {
  readonly built: Launching;
  readonly leftFrom: Route | null;
};

export type Launched =
  | { readonly kind: "launched"; readonly run: RunId }
  /** Nothing is started until the person has said what agents may use of this project. */
  | {
      readonly kind: "waits";
      readonly project: string;
      readonly why: string;
      /** What the program it will start takes at once. */
      readonly limits: TurnLimits;
    }
  | { readonly kind: "refused"; readonly why: string };

export type Runs = {
  launch(launching: Launching): Promise<Launched>;
  replace(tendy: TendyId, to: Route, handover: Handover): Promise<Launched>;
  live(tendy: TendyId): RunRecord | null;
  launching(tendy: TendyId): Promise<void> | null;
  over(run: RunId): Promise<void>;
  end(tendy: TendyId, by: Hand): Promise<void>;
  holder(credential: string): TendyId | null;
  /** The process each running program of a Tendy leads. */
  programs(): ReadonlyMap<TendyId, readonly number[]>;
  all(): readonly RunRecord[];
  forks(tendy: TendyId, route: Route): boolean;
  accepting(): boolean;
};

type Continuing =
  | {
      readonly kind: "continue";
      readonly token: ResumeToken;
      readonly server: string | null;
    }
  | { readonly kind: "fresh"; readonly why: HandOffWhy };

const continuing = (
  holding: Holding | null,
  from: ProgramName | null,
  to: ProgramName,
): Continuing => {
  if (holding !== null && holding.program === to)
    return { kind: "continue", token: holding.token, server: holding.server };
  const was = holding?.program ?? from;
  if (was !== null && was !== to)
    return { kind: "fresh", why: { kind: "moved", from: was, to } };
  return { kind: "fresh", why: { kind: "unnamed", on: to } };
};

/** What a launch does while the person has yet to say. One that carries on a conversation at work goes on without what they would be asked about. */
type Unanswered = "waits" | "goesOn";

type Started =
  | { readonly kind: "launched"; readonly run: RunId }
  | { readonly kind: "refused"; readonly why: string }
  | {
      readonly kind: "not-started";
      readonly why: string;
      /** Whether the conversation it was to carry on is taken for lost, so that a new one is opened. */
      readonly isLost: boolean;
    };

const resumeOf = (going: Continuing): LaunchPlan["resume"] =>
  going.kind === "continue" ? { kind: "continue", token: going.token } : null;

const plannedOf = (
  history: History,
  going: Continuing,
): LaunchPlan["resume"] =>
  history === "forked" && going.kind === "continue"
    ? { kind: "fork", token: going.token }
    : resumeOf(going);

const forkRefusal = (holding: Holding | null, to: ProgramName): string =>
  holding === null
    ? "there is no conversation to fork"
    : `a conversation is one program's: this one is ${holding.program}'s, and the launch runs on ${to}`;

const whyOf = (going: Continuing): HandOffWhy | null =>
  going.kind === "fresh" ? going.why : null;

const owedOf = (
  history: History,
  going: Continuing,
  on: ProgramName,
): HandOffWhy | null => {
  if (history === "new") return null;
  if (history === "wentBack" && going.kind === "fresh")
    return { kind: "wentBack" };
  if (history === "moved" && going.kind === "fresh")
    return { kind: "rehomed", on };
  return whyOf(going);
};

export const TOKEN_VARIABLE = "TEND_TENDY_TOKEN";

const CREDENTIAL_BYTES = 32;
const SERVER_NAME_MS = 60 * 60_000;

const briefed = (brief: string): readonly string[] =>
  brief.trim() === "" ? [] : [`Your brief: ${brief}`];

export const opensRole = (
  skills: readonly Skill[],
  programTools: ProgramTools,
): boolean => programTools === "all" && skills.some(isOpening);

export const launchGuidance = (
  { skills, brief }: Pick<Launching, "skills" | "brief">,
  programTools: ProgramTools,
): Guidance => {
  if (programTools === "all") {
    const cue = opensRole(skills, programTools)
      ? ["Read the `role` skill before your first action."]
      : [];
    return { items: [...cue, ...briefed(brief)] };
  }
  const opening = skills.filter(isOpening).map(skillText);
  const others = skills
    .filter((skill) => !isOpening(skill))
    .map((skill) => skill.body);
  return { items: [...opening, ...briefed(brief), ...others] };
};

export const workFolder =
  (files: Pick<Files, "createDirAll">, under: string) =>
  async (tendy: TendyId, worktree: string | null): Promise<string> => {
    const folder = worktree ?? `${under}/work/${tendy}`;
    if (worktree === null) await files.createDirAll(folder);
    return folder;
  };

export const runs = (options: RunsOptions): Runs => {
  const {
    world,
    adapters,
    here,
    entries,
    scope,
    report,
    under,
    socket,
    helper,
    opened,
    fresh,
    carry,
    answer,
  } = options;
  const workIn = workFolder(world.files, under);
  const programsWorld: World = {
    ...world,
    processes: endingLeftRunning(world, `${under}/programs`, scope, report),
  };
  const leading = new Map<TendyId, readonly number[]>();
  const notedFor = (tendy: TendyId): World => ({
    ...programsWorld,
    processes: {
      ...programsWorld.processes,
      pipe: async (cmd) => {
        const started = await programsWorld.processes.pipe(cmd);
        if (started.kind !== "started") return started;
        const { group } = started.piped;
        const { pgid } = group.id;
        leading.set(tendy, [...(leading.get(tendy) ?? []), pgid]);
        const over = (): void => {
          const left = leading.get(tendy)!.filter((one) => one !== pgid);
          if (left.length === 0) leading.delete(tendy);
          else leading.set(tendy, left);
        };
        void group.wait().then(over, over);
        return started;
      },
    },
  });
  const records: RunRecord[] = [];
  const credentials = new Map<string, TendyId>();
  const { pending: starting, track: trackStart } = inFlight<TendyId, void>();
  const enders = new Map<RunId, (why: RunEnd) => void>();
  const { pending: over, track: trackRun } = inFlight<RunId, void>();

  const update = (id: RunId, change: (run: RunRecord) => RunRecord): void => {
    const index = records.findIndex((run) => run.id === id);
    if (index >= 0) records[index] = change(records[index]!);
  };
  const credential = (): string => tokenOf(world.random, CREDENTIAL_BYTES);

  const helpers = (
    token: string,
    program: Program,
  ): { readonly mcp: McpServer; readonly hook: Hook | null } => {
    const env = { [TOKEN_VARIABLE]: token };
    return {
      mcp: {
        command: helper.command,
        args: [...helper.args, "mcp", "--socket", socket],
        env,
      },
      hook: gated(program.can())
        ? {
            command: helper.command,
            args: [
              ...helper.args,
              "hook",
              "--socket",
              socket,
              "--kind",
              program.kind,
            ],
            env,
          }
        : null,
    };
  };

  const programFor = (tendy: TendyId, route: Route): Program | string => {
    const chosen = chosenEntry(entries(tendy), here, route.program);
    return chosen.kind === "chosen"
      ? programOf(
          adapters,
          {
            world: notedFor(tendy),
            api: options.api,
            homes: `${under}/homes`,
            spent: () => options.spent(tendy),
            judge: options.judge,
          },
          chosen.entry,
        )
      : chosen.why;
  };

  const forks = (tendy: TendyId, route: Route): boolean => {
    const program = programFor(tendy, route);
    return typeof program !== "string" && program.can().fork;
  };

  const folderOf = async (run: RunId): Promise<string> => {
    const folder = `${under}/runs/${run}`;
    await world.files.createDirAll(folder);
    return folder;
  };

  const drawn = new Map<
    string,
    { readonly name: string; readonly until: number }
  >();

  // Its tools' names carry the server's, and a model provider reuses a prompt only while they are the same.
  const newServer = (program: Program, tools: readonly string[]): string => {
    if (!program.can().tellsServer) return serverName(world.random);
    const now = world.clock.now();
    for (const [key, { until }] of drawn) if (until <= now) drawn.delete(key);
    const key = JSON.stringify([program.name, tools]);
    const name = drawn.get(key)?.name ?? serverName(world.random);
    if (!drawn.has(key)) drawn.set(key, { name, until: now + SERVER_NAME_MS });
    return name;
  };

  const serverOf = (
    going: Continuing,
    program: Program,
    tools: readonly string[],
  ): string =>
    going.kind === "continue" && going.server !== null
      ? going.server
      : newServer(program, tools);

  const planFor = async (
    run: RunId,
    launching: Launching,
    programTools: ProgramTools,
    token: string,
    program: Program,
    resume: LaunchPlan["resume"],
    server: string,
    unanswered: Unanswered,
  ): Promise<LaunchPlan | Extract<Launched, { readonly kind: "waits" }>> => {
    const cwd = await workIn(launching.tendy, launching.worktree);
    const { credential } = launching.route;
    const account =
      credential.kind === "home"
        ? accountHome(`${under}/homes`, program.name, credential.name)
        : null;
    const found = await options.project(launching.tendy, program.kind, {
      cwd,
      account,
    });
    if ("goesOn" in found && unanswered === "waits")
      return {
        kind: "waits",
        project: found.project,
        why: `it waits for ${answerNeeded(found.project)}`,
        limits: program.limits(),
      };
    const project = "goesOn" in found ? found.goesOn() : found;
    return {
      cwd,
      project,
      withoutMcp: await options.withoutMcp(launching.tendy, program.kind, {
        cwd,
        account,
        project,
      }),
      folder: await folderOf(run),
      valuesAt: valuesOf(run),
      guidance: launchGuidance(launching, programTools),
      skills: programTools === "none" ? [] : launching.skills,
      route: launching.route,
      ...helpers(token, program),
      resume,
      server,
      programTools,
    };
  };

  const ended = (run: RunId, token: string, why: RunEnd): void => {
    credentials.delete(token);
    enders.delete(run);
    update(run, (record) =>
      record.ended === null
        ? { ...record, ended: { at: nowAt(world.clock), why } }
        : record,
    );
  };

  const valuesGone = (path: string): Promise<void> =>
    world.files
      .remove(path)
      .catch((error: unknown) => report(`removing ${path}`, error));

  const mine = new Set<string>();

  const valuesOf = (run: RunId): string => {
    const path = runValues(under, run);
    mine.add(path);
    return path;
  };

  ownTask(scope, "removing what earlier runs left", report, async () => {
    const folder = secretsDir(under);
    if ((await world.files.kind(folder)).kind === "missing") return;
    const left = (await world.files.list(folder)).filter(
      (path) =>
        isRunValues(path) &&
        ![...mine].some((own) => path.includes(nameOf(own))),
    );
    await Promise.all(left.map(valuesGone));
  });

  const held = async (
    tendy: TendyId,
    work: () => Promise<Launched>,
  ): Promise<Launched> => {
    if (!scope.accepting)
      return { kind: "refused", why: "the daemon is stopping" };
    const done = Promise.withResolvers<void>();
    trackStart(tendy, done.promise);
    try {
      return await work();
    } finally {
      done.resolve();
    }
  };

  const live = (tendy: TendyId): RunRecord | null =>
    records.find((run) => run.tendy === tendy && run.ended === null) ?? null;

  const launch = async (launching: Launching): Promise<Launched> => {
    const { tendy } = launching;
    if (liveRun(records, tendy) !== null || starting.has(tendy))
      return { kind: "refused", why: `${tendy} has a live run already` };
    const program = programFor(tendy, launching.route);
    if (typeof program === "string") return { kind: "refused", why: program };
    const going = continuing(launching.resume, null, launching.route.program);
    if (launching.history === "forked" && going.kind === "fresh")
      return {
        kind: "refused",
        why: forkRefusal(launching.resume, launching.route.program),
      };
    return held(tendy, async () => {
      const id = RunId.spelled(`run-${world.ids.mint()}`);
      const token = credential();
      return opening(
        id,
        program,
        launching,
        plannedOf(launching.history, going),
        serverOf(going, program, launching.tools),
        token,
        sameRoute(launching.route, launching.home) ? null : launching.home,
        owedOf(launching.history, going, launching.route.program),
        "waits",
      );
    });
  };

  const replace = async (
    tendy: TendyId,
    to: Route,
    handover: Handover,
  ): Promise<Launched> => {
    const was = live(tendy);
    if (was === null)
      return { kind: "refused", why: `${tendy} has no live run to move` };
    if (starting.has(tendy))
      return { kind: "refused", why: `${tendy} is being launched already` };
    const program = programFor(tendy, to);
    if (typeof program === "string") return { kind: "refused", why: program };
    const unsigned = await options.noSignIn(to);
    if (unsigned !== null) return { kind: "refused", why: unsigned };
    const going: Continuing =
      handover.kind === "written"
        ? {
            kind: "fresh",
            why: {
              kind: "written",
              from: was.plan.route.program,
              to: to.program,
              words: handover.words,
            },
          }
        : continuing(
            was.token === null ||
              handover.kind === "provider" ||
              ((was.plan.route.credential.kind === "tag" ||
                to.credential.kind === "tag") &&
                !sameCredential(was.plan.route.credential, to.credential))
              ? null
              : {
                  token: was.token,
                  program: was.plan.route.program,
                  server: was.plan.server,
                },
            was.plan.route.program,
            to.program,
          );
    return held(tendy, async () => {
      const id = RunId.spelled(`run-${world.ids.mint()}`);
      const token = credential();
      const launched = await opening(
        id,
        program,
        { ...was.built, route: to },
        resumeOf(going),
        serverOf(going, program, was.built.tools),
        token,
        sameRoute(to, was.built.home) ? null : was.plan.route,
        whyOf(going),
        "goesOn",
      );
      if (launched.kind === "launched") {
        update(was.id, (record) => ({
          ...record,
          ended: { at: nowAt(world.clock), why: { kind: "replaced", by: id } },
        }));
        enders.get(was.id)?.({ kind: "replaced", by: id });
      }
      return launched;
    });
  };

  const opening = async (
    id: RunId,
    program: Program,
    built: Launching,
    resume: LaunchPlan["resume"],
    server: string,
    token: string,
    leftFrom: Route | null,
    why: HandOffWhy | null,
    unanswered: Unanswered,
  ): Promise<Launched> => {
    const programTools = answer(built.tendy);
    const unfit = programToolsRefusal(programTools, program);
    if (unfit !== null) return { kind: "refused", why: unfit };
    const plan = await planFor(
      id,
      built,
      programTools,
      token,
      program,
      resume,
      server,
      unanswered,
    );
    if ("kind" in plan) return plan;
    const launched = await started(id, program, built, plan, token, leftFrom);
    if (launched.kind === "not-started" && launched.isLost)
      return reopened(
        program,
        built,
        plan.route.program,
        leftFrom,
        launched.why,
      );
    if (launched.kind === "not-started")
      return {
        kind: "refused",
        why: `${program.name} did not start: ${launched.why}`,
      };
    if (launched.kind === "launched" && why !== null)
      await fresh(built.tendy, why, plan.folder);
    return launched;
  };

  const reopened = async (
    program: Program,
    built: Launching,
    on: ProgramName,
    leftFrom: Route | null,
    why: string,
  ): Promise<Launched> => {
    const id = RunId.spelled(`run-${world.ids.mint()}`);
    return opening(
      id,
      program,
      built,
      null,
      newServer(program, built.tools),
      credential(),
      leftFrom,
      { kind: "unreopened", on, why },
      "goesOn",
    );
  };

  const reopenAfter = (
    program: Program,
    built: Launching,
    on: ProgramName,
    leftFrom: Route | null,
  ): Promise<void> =>
    held(built.tendy, () =>
      reopened(program, built, on, leftFrom, "it ended before its first turn"),
    )
      .then((launched) => {
        if (launched.kind === "refused")
          report(
            `launching ${built.tendy} on a new conversation after ${program.name} could not reopen its own`,
            new Error(launched.why),
          );
        else carry(built.tendy);
      })
      .catch((error: unknown) =>
        report(
          `launching ${built.tendy} on a new conversation after ${program.name} could not reopen its own`,
          error,
        ),
      );

  const started = async (
    id: RunId,
    program: Program,
    built: Launching,
    plan: LaunchPlan,
    token: string,
    leftFrom: Route | null,
  ): Promise<Started> => {
    const tendy = built.tendy;
    const outcome = Promise.withResolvers<Started>();
    ownTask(scope, `the run ${id} of ${tendy}`, report, async (signal) => {
      const replaced = new AbortController();
      const ending = AbortSignal.any([signal, replaced.signal]);
      credentials.set(token, tendy);
      const launched = await program
        .launch(plan, ending)
        .catch(
          (error: unknown) =>
            ({ kind: "invalid", why: String(error) }) as const,
        );
      if (launched.kind !== "running") {
        credentials.delete(token);
        await valuesGone(plan.valuesAt);
        outcome.resolve({
          kind: "not-started",
          why: launched.why,
          isLost:
            plan.resume?.kind === "continue" &&
            (launched.kind === "lost" || !program.can().tellsLost),
        });
        return;
      }
      records.push({
        id,
        tendy,
        plan,
        startedAt: nowAt(world.clock),
        token: null,
        ended: null,
        built,
        leftFrom,
      });
      let exit: RunEnd = { kind: "exited", code: null };
      let turned = false;
      const reopening = Promise.withResolvers<void>();
      const reopens = (): boolean =>
        plan.resume !== null &&
        !turned &&
        !ending.aborted &&
        exit.kind === "exited";
      const finished = Promise.withResolvers<void>();
      trackRun(id, finished.promise);
      enders.set(id, (why) => {
        exit = why;
        replaced.abort();
      });
      const read = Promise.withResolvers<void>();
      const seen = (event: ProgramEvent): void => {
        if (event.kind === "resumable")
          update(id, (record) => ({ ...record, token: event.token }));
        if (event.kind === "exited" && exit.kind === "exited")
          exit = { kind: "exited", code: event.code };
        if (event.kind === "turn-started" || event.kind === "own-turn-started")
          turned = true;
        if (event.kind === "exited" && reopens())
          trackStart(tendy, reopening.promise);
      };
      const inner = launched.running;
      const watched: WatchedProgram = {
        endedByTend: ending,
        deliver: async (delivery) => {
          const answer = await inner.deliver(delivery);
          if (answer.kind === "gone" && reopens())
            trackStart(tendy, reopening.promise);
          return answer;
        },
        stop: () => inner.stop(),
        answer: (asked, answer) => inner.answer(asked, answer),
        compact: (keep) => inner.compact(keep),
        recheckBackground: () => inner.recheckBackground(),
        events: async function* () {
          try {
            for await (const event of inner.events()) {
              seen(event);
              yield event;
            }
          } catch (error) {
            read.resolve();
            throw error;
          }
          read.resolve();
        },
      };
      const stopped = new Promise<void>((resolve) => {
        if (ending.aborted) resolve();
        ending.addEventListener("abort", () => resolve(), { once: true });
      });
      try {
        try {
          opened(
            tendy,
            id,
            watched,
            program.can(),
            program.limits(),
            plan.route,
          );
        } catch (error) {
          outcome.resolve({
            kind: "refused",
            why: `the run's conversation did not open: ${String(error)}`,
          });
          throw error;
        }
        outcome.resolve({ kind: "launched", run: id });
        await Promise.race([read.promise, stopped]);
      } finally {
        ended(
          id,
          token,
          signal.aborted ? { kind: "stopped", by: { kind: "tend" } } : exit,
        );
        await valuesGone(plan.valuesAt);
        finished.resolve();
      }
      if (reopens())
        await reopenAfter(program, built, plan.route.program, leftFrom);
      reopening.resolve();
    });
    return outcome.promise;
  };

  return {
    launch,
    replace,
    live,
    launching: (tendy) => starting.get(tendy) ?? null,
    over: (run) => over.get(run) ?? Promise.resolve(),
    end: async (tendy, by) => {
      const run = live(tendy);
      if (run === null) return;
      const finishing = over.get(run.id) ?? Promise.resolve();
      enders.get(run.id)?.({ kind: "stopped", by });
      await finishing;
    },
    holder: (token) => credentials.get(token) ?? null,
    programs: () => leading,
    forks,
    accepting: () => scope.accepting,
    all: () => [...records],
  };
};
