import { actsFor } from "../../../../packages/tend/src/ports";
import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";

import {
  BuildId,
  GARDENER,
  NOT_DESCRIBED,
  NO_NOTE_FACTS,
  ProgramName,
  RoleId,
  TendyId,
  ToolkitId,
  type Answer,
  type Picked,
  type Json,
  type ReportedGroup,
  isRecord,
} from "../../../../packages/protocol/src/index";
import { done, doneAll, refused } from "../../../../packages/tend/src/answers";
import { CallName } from "../../../../packages/tend/src/ids";
import { fakeTurnEvents } from "../../../../packages/programs/src/fake";
import { fakeRepo } from "../../../../packages/repo/src/fake";
import { worktreeActs } from "../worktrees/acts";
import { admission } from "../../../../packages/tend/src/admission";
import {
  openTend,
  withTend,
  type Tend,
} from "../../../../packages/tend/src/tend";
import type { RosterEntry } from "../../../../packages/tend/src/ports";
import {
  fakeLookup,
  fakeRoster,
} from "../../../../packages/tend/src/testing/fakes";
import { fakeWorld, FAKE_START } from "../../../../packages/world/src/fake";
import {
  FROM_UNKNOWN,
  localMachine,
} from "../../../../packages/world/src/index";
import { realWorld } from "../../../../packages/world/src/real";
import { loadRegistry } from "../registry/index";
import { openWriter, type Writer } from "../state/index";
import { CALLS_WRITTEN_EVERY_MS, RECENT_CALLS } from "./calls";
import { runtime } from "./index";
import { holding } from "../../../../packages/tend/src/holding";
import type { Safety } from "../gate/index";
import { DERIVED_PROVIDED } from "../settings/test-support/provided";

const ACCEPTANCE = resolve(
  import.meta.dir,
  "../../../../tests/acceptance/code",
);
const HOME = TendyId.spelled("t-home");
const BUILDER = TendyId.spelled("t-builder");

const entry = (
  id: TendyId,
  role: string,
  parent: TendyId | null,
): RosterEntry => ({
  id,
  name: id,
  role: RoleId.spelled(role),
  parent,
  machine: localMachine(),
  worktree: null,
  state: { kind: "idle" },
  helping: null,
  reach: "all",
  kept: { kind: "none" },
  turns: 0,
  result: null,
  runsOn: null,
  snooze: { kind: "awake" },
  owing: "nothing",
  generation: 0,
  stall: null,
});

const asOpened = (writer: Writer): Writer => writer;

const stalled = (writer: Writer): Writer => ({
  ...writer,
  commit: (change) =>
    change(writer.doc()).has(RECENT_CALLS)
      ? new Promise(() => {})
      : writer.commit(change),
});

