import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { mkdir, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import {
  BuildId,
  CallId,
  TendyId,
  type Answer,
  type Call,
  type TendyStart,
} from "../../../../packages/protocol/src/index";
import { done } from "../../../../packages/tend/src/answers";
import { realWorld } from "../../../../packages/world/src/real";
import type { Asks, InName, Stated } from "../asks/index";
import { pointsAt } from "../loader/sdk";
import {
  BUILD as STAGED_BUILD,
  cleanupBenches,
  HOME as BENCH_HOME,
  LANTERN,
  LANTERN_ERROR,
  NEW_LANTERN,
  OLD_LANTERN,
  portBench,
  type Agent,
  type PortBench,
} from "../test-support/port-bench";
import type { Broken } from "../prepare/code";
import type { Writer } from "../state/index";
import { broughtWords, type Told } from "./bring-up";
import { COMMIT_WITHIN_MS } from "./git";
import type { AgentEnded } from "./index";
import { refused } from "../../../../packages/tend/src/answers";
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import {
  awaitingResults,
  broughtAskWords,
  callWords,
  porting,
  PORT_NAME,
  PORT_WITHIN_MS,
  stagedDaemon,
} from "./service";

const UNDER = "/home/someone/tend";
const BUILD = BuildId.spelled("0.0.14+0123456789ab");
const AGENT = TendyId.spelled("t-porter");

const BROKEN: Broken = {
  file: "roles/upkeep.ts",
  count: 1,
  first: {
    file: "roles/upkeep.ts",
    at: "4:3",
    code: "TS2353",
    message: "'repository' does not exist in type 'StartAsked'.",
  },
};

const NO_WRITER = {
  doc: () => ({ part: () => null }),
} as unknown as Writer;

const NOT_HERE: Answer = refused("invalid", "not in this test");

const serviceIn = (folder: string | null, started: TendyStart[] = []) => {
  const fake = fakeWorld(FAKE_START);
  const service = porting({
    world: fake.world,
    writer: NO_WRITER,
    under: UNDER,
    sdk: "/Applications/Tend.app/Contents/Resources/code",
    reach: () => [],
    folder: () => folder,
    home: () => TendyId.spelled("t-home"),
    nameTaken: () => false,
    start: async (start): Promise<Answer> => {
      started.push(start);
      return NOT_HERE;
    },
    resultOf: () => NOT_HERE,
    hasEnded: () => false,
    limit: async () => {},
    end: async () => NOT_HERE,
    asks: () => null,
    say: async () => NOT_HERE,
    report: () => {},
  });
  return { fake, service };
};

describe("the porting service", () => {
  test("a machine with no toolkit folder has nothing to port, and no agent starts", async () => {
    const started: TendyStart[] = [];
    const { service } = serviceIn(null, started);
    const answer = await service.port(BUILD);
    expect(answer.kind === "done" && "fits" in answer.done).toBe(true);
    expect(started).toEqual([]);
  });

  test("a build that is not staged is refused, so the shell keeps its refusal", async () => {
    const { service } = serviceIn("/home/someone/gardens");
    const answer = await service.port(BUILD);
    expect(
      answer.kind === "refused" &&
        answer.refusal.why.includes(`build ${BUILD} is not staged`),
    ).toBe(true);
  });

  test("the staged daemon is found in a Mac bundle or a Linux folder", async () => {
    const { fake } = serviceIn(null);
    expect(await stagedDaemon(fake.files, UNDER, BUILD)).toBeNull();
    const linux = `${UNDER}/installs/staged/${BUILD}/Tend/bin/tend-daemon`;
    await fake.files.createDirAll(`${UNDER}/installs/staged/${BUILD}/Tend/bin`);
    await fake.files.writePrivate(linux, new Uint8Array([1]));
    expect(await stagedDaemon(fake.files, UNDER, BUILD)).toBe(linux);
    const runtime = `${UNDER}/installs/staged/${BUILD}/Tend/bin/tend-runtime`;
    await fake.files.writePrivate(runtime, new Uint8Array([2]));
    expect(await stagedDaemon(fake.files, UNDER, BUILD)).toBe(runtime);
  });

  test("the agent's result ends the wait, one that leaves none fails it at the deadline, and Tend may stop waiting", async () => {
    const { fake } = serviceIn(null);
    const left = new Set<TendyId>();
    const results = awaitingResults(fake.clock, (tendy) =>
      left.has(tendy) ? { kind: "ended" } : null,
    );
    const { signal } = new AbortController();
    const resulted = results.wait(AGENT, signal);
    results.look();
    left.add(AGENT);
    results.look();
    expect(await resulted).toEqual({ kind: "ended" });
    expect(await results.wait(AGENT, signal)).toEqual({ kind: "ended" });
    left.clear();
    const silent = results.wait(AGENT, signal);
    fake.clock.advance(PORT_WITHIN_MS);
    const late: AgentEnded = {
      kind: "failed",
      why: `it left no result within ${PORT_WITHIN_MS / 60_000} minutes`,
    };
    expect(await silent).toEqual(late);
    expect(await results.wait(AGENT, signal)).toEqual(late);
    const stop = new AbortController();
    const stopped = results.wait(TendyId.spelled("t-other"), stop.signal);
    stop.abort(new Error("Tend stopped"));
    expect(await stopped.catch(String)).toBe("Error: Tend stopped");
    expect(fake.clock.pending()).toEqual([]);
  });

  test("the call names why the port stopped, the errors left and the edits kept for review", () => {
    const words = callWords({
      folder: "/home/someone/gardens",
      build: BUILD,
      left: {
        kind: "agent",
        why: "it left no result within 20 minutes",
        still: { kind: "broken", broken: [BROKEN] },
      },
      changed: ["roles/upkeep.ts"],
    });
    expect(words).toContain("it left no result within 20 minutes");
    expect(words).toContain(
      "roles/upkeep.ts (TS2353 at 4:3: 'repository' does not exist in type 'StartAsked'.)",
    );
    expect(words).toContain(
      "The edits made to roles/upkeep.ts while the agent worked stay in the folder, not committed",
    );
  });

  test("a call over many broken files names the first ones and counts the rest", () => {
    const words = callWords({
      folder: "/home/someone/gardens",
      build: BUILD,
      left: {
        kind: "folder",
        why: "/home/someone/gardens is not in a git repository",
        still: {
          kind: "broken",
          broken: Array.from({ length: 13 }, (_, at) => ({
            ...BROKEN,
            file: `roles/upkeep-${at}.ts`,
          })),
        },
      },
      changed: [],
    });
    expect(words).toContain("roles/upkeep-9.ts");
    expect(words).not.toContain("roles/upkeep-10.ts");
    expect(words).toContain("and 3 more files");
  });
});

describe("what Tend added to bring a folder up to its SDK is told to the person on Home", () => {
  const HOME = TendyId.spelled("t-home");
  const BROUGHT: Told = {
    folder: "/home/someone/gardens",
    moved: [
      {
        file: "toolkits/lantern.ts",
        moves: [{ line: 4, added: "jobs: [],", about: "jobs" }],
        digest: "0123",
      },
    ],
    kept: {
      kind: "outside",
      why: "/home/someone/gardens is not in a git repository, so an edit there could not be told apart from yours or undone",
    },
  };

  test("one reminder on Home says what was added where and how to undo it, and Ask Home hands Home the same words", async () => {
    const stated: Stated[] = [];
    const said: string[] = [];
    const fake = fakeWorld(FAKE_START);
    const service = porting({
      world: fake.world,
      writer: NO_WRITER,
      under: UNDER,
      sdk: "/Applications/Tend.app/Contents/Resources/code",
      reach: () => [],
      folder: () => BROUGHT.folder,
      home: () => HOME,
      nameTaken: () => false,
      start: async () => NOT_HERE,
      resultOf: () => NOT_HERE,
      hasEnded: () => false,
      limit: async () => {},
      report: () => {},
      end: async () => NOT_HERE,
      asks: () =>
        ({
          stateAs: async (_tendy: TendyId, _key: string, one: () => Stated) => {
            stated.push(one());
          },
        }) as unknown as Asks,
      say: async (_tendy, words) => {
        said.push(words);
        return done("said", true);
      },
    });
    expect(await service.told(BROUGHT)).toBe("told");
    expect(await service.told(BROUGHT)).toBe("told");
    expect(stated.map((one) => one.context)).toEqual([
      broughtWords(BROUGHT),
      broughtWords(BROUGHT),
    ]);
    expect(stated[0]!.key).toBe(stated[1]!.key);
    expect(stated[0]!.context).toContain(
      "toolkits/lantern.ts: jobs: [], at line 4",
    );
    expect(stated[0]!.context).toContain("deleting the added text undoes it");
    const other: InName = {
      answering: async () => ({ kind: "spoken" }),
      clearing: () => {},
      ended: () => {},
    };
    const call: Call = {
      id: CallId.spelled("c-1"),
      from: HOME,
      askedBy: "reminder",
      key: stated[0]!.key,
      version: 1,
      changes: [],
      context: stated[0]!.context,
      raisedAt: stated[0]!.answerBy,
      wants: {
        kind: "answer",
        questions: stated[0]!.questions,
      } as unknown as Call["wants"],
    };
    expect(
      await service
        .reminders(other)
        .answering(call, [{ labels: ["Ask Home"], edits: [], words: "" }]),
    ).toEqual({ kind: "spoken" });
    expect(said).toEqual([broughtAskWords(BROUGHT)]);
  });

  test("with no Home on this machine the words wait, so they can be told later", async () => {
    const fake = fakeWorld(FAKE_START);
    const service = porting({
      world: fake.world,
      writer: NO_WRITER,
      under: UNDER,
      sdk: "/Applications/Tend.app/Contents/Resources/code",
      reach: () => [],
      folder: () => BROUGHT.folder,
      home: () => null,
      nameTaken: () => false,
      start: async () => NOT_HERE,
      resultOf: () => NOT_HERE,
      hasEnded: () => false,
      limit: async () => {},
      report: () => {},
      end: async () => NOT_HERE,
      asks: () => null,
      say: async () => NOT_HERE,
    });
    expect(await service.told(BROUGHT)).toBe("waiting");
  });
});

const writes =
  (rel: string, text: string): Agent =>
  (files, folder) =>
    files.writeAtomic(`${folder}/${rel}`, new TextEncoder().encode(text));

const waitedFor = async (bench: PortBench): Promise<void> => {
  while (!bench.clock.pending().includes(PORT_WITHIN_MS)) await Bun.sleep(5);
};

const doneIn = (answer: Answer): Record<string, unknown> => {
  if (answer.kind !== "done") throw new Error(JSON.stringify(answer));
  return answer.done as Record<string, unknown>;
};

describe("the parts bound together: a staged SDK, tsc, git and a started agent that leaves a result", () => {
  afterEach(cleanupBenches);

  test("what the agent ported is committed as the person's own change, after one agent under Home works in the folder", async () => {
    const bench = await portBench({ git: true });
    bench.agent = writes(LANTERN, NEW_LANTERN);
    const answer = doneIn(await bench.service().port(STAGED_BUILD));
    expect(answer).toEqual({
      ported: { commit: bench.git(["rev-parse", "HEAD"]), changed: [LANTERN] },
    });
    expect(bench.git(["log", "-1", "--format=%an %s"])).toBe(
      `Someone Port this folder to the SDK of Tend build ${STAGED_BUILD}`,
    );
    expect(bench.git(["status", "--porcelain"])).toBe("");
    expect(bench.reminders.raised()).toBe(0);
    expect(bench.started).toHaveLength(1);
    expect(bench.started[0]).toMatchObject({
      parent: BENCH_HOME,
      name: PORT_NAME,
      works: { kind: "folder", at: bench.folder },
    });
    for (const words of [
      `installs/staged/${STAGED_BUILD}/Tend/share/tend/code`,
      `${LANTERN}: 1 error, first TS2305 at 1:10`,
      "-export const done = null",
      "+export const finished = null",
    ])
      expect(bench.started[0]!.brief).toContain(words);
    expect(await bench.service().port(STAGED_BUILD)).toEqual(
      done("fits", "the folder type-checks against the new SDK"),
    );
    expect(bench.started).toHaveLength(1);
  });

  test("a folder whose only change is the tsconfig.json Tend wrote is ported, and that file is left out of the commit", async () => {
    const bench = await portBench({ git: true });
    await pointsAt(realWorld().files, { kind: "tree", root: "/nonexistent" })(
      bench.folder,
    );
    bench.agent = writes(LANTERN, NEW_LANTERN);
    const answer = doneIn(await bench.service().port(STAGED_BUILD));
    expect([answer, bench.git(["status", "--porcelain"])]).toEqual([
      {
        ported: {
          commit: bench.git(["rev-parse", "HEAD"]),
          changed: [LANTERN],
        },
      },
      "?? tsconfig.json",
    ]);
  });

  test("a break the agent leaves becomes one reminder on Home, and Ask Home hands Home the same words", async () => {
    const bench = await portBench({ git: true });
    bench.agent = writes("notes.md", "I could not tell what replaced done.\n");
    const said = doneIn(await bench.service().port(STAGED_BUILD)).asked;
    const [call] = bench.reminders.open();
    expect(call?.from).toBe(BENCH_HOME);
    expect(call?.context).toBe(said as string);
    expect(call?.context).toContain(LANTERN_ERROR);
    expect(call?.context).toContain("notes.md");
    expect(bench.git(["status", "--porcelain"])).toBe("?? notes.md");
    expect(bench.git(["log", "--format=%s"])).toBe("Start");
    expect(await bench.press()).toEqual({ kind: "spoken" });
    expect(bench.said).toHaveLength(1);
    expect(bench.said[0]).toContain(LANTERN_ERROR);
  });

  test("a folder outside git and one with uncommitted edits are left alone, and the call names their type errors", async () => {
    const outside = await portBench({ git: false });
    await outside.service().port(STAGED_BUILD);
    const edited = await portBench({ git: true });
    await writes("notes.md", "mine\n")(edited.files, edited.folder);
    await edited.service().port(STAGED_BUILD);
    expect(
      [outside, edited].map((one) => [
        one.started.length,
        one.reminders.open()[0]!.context.includes(LANTERN_ERROR),
      ]),
    ).toEqual([
      [0, true],
      [0, true],
    ]);
    expect(outside.reminders.open()[0]!.context).toContain(
      "is not in a git repository",
    );
    expect(edited.reminders.open()[0]!.context).toContain(
      "has changes that are not committed (notes.md)",
    );
  });

  test("an agent that does not start leaves a call with its reason and the type errors", async () => {
    const bench = await portBench({ git: true });
    bench.agent = "refused";
    await bench.service().port(STAGED_BUILD);
    const { context } = bench.reminders.open()[0]!;
    expect(context).toContain("no agent program is signed in");
    expect(context).toContain(LANTERN_ERROR);
  });

  test("the words the shell puts before its own refusal, which names the folder's type errors, name them again only after an agent worked there", async () => {
    const outside = await portBench({ git: false });
    const unstarted = await portBench({ git: true });
    unstarted.agent = "refused";
    const worked = await portBench({ git: true });
    const said = await Promise.all(
      [outside, unstarted, worked].map(async (one) =>
        String(doneIn(await one.service().port(STAGED_BUILD)).asked),
      ),
    );
    expect(said.map((one) => one.includes(LANTERN_ERROR))).toEqual([
      false,
      false,
      true,
    ]);
    expect(said[0]).toContain("is not in a git repository");
    expect(said[1]).toEndWith(
      "the agent did not start: no agent program is signed in. The update waits until the folder type-checks against the new SDK. Tend tries again at the next check.",
    );
  });

  const silentFor20Minutes = async (
    bench: PortBench,
    meanwhile: Agent,
  ): Promise<Answer> => {
    bench.agent = "silent";
    const answer = bench.service().port(STAGED_BUILD);
    await waitedFor(bench);
    await meanwhile(bench.files, bench.folder);
    bench.clock.advance(PORT_WITHIN_MS);
    return answer;
  };

  test("an agent Tend stops waiting for is ended, and the folder it left clean is committed", async () => {
    const bench = await portBench({ git: true });
    const answer = await silentFor20Minutes(
      bench,
      writes(LANTERN, NEW_LANTERN),
    );
    expect(doneIn(answer)).toEqual({
      ported: { commit: bench.git(["rev-parse", "HEAD"]), changed: [LANTERN] },
    });
    expect(bench.ended).toEqual([
      "t-port-1 by t-home: it left no result within 20 minutes, so Tend stopped waiting for it",
    ]);
    expect(bench.reminders.raised()).toBe(0);
  });

  test("an agent Tend stops waiting for over a folder still broken is ended, and the call names what is left", async () => {
    const bench = await portBench({ git: true });
    await silentFor20Minutes(bench, writes("notes.md", "half way\n"));
    expect(bench.ended).toHaveLength(1);
    const { context } = bench.reminders.open()[0]!;
    expect(context).toContain("it left no result within 20 minutes");
    expect(context).toContain(LANTERN_ERROR);
    expect(context).toContain("notes.md");
  });

  test("an agent that ran out its time and cannot be ended is held: nothing is checked, committed or started beside it, and the next check tries again", async () => {
    for (const edit of [NEW_LANTERN, `${OLD_LANTERN}// half way\n`]) {
      const bench = await portBench({ git: true });
      bench.endRefused = "SDK port has Tendies under it that have not ended";
      const held = refused(
        "invalid",
        `the agent that ports ${bench.folder} to build ${STAGED_BUILD} could not be ended (${bench.endRefused}), so nothing is checked, committed or started beside it: Tend tries again at the next check`,
      );
      expect(await silentFor20Minutes(bench, writes(LANTERN, edit))).toEqual(
        held,
      );
      expect(await bench.service().port(STAGED_BUILD)).toEqual(held);
      expect(bench.git(["log", "--format=%s"])).toBe("Start");
      expect(bench.reminders.raised()).toBe(0);
      bench.endRefused = null;
      expect(
        Object.keys(doneIn(await bench.service().port(STAGED_BUILD))),
      ).toEqual([edit === NEW_LANTERN ? "ported" : "asked"]);
      expect(bench.ended).toHaveLength(1);
      expect(bench.started).toHaveLength(1);
    }
  });

  const OTHER_BUILD = BuildId.spelled("0.0.23+0123456789ab");

  const portedTwice = async (
    bench: PortBench,
    between: () => Promise<unknown>,
  ): Promise<{ readonly first: Answer; readonly second: Answer }> => {
    const first = await bench.service().port(STAGED_BUILD);
    await between();
    return { first, second: await bench.service().port(STAGED_BUILD) };
  };

  test("a later round over the same problem keeps the first call as it stands and starts no second agent, also after Tend starts again", async () => {
    for (const left of [null, "notes.md"]) {
      const bench = await portBench({ git: true });
      if (left !== null) bench.agent = writes(left, "half way\n");
      const { first, second } = await portedTwice(bench, async () => {
        await bench.service().port(STAGED_BUILD);
        await bench.restart();
      });
      expect(second).toEqual(first);
      expect(bench.started).toHaveLength(1);
      expect(bench.reminders.raised()).toBe(1);
      expect(bench.reminders.open()[0]!.version).toBe(1);
    }
  });

  test("a call the person dismissed does not come back for the same problem, nor while they are at work in the folder", async () => {
    const bench = await portBench({ git: true });
    bench.agent = writes("notes.md", "half way\n");
    const { first, second } = await portedTwice(bench, async () => {
      bench.reminders.dismiss();
      await bench.restart();
    });
    expect(second).toEqual(first);
    await writes("more.md", "mine\n")(bench.files, bench.folder);
    expect(doneIn(await bench.service().port(STAGED_BUILD)).asked).toContain(
      "more.md, notes.md",
    );
    expect(bench.reminders.raised()).toBe(1);
    expect(bench.started).toHaveLength(1);
  });

  test("an open call follows the folder while the person changes it, with no agent beside them", async () => {
    const bench = await portBench({ git: true });
    bench.agent = writes("notes.md", "half way\n");
    await portedTwice(bench, () =>
      writes("more.md", "mine\n")(bench.files, bench.folder),
    );
    expect(bench.reminders.open()).toHaveLength(1);
    expect(bench.reminders.open()[0]!.context).toContain("more.md, notes.md");
    expect(bench.started).toHaveLength(1);
  });

  test("committing or discarding the edits makes a new round right: an agent starts again, and its port takes the call back", async () => {
    for (const settled of [
      ["commit", "--quiet", "--message", "Keep the notes"],
      ["rm", "--quiet", "--force", "notes.md"],
    ]) {
      const bench = await portBench({ git: true });
      bench.agent = writes("notes.md", "half way\n");
      const { second } = await portedTwice(bench, async () => {
        bench.git(["add", "--all"]);
        bench.git(settled);
        bench.agent = writes(LANTERN, NEW_LANTERN);
      });
      expect(Object.keys(doneIn(second))).toEqual(["ported"]);
      expect(bench.started.map((one) => one.name)).toEqual([
        PORT_NAME,
        `${PORT_NAME} 2`,
      ]);
      expect(bench.reminders.open()).toEqual([]);
    }
  });

  test("an agent that cannot start is said even when the person dismissed an earlier call about their own edits", async () => {
    const bench = await portBench({ git: true });
    await writes("notes.md", "mine\n")(bench.files, bench.folder);
    await portedTwice(bench, async () => {
      bench.reminders.dismiss();
      bench.git(["add", "--all"]);
      bench.git(["commit", "--quiet", "--message", "Notes"]);
      bench.agent = "refused";
    });
    expect(bench.reminders.open().map((one) => one.context)).toEqual([
      expect.stringContaining("no agent program is signed in"),
    ]);
  });

  test("an agent that could not start is tried again at the next check, though nothing in the folder changed", async () => {
    const bench = await portBench({ git: true });
    bench.agent = "refused";
    const { second } = await portedTwice(bench, async () => {
      expect(bench.reminders.open()[0]!.context).toEndWith(
        "Tend tries again at the next check.",
      );
      bench.agent = writes(LANTERN, NEW_LANTERN);
    });
    expect(Object.keys(doneIn(second))).toEqual(["ported"]);
    expect(bench.reminders.open()).toEqual([]);
  });

  test("a dismissed call that no agent could start stays dismissed while the reason is the same", async () => {
    const bench = await portBench({ git: true });
    bench.agent = "refused";
    await portedTwice(bench, async () => bench.reminders.dismiss());
    expect(bench.reminders.open()).toEqual([]);
    expect(bench.reminders.raised()).toBe(1);
  });

  test("another build makes a new round right", async () => {
    const bench = await portBench({ git: true });
    await bench.service().port(STAGED_BUILD);
    await bench.stage(OTHER_BUILD);
    await bench.service().port(OTHER_BUILD);
    expect(bench.started).toHaveLength(2);
    expect(bench.reminders.raised()).toBe(2);
    expect(bench.reminders.open().map((one) => one.context)).toEqual([
      expect.stringContaining(OTHER_BUILD),
    ]);
  });

  const atWork = async (
    bench: PortBench,
    build = STAGED_BUILD,
  ): Promise<{ readonly answer: Promise<Answer> }> => {
    bench.agent = "silent";
    const before = bench.started.length;
    const answer = bench.service().port(build);
    while (bench.started.length === before) await Bun.sleep(5);
    await waitedFor(bench);
    return { answer };
  };

  const until = async (seen: () => boolean): Promise<void> => {
    while (!seen()) await Bun.sleep(5);
  };

  const checkedWords = (agent: string, build: BuildId): string =>
    `${agent} by t-home: Tend has checked its work against the SDK of build ${build}`;

  const lastSubject = (bench: PortBench): string =>
    bench.git(["log", "-1", "--format=%s"]);

  test("the agent a port starts has limited reach, and the agent of a port a restart cut off is limited again as the service's own, whatever its record from before says", async () => {
    const bench = await portBench({ git: true });
    await atWork(bench);
    const before = [...bench.limited];
    await bench.restart();
    await waitedFor(bench);
    expect([
      bench.started.map((one) => one.reach),
      before,
      bench.limited,
    ]).toEqual([["limited"], [], [TendyId.spelled("t-port-1")]]);
  });

  test("a port a restart cut off is finished though nobody asks for it again, and asking joins it", async () => {
    const bench = await portBench({ git: true });
    await atWork(bench);
    await writes(LANTERN, NEW_LANTERN)(bench.files, bench.folder);
    await bench.restart();
    await waitedFor(bench);
    bench.finish();
    await until(() => bench.ended.length > 0);
    expect(lastSubject(bench)).toStartWith("Port this folder");
    expect(bench.started).toHaveLength(1);
    expect(bench.ended).toEqual([checkedWords("t-port-1", STAGED_BUILD)]);

    const asked = await portBench({ git: true });
    await atWork(asked);
    await writes(LANTERN, NEW_LANTERN)(asked.files, asked.folder);
    await asked.restart();
    const joined = asked.service().port(STAGED_BUILD);
    await waitedFor(asked);
    asked.finish();
    expect(doneIn(await joined)).toEqual({
      ported: { commit: asked.git(["rev-parse", "HEAD"]), changed: [LANTERN] },
    });
    expect(asked.started).toHaveLength(1);
  });

  test("a port a restart cut off whose agent stays silent ends it and asks on Home, though nobody asks for it again", async () => {
    const bench = await portBench({ git: true });
    await atWork(bench);
    await writes("notes.md", "half way\n")(bench.files, bench.folder);
    await bench.restart();
    await waitedFor(bench);
    bench.clock.advance(PORT_WITHIN_MS);
    await until(() => bench.reminders.open().length > 0);
    expect(bench.ended).toHaveLength(1);
    expect(bench.reminders.open()[0]!.context).toContain(LANTERN_ERROR);
    expect(bench.reminders.open()[0]!.context).toContain("notes.md");
  });

  test("the edits of a port whose build is no longer staged after a restart are told on Home, once its agent is done", async () => {
    const bench = await portBench({ git: true });
    await atWork(bench);
    await writes(LANTERN, NEW_LANTERN)(bench.files, bench.folder);
    await bench.unstage(STAGED_BUILD);
    await bench.restart();
    await waitedFor(bench);
    bench.finish();
    await until(() => bench.reminders.open().length > 0);
    const { context } = bench.reminders.open()[0]!;
    expect(context).toContain(`build ${STAGED_BUILD} is not staged`);
    expect(context).toContain(
      `The edits made to ${LANTERN} while the agent worked stay in the folder, not committed and not checked`,
    );
    expect(await bench.press()).toEqual({ kind: "spoken" });
    expect(bench.said[0]).toContain(LANTERN);
    expect(lastSubject(bench)).toBe("Start");
    await bench.restart();
    expect(bench.reminders.raised()).toBe(1);
  });

  test("what the person adds beside the agent while it works is never committed as its port, also after a restart, and the update may go on", async () => {
    const both = async (bench: PortBench): Promise<void> => {
      await writes(LANTERN, NEW_LANTERN)(bench.files, bench.folder);
      await writes("secret.env", "KEY=mine\n")(bench.files, bench.folder);
    };
    const kept = async (bench: PortBench): Promise<void> => {
      await until(
        () =>
          bench.reminders.open().length > 0 || lastSubject(bench) !== "Start",
      );
      expect(lastSubject(bench)).toBe("Start");
      const [call] = bench.reminders.open();
      expect(call!.context).toContain("secret.env changed too");
      expect(call!.context).toContain("the update goes on at the next check");
    };

    const once = await portBench({ git: true });
    const { answer } = await atWork(once);
    await both(once);
    once.finish();
    await answer;
    await kept(once);

    const restarted = await portBench({ git: true });
    await atWork(restarted);
    await both(restarted);
    await restarted.restart();
    await waitedFor(restarted);
    restarted.finish();
    await kept(restarted);

    expect(await once.service().port(STAGED_BUILD)).toEqual(
      done("fits", "the folder type-checks against the new SDK"),
    );
    expect(once.reminders.open()).toHaveLength(1);
    once.git(["add", "--all"]);
    once.git(["commit", "--quiet", "--message", "Mine"]);
    await once.service().port(STAGED_BUILD);
    expect(once.reminders.open()).toEqual([]);
  });

  const MIXED_WORDS =
    "files there have changed since Tend last looked, so it cannot tell your edits from the agent's";

  describe("what the person wrote while Tend was off is never committed as the port of an agent that was at work", () => {
    const theirs =
      (bench: PortBench, more: () => void = () => {}) =>
      async (): Promise<void> => {
        await writes(LANTERN, NEW_LANTERN)(bench.files, bench.folder);
        await writes("draft.md", "my draft\n")(bench.files, bench.folder);
        more();
      };
    const askedIn = async (bench: PortBench): Promise<string> => {
      await until(
        () =>
          bench.reminders.open().length > 0 || lastSubject(bench) !== "Start",
      );
      expect(lastSubject(bench)).toBe("Start");
      return bench.reminders.open()[0]!.context;
    };

    test("which ended meanwhile", async () => {
      const bench = await portBench({ git: true });
      await atWork(bench);
      await bench.restart(theirs(bench, bench.endByHand));
      expect(await askedIn(bench)).toContain(
        `${MIXED_WORDS}. The edits made to draft.md, ${LANTERN} while the agent worked stay in the folder, not committed`,
      );
      // The first may still join the port that asked.
      await bench.service().port(STAGED_BUILD);
      expect(await bench.service().port(STAGED_BUILD)).toEqual(
        done("fits", "the folder type-checks against the new SDK"),
      );
      expect(lastSubject(bench)).toBe("Start");
    });

    test("which goes on over a second restart", async () => {
      const bench = await portBench({ git: true });
      await atWork(bench);
      await bench.restart(theirs(bench));
      await waitedFor(bench);
      await bench.restart();
      await waitedFor(bench);
      bench.finish();
      expect(await askedIn(bench)).toContain(MIXED_WORDS);
    });

    test("which a newer build then replaces", async () => {
      const bench = await portBench({ git: true });
      await atWork(bench);
      await bench.stage(OTHER_BUILD);
      await bench.restart(theirs(bench));
      await bench.service().port(OTHER_BUILD);
      expect(await askedIn(bench)).toContain(MIXED_WORDS);
    });

    test("when the check cannot tell whether the folder fits", async () => {
      const bench = await portBench({ git: true });
      await atWork(bench);
      bench.tsc = "stops";
      await bench.restart(theirs(bench, bench.endByHand));
      expect(await askedIn(bench)).toContain("is unknown");
      await bench.service().port(STAGED_BUILD);
      bench.tsc = "works";
      await bench.service().port(STAGED_BUILD);
      expect(lastSubject(bench)).toBe("Start");
    });
  });

  test("an agent someone ended is not waited for: the folder is compared at once, also when it ended while Tend was away", async () => {
    const bench = await portBench({ git: true });
    const { answer } = await atWork(bench);
    bench.endByHand();
    expect(doneIn(await answer).asked).toContain("it ended without a result");
    expect(bench.ended).toEqual([]);

    const away = await portBench({ git: true });
    await atWork(away);
    await writes(LANTERN, NEW_LANTERN)(away.files, away.folder);
    await away.restart(() => away.endByHand());
    expect(
      Object.keys(doneIn(await away.service().port(STAGED_BUILD))),
    ).toEqual(["ported"]);
    expect(away.ended).toEqual([]);
  });

  test("a newer build stops the port to an older one, which then neither commits nor asks, and the newer one keeps its own call", async () => {
    const bench = await portBench({ git: true });
    const { answer } = await atWork(bench);
    await bench.unstage(STAGED_BUILD);
    await bench.stage(OTHER_BUILD);
    bench.agent = writes("notes.md", "half way\n");
    const newer = await bench.service().port(OTHER_BUILD);
    bench.clock.advance(PORT_WITHIN_MS);
    expect(await answer).toEqual(
      refused("gone", `Tend now prepares build ${OTHER_BUILD}`),
    );
    expect(bench.ended).toEqual([
      `t-port-1 by t-home: Tend now prepares build ${OTHER_BUILD}, and it was porting ${bench.folder} to build ${STAGED_BUILD}`,
      checkedWords("t-port-2", OTHER_BUILD),
    ]);
    expect(await bench.service().port(OTHER_BUILD)).toEqual(newer);
    expect(bench.reminders.open().map((one) => one.context)).toEqual([
      doneIn(newer).asked as string,
    ]);
    expect(bench.reminders.open()[0]!.context).toContain(OTHER_BUILD);
    expect(bench.reminders.raised()).toBe(1);
  });

  test("what the agent for a newer build is still editing is not committed when the older port would have run out", async () => {
    const bench = await portBench({ git: true });
    await atWork(bench);
    bench.clock.advance(PORT_WITHIN_MS / 2);
    await bench.stage(OTHER_BUILD);
    const { answer } = await atWork(bench, OTHER_BUILD);
    await writes(LANTERN, NEW_LANTERN)(bench.files, bench.folder);
    bench.clock.advance(PORT_WITHIN_MS / 2);
    await Bun.sleep(100);
    expect(lastSubject(bench)).toBe("Start");
    bench.finish();
    expect(Object.keys(doneIn(await answer))).toEqual(["ported"]);
    expect(lastSubject(bench)).toBe(
      `Port this folder to the SDK of Tend build ${OTHER_BUILD}`,
    );
  });

  test("the edits an ended agent left are compared for the newer build: committed when they fit, else asked about with no second agent", async () => {
    const fits = await portBench({ git: true });
    await atWork(fits);
    await writes(LANTERN, NEW_LANTERN)(fits.files, fits.folder);
    await fits.stage(OTHER_BUILD);
    await fits.service().port(OTHER_BUILD);
    expect(lastSubject(fits)).toBe(
      `Port this folder to the SDK of Tend build ${OTHER_BUILD}`,
    );

    const breaks = await portBench({ git: true });
    await atWork(breaks);
    await writes("notes.md", "half way\n")(breaks.files, breaks.folder);
    await breaks.stage(OTHER_BUILD);
    await breaks.service().port(OTHER_BUILD);
    const { context } = breaks.reminders.open()[0]!;
    expect(context).toContain(LANTERN_ERROR);
    expect(context).toContain(
      "The edits made to notes.md while the agent worked stay in the folder",
    );
    expect(breaks.started).toHaveLength(1);
  });

  describe("a port to a newer build that compares an ended agent's edits is finished too", () => {
    const THIRD_BUILD = BuildId.spelled("0.0.24+0123456789ab");
    const checkingForNewer = async (edit: string): Promise<PortBench> => {
      const bench = await portBench({ git: true });
      await atWork(bench);
      await writes(LANTERN, edit)(bench.files, bench.folder);
      await bench.stage(OTHER_BUILD);
      await bench.stage(THIRD_BUILD);
      const checking = Promise.withResolvers<void>();
      const goOn = Promise.withResolvers<void>();
      bench.tsc = async () => {
        bench.tsc = "works";
        checking.resolve();
        await goOn.promise;
      };
      void bench.service().port(OTHER_BUILD);
      await checking.promise;
      goOn.resolve();
      return bench;
    };

    test("after a restart, and committed when they fit", async () => {
      const bench = await checkingForNewer(NEW_LANTERN);
      await bench.restart();
      await until(() => lastSubject(bench) !== "Start");
      expect(lastSubject(bench)).toBe(
        `Port this folder to the SDK of Tend build ${OTHER_BUILD}`,
      );
      expect(bench.started).toHaveLength(1);
    });

    test("after a restart, and asked about when they do not fit", async () => {
      const bench = await checkingForNewer(`${OLD_LANTERN}// half way\n`);
      await bench.restart();
      await until(() => bench.reminders.open().length > 0);
      expect(bench.reminders.open()[0]!.context).toContain(
        `The edits made to ${LANTERN} while the agent worked stay in the folder`,
      );
      expect(bench.started).toHaveLength(1);
    });

    test("by a third build", async () => {
      const bench = await checkingForNewer(NEW_LANTERN);
      expect(doneIn(await bench.service().port(THIRD_BUILD))).toHaveProperty(
        "ported",
      );
      expect(bench.started).toHaveLength(1);
    });
  });

  test("a newer build asked for before Tend takes up the port a restart cut off is not stopped by it", async () => {
    const bench = await portBench({ git: true });
    await atWork(bench);
    await bench.stage(OTHER_BUILD);
    bench.agent = writes(LANTERN, NEW_LANTERN);
    let newer: Promise<Answer> | null = null;
    await bench.restart(
      () => {},
      (service) => {
        newer = service.port(OTHER_BUILD);
      },
    );
    expect(Object.keys(doneIn(await newer!))).toEqual(["ported"]);
    expect(bench.started).toHaveLength(2);
  });

  test("a newer build is not held by an older build's agent that someone ended while Tend was off", async () => {
    const bench = await portBench({ git: true });
    await atWork(bench);
    await bench.stage(OTHER_BUILD);
    bench.agent = writes(LANTERN, NEW_LANTERN);
    let newer: Promise<Answer> | null = null;
    await bench.restart(bench.endByHand, (service) => {
      newer = service.port(OTHER_BUILD);
    });
    expect(doneIn(await newer!)).toHaveProperty("ported");
    expect(bench.started).toHaveLength(2);
  });

  test("while the older build's agent cannot be ended, a newer build starts and commits nothing and says why, and goes on once it can", async () => {
    for (const edit of [NEW_LANTERN, null]) {
      const bench = await portBench({ git: true });
      await atWork(bench);
      if (edit !== null) await writes(LANTERN, edit)(bench.files, bench.folder);
      await bench.stage(OTHER_BUILD);
      bench.endRefused = "SDK port has Tendies under it that have not ended";
      bench.agent = writes(LANTERN, NEW_LANTERN);
      for (const _ of [1, 2])
        expect(await bench.service().port(OTHER_BUILD)).toEqual(
          refused(
            "invalid",
            `the agent that ports ${bench.folder} to build ${STAGED_BUILD} could not be ended (${bench.endRefused}), so nothing is checked, committed or started beside it: Tend tries again at the next check`,
          ),
        );
      expect(bench.started).toHaveLength(1);
      expect(lastSubject(bench)).toBe("Start");

      bench.endRefused = null;
      expect(
        Object.keys(doneIn(await bench.service().port(OTHER_BUILD))),
      ).toEqual(["ported"]);
      expect(bench.ended[0]).toStartWith("t-port-1 by t-home");
      expect(bench.started).toHaveLength(edit === null ? 2 : 1);
    }
  });

  test("what an agent that could not be ended had changed is kept at Tend's stop too, so its port is committed after a restart", async () => {
    const bench = await portBench({ git: true });
    await atWork(bench);
    await writes(LANTERN, NEW_LANTERN)(bench.files, bench.folder);
    await bench.stage(OTHER_BUILD);
    bench.endRefused = "SDK port has Tendies under it that have not ended";
    await bench.service().port(OTHER_BUILD);
    await bench.restart();
    bench.endRefused = null;
    expect(doneIn(await bench.service().port(OTHER_BUILD))).toHaveProperty(
      "ported",
    );
  });

  test("choosing another toolkit folder ends the agent in the first, and its edits there are told on Home", async () => {
    const bench = await portBench({ git: true });
    await atWork(bench);
    await writes("notes.md", "half way\n")(bench.files, bench.folder);
    await bench.stage(OTHER_BUILD);
    bench.chosen = `${bench.folder}-other`;
    await bench.files.createDirAll(bench.chosen);
    await bench.service().port(OTHER_BUILD);
    expect(bench.ended).toHaveLength(1);
    const { context } = bench.reminders.open()[0]!;
    expect(context).toContain(`your toolkit folder is now ${bench.chosen}`);
    expect(context).toContain("notes.md");
  });

  const ESSAY = "An evening of my own writing.\n";

  type Hook = {
    begun(): Promise<void>;
    over(code: 0 | 1): Promise<void>;
    essay(): Promise<string>;
  };

  /** One file for all of them, since macOS inspects every new program when it first runs. Git runs it at the top of the repository. */
  const hookHome = mkdtempSync(join(tmpdir(), "tend-hook-"));
  const HOOK = join(hookHome, "pre-commit");
  writeFileSync(
    HOOK,
    `#!/bin/sh
hooks=.git/hooks
git diff --binary > "$hooks/aside"
git checkout --quiet -- .
touch "$hooks/begun"
while [ -e "$hooks/begun" ] && [ ! -e "$hooks/over" ]; do sleep 0.02; done
code=$(cat "$hooks/over")
rm "$hooks/over"
git apply "$hooks/aside"
exit "$code"
`,
    { mode: 0o755 },
  );
  afterAll(() => rmSync(hookHome, { recursive: true }));

  const commitsThrough = async (
    repository: string,
    program: string,
  ): Promise<void> => {
    const hooks = join(repository, ".git", "hooks");
    await mkdir(hooks, { recursive: true });
    await symlink(program, join(hooks, "pre-commit"));
  };

  // As the pre-commit framework does: what the person has not committed elsewhere in the repository is set aside while the hook runs, and put back after.
  const hookSettingAside = async (bench: PortBench): Promise<Hook> => {
    const { files } = bench;
    const root = dirname(bench.folder);
    const hooks = join(root, ".git", "hooks");
    const wrote = (path: string, text: string): Promise<void> =>
      files.writeAtomic(path, new TextEncoder().encode(text));
    const there = async (path: string): Promise<boolean> =>
      (await files.kind(path)).kind === "file";
    await wrote(join(root, "essay.md"), "");
    for (const args of [
      ["init", "--quiet"],
      ["add", "gardens", "essay.md"],
      ["commit", "--quiet", "--message", "Start"],
    ])
      bench.git(["-C", root, ...args]);
    await wrote(join(root, "essay.md"), ESSAY);
    await commitsThrough(root, HOOK);
    return {
      begun: async () => {
        while (!(await there(join(hooks, "begun")))) await Bun.sleep(5);
      },
      over: async (code) => {
        await wrote(join(hooks, "over"), `${code}`);
        while (await there(join(root, ".git", "index.lock")))
          await Bun.sleep(5);
      },
      essay: async () =>
        new TextDecoder().decode(await files.read(join(root, "essay.md"))),
    };
  };

  const committing = async (): Promise<{
    readonly bench: PortBench;
    readonly hook: Hook;
    readonly answer: Promise<Answer>;
  }> => {
    const bench = await portBench({ git: false });
    const hook = await hookSettingAside(bench);
    bench.agent = writes(LANTERN, NEW_LANTERN);
    const answer = bench.service().port(STAGED_BUILD);
    await hook.begun();
    expect(await hook.essay()).toBe("");
    return { bench, hook, answer };
  };

  const isCommitted = (bench: PortBench): boolean =>
    lastSubject(bench).startsWith("Port this folder");

  test.each([
    ["lands", 0],
    ["is refused", 1],
  ] as const)(
    "a commit whose hook set the person's other edits aside runs on when Tend stops and %s, and the port goes on from what it left",
    async (_how, code) => {
      const { bench, hook, answer } = await committing();
      await bench.restart(async () => {
        expect(await answer).toEqual(refused("gone", "Tend stopped"));
        await hook.over(code);
        expect(isCommitted(bench)).toBe(code === 0);
      });
      if (code === 1) await hook.over(0);
      await bench.service().port(STAGED_BUILD);
      expect(await hook.essay()).toBe(ESSAY);
      expect(lastSubject(bench)).toStartWith("Port this folder");
      expect(bench.git(["log", "--format=%s"]).split("\n")).toHaveLength(2);
      expect(bench.started).toHaveLength(1);
      expect(bench.reminders.raised()).toBe(0);
    },
  );

  test("a commit that lands while Tend, started again, checks its files once more is the port", async () => {
    const { bench, hook } = await committing();
    bench.tsc = async () => {
      bench.tsc = "works";
      await hook.over(0);
    };
    await bench.restart();
    expect(doneIn(await bench.service().port(STAGED_BUILD))).toEqual({
      ported: { commit: bench.git(["rev-parse", "HEAD"]), changed: [LANTERN] },
    });
    expect(bench.git(["log", "--format=%s"]).split("\n")).toHaveLength(2);
    expect(bench.reminders.raised()).toBe(0);
  });

  test("a newer build waits for a commit that has begun, and nobody stops it", async () => {
    const { bench, hook, answer } = await committing();
    await bench.stage(OTHER_BUILD);
    const newer = bench.service().port(OTHER_BUILD);
    await Bun.sleep(50);
    expect(await hook.essay()).toBe("");
    await hook.over(0);
    expect(doneIn(await answer)).toHaveProperty("ported");
    expect(doneIn(await newer)).toHaveProperty("fits");
    expect(await hook.essay()).toBe(ESSAY);
    expect(bench.started).toHaveLength(1);
  });

  test("a commit that runs longer than a minute is left running, and the call says so and names the edits", async () => {
    const { bench, hook, answer } = await committing();
    bench.clock.advance(COMMIT_WITHIN_MS);
    expect(doneIn(await answer).asked).toContain(
      `git commit had not finished after 1 minute, perhaps waiting on a commit hook or a signing prompt, so Tend left it running. The edits made to ${LANTERN} while the agent worked stay in the folder, not committed`,
    );
    expect(bench.reminders.open()).toHaveLength(1);
    expect(lastSubject(bench)).toBe("Start");
    await hook.over(0);
    expect(isCommitted(bench)).toBe(true);
    expect(await hook.essay()).toBe(ESSAY);
  });

  test("a check that cannot tell, between two that find the same, leaves the call as it stands and starts no second agent", async () => {
    const bench = await portBench({ git: true });
    const first = await bench.service().port(STAGED_BUILD);
    bench.tsc = "stops";
    expect(await bench.service().port(STAGED_BUILD)).toEqual(first);
    bench.tsc = "works";
    expect(await bench.service().port(STAGED_BUILD)).toEqual(first);
    expect(bench.started).toHaveLength(1);
    expect(bench.reminders.open()[0]!.version).toBe(1);
  });

  test("when the check after the agent cannot tell, the errors a later one finds are added to the call and no second agent starts", async () => {
    const bench = await portBench({ git: true });
    bench.agent = async () => {
      bench.tsc = "stops";
    };
    expect(doneIn(await bench.service().port(STAGED_BUILD)).asked).toContain(
      "is unknown",
    );
    bench.tsc = "works";
    await bench.service().port(STAGED_BUILD);
    await bench.service().port(STAGED_BUILD);
    expect(bench.started).toHaveLength(1);
    const [call] = bench.reminders.open();
    expect(call!.context).toContain(LANTERN_ERROR);
    expect(call!.version).toBe(2);
  });

  test("what the person wrote in the files the agent changed is never committed as its port", async () => {
    const mine = writes(LANTERN, `${NEW_LANTERN}// my own, not finished\n`);
    const known = await portBench({ git: true });
    known.agent = writes(LANTERN, `${OLD_LANTERN}// half way\n`);
    await known.service().port(STAGED_BUILD);
    const unsure = await portBench({ git: true });
    unsure.agent = async (files, folder) => {
      await writes(LANTERN, NEW_LANTERN)(files, folder);
      unsure.tsc = "stops";
    };
    await unsure.service().port(STAGED_BUILD);
    unsure.tsc = "works";
    for (const bench of [known, unsure]) {
      bench.git(["checkout", "--", "."]);
      await mine(bench.files, bench.folder);
      expect(await bench.service().port(STAGED_BUILD)).toEqual(
        done("fits", "the folder type-checks against the new SDK"),
      );
      expect(lastSubject(bench)).toBe("Start");
      expect(bench.git(["status", "--porcelain"])).toBe(`M ${LANTERN}`);
      expect(bench.reminders.open()).toEqual([]);
    }
  });

  test("what the person saves in the agent's file while Tend checks it is not committed as its port", async () => {
    const bench = await portBench({ git: true });
    bench.agent = async (files, folder) => {
      await writes(LANTERN, NEW_LANTERN)(files, folder);
      bench.tsc = async () => {
        bench.tsc = "works";
        await writes(LANTERN, `${NEW_LANTERN}const x: string =\n`)(
          files,
          folder,
        );
      };
    };
    expect(doneIn(await bench.service().port(STAGED_BUILD)).asked).toContain(
      MIXED_WORDS,
    );
    expect(bench.reminders.open()[0]!.context).toContain(LANTERN);
    expect(lastSubject(bench)).toBe("Start");
    expect(bench.git(["status", "--porcelain"])).toBe(`M ${LANTERN}`);
  });

  test("what the person saves in the agent's file is not committed either when Tend's stop or a newer build cuts that check off", async () => {
    for (const cut of ["stop", "newer"] as const) {
      const bench = await portBench({ git: true });
      await bench.stage(OTHER_BUILD);
      const checking = Promise.withResolvers<void>();
      const goOn = Promise.withResolvers<void>();
      bench.agent = async (files, folder) => {
        await writes(LANTERN, NEW_LANTERN)(files, folder);
        bench.tsc = async () => {
          bench.tsc = "works";
          await writes(LANTERN, `${NEW_LANTERN}// my half-done idea\n`)(
            files,
            folder,
          );
          checking.resolve();
          await goOn.promise;
        };
      };
      void bench.service().port(STAGED_BUILD);
      await checking.promise;
      const next =
        cut === "stop" ? bench.restart() : bench.service().port(OTHER_BUILD);
      goOn.resolve();
      await next;
      await until(
        () =>
          bench.reminders.open().length > 0 || lastSubject(bench) !== "Start",
      );
      expect(lastSubject(bench)).toBe("Start");
      expect(bench.reminders.open()[0]!.context).toContain(MIXED_WORDS);
      expect(bench.started).toHaveLength(1);
    }
  });

  test("a call over a folder the agent left unchanged does not ask for a commit there is nothing to make", async () => {
    const bench = await portBench({ git: true });
    await bench.service().port(STAGED_BUILD);
    const { context } = bench.reminders.open()[0]!;
    expect(context).not.toContain("commit or discard");
    expect(context).toEndWith(
      "Tend starts another agent once something in the folder changes and is committed, and Ask Home can finish the port now.",
    );
  });

  test("a call is taken back at Tend's start once its build is no longer staged, because the update went on", async () => {
    const bench = await portBench({ git: true });
    await bench.service().port(STAGED_BUILD);
    await writes(LANTERN, NEW_LANTERN)(bench.files, bench.folder);
    await bench.restart();
    await Bun.sleep(50);
    expect(bench.reminders.open()).toHaveLength(1);
    bench.git(["commit", "--quiet", "--all", "--message", "Finish the port"]);
    await bench.restart(() => bench.unstage(STAGED_BUILD));
    await until(() => bench.reminders.open().length === 0);
    await bench.restart();
    expect(bench.started).toHaveLength(1);
  });

  test("a call stays after the update went on while the edits its agent left are not committed, because nothing else names them", async () => {
    const bench = await portBench({ git: true });
    await commitsThrough(bench.folder, "/usr/bin/false");
    bench.agent = writes(LANTERN, NEW_LANTERN);
    await bench.service().port(STAGED_BUILD);
    await bench.restart(() => bench.unstage(STAGED_BUILD));
    await Bun.sleep(100);
    expect(bench.reminders.open()[0]?.context).toContain(
      `The edits made to ${LANTERN} while the agent worked stay in the folder, not committed`,
    );
    bench.git(["commit", "--quiet", "--no-verify", "--message", "Reviewed"]);
    await bench.restart();
    await until(() => bench.reminders.open().length === 0);
  });

  test("Ask Home on the reminder still hands Home its words after Tend starts again", async () => {
    const bench = await portBench({ git: true });
    await bench.service().port(STAGED_BUILD);
    await bench.restart();
    expect(await bench.press()).toEqual({ kind: "spoken" });
    expect(bench.said).toHaveLength(1);
    expect(bench.said[0]).toContain(LANTERN_ERROR);
  });
});
