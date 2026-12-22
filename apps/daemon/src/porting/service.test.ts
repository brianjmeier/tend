import { afterEach, describe, expect, test } from "bun:test";

import {
  BuildId,
  CallId,
  TendyId,
  type Answer,
  type Call,
  type TendyStart,
} from "../../../../packages/protocol/src/index";
import { done } from "../../../../packages/tend/src/answers";
import type { Asks, InName, Stated } from "../asks/index";
import {
  BUILD as STAGED_BUILD,
  cleanupBenches,
  HOME as BENCH_HOME,
  LANTERN,
  LANTERN_ERROR,
  NEW_LANTERN,
  portBench,
  type Agent,
  type PortBench,
} from "../test-support/port-bench";
import type { Broken } from "../prepare/code";
import type { Writer } from "../state/index";
import { broughtWords, type Told } from "./bring-up";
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
    start: async (start): Promise<Answer> => {
      started.push(start);
      return NOT_HERE;
    },
    resultOf: () => NOT_HERE,
    end: async () => NOT_HERE,
    asks: () => null,
    say: async () => NOT_HERE,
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

  test("the agent's result ends the wait, and an agent that leaves none fails it at the deadline", async () => {
    const { fake } = serviceIn(null);
    const results = awaitingResults(fake.clock);
    const resulted = results.wait(AGENT, false);
    results.resulted(AGENT);
    expect(await resulted).toEqual({ kind: "ended" });
    expect(await results.wait(AGENT, true)).toEqual({ kind: "ended" });
    const silent = results.wait(AGENT, false);
    fake.clock.advance(PORT_WITHIN_MS);
    expect(await silent).toEqual({
      kind: "failed",
      why: `it left no result within ${PORT_WITHIN_MS / 60_000} minutes`,
    });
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
      start: async () => NOT_HERE,
      resultOf: () => NOT_HERE,
      end: async () => NOT_HERE,
      asks: () =>
        ({
          stateAs: async (_tendy: TendyId, _key: string, one: Stated) => {
            stated.push(one);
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
        .answering(call, [{ labels: ["Ask Home"], edits: [] }]),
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
      start: async () => NOT_HERE,
      resultOf: () => NOT_HERE,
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
      expect(bench.started).toHaveLength(2);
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

  test("an agent still at work when Tend starts again is waited for, not joined by a second one", async () => {
    const bench = await portBench({ git: true });
    bench.agent = "silent";
    void bench.service().port(STAGED_BUILD);
    await waitedFor(bench);
    await bench.restart();
    await writes(LANTERN, NEW_LANTERN)(bench.files, bench.folder);
    const before = bench.clock.pending().length;
    const answer = bench.service().port(STAGED_BUILD);
    while (bench.clock.pending().length === before) await Bun.sleep(5);
    bench.finish();
    expect(doneIn(await answer)).toEqual({
      ported: { commit: bench.git(["rev-parse", "HEAD"]), changed: [LANTERN] },
    });
    expect(bench.started).toHaveLength(1);
  });

  test("an agent left at work for an older build is ended before one starts for the newer build", async () => {
    const bench = await portBench({ git: true });
    bench.agent = "silent";
    void bench.service().port(STAGED_BUILD);
    await waitedFor(bench);
    await bench.restart();
    await bench.stage(OTHER_BUILD);
    bench.agent = writes(LANTERN, NEW_LANTERN);
    await bench.service().port(OTHER_BUILD);
    expect(bench.ended).toEqual([
      `t-port-1 by t-home: Tend now prepares build ${OTHER_BUILD}, and it was porting to build ${STAGED_BUILD}`,
    ]);
    expect(bench.started).toHaveLength(2);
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

  test("a call over a folder the agent left unchanged does not ask for a commit there is nothing to make", async () => {
    const bench = await portBench({ git: true });
    await bench.service().port(STAGED_BUILD);
    const { context } = bench.reminders.open()[0]!;
    expect(context).not.toContain("commit or discard");
    expect(context).toEndWith(
      "Tend starts another agent once something in the folder changes and is committed, and Ask Home can finish the port now.",
    );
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