const composed = async (
  safety: Safety,
  more: readonly RosterEntry[],
  troubles: readonly ReportedGroup[],
  writing: (writer: Writer) => Writer,
) => {
  const loaded = await loadRegistry(
    realWorld().files,
    (path) => import(path),
    [ACCEPTANCE],
    DERIVED_PROVIDED,
  );
  if (loaded.kind === "refused") throw new Error(loaded.why);
  const CRASH = CallName.spelled("shelf.crash");
  const WHERE = CallName.spelled("shelf.where");
  const where = {
    says: "Answers the folder its toolkit keeps on this machine, and whether it may ask what computer use asks.",
    input: {},
    onlyReads: true,
    calledBy: "anyone" as const,
    call: async (tend: Tend) =>
      doneAll({ folder: tend.folder, asComputerUse: tend.computer !== null }),
  };
  const registry = {
    ...loaded.registry,
    role: (id: RoleId) => {
      const found = loaded.registry.role(id);
      return found === null
        ? null
        : { ...found, tools: [...found.tools, CRASH, WHERE] };
    },
    tool: (call: CallName) => {
      if (call === CRASH)
        return {
          says: "Crashes.",
          input: {},
          onlyReads: true,
          calledBy: "anyone" as const,
          call: async () => {
            throw new Error("boom");
          },
        };
      return call === WHERE ? where : loaded.registry.tool(call);
    },
  };
  const starts: string[] = [];
  const held: string[] = [];
  const stopsAfterKeeping = new Set<string>();
  const unheard = new Set<TendyId>();
  const faked = fakeWorld(FAKE_START);
  const world = faked.world;
  const roster = fakeRoster([
    entry(HOME, GARDENER, null),
    entry(BUILDER, "builder", HOME),
    ...more,
  ]);
  const opened = await openWriter(world, "/state", "the runtime test");
  if (opened.kind !== "opened") throw new Error(opened.kind);
  const runner = runtime({
    world,
    folders: "/under/toolkits",
    machine: localMachine(),
    build: BuildId.spelled("test.1"),
    builtFrom: FROM_UNKNOWN,
    registry: () => registry,
    lookup: fakeLookup(roster),
    admit: admission(roster.roster, () =>
      holding(
        () => registry,
        () => [],
      ),
    ),
    turns: fakeTurnEvents(),
    betweenTurns: (_id, _words, change) => change(),
    programAdmission: () => () => true,
    safety: () => safety,
    refusing: () => "unasked",
    heard: () => {},
    writer: writing(opened.writer),
    worktree: worktreeActs(fakeLookup(roster), fakeRepo()),
    fetched: async () => ({
      kind: "refused",
      why: "no repository is fetched here",
    }),
    folderOf: async (entry) => entry.worktree ?? `/under/work/${entry.id}`,
    report: () => {},
    holding: holding(
      () => registry,
      () => [],
    ),
    fork: async () => refused("unreachable", "no Tendy forks in this test"),
    draft: async () =>
      refused("unreachable", "nothing is drafted in this test"),
    begin: async () => refused("unreachable", "nothing begins in this test"),
    sendCards: async () =>
      refused("unreachable", "no card is sent in this test"),
    draftCard: async () =>
      refused("unreachable", "nothing is drafted in this test"),
    homeUnheard: (garden) =>
      unheard.has(garden) ? refused("unreachable", HOME_UNHEARD_WORDS) : null,
    startIn: async (by, made, input) =>
      runner.startKeyed(by, made, input, (bare, claim) =>
        runner.start(by, made, claim, bare),
      ),
    start: async (by, { parent, role, brief }, _helping, _pressed, claim) => {
      starts.push(
        `${by.kind === "tendy" ? by.tendy : by.kind} started ${role} under ${parent}: ${brief}`,
      );
      const started = TendyId.spelled(`t-new-${starts.length}`);
      await opened.writer.commit(
        () => new Map(claim === null ? [] : [claim(started)]),
      );
      if (stopsAfterKeeping.has(brief))
        throw new Error("the daemon stopped once the start was kept");
      return done("started", started);
    },
    moveReading: async (tendy) =>
      refused("invalid", `${tendy} reads no checkout on this bench`),
    readingOf: () => ({ kind: "tip" }),
    end: async (_by, tendy) => done("ended", tendy),
    takeRole: async () =>
      refused("unreachable", "no role is taken on this bench"),
    startable: () => [],
    opensRole: () => false,
    leaveResult: async () =>
      refused("unreachable", "no result is left on this bench"),
    proposeName: async () =>
      refused("unreachable", "no name is proposed on this bench"),
    stand: async () =>
      refused("unreachable", "no standing is set on this bench"),
    compactItself: async () =>
      refused("unreachable", "nothing compacts on this bench"),
    rename: async () =>
      refused("unreachable", "no Tendy is renamed on this bench"),
    repositories: async () =>
      refused("unreachable", "no repository is listed on this bench"),
    chooseRepository: async () =>
      refused("unreachable", "no repository is chosen on this bench"),
    archived: () => [],
    above: async () => ({ kind: "none" }),
    endedBy: () => null,
    fate: () => "live",
    waitForResult: () =>
      refused("unreachable", "no result waits on this bench"),
    resultOf: async () =>
      refused("unreachable", "no result is read on this bench"),
    setting: () => null,
    chosen: () => null,
    items: () => [],
    mail: async (from, to) => done("mailed", { from: from.kind, to }),
    assign: async (from, to) => done("mailed", { from: from.kind, to }),
    settled: async (from, to) => done("settled", { from: from.kind, to }),
    promised: (to) => done("promised", to),
    unpromised: () => undefined,
    fyi: async (from, to) => done("fyi", { from: from.kind, to }),
    unfyi: async (_by, _to, id) => done("unfyied", id),
    told: async () => ({
      kind: "told",
      told: { brief: null, said: [], pressed: [] },
    }),
    ask: async () => refused("unreachable", "no asks in this test"),
    revise: async () => refused("unreachable", "no asks in this test"),
    show: async () => refused("unreachable", "no asks in this test"),
    withdraw: async () => refused("unreachable", "no asks in this test"),
    askedBy: () => null,
    close: async () => refused("unreachable", "no asks in this test"),
    draw: async () => refused("unreachable", "no draws in this test"),
    pressHeld: () => ({
      kind: "refused",
      answer: refused("unreachable", "no board is pressed in this test"),
    }),
    pageTell: async () =>
      refused("unreachable", "no page sends words in this test"),
    keepPressed: async () => undefined,
    say: async () => refused("unreachable", "no words are said in this test"),
    page: async () => refused("unreachable", "no draws in this test"),
    propose: async () => refused("unreachable", "no proposals in this test"),
    describe: async () =>
      refused("unreachable", "no garden is described in this test"),
    erase: async () => refused("unreachable", "no card is erased in this test"),
    place: async () => refused("unreachable", "no card is placed in this test"),
    exportBoard: async () =>
      refused("unreachable", "no board renderer in this test"),
    described: () => NOT_DESCRIBED,
    noteFacts: () => NO_NOTE_FACTS,
    board: () => ({ kind: "refused", why: "no board is read in this test" }),
    sources: () => [],
    code: async () => ({
      sdk: "/code",
      yours: { kind: "unnamed", from: "here" },
    }),
    comments: {
      deliver: async () => refused("unreachable", "no comments in this test"),
      reply: async () => refused("unreachable", "no comments in this test"),
      resolve: async () => refused("unreachable", "no comments in this test"),
      threads: () => [],
    },
    held: (name, work) => {
      held.push(name);
      return work();
    },
    listened: () => {},
    stored: () => {},
    listening: () => [],
    listenerSwitch: () => "on",
    root: () => HOME,
    onMachine: async () =>
      refused("unreachable", "no tool runs on another machine in this test"),
    proxied: async () =>
      refused("unreachable", "no MCP server is proxied in this test"),
    give: async () => refused("unreachable", "no file is given in this test"),
    raiseOn: async () =>
      refused("unreachable", "no trouble is shown in this test"),
    lastWrote: () => "",
    computer: {
      allowApp: async () => {
        throw new Error("no app is allowed here");
      },
      freeKeyboard: async () => "elsewhere",
      overlayTendy: async () => null,
    },
    troubles: () => troubles,
    openAsks: () => [],
    linked: () => [],
    troubleOpen: () => [],
  });
  const calls = {
    call: (tendy: TendyId, call: string, input: Json) =>
      runner.call(tendy, call, input, null),
  };
  return {
    calls,
    starts,
    runner,
    held,
    stopsAfterKeeping,
    unheard,
    clock: faked.clock,
    writer: opened.writer,
  };
};

