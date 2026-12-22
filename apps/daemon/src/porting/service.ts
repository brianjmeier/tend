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
import { hexOf, type World } from "../../../../packages/world/src/index";
import { runtimeBeside, sdkDigest } from "../../../pack/src/index";
import { reminderStated, takenOf, type Asks, type InName } from "../asks/index";
import {
  BE_BUN,
  checkedCode,
  clipped,
  type Broken,
  type CodeChecked,
} from "../prepare/code";
import { carriedBeside } from "../loader/sdk";
import {
  portFolder,
  type AgentEnded,
  type AgentRun,
  type FolderState,
  type Left,
  type PortCall,
  type Ported,
  type Problem,
  type Still,
  type Stood,
} from "./index";
import { gitFolder, sdkChange } from "./git";
import { broughtWords, type Told } from "./bring-up";
import { roundsKept, type Round } from "./rounds";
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
  start(start: TendyStart): Promise<Answer>;
  resultOf(tendy: TendyId): Answer;
  end(tendy: TendyId, home: TendyId, why: string): Promise<Answer>;
  asks(): Asks | null;
  say(tendy: TendyId, words: string, id: SayId): Promise<Answer>;
};

export type Porting = {
  port(build: BuildId): Promise<Answer>;
  told(told: Told): Promise<"told" | "waiting">;
  resulted(tendy: TendyId): void;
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

const factsOf = (state: FolderState): readonly unknown[] =>
  state.kind === "repository" ? [state.tree, state.changed] : [state.why];

const errorFactsOf = (errors: readonly Broken[]): readonly unknown[] =>
  errors.map((one) => [one.file, one.count, one.first.code, one.first.at]);

const portedAnswer = (ported: Ported): Answer => {
  if (ported.kind === "fits")
    return done("fits", "the folder type-checks against the new SDK");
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
  wait(tendy: TendyId, already: boolean): Promise<AgentEnded>;
  resulted(tendy: TendyId): void;
};

export const awaitingResults = (clock: Place["clock"]): AwaitingResults => {
  const waiting = new Map<TendyId, () => void>();
  return {
    wait: (tendy, already) => {
      if (already) return Promise.resolve({ kind: "ended" });
      return new Promise<AgentEnded>((resolve) => {
        const timer = clock.setTimeout(() => {
          waiting.delete(tendy);
          resolve({
            kind: "failed",
            why: `it left no result within ${PORT_WITHIN_MS / 60_000} minutes`,
          });
        }, PORT_WITHIN_MS);
        waiting.set(tendy, () => {
          clock.clearTimeout(timer);
          waiting.delete(tendy);
          resolve({ kind: "ended" });
        });
      });
    },
    resulted: (tendy) => waiting.get(tendy)?.(),
  };
};

export const stagedDaemon = async (
  files: Place["files"],
  under: string,
  build: BuildId,
): Promise<string | null> => {
  for (const rel of STAGED_DAEMONS) {
    const path = `${under}/installs/staged/${build}/${rel}`;
    if ((await files.kind(path)).kind !== "file") continue;
    const runtime = runtimeBeside(path);
    return (await files.kind(runtime)).kind === "file" ? runtime : path;
  }
  return null;
};

export const porting = (options: PortingOptions): Porting => {
  const { world } = options;
  const results = awaitingResults(world.clock);
  const running = new Map<BuildId, Promise<Answer>>();
  const rounds = roundsKept(options.writer);

  const hashed = async (facts: readonly unknown[]): Promise<string> =>
    hexOf(
      await world.crypto.digest(
        new TextEncoder().encode(JSON.stringify(facts)),
      ),
    );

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
      {
        question,
        options: [{ label: ASK, consequence: words, lean: false, whole: null }],
        several: false,
        settings: null,
      },
      world.clock.now(),
    );
    await asks.stateAs(home, key, stated, "reminder", "keep");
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
        ?.stateAs(open.from, open.key, null, "reminder", "keep");
  };

  const endedByTend = async (tendy: TendyId, why: string): Promise<Answer> => {
    const home = options.home();
    return home === null
      ? refused("gone", "Home is not on this machine")
      : options.end(tendy, home, why);
  };

  const finished = async (tendy: TendyId): Promise<AgentEnded> => {
    const now = options.resultOf(tendy);
    if (now.kind === "refused") return { kind: "failed", why: now.refusal.why };
    const ended = await results.wait(
      tendy,
      now.kind === "done" && "result" in now.done,
    );
    if (ended.kind === "ended") return ended;
    const stopped = await endedByTend(
      tendy,
      `${ended.why}, so Tend stopped waiting for it`,
    );
    return stopped.kind === "refused"
      ? {
          kind: "failed",
          why: `${ended.why}, and Tend could not end it (${stopped.refusal.why})`,
        }
      : ended;
  };

  const roundOn = (folder: string, build: BuildId) => {
    const last = (): Round | null => {
      const kept = rounds.last();
      return kept?.folder === folder ? kept : null;
    };
    const forget = async (): Promise<void> => {
      const kept = last();
      if (kept === null) return;
      await takenBack(kept);
      await rounds.keep(null);
    };
    return {
      forget,
      begin: async (): Promise<void> => {
        const kept = last();
        if (kept === null || kept.build === build) return;
        if (kept.agent !== null)
          await endedByTend(
            kept.agent,
            `Tend now prepares build ${build}, and it was porting to build ${kept.build}`,
          );
        await forget();
      },
      unfinished: async (): Promise<AgentEnded | null> => {
        const agent = last()?.agent ?? null;
        return agent === null ? null : finished(agent);
      },
      started: (agent: TendyId): Promise<void> =>
        rounds.keep({ folder, build, agent, asked: null }),
      stood: async (
        state: FolderState,
        errors: readonly Broken[] | null,
      ): Promise<Stood | null> => {
        const asked = last()?.asked ?? null;
        if (asked === null || asked.about === null) return null;
        const { about, said } = asked;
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

  const ported = async (build: BuildId): Promise<Answer> => {
    const folder = options.folder();
    if (folder === null)
      return done("fits", "no toolkit folder is set on this machine");
    const program = await stagedDaemon(world.files, options.under, build);
    if (program === null)
      return refused(
        "gone",
        `build ${build} is not staged in ${options.under}/installs/staged, so there is no new SDK to port to: check for the update again`,
      );
    const candidate = carriedBeside(program, "");
    const digest = await sdkDigest(world.files, candidate.root).catch(
      () => null,
    );
    if (digest === null || digest.kind !== "digest")
      return refused(
        "gone",
        `the SDK staged with build ${build} in ${candidate.root} does not read: check for the update again`,
      );
    const compiler = {
      sdk: {
        kind: "carried" as const,
        root: candidate.root,
        digest: digest.digest,
      },
      program,
      env: [[BE_BUN, "1"]] as const,
    };
    const at = gitFolder(world, folder, options.reach);
    const round = roundOn(folder, build);
    await round.begin();
    const check = async (): Promise<CodeChecked> => {
      const work = `${options.under}/porting/${world.ids.mint()}`;
      try {
        return await checkedCode(world, {
          moves: "none",
          compiler,
          against: { kind: "against", code: options.sdk },
          build,
          folder,
          work,
        });
      } finally {
        await world.files.remove(work);
      }
    };
    const port = async (brief: string): Promise<AgentRun> => {
      const parent = options.home();
      if (parent === null)
        return {
          kind: "unstarted",
          why: "Home is not on this machine to start it under",
        };
      const started = await options.start({
        role: RoleId.spelled("agent"),
        parent,
        name: PORT_NAME,
        brief,
        machine: null,
        route: null,
        works: { kind: "folder", at: folder },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
      });
      if (started.kind === "refused")
        return { kind: "unstarted", why: started.refusal.why };
      const tendy = started.kind === "done" ? started.done.started : undefined;
      if (typeof tendy !== "string")
        return { kind: "unstarted", why: "Tend was given no Tendy for it" };
      await round.started(tendy as TendyId);
      return finished(tendy as TendyId);
    };
    const outcome = await portFolder(
      {
        folder,
        build,
        candidateSdk: candidate.root,
        check,
        sdkChange: () =>
          sdkChange(world, options.reach, options.sdk, candidate.root),
        state: at.state,
        port,
        commit: (subject, files) => at.commit(subject, files, null),
        ask: round.ask,
        stood: round.stood,
      },
      await round.unfinished(),
    );
    if (outcome.kind === "fits" || outcome.kind === "ported")
      await round.forget();
    return portedAnswer(outcome);
  };

  return {
    port: (build) => {
      const now = running.get(build);
      if (now !== undefined) return now;
      const work = ported(build).finally(() => running.delete(build));
      running.set(build, work);
      return work;
    },
    told: async (brought) =>
      remind(
        PORT_PREFIX +
          (await hashed([brought.folder, "brought", broughtWords(brought)])),
        broughtWords(brought),
        "Ask Home to look over what Tend added?",
        broughtAskWords(brought),
      ),
    resulted: (tendy) => results.resulted(tendy),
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
