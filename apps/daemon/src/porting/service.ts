import {
  questionsOf,
  RoleId,
  SayId,
  type Answer,
  type BuildId,
  type Call,
  type TendyId,
  type TendyStart,
} from "../../../../packages/protocol/src/index";
import { done, refusal, refused } from "../../../../packages/tend/src/answers";
import {
  hexOf,
  thrownWords,
  type World,
} from "../../../../packages/world/src/index";
import { runtimeBeside, sdkDigest } from "../../../pack/src/index";
import { reminderStated, takenOf, type Asks, type InName } from "../asks/index";
import {
  BE_BUN,
  checkedCode,
  clipped,
  type Broken,
  type CodeChecked,
  type Compiler,
} from "../prepare/code";
import { carriedBeside } from "../loader/sdk";
import {
  changedIn,
  portFolder,
  type AgentEnded,
  type AgentRun,
  type FolderState,
  type Held,
  type Left,
  type PortCall,
  type Ported,
  type Problem,
  type Still,
  type Stood,
} from "./index";
import { gitFolder, sdkChange } from "./git";
import { broughtWords, digestAt, type Told } from "./bring-up";
import { roundsKept, type Round } from "./rounds";
import type { Report } from "../scope/task";
import { eachChange, type Pulse } from "../serve/pulse";
import type { Writer } from "../state/index";

type Pairs = readonly (readonly [string, string])[];

type Place = Pick<World, "files" | "processes" | "clock" | "ids" | "crypto">;

export const PORT_WITHIN_MS = 20 * 60_000;

export const PORT_PREFIX = "sdk-port-";

export const PORT_NAME = "SDK port";

const ASK = "Ask Home";

const MOST_LEFT = 160;

const MOST_NAMED = 10;

const STAGED_DAEMONS: readonly string[] = [
  "Tend.app/Contents/MacOS/tend-daemon",
  "Tend/bin/tend-daemon",
];

export type PortingOptions = {
  readonly world: Place;
  readonly writer: Writer;
  readonly under: string;
  readonly sdk: string;
  readonly reach: () => Pairs;
  folder(): string | null;
  home(): TendyId | null;
  nameTaken(name: string): boolean;
  start(start: TendyStart): Promise<Answer>;
  resultOf(tendy: TendyId): Answer;
  hasEnded(tendy: TendyId): boolean;
  limit(tendy: TendyId): Promise<void>;
  end(tendy: TendyId, home: TendyId, why: string): Promise<Answer>;
  asks(): Asks | null;
  say(tendy: TendyId, words: string, id: SayId): Promise<Answer>;
  readonly report: Report;
};

export type Porting = {
  port(build: BuildId): Promise<Answer>;
  told(told: Told): Promise<"told" | "waiting">;
  resulted(): void;
  follow(
    changes: Pick<Pulse, "sequence" | "after">,
    signal: AbortSignal,
  ): Promise<void>;
  reminders(other: InName): InName;
};

const isPort = (ask: Call): boolean =>
  ask.askedBy === "reminder" && ask.key?.startsWith(PORT_PREFIX) === true;

const wordsOf = (call: Call): string | undefined =>
  questionsOf(call)[0]?.options.find((one) => one.label === ASK)?.consequence;

const brokenWords = (broken: readonly Broken[]): string => {
  const more = broken.length - MOST_NAMED;
  return [
    ...broken
      .slice(0, MOST_NAMED)
      .map(
        (one) =>
          `${one.file} (${one.first.code} at ${one.first.at}: ${clipped(one.first.message, MOST_LEFT)})`,
      ),
    ...(more > 0 ? [`and ${more} more ${more === 1 ? "file" : "files"}`] : []),
  ].join("; ");
};

const stillWords = (still: Still): string =>
  still.kind === "unknown"
    ? `whether the folder works under the new SDK is unknown: ${still.why}`
    : `type errors are left in ${brokenWords(still.broken)}`;

const reasonWords = (left: Left): string => {
  if (left.kind === "broken" || left.kind === "unknown")
    return stillWords(left);
  if (left.kind === "agent") return `the agent could not finish: ${left.why}`;
  return left.kind === "unstarted"
    ? `the agent did not start: ${left.why}`
    : left.why;
};

const leftWords = (left: Left): string =>
  left.kind === "broken" || left.kind === "unknown" || left.still === null
    ? reasonWords(left)
    : `${reasonWords(left)}; ${stillWords(left.still)}`;