const kindOf = (answer: Answer): string =>
  answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind;
const valueOf = (answer: Answer): Json =>
  answer.kind === "done" ? answer.done : null;

describe("the runtime's one call", () => {
  test("runs a tool the Tendy's role picks, as that Tendy, and what it stores is there for the next call", async () => {
    const { calls } = await composed("yolo", [], [], asOpened);
    const put = await calls.call(BUILDER, "shelf.put", { item: "jam" });
    const peek = await calls.call(BUILDER, "shelf.peek", {});
    expect([valueOf(put), valueOf(peek)]).toEqual([
      { items: ["jam"] },
      { items: ["jam"] },
    ]);
  });

  test("a tool's code keeps a folder of its own inside the one the daemon is composed with, named by its toolkit, and is given nothing that only computer use may ask", async () => {
    const { calls } = await composed("yolo", [], [], asOpened);
    expect(valueOf(await calls.call(BUILDER, "shelf.where", {}))).toEqual({
      folder: { kind: "folder", path: "/under/toolkits/shelf" },
      asComputerUse: false,
    });
  });

  test("a tool that runs is held under its call's name, and a call refused before it runs holds nothing", async () => {
    const { calls, held } = await composed("yolo", [], [], asOpened);
    await calls.call(BUILDER, "shelf.put", { item: "jam" });
    await calls.call(BUILDER, "shelf.count", {});
    await calls.call(BUILDER, "shelf.put", { item: 3 });
    expect(held).toEqual(["shelf.put"]);
  });

  test("refuses a call the role does not pick, a name that is no call, an input of the wrong shape and a Tendy not on the roster, which answers unknown", async () => {
    const { calls } = await composed("yolo", [], [], asOpened);
    const answers = await Promise.all([
      calls.call(BUILDER, "shelf.count", {}),
      calls.call(BUILDER, "shelf", {}),
      calls.call(BUILDER, "shelf.put", { item: 3 }),
      calls.call(TendyId.spelled("t-gone"), "shelf.peek", {}),
    ]);
    expect(answers.map(kindOf)).toEqual([
      "denied",
      "invalid",
      "invalid",
      "unknown",
    ]);
  });

  test("the toolkit that supervises every Tendy rules before the tool runs, with nothing picked: it lets a read through and keeps a write from running", async () => {
    const { calls } = await composed("reviewing", [], [], asOpened);
    const read = await calls.call(BUILDER, "shelf.peek", {});
    const write = await calls.call(BUILDER, "shelf.put", { item: "poison" });
    const after = await calls.call(BUILDER, "shelf.peek", {});
    expect([valueOf(read), kindOf(write), valueOf(after)]).toEqual([
      { items: [] },
      "denied",
      { items: [] },
    ]);
    expect(write.kind === "refused" ? write.refusal.why : "").toContain(
      "safety-review refused shelf.put: Safety keeps poison off the shelf.",
    );
  });

  test("a tool's own start reaches the roster as the calling Tendy's, and its mail goes out in that Tendy's hand", async () => {
    const { calls, starts } = await composed("yolo", [], [], asOpened);
    const started = await calls.call(BUILDER, "crew.start", {
      role: "reviewer",
      brief: "look it over",
      place: "inside",
    });
    const mailed = await calls.call(BUILDER, "crew.mail", {
      to: "t-home",
      body: "hello",
    });
    expect([kindOf(started), starts, kindOf(mailed)]).toEqual([
      "done",
      [`${BUILDER} started reviewer under ${BUILDER}: look it over`],
      "done",
    ]);
    expect(valueOf(mailed)).toEqual({
      mailed: { from: "tendy", to: "t-home" },
    });
  });
});

