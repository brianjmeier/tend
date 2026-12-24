import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  BuildId,
  CallId,
  TendyId,
  type Answer,
  type Call,
  type TendyStart,
} from "../../../../packages/protocol/src/index";
import { done, refused } from "../../../../packages/tend/src/answers";
import {
  FAKE_START,
  manualClock,
  seqIds,
  type ManualClock,
} from "../../../../packages/world/src/fake";
import type { World } from "../../../../packages/world/src/index";
import { realWorld } from "../../../../packages/world/src/real";
import { TSC } from "../../../pack/src/index";
import type { Asks, Stated, Taken } from "../asks/index";
import { openWriter, type Writer } from "../state/index";
import { inventedTsc, sdkAt } from "./invented-tsc";
import { porting, type Porting } from "../porting/service";
import { pulse } from "../serve/pulse";

export const HOME = TendyId.spelled("t-home");
export const BUILD = BuildId.spelled("0.0.22+0123456789ab");
export const LANTERN = "toolkits/lantern/index.ts";
export const OLD_LANTERN =
  'import { defineToolkit, done } from "tend"\nexport default defineToolkit({ jobs: [], done })\n';
export const NEW_LANTERN = OLD_LANTERN.replaceAll("done", "finished");
export const LANTERN_ERROR = `${LANTERN} (TS2305 at 1:10: Module '"tend"' has no exported member 'done'.)`;

const GIT_ENV: readonly (readonly [string, string])[] = [
  ["PATH", process.env.PATH ?? "/usr/bin:/bin"],
  ["HOME", "/nonexistent"],
  ["GIT_CONFIG_NOSYSTEM", "1"],
  ["GIT_CONFIG_GLOBAL", "/dev/null"],
  ["GIT_AUTHOR_NAME", "Someone"],
  ["GIT_AUTHOR_EMAIL", "someone@example.com"],
  ["GIT_COMMITTER_NAME", "Someone"],
  ["GIT_COMMITTER_EMAIL", "someone@example.com"],
];

const made: string[] = [];
const live: (() => Promise<void>)[] = [];

// A lock file left open is closed by the collector instead, which throws in
// whichever test is running by then.
export const cleanupBenches = async (): Promise<void> => {
  for (const stop of live.splice(0)) await stop();
  for (const dir of made.splice(0))
    await rm(dir, { recursive: true, force: true });
};

const isHere = async (folder: string): Promise<void> => {
  await mkdir(folder, { recursive: true });
};

export type Reminders = {
  readonly asks: Asks;
  open(): readonly Call[];
  raised(): number;
  dismiss(): void;
};

const remindersHeld = (clock: ManualClock): Reminders => {
  const calls = new Map<string, Call>();
  let raised = 0;
  const callOf = (key: string, from: TendyId, one: Stated): Call => ({
    id: calls.get(key)?.id ?? CallId.spelled(`c-${raised}`),
    from,
    askedBy: "reminder",
    key,
    version: (calls.get(key)?.version ?? 0) + 1,
    changes: [],
    context: one.context,
    raisedAt: new Date(clock.now()).toISOString() as Call["raisedAt"],
    wants: {
      kind: "answer",
      questions: one.questions.map((question) => ({
        ...question,
        ownWords: "none",
      })),
      wait: one.wait,
      holdsUp: null,
      answerBy: one.answerBy,
      overdue: false,
      argument: { kind: "none" },
    },
  });
  return {
    asks: {
      open: () => [...calls.values()],
      stateAs: async (
        tendy: TendyId,
        key: string,
        now: () => Stated | null,
      ) => {
        const one = now();
        if (one === null) return void calls.delete(key);
        if (!calls.has(key)) raised += 1;
        calls.set(key, callOf(key, tendy, one));
      },
    } as unknown as Asks,
    open: () => [...calls.values()],
    raised: () => raised,
    dismiss: () => calls.clear(),
  };
};

export type Agent = (files: World["files"], folder: string) => Promise<void>;

export type PortBench = {
  readonly folder: string;
  readonly clock: ManualClock;
  readonly files: World["files"];
  readonly reminders: Reminders;
  readonly started: TendyStart[];
  readonly ended: string[];
  readonly limited: TendyId[];
  readonly said: string[];
  agent: Agent | "silent" | "refused";
  tsc: "works" | "stops" | (() => Promise<void>);
  chosen: string;
  endRefused: string | null;
  service(): Porting;
  restart(
    meanwhile?: () => void | Promise<void>,
    beforeFollowing?: (service: Porting) => void,
  ): Promise<void>;
  stage(build: BuildId): Promise<void>;
  unstage(build: BuildId): Promise<void>;
  finish(): void;
  endByHand(): void;
  git(args: readonly string[]): string;
  press(): Promise<Taken>;
};