const editsWords = (changed: readonly string[], stay: string): string =>
  changed.length === 0
    ? ""
    : ` The edits made to ${changed.join(", ")} while the agent worked ${stay}.`;

const waitsWords = (left: Left, changed: readonly string[]): string => {
  if (left.kind === "folder" && left.still === null)
    return "The folder type-checks against the new SDK, so the update goes on at the next check.";
  const waits =
    "The update waits until the folder type-checks against the new SDK.";
  if (left.kind === "unstarted")
    return `${waits} Tend tries again at the next check.`;
  if (left.kind !== "agent" && left.kind !== "broken") return waits;
  return changed.length > 0
    ? `${waits} Tend starts another agent only after you commit or discard changes there.`
    : `${waits} Tend starts another agent once something in the folder changes and is committed, and Ask Home can finish the port now.`;
};

const portWords = (call: PortCall, left: string): string =>
  `Tend could not port ${call.folder} to the SDK of build ${call.build}: ${left}.${editsWords(call.changed, "stay in the folder, not committed, for you to review")} ${waitsWords(call.left, call.changed)}`;

export const callWords = (call: PortCall): string =>
  portWords(call, leftWords(call.left));

const shellWords = (call: PortCall): string =>
  portWords(
    call,
    call.left.kind === "agent" ? leftWords(call.left) : reasonWords(call.left),
  );

export const broughtAskWords = (brought: Told): string =>
  `${broughtWords(brought)} Look over what Tend added in my toolkit folder with me: where a setting's value is never run as a command or code, its runs should say "never".`;

export const askWords = (call: PortCall): string =>
  `Tend could not port my toolkit folder ${call.folder} to the SDK of build ${call.build}: ${leftWords(call.left)}.${editsWords(call.changed, "are in the folder, not committed")} Help me finish the port so the folder type-checks against the new SDK, then I will try the update again.`;

type Unchecked = Pick<Round, "folder" | "build"> & {
  readonly why: string;
  readonly changed: readonly string[];
};

const uncheckedWords = (one: Unchecked): string =>
  `Tend could not finish porting ${one.folder} to the SDK of build ${one.build}: ${one.why}.${editsWords(one.changed, "stay in the folder, not committed and not checked, for you to review")}`;

const uncheckedAskWords = (one: Unchecked): string =>
  `Tend could not finish porting my toolkit folder ${one.folder} to the SDK of build ${one.build}: ${one.why}.${editsWords(one.changed, "are in the folder, not committed and not checked")} Look them over with me, then commit or discard them.`;

const factsOf = (state: FolderState): readonly unknown[] =>
  state.kind === "repository" ? [state.tree, state.changed] : [state.why];

const errorFactsOf = (errors: readonly Broken[]): readonly unknown[] =>
  errors.map((one) => [one.file, one.count, one.first.code, one.first.at]);

const portedAnswer = (ported: Ported): Answer => {
  if (ported.kind === "fits")
    return done("fits", "the folder type-checks against the new SDK");
  if (ported.kind === "held") return refused("invalid", ported.why);
  if (ported.kind === "ported")
    return done("ported", {
      commit: ported.commit,
      changed: [...ported.changed],
    });
  return done(
    "asked",
    ported.kind === "standing" ? ported.said : shellWords(ported.call),
  );
};

export type AwaitingResults = {
  wait(tendy: TendyId, signal: AbortSignal): Promise<AgentEnded>;
  look(): void;
};

export const awaitingResults = (
  clock: Place["clock"],
  endedOf: (tendy: TendyId) => AgentEnded | null,
): AwaitingResults => {
  const waiting = new Set<() => void>();
  // Whose time ran out: they are not waited for again.
  const late = new Set<TendyId>();
  const LATE: AgentEnded = {
    kind: "failed",
    why: `it left no result within ${PORT_WITHIN_MS / 60_000} minutes`,
  };
  return {
    wait: (tendy, signal) =>
      new Promise<AgentEnded>((resolve, reject) => {
        const over = (): void => {
          clock.clearTimeout(timer);
          waiting.delete(look);
          signal.removeEventListener("abort", stopped);
        };
        const stopped = (): void => {
          over();
          reject(signal.reason);
        };
        const look = (): void => {
          const ended = endedOf(tendy) ?? (late.has(tendy) ? LATE : null);
          if (ended === null) return;
          over();
          resolve(ended);
        };
        const timer = clock.setTimeout(() => {
          late.add(tendy);
          look();
        }, PORT_WITHIN_MS);
        waiting.add(look);
        signal.addEventListener("abort", stopped, { once: true });
        if (signal.aborted) stopped();
        else look();
      }),
    look: () => {
      for (const one of [...waiting]) one();
    },
  };
};