describe("what a supervisor's hand covers", () => {
  const SAFETY = ToolkitId.spelled("safety-review");
  const BELOW = TendyId.spelled("t-below");

  test("a supervisor's hand covering its owner reads that Tendy alone, one covering the garden reads it and those below, and a Tendy's hand reads nothing", async () => {
    const { runner } = await composed(
      "reviewing",
      [entry(BELOW, "builder", BUILDER)],
      [],
      asOpened,
    );
    const covered = (covers: "owner" | "garden") =>
      openTend(
        runner.supervisorHand(
          { toolkit: SAFETY, owner: BUILDER, covers },
          { kind: "caller" },
        ),
      )
        .tend.covered()
        .map((one) => one.id);
    const builder = openTend(
      runner.tendyHand(
        entry(BUILDER, "builder", HOME),
        { kind: "role", role: RoleId.spelled("builder") },
        { kind: "caller" },
      ),
    ).tend;
    expect([covered("owner"), covered("garden"), builder.covered()]).toEqual([
      [BUILDER],
      [BUILDER, BELOW],
      [],
    ]);
  });

  test("a supervisor covering its owner alone reads the calls of every Tendy its board read reaches, Home's among them", async () => {
    const { runner } = await composed("reviewing", [], [], asOpened);
    const supervisor = openTend(
      runner.supervisorHand(
        { toolkit: SAFETY, owner: BUILDER, covers: "owner" },
        { kind: "caller" },
      ),
    ).tend;
    expect([supervisor.calls(HOME), supervisor.calls(BUILDER)]).toEqual([
      { kind: "calls", calls: [] },
      { kind: "calls", calls: [] },
    ]);
  });
});