export const portBench = async (at: {
  readonly git: boolean;
}): Promise<PortBench> => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "tend-port-")));
  made.push(root);
  const under = join(root, "tend");
  const folder = join(root, "gardens");
  const running = join(root, "running");
  const real = realWorld();
  const clock = manualClock(FAKE_START);
  const tsc = inventedTsc(real.files);
  const world: World = {
    ...real,
    clock,
    ids: seqIds(),
    processes: {
      ...real.processes,
      run: async (command, signal) => {
        if (command.args[0]?.endsWith(TSC) !== true)
          return real.processes.run(command, signal);
        if (bench.tsc === "stops")
          return {
            exit: { kind: "code", code: 3 },
            stdout: new Uint8Array(),
            stderr: new Uint8Array(),
          };
        if (bench.tsc !== "works") await bench.tsc();
        return tsc(command);
      },
    },
  };
  const stage = async (build: BuildId): Promise<void> => {
    const staged = join(under, "installs", "staged", build, "Tend");
    await sdkAt(real.files, join(staged, "share", "tend", "code"), [
      "defineToolkit",
      "finished",
    ]);
    await real.files.writeProgram(
      join(staged, "bin", "tend-daemon"),
      new Uint8Array(),
    );
  };
  await isHere(folder);
  await sdkAt(real.files, running, ["defineToolkit", "done"]);
  await stage(BUILD);
  await real.files.writeAtomic(
    join(folder, LANTERN),
    new TextEncoder().encode(OLD_LANTERN),
  );
  const git = (args: readonly string[]): string => {
    const ran = Bun.spawnSync(["git", ...args], {
      cwd: folder,
      env: Object.fromEntries(GIT_ENV),
      stdout: "pipe",
      stderr: "pipe",
    });
    if (ran.exitCode !== 0)
      throw new Error(`git ${args.join(" ")}: ${ran.stderr.toString()}`);
    return ran.stdout.toString().trim();
  };
  if (at.git) {
    git(["init", "--quiet", "--initial-branch=main"]);
    git(["add", "--all"]);
    git(["commit", "--quiet", "--message", "Start"]);
  }
  const reminders = remindersHeld(clock);
  const started: TendyStart[] = [];
  const ended: string[] = [];
  const limited: TendyId[] = [];
  const said: string[] = [];
  const results = new Set<TendyId>();
  const gone = new Set<TendyId>();
  const nameTaken = (name: string): boolean =>
    started.some((one) => one.name === name);
  const changes = pulse();
  const state = join(under, "state");
  const writerIn = async (): Promise<Writer> => {
    const writer = await openWriter(world, state, "the port bench");
    if (writer.kind !== "opened") throw new Error(JSON.stringify(writer));
    return writer.writer;
  };
  const opened = (): Porting =>
    porting({
      world,
      writer,
      under,
      sdk: running,
      reach: () => GIT_ENV,
      folder: () => bench.chosen,
      home: () => HOME,
      nameTaken,
      start: async (start): Promise<Answer> => {
        const { agent } = bench;
        if (start.name !== null && nameTaken(start.name))
          return refused("invalid", `${start.name} is taken`);
        if (agent === "refused")
          return refused("invalid", "no agent program is signed in");
        started.push(start);
        const tendy = TendyId.spelled(`t-port-${started.length}`);
        if (agent !== "silent")
          void agent(real.files, folder).then(() => {
            results.add(tendy);
            service.resulted();
          });
        return done("started", tendy);
      },
      end: async (tendy, home, why) => {
        if (bench.endRefused !== null)
          return refused("invalid", bench.endRefused);
        if (gone.has(tendy)) return refused("gone", `${tendy} has ended`);
        ended.push(`${tendy} by ${home}: ${why}`);
        gone.add(tendy);
        return done("ended", tendy);
      },
      hasEnded: (tendy) => gone.has(tendy),
      limit: async (tendy) => {
        limited.push(tendy);
      },
      resultOf: (tendy) =>
        results.has(tendy)
          ? done("result", { outcome: "done" })
          : done("none", "it has left no result"),
      asks: () => reminders.asks,
      say: async (_tendy, words) => {
        said.push(words);
        return done("said", true);
      },
      report: (what, error) => {
        throw new Error(what, { cause: error });
      },
    });
  let writer = await writerIn();
  let service = opened();
  let life = new AbortController();
  let followed = service.follow(changes, life.signal);
  const stop = async (): Promise<void> => {
    life.abort(new Error("Tend stopped"));
    await followed;
    await writer.close();
  };
  live.push(stop);
  const last = (): TendyId => TendyId.spelled(`t-port-${started.length}`);
  const bench: PortBench = {
    folder,
    clock,
    files: real.files,
    reminders,
    started,
    ended,
    limited,
    said,
    agent: async () => {},
    tsc: "works",
    chosen: folder,
    endRefused: null,
    service: () => service,
    restart: async (meanwhile = () => {}, beforeFollowing = () => {}) => {
      await stop();
      await meanwhile();
      writer = await writerIn();
      service = opened();
      beforeFollowing(service);
      life = new AbortController();
      followed = service.follow(changes, life.signal);
    },
    stage,
    unstage: (build) =>
      real.files.remove(join(under, "installs", "staged", build)),
    finish: () => {
      results.add(last());
      service.resulted();
    },
    endByHand: () => {
      gone.add(last());
      changes.touch();
    },
    git,
    press: () => {
      const call = reminders.open()[0];
      if (call === undefined) throw new Error("no call is open");
      return bench
        .service()
        .reminders({
          answering: async () => ({ kind: "spoken" }),
          clearing: () => {},
          ended: () => {},
        })
        .answering(call, [{ labels: ["Ask Home"], edits: [], words: "" }]);
    },
  };
  return bench;
};