const stagedAt = (under: string, build: BuildId): string =>
  `${under}/installs/staged/${build}`;

export const stagedDaemon = async (
  files: Place["files"],
  under: string,
  build: BuildId,
): Promise<string | null> => {
  for (const rel of STAGED_DAEMONS) {
    const path = `${stagedAt(under, build)}/${rel}`;
    if ((await files.kind(path)).kind !== "file") continue;
    const runtime = runtimeBeside(path);
    return (await files.kind(runtime)).kind === "file" ? runtime : path;
  }
  return null;
};

type Staged =
  | {
      readonly kind: "staged";
      readonly sdk: string;
      readonly compiler: Compiler;
    }
  | { readonly kind: "missing"; readonly why: string };

type Working = Pick<Round, "folder" | "build"> & { readonly agent: TendyId };

type Running = {
  readonly build: BuildId;
  readonly stop: AbortController;
  readonly work: Promise<Answer>;
};

export const porting = (options: PortingOptions): Porting => {
  const { world } = options;
  const endedOf = (tendy: TendyId): AgentEnded | null => {
    const left = options.resultOf(tendy);
    if (left.kind === "done" && "result" in left.done) return { kind: "ended" };
    return left.kind === "refused" || options.hasEnded(tendy)
      ? { kind: "failed", why: "it ended without a result" }
      : null;
  };
  const results = awaitingResults(world.clock, endedOf);
  const rounds = roundsKept(options.writer);
  const cutOff = rounds.last();
  let compared: Promise<void> | null = null;
  let running: Running | null = null;
  const stopping = new AbortController();

  const hashed = async (facts: readonly unknown[]): Promise<string> =>
    hexOf(
      await world.crypto.digest(
        new TextEncoder().encode(JSON.stringify(facts)),
      ),
    );

  const contentsIn = async (
    folder: string,
    files: readonly string[],
  ): Promise<string> => {
    const held: (readonly [string, string | null])[] = [];
    for (const file of files)
      held.push([file, await digestAt(world, `${folder}/${file}`)]);
    return hashed(held);
  };

  const remind = async (
    key: string,
    context: string,
    question: string,
    words: string,
  ): Promise<"told" | "waiting"> => {
    const home = options.home();
    const asks = options.asks();
    if (home === null || asks === null) return "waiting";
    const stated = reminderStated(
      key,
      context,
      [
        {
          question,
          options: [
            { label: ASK, consequence: words, lean: false, whole: null },
          ],
          several: false,
          settings: null,
        },
      ],
      world.clock.now(),
    );
    await asks.stateAs(home, key, () => stated, "reminder", "keep");
    return "told";
  };

  const keyOf = async (
    round: Pick<Round, "folder" | "build">,
  ): Promise<string> =>
    PORT_PREFIX + (await hashed([round.folder, round.build]));

  const openFor = async (
    round: Pick<Round, "folder" | "build">,
  ): Promise<Call | null> => {
    const key = await keyOf(round);
    return (
      options
        .asks()
        ?.open()
        .find((one) => isPort(one) && one.key === key) ?? null
    );
  };

  const takenBack = async (round: Round): Promise<void> => {
    const open = await openFor(round);
    if (open !== null && open.key !== null)
      await options
        .asks()
        ?.stateAs(open.from, open.key, () => null, "reminder", "keep");
  };

  const endedByTend = async (tendy: TendyId, why: string): Promise<Answer> => {
    const home = options.home();
    return home === null
      ? refused("gone", "Home is not on this machine")
      : options.end(tendy, home, why);
  };

  // An ended Tendy keeps its name, so each round's agent needs one of its own.
  const freeName = (): string => {
    let name = PORT_NAME;
    for (let next = 2; options.nameTaken(name); next += 1)
      name = `${PORT_NAME} ${next}`;
    return name;
  };

  const endedOrHeld = async (
    { folder, build, agent }: Working,
    why: string,
  ): Promise<Held | null> => {
    const stopped = await endedByTend(agent, why);
    return stopped.kind !== "refused" || endedOf(agent) !== null
      ? null
      : {
          kind: "held",
          why: `the agent that ports ${folder} to build ${build} could not be ended (${stopped.refusal.why}), so nothing is checked, committed or started beside it: Tend tries again at the next check`,
        };
  };

  const finished = async (
    at: Working,
    signal: AbortSignal,
  ): Promise<AgentEnded | Held> => {
    const ended = await results.wait(at.agent, signal);
    if (ended.kind === "failed" && endedOf(at.agent) === null) {
      const held = await endedOrHeld(
        at,
        `${ended.why}, so Tend stopped waiting for it`,
      );
      if (held !== null) return held;
    }
    const kept = rounds.last();
    if (kept !== null && !kept.ended)
      await rounds.keep({
        ...kept,
        ended: true,
        left: kept.left === null ? null : await contentsNow(kept.folder),
      });
    return ended;
  };

  const gitAt = (folder: string) => gitFolder(world, folder, options.reach);

  const contentsNow = async (folder: string): Promise<string> =>
    contentsIn(folder, changedIn(await gitAt(folder).state()));

  // Once, before the agent a restart cut off is at work again: what changed while Tend was off may be the person's.
  const comparedAfterOff = (): Promise<void> => {
    compared ??= (async () => {
      if (cutOff === null || cutOff.agent === null || cutOff.ended) return;
      const now = await contentsNow(cutOff.folder).catch(() => null);
      if (now !== cutOff.left) await rounds.keep({ ...cutOff, left: null });
    })();
    return compared;
  };

  const leftUnchecked = async (
    at: Pick<Round, "folder" | "build">,
    why: string,
  ): Promise<void> => {
    const changed = changedIn(await gitAt(at.folder).state());
    const one: Unchecked = {
      folder: at.folder,
      build: at.build,
      why,
      changed,
    };
    if (
      changed.length === 0 ||
      (await remind(
        await keyOf(at),
        uncheckedWords(one),
        "Ask Home to look over those edits?",
        uncheckedAskWords(one),
      )) === "told"
    )
      await rounds.keep(null);
  };

  const roundOn = (folder: string, build: BuildId, signal: AbortSignal) => {
    const last = (): Round | null => {
      const kept = rounds.last();
      return kept?.folder === folder && kept.build === build ? kept : null;
    };
    const afterAnother = async (
      kept: Round,
    ): Promise<AgentEnded | Held | null> => {
      const now =
        kept.folder === folder
          ? `Tend now prepares build ${build}`
          : `your toolkit folder is now ${folder}`;
      const { agent } = kept;
      if (agent !== null) {
        const held = await endedOrHeld(
          { ...kept, agent },
          `${now}, and it was porting ${kept.folder} to build ${kept.build}`,
        );
        if (held !== null) return held;
      }
      await takenBack(kept);
      if (agent !== null && kept.folder !== folder) {
        await leftUnchecked(kept, `${now}, so Tend ended the agent`);
        return null;
      }
      if (
        agent === null ||
        changedIn(await gitAt(folder).state()).length === 0
      ) {
        await rounds.keep(null);
        return null;
      }
      // Still the ended agent's: a restart or a third build compares them again.
      const next = { ...kept, agent, build };
      await rounds.keep(next);
      return finished(next, signal);
    };
    return {
      agent: (): TendyId | null => last()?.agent ?? null,
      forget: async (): Promise<void> => {
        const kept = last();
        if (kept === null) return;
        await takenBack(kept);
        await rounds.keep(null);
      },
      unfinished: async (): Promise<AgentEnded | Held | null> => {
        const kept = rounds.last();
        if (kept === null) return null;
        if (last() === null) return afterAnother(kept);
        const { agent } = kept;
        return agent === null ? null : finished({ ...kept, agent }, signal);
      },
      started: async (
        agent: TendyId,
        given: readonly string[],
      ): Promise<void> =>
        rounds.keep({
          folder,
          build,
          agent,
          ended: false,
          left: await contentsIn(folder, []),
          given,
          asked: null,
        }),
      stood: async (
        state: FolderState,
        errors: readonly Broken[] | null,
      ): Promise<Stood | null> => {
        const kept = last();
        if (kept === null || kept.asked === null || kept.asked.about === null)
          return null;
        const { about, said } = kept.asked;
        if (about.state !== (await hashed(factsOf(state)))) return null;
        const same =
          errors === null ||
          about.errors === (await hashed(errorFactsOf(errors)));
        return {
          said,
          worked: about.worked,
          errors: same ? "same" : about.errors === null ? "first" : "other",
        };
      },
      ask: async (call: PortCall, problem: Problem | null): Promise<void> => {
        signal.throwIfAborted();
        const said = shellWords(call);
        const before = last()?.asked ?? null;
        const settled = before !== null && (await openFor(call)) === null;
        const newReason =
          call.left.kind === "unstarted" && before?.said !== said;
        if (!settled || newReason) {
          const told = await remind(
            await keyOf(call),
            callWords(call),
            "Ask Home to finish the port?",
            askWords(call),
          );
          if (told === "waiting") return;
        }
        await rounds.keep({
          folder,
          build,
          agent: null,
          ended: false,
          left: null,
          given: [],
          asked: {
            said,
            about:
              problem === null
                ? null
                : {
                    state: await hashed(factsOf(problem.state)),
                    errors:
                      problem.errors === null
                        ? null
                        : await hashed(errorFactsOf(problem.errors)),
                    worked: problem.worked,
                  },
          },
        });
      },
    };
  };

  const stagedOf = async (build: BuildId): Promise<Staged> => {
    const program = await stagedDaemon(world.files, options.under, build);
    if (program === null)
      return {
        kind: "missing",
        why: `build ${build} is not staged in ${options.under}/installs/staged`,
      };
    const sdk = carriedBeside(program, "").root;
    const digest = await sdkDigest(world.files, sdk).catch(() => null);
    return digest === null || digest.kind !== "digest"
      ? {
          kind: "missing",
          why: `the SDK staged with build ${build} in ${sdk} does not read`,
        }
      : {
          kind: "staged",
          sdk,
          compiler: {
            sdk: { kind: "carried", root: sdk, digest: digest.digest },
            program,
            env: [[BE_BUN, "1"]],
          },
        };
  };

  const ported = async (
    build: BuildId,
    signal: AbortSignal,
  ): Promise<Answer> => {
    const folder = options.folder();
    if (folder === null)
      return done("fits", "no toolkit folder is set on this machine");
    const round = roundOn(folder, build, signal);
    const kept = rounds.last()?.agent ?? null;
    if (kept !== null && !options.hasEnded(kept)) await options.limit(kept);
    await comparedAfterOff();
    const unfinished = await round.unfinished();
    if (unfinished?.kind === "held") return portedAnswer(unfinished);
    let agent = round.agent();
    const staged = await stagedOf(build);
    if (staged.kind === "missing") {
      if (unfinished !== null)
        await leftUnchecked({ folder, build }, staged.why);
      return refused(
        "gone",
        `${staged.why}, so there is no new SDK to port to: check for the update again`,
      );
    }
    const at = gitAt(folder);
    const stoppable: Place = {
      ...world,
      processes: {
        ...world.processes,
        run: (command, within) =>
          world.processes.run(
            command,
            within === null ? signal : AbortSignal.any([within, signal]),
          ),
      },
    };
    const check = async (): Promise<CodeChecked> => {
      const work = `${options.under}/porting/${world.ids.mint()}`;
      try {
        const checked = await checkedCode(stoppable, {
          moves: "none",
          compiler: staged.compiler,
          against: { kind: "against", code: options.sdk },
          build,
          folder,
          work,
        });
        signal.throwIfAborted();
        return checked;
      } finally {
        await world.files.remove(work);
      }
    };
    const port = async (
      brief: string,
      given: readonly string[],
    ): Promise<AgentRun> => {
      signal.throwIfAborted();
      const parent = options.home();
      if (parent === null)
        return {
          kind: "unstarted",
          why: "Home is not on this machine to start it under",
        };
      const started = await options.start({
        role: RoleId.spelled("agent"),
        parent,
        name: freeName(),
        brief,
        machine: null,
        route: null,
        works: { kind: "folder", at: folder },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "limited",
      });
      if (started.kind === "refused")
        return { kind: "unstarted", why: started.refusal.why };
      const tendy = started.kind === "done" ? started.done.started : undefined;
      if (typeof tendy !== "string")
        return { kind: "unstarted", why: "Tend was given no Tendy for it" };
      agent = tendy as TendyId;
      await round.started(agent, given);
      return finished({ folder, build, agent }, signal);
    };
    const outcome = await portFolder(
      {
        folder,
        build,
        candidateSdk: staged.sdk,
        check,
        sdkChange: () =>
          sdkChange(world, options.reach, options.sdk, staged.sdk),
        state: at.state,
        contents: (files) => contentsIn(folder, files),
        left: () => rounds.last()?.left ?? null,
        given: () => rounds.last()?.given ?? [],
        port,
        commit: (subject, files) => at.commit(subject, files, stopping.signal),
        ask: round.ask,
        stood: round.stood,
      },
      unfinished,
    );
    if (outcome.kind === "held") return portedAnswer(outcome);
    // A call over a folder with no type errors is about edits left uncommitted. Nothing else names them, so it stays while there are any.
    const about = rounds.last()?.asked?.about;
    const named =
      outcome.kind === "fits" &&
      about?.errors === (await hashed(errorFactsOf([]))) &&
      changedIn(await at.state()).length > 0;
    if ((outcome.kind === "fits" && !named) || outcome.kind === "ported")
      await round.forget();
    if (agent !== null && !options.hasEnded(agent))
      await endedByTend(
        agent,
        `Tend has checked its work against the SDK of build ${build}`,
      );
    return portedAnswer(outcome);
  };

  // One port at a time: a port to another build is stopped, and is over before the new one looks at the folder.
  const port = (build: BuildId): Promise<Answer> => {
    const before = running;
    if (before?.build === build && !before.stop.signal.aborted)
      return before.work;
    before?.stop.abort(new Error(`Tend now prepares build ${build}`));
    const stop = new AbortController();
    const work = (async (): Promise<Answer> => {
      await before?.work.catch(() => null);
      try {
        stop.signal.throwIfAborted();
        return await ported(build, stop.signal);
      } catch (error) {
        if (!stop.signal.aborted) throw error;
        return refused("gone", thrownWords(stop.signal.reason));
      } finally {
        if (running?.stop === stop) running = null;
      }
    })();
    running = { build, stop, work };
    return work;
  };

  // The shell removes a staged build once it is installed or another one is staged: the update a call held up has gone on then. Only the call names the edits an agent left uncommitted, so it stays while there are any.
  const takenUp = async (kept: Round): Promise<void> => {
    if (kept.agent !== null) return void (await port(kept.build));
    const staged = await world.files.kind(stagedAt(options.under, kept.build));
    if (staged.kind !== "missing") return;
    const uncommitted = changedIn(await gitAt(kept.folder).state());
    if (uncommitted.length > 0 || running !== null) return;
    await rounds.keep(null);
    await takenBack(kept);
  };

  return {
    port,
    told: async (brought) =>
      remind(
        PORT_PREFIX +
          (await hashed([brought.folder, "brought", broughtWords(brought)])),
        broughtWords(brought),
        "Ask Home to look over what Tend added?",
        broughtAskWords(brought),
      ),
    resulted: results.look,
    follow: async (changes, signal) => {
      const kept = rounds.last();
      const taken =
        running === null && kept !== null
          ? takenUp(kept).catch((error: unknown) =>
              options.report("taking up the port Tend last worked on", error),
            )
          : null;
      await eachChange(changes, async () => results.look(), signal);
      stopping.abort(signal.reason);
      running?.stop.abort(signal.reason);
      await running?.work.catch(() => null);
      await taken;
      await comparedAfterOff();
      const cut = rounds.last();
      if (cut !== null && !cut.ended && cut.left !== null)
        await rounds.keep({ ...cut, left: await contentsNow(cut.folder) });
    },
    reminders: (other) => ({
      answering: async (call, chose) => {
        if (!isPort(call)) return other.answering(call, chose);
        if (chose.length !== 1 || chose[0]!.labels[0] !== ASK)
          return takenOf(
            refusal("invalid", "Choose Ask Home or dismiss this call."),
          );
        const words = wordsOf(call);
        if (words === undefined)
          return takenOf(
            refusal("gone", "This call no longer says what to ask Home."),
          );
        const sent = await options.say(
          call.from,
          words,
          SayId.spelled(`port-${call.id}`),
        );
        return sent.kind === "refused"
          ? takenOf(sent.refusal)
          : { kind: "spoken" };
      },
      clearing: (call) => {
        if (!isPort(call)) other.clearing(call);
      },
      ended: (call) => {
        if (!isPort(call)) other.ended(call);
      },
    }),
  };
};