describe("a start under a key", () => {
  test("its claim under the key is kept in the one commit that keeps the Tendy, so a start whose answer was lost once it was kept answers that Tendy when the key is asked again", async () => {
    const { runner, starts, stopsAfterKeeping } = await composed(
      "yolo",
      [],
      [],
      asOpened,
    );
    const asBuilder = <T>(work: (tend: Tend) => Promise<T>): Promise<T> =>
      withTend(
        runner.tendyHand(
          entry(BUILDER, "builder", HOME),
          { kind: "role", role: RoleId.spelled("builder") },
          { kind: "caller" },
        ),
        work,
      );
    stopsAfterKeeping.add("Look it over.");
    const lost = await asBuilder((tend) =>
      tend.start({
        role: "reviewer",
        parent: actsFor(tend.caller),
        name: null,
        brief: "Look it over.",
        machine: null,
        route: null,
        works: { kind: "garden" },
        once: "week",
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      }),
    ).catch((error: unknown) => String(error));
    stopsAfterKeeping.clear();
    const again = await asBuilder((tend) =>
      tend.start({
        role: "reviewer",
        parent: actsFor(tend.caller),
        name: null,
        brief: "Look it over.",
        machine: null,
        route: null,
        works: { kind: "garden" },
        once: "week",
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      }),
    );
    expect([lost, again, starts]).toEqual([
      "Error: the daemon stopped once the start was kept",
      done("started", "t-new-1"),
      ["t-builder started reviewer under t-builder: Look it over."],
    ]);
  });

  test("a key kept before a start took a name, its record holding none, answers the Tendy it started whatever name is asked", async () => {
    const writers: Writer[] = [];
    const { runner, starts } = await composed("yolo", [], [], (writer) => {
      writers.push(writer);
      return writer;
    });
    const asBuilder = <T>(work: (tend: Tend) => Promise<T>): Promise<T> =>
      withTend(
        runner.tendyHand(
          entry(BUILDER, "builder", HOME),
          { kind: "role", role: RoleId.spelled("builder") },
          { kind: "caller" },
        ),
        work,
      );
    await asBuilder((tend) =>
      tend.start({
        role: "reviewer",
        parent: actsFor(tend.caller),
        name: "Week one",
        brief: "Look it over.",
        machine: null,
        route: null,
        works: { kind: "garden" },
        once: "week",
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      }),
    );
    const writer = writers[0]!;
    const key = writer
      .doc()
      .keys()
      .find(
        (one) =>
          isRecord(writer.doc().part(one)) &&
          (writer.doc().part(one) as { readonly tendy: string }).tendy ===
            "t-new-1",
      )!;
    const { tendy, role, brief } = writer.doc().part(key) as {
      readonly [field: string]: Json;
    };
    await writer.commit(
      () => new Map([[key, { tendy, role, brief, place: "inside" } as Json]]),
    );
    const again = await asBuilder((tend) =>
      tend.start({
        role: "reviewer",
        parent: actsFor(tend.caller),
        name: "Week one",
        brief: "Look it over.",
        machine: null,
        route: null,
        works: { kind: "garden" },
        once: "week",
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      }),
    );
    const renamed = await asBuilder((tend) =>
      tend.start({
        role: "reviewer",
        parent: actsFor(tend.caller),
        name: "Week two",
        brief: "Look it over.",
        machine: null,
        route: null,
        works: { kind: "garden" },
        once: "week",
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      }),
    );
    const otherBrief = await asBuilder((tend) =>
      tend.start({
        role: "reviewer",
        parent: actsFor(tend.caller),
        name: "Week one",
        brief: "Look it all over.",
        machine: null,
        route: null,
        works: { kind: "garden" },
        once: "week",
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      }),
    );
    expect([again, renamed, otherBrief.kind, starts.length]).toEqual([
      done("started", "t-new-1"),
      done("started", "t-new-1"),
      "refused",
      1,
    ]);
  });

  test("a key kept while parts were handed, in either shape of record, answers the Tendy it started when the same start asks again", async () => {
    const writers: Writer[] = [];
    const { runner, starts } = await composed("yolo", [], [], (writer) => {
      writers.push(writer);
      return writer;
    });
    const asBuilder = <T>(work: (tend: Tend) => Promise<T>): Promise<T> =>
      withTend(
        runner.tendyHand(
          entry(BUILDER, "builder", HOME),
          { kind: "role", role: RoleId.spelled("builder") },
          { kind: "caller" },
        ),
        work,
      );
    const week = (tend: Tend) =>
      tend.start({
        role: "reviewer",
        parent: actsFor(tend.caller),
        name: "Week one",
        brief: "Look it over.",
        machine: null,
        route: null,
        works: { kind: "garden" },
        once: "week",
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      });
    await asBuilder(week);
    const writer = writers[0]!;
    const key = writer
      .doc()
      .keys()
      .find(
        (one) =>
          isRecord(writer.doc().part(one)) &&
          (writer.doc().part(one) as { readonly tendy: string }).tendy ===
            "t-new-1",
      )!;
    const kept = writer.doc().part(key) as { readonly [field: string]: Json };
    await writer.commit(
      () => new Map([[key, { ...kept, parts: ["review.work"] } as Json]]),
    );
    const asked = await asBuilder(week);
    await writer.commit(
      () =>
        new Map([
          [
            key,
            {
              tendy: kept.tendy!,
              role: kept.role!,
              brief: kept.brief!,
              place: "inside",
              parts: ["review.work"],
            } as Json,
          ],
        ]),
    );
    const before = await asBuilder(week);
    expect([asked, before, starts.length]).toEqual([
      done("started", "t-new-1"),
      done("started", "t-new-1"),
      1,
    ]);
  });

  test("a key as long as a findings checker's starts once, and asking again answers the same Tendy", async () => {
    const { runner, starts } = await composed("yolo", [], [], asOpened);
    const checker = `checker of https://github.com/an-org/a-repository/pull/5106 at ${"0".repeat(40)} after 2 reviews there`;
    const long = (tend: Tend) =>
      tend.start({
        role: "reviewer",
        parent: actsFor(tend.caller),
        name: null,
        brief: "Look it over.",
        machine: null,
        route: null,
        works: { kind: "garden" },
        once: JSON.stringify([`assigned/t-builder/${checker}`, checker]),
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      });
    const asBuilder = () =>
      withTend(
        runner.tendyHand(
          entry(BUILDER, "builder", HOME),
          { kind: "role", role: RoleId.spelled("builder") },
          { kind: "caller" },
        ),
        long,
      );
    const first = await asBuilder();
    const again = await asBuilder();
    expect([first, again, starts.length]).toEqual([
      done("started", "t-new-1"),
      done("started", "t-new-1"),
      1,
    ]);
  });
});

const HOME_UNHEARD_WORDS =
  "Home cannot be heard from this machine, so what a Tendy started here would run on is not known, and nothing was started.";

describe("a start while this machine has never heard Home's settings", () => {
  test("one that names no route is refused in the same words whoever asks, and one that names its route starts, for the person and a Tendy alike", async () => {
    const { runner, starts, unheard } = await composed(
      "yolo",
      [],
      [],
      asOpened,
    );
    unheard.add(BUILDER);
    unheard.add(HOME);
    expect(
      runner.prepareRefusal(
        { kind: "person" },
        entry(BUILDER, "builder", HOME),
        "Look it over.",
      ),
    ).toEqual(refused("unreachable", HOME_UNHEARD_WORDS));
    const asked = (route: Picked | null): Promise<readonly Answer[]> =>
      Promise.all([
        runner.start({ kind: "person" }, { kind: "asked" }, null, {
          role: RoleId.spelled("reviewer"),
          parent: BUILDER,
          name: null,
          brief: "Look it over.",
          machine: null,
          route,
          works: { kind: "garden" },
          once: null,
          reads: { kind: "tip" },
          tells: "nobody",
          reach: "all",
        }),
        runner.start(
          { kind: "tendy", tendy: BUILDER },
          { kind: "asked" },
          null,
          {
            role: RoleId.spelled("reviewer"),
            parent: BUILDER,
            name: null,
            brief: "Look it over.",
            machine: null,
            route,
            works: { kind: "garden" },
            once: null,
            reads: { kind: "tip" },
            tells: "nobody",
            reach: "all",
          },
        ),
      ]);
    const unrouted = await asked(null);
    const routed = await asked({
      program: ProgramName.spelled("stand-in"),
      credential: { kind: "own" },
      model: null,
      effort: null,
    });
    expect([unrouted, routed.map(kindOf), starts.length]).toEqual([
      [
        refused("unreachable", HOME_UNHEARD_WORDS),
        refused("unreachable", HOME_UNHEARD_WORDS),
      ],
      ["done", "done"],
      2,
    ]);
  });
});

describe("Health's troubles", () => {
  test("a toolkit's hand reads Health's troubles on this machine, while a Tendy's own hand is refused in words", async () => {
    const GROUP: ReportedGroup = {
      kind: "error",
      reason: "failed",
      subject: "shelf.put crashed",
      words: "shelf.put crashed: disk full",
      count: 1,
      firstSeen: "2026-01-05T09:00:00.000Z",
      lastSeen: "2026-01-05T09:00:00.000Z",
      giveUp: null,
    };
    const { runner } = await composed("yolo", [], [GROUP], asOpened);
    const asToolkit = openTend(
      runner.toolkitHand(HOME, ToolkitId.spelled("shelf")),
    ).tend.troubles();
    const asTendy = openTend(
      runner.tendyHand(
        entry(BUILDER, "builder", HOME),
        { kind: "role", role: RoleId.spelled("builder") },
        { kind: "caller" },
      ),
    ).tend.troubles();
    expect(asToolkit).toEqual({ kind: "troubles", groups: [GROUP] });
    expect(asTendy.kind).toBe("refused");
  });
});

describe("recent calls", () => {
  test("a Tendy's recent calls keep done, refused with its words, and failed outcomes, and refuse Tendies on another machine or out of reach", async () => {
    const AWAY = TendyId.spelled("t-away");
    const { calls, runner } = await composed(
      "yolo",
      [
        {
          ...entry(AWAY, "builder", HOME),
          name: "Redwood",
          machine: "devbox" as never,
        },
      ],
      [],
      asOpened,
    );
    await calls.call(BUILDER, "shelf.put", { item: "jam" });
    await calls.call(BUILDER, "shelf.unknown", {});
    await calls.call(BUILDER, "shelf.crash", {});
    const asBuilder = openTend(
      runner.tendyHand(
        entry(BUILDER, "builder", HOME),
        { kind: "role", role: RoleId.spelled("builder") },
        { kind: "caller" },
      ),
    ).tend;
    const read = asBuilder.calls(BUILDER);
    const away = openTend(
      runner.toolkitHand(HOME, ToolkitId.spelled("shelf")),
    ).tend.calls(AWAY);
    expect(
      read.kind === "calls"
        ? read.calls.map(({ call, outcome }) => ({ call, outcome }))
        : read,
    ).toEqual([
      { call: "shelf.put", outcome: { kind: "done" } },
      {
        call: "shelf.unknown",
        outcome: {
          kind: "refused",
          why: "builder does not pick shelf.unknown",
        },
      },
      {
        call: "shelf.crash",
        outcome: { kind: "failed", why: "shelf.crash failed: boom" },
      },
    ]);
    expect(away).toEqual({
      kind: "refused",
      why: "Redwood runs on devbox, not the machine you sit at, so its calls are not read here",
    });
  });
});

describe("when a Tendy's last calls are written", () => {
  test("a call answers before its tail is written, and a write of the tail that never settles holds no call", async () => {
    const { calls, clock } = await composed("yolo", [], [], stalled);
    const first = await calls.call(BUILDER, "shelf.peek", {});
    clock.advance(CALLS_WRITTEN_EVERY_MS);
    const second = await calls.call(BUILDER, "shelf.peek", {});
    expect([valueOf(first), valueOf(second)]).toEqual([
      { items: [] },
      { items: [] },
    ]);
  });

  test("the runtime's end writes the calls the interval has not yet written", async () => {
    const { calls, runner, writer } = await composed("yolo", [], [], asOpened);
    await calls.call(BUILDER, "shelf.peek", {});
    await runner.stop();
    expect(
      (
        writer.doc().part(RECENT_CALLS) as readonly {
          readonly tendy: string;
          readonly calls: readonly { readonly call: string }[];
        }[]
      ).map((one) => [one.tendy, one.calls.map((call) => call.call)]),
    ).toEqual([[BUILDER, ["shelf.peek"]]]);
  });
});
