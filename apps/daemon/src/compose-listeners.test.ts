import { dataContract } from "../../../packages/view/src/contract";
import { afterEach, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { cp, readFile, rm, writeFile } from "node:fs/promises";
import {
  ITS_RESULT,
  isListed,
  questionsOf,
  BuildId,
  isRecord,
  workWords,
  PageId,
  ProgramName,
  startedBy,
  TendyId,
  type Answer,
  type Letter,
  type NewComment,
  type Json,
  type TendyLine,
  type TranscriptRow,
  list,
  text,
  struct,
  whole,
  json,
  nullable,
  answer as answerCodec,
  type Skill,
} from "../../../packages/protocol/src/index";
import { decoded } from "../../../packages/protocol/test-support/decoded";
import {
  fakeAdapters,
  fakeProgram,
  type FakeProgram,
  type Step,
} from "../../../packages/programs/src/fake";
import {
  done,
  doneAll,
  queued,
  refused,
} from "../../../packages/tend/src/answers";
import {
  NONE,
  WindowName,
  type Capabilities,
} from "../../../packages/programs/src/index";
import type { Pipe } from "../../../packages/pipe/src/index";
import { fakeRepo, type FakeRepo } from "../../../packages/repo/src/fake";
import { parseRemote, type Remote } from "../../../packages/repo/src/index";
import type { Data } from "../../../packages/view/src/index";
import {
  FAKE_START,
  manualClock,
  resting,
  type ManualClock,
  type Resting,
} from "../../../packages/world/src/fake";
import {
  KILLED,
  mintGroupId,
  parseBranch,
  parseRefName,
  type Branch,
  type Exit,
  type RefName,
  type World,
} from "../../../packages/world/src/index";
import { installUnder } from "../../../packages/world/src/install";
import { realWorld } from "../../../packages/world/src/real";
import { compose, NO_MODEL_SETTINGS, START_PHASES } from "./compose";
import { type Build } from "./loader/index";
import { handedLinkCredential, mintLinkCredential } from "./link/index";
import type { ThisMachine } from "./machines/here";
import { partKey } from "./runtime/stores";
import { lookPart, writtenPart } from "./runtime/written";
import {
  beforeSlotOf,
  keptWords,
  openBuildWriter,
  openWriter,
  parsePartKey,
  readState,
  type PartKey,
} from "./state/index";
import { diagnostics } from "./diagnostics/index";
import { runIsolateChild } from "./isolate/child";
import { ISOLATE_FLAG } from "./isolate/index";
import { createDaemonRuntime } from "./scope/daemon-runtime";
import { daemonStop, STOP_GRACE_MS, type Ending } from "./scope/stop";
import { fakeSecretStore } from "./settings/fake";
import { fetchOver } from "./mcp-proxy/index";
import { worktrees } from "./worktrees/index";
import {
  finishedWords,
  RESULT_LOOK,
  IDLE_AGAIN,
  idleReminder,
  idleTwiceWords,
  stillOwedWords,
} from "./finishing/index";
import { landedLetter } from "../../../toolkits/build-and-land/words";
import {
  STANDS_BY_APPROVED,
  STANDS_BY_CHANGES,
} from "../../../toolkits/review/index";
import { skillDescription } from "../../../packages/tend/src/role";
import type { CallName } from "../../../packages/tend/src/ids";
import {
  ACCEPTANCE,
  APPROVAL,
  BUILD,
  BUILT_FROM,
  DONE_OUTPUT,
  FAKE_REPO,
  FAR_COMMAND,
  GARDEN_TOOL,
  GITHUB_GRAPHQL,
  HELPER,
  HOLDER,
  ISOLATE,
  LAMP_LARGE,
  LAMP_PROGRAMS,
  LAMP_SMALL,
  LOOKER,
  LOOK_LATE_MS,
  MESSAGES,
  PR_HEAD,
  PR_LINK,
  ROOT,
  SDK,
  SHELF,
  STAND_IN_LADDERS,
  START_LINE,
  TENDY_TOOL,
  THREAD,
  UNTOLD,
  askingOn,
  automationsOn,
  setHomeAutomations,
  boardBeside,
  buildersAtHome,
  buildersIn,
  cleanupScratch,
  composedAs,
  composedBy,
  daemonOf,
  diagnosed,
  doneWith,
  errorOf,
  firstData,
  githubStandIn,
  helperStandIn,
  homeOf,
  letThroughOn,
  homeStarted,
  imported,
  keptListingOf,
  kindOfBody,
  lampCard,
  lampListed,
  launched,
  linesOf,
  linkedAs,
  linkedPair,
  leapedFor,
  leapedUntil,
  linkedPairOn,
  shaping,
  listedOn,
  listingNear,
  mailRows,
  nameOn,
  partsOf,
  stateValuesOf,
  programmed,
  proposalsOf,
  realBuild,
  realRolesCode,
  rolesRead,
  rowsOf,
  rpc,
  rpcAnswer,
  runOf,
  running,
  sayOf,
  scratch,
  send,
  settleFor,
  shownPull,
  socketPipe,
  startBuilder,
  startOn,
  startUnder,
  started,
  tendyToken,
  until,
  yolo,
  type Daemon,
  type GitHubStandIn,
  type Pair,
  type Peer,
  type Severable,
  LEAP_MS,
  asMaps,
  ownRung,
  STAND_IN_PROGRAMS,
  writtenAtHome,
} from "./test-support/compose-harness";

afterEach(cleanupScratch);

const linkedData = async (): Promise<Data> => {
  const pair = await linkedPair("yolo");
  const root = await homeOf(pair.home);
  const near = await startOn(pair.home, root, "local", "yolo");
  const far = await startOn(pair.home, root, "devbox", "yolo");
  const { data } = await until(
    () => firstData(pair.far()),
    (seen) =>
      [root, near, far].every((one) =>
        seen.data.tendies.some((held) => held.id === one),
      ),
  );
  await pair.stop();
  return data;
};
const LINKED_DATA = await linkedData();
dataContract("a linked daemon, its listings settled", () => LINKED_DATA);

type RestingManual = Resting & { advance(ms: number): void };

const REST_STEP_MS = 15_000;

const restingManual = (startsAt: number): RestingManual => {
  const clock = manualClock(startsAt);
  return {
    ...resting(clock, clock.advance, REST_STEP_MS),
    advance: clock.advance,
  };
};

const restingThrough = async <T>(
  clock: Resting,
  spanMs: number,
  look: () => Promise<T>,
): Promise<T> => {
  await clock.passes(spanMs);
  return look();
};

describe("the composed daemon runs the listeners of the roles its Tendies wear", () => {
  type Mark = {
    readonly who: string;
    readonly role: string;
    readonly at: number;
  };
  const marks = list(struct<Mark>({ who: text, role: text, at: whole }));

  const MINUTE_MS = 60_000;

  const SEEN_TOOL = `import { defineToolkit, done, type Json } from "tend"

export default defineToolkit({
  id: "seen",
  name: "Seen",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    mark: {
      says: "Marks who looked, wearing what, and when.",
      input: {},
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend) => {
        const who = tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : tend.caller.who.kind
        const at = tend.world.clock.now()
        await tend.store.update("marks", (kept) => [...((kept ?? []) as Json[]), { who, role: tend.caller.role, at }])
        return done("marked", at)
      },
    },
  },
  listens: [],
  words: {}, publishes: { marks: { shape: "list", every: 60000, read: async (tend) => (await tend.store.get("marks")) ?? [] } },
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
})
`;

  const roleOf = (
    id: string,
    listens: string,
  ): string => `import { defineRole } from "tend"

export default defineRole({
  id: "${id}",
  tools: ["seen.mark"],
  listens: ${listens},
  skills: [],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-1",
  offeredFirst: false,
})
`;

  const WATCH = `[{ id: "watch", every: 60000, when: async () => true, then: async (tend) => { await tend.call("seen.mark", {}); return { kind: "settled" } } }]`;

  const watchCode = async (): Promise<string> => {
    const code = await scratch();
    await cp(ACCEPTANCE, code, { recursive: true });
    await writeFile(`${code}/toolkits/seen.ts`, SEEN_TOOL);
    await writeFile(`${code}/roles/watcher.ts`, roleOf("watcher", WATCH));
    await writeFile(`${code}/roles/quiet.ts`, roleOf("quiet", "[]"));
    return code;
  };

  const untouchedOn = async (
    code: string,
    under: string,
    clock: RestingManual,
  ): Promise<Daemon> => {
    const world = clock.world(helperStandIn(realWorld()));
    const runtime = createDaemonRuntime();
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      NONE,
      world,
    );
    const composed = running(
      await compose({
        world,
        mcpSecretCarrier: fetchOver(world.http),
        runtime,
        adapters: fakeAdapters(() => program),
        helper: HELPER,
        isolate: ISOLATE,
        build: clock.counted("build", realBuild(`${under}/builds`, SDK)),
        report: () => {},
        repo: fakeRepo(),
        worktrees: `${under}/worktrees`,
        holder: HOLDER,
        machine: UNTOLD,
        under,
        code,
        home: await scratch(),
        models: NO_MODEL_SETTINGS,
        secrets: fakeSecretStore(),
        sdk: ROOT,
        buildId: BUILD,
        builtFrom: BUILT_FROM,
        diagnostics: diagnosed(world).diagnostics,
      }),
    );
    const app = new TextDecoder().decode(
      await world.files.read(composed.credential),
    );
    return yolo({
      under,
      socket: composed.socket,
      app,
      program,
      stop: () => runtime.dispose(),
    });
  };

  const openedOn = async (
    code: string,
    under: string,
    clock: RestingManual,
  ): Promise<Daemon> => automationsOn(await untouchedOn(code, under, clock));

  const marksOn = async (daemon: Daemon): Promise<readonly Mark[]> => {
    const published = await rpcAnswer(
      daemon,
      "tools.published",
      daemon.app,
      {},
    );
    const line = published.find((one) => one.name === "seen.marks");
    return line === undefined ? [] : decoded(marks, line.value);
  };

  const stepped = (
    daemon: Daemon,
    clock: RestingManual,
    holds: (marks: readonly Mark[]) => boolean,
    spanMs: number,
  ): Promise<readonly Mark[]> =>
    clock.until(spanMs, () => marksOn(daemon), holds);

  const onItsMinute = (at: number, first: number): boolean =>
    at >= first + MINUTE_MS && (at - first) % MINUTE_MS < LOOK_LATE_MS;

  const automationsAt = async (
    daemon: Daemon,
    tendy: TendyId,
    value: string,
  ): Promise<string> =>
    kindOfBody(
      (
        await rpc(daemon, "settings.write", daemon.app, {
          tendy,
          id: "automations",
          path: [],
          value,
        })
      ).body,
    );

  test("a new Home runs a child’s role listener on the first interval without a settings write", async () => {
    const clock = restingManual(FAKE_START);
    const daemon = await untouchedOn(await watchCode(), await scratch(), clock);
    const home = await homeOf(daemon);
    const first = clock.now();
    const watcher = await startUnder(daemon, "watcher", home);
    const shown = (await firstData(daemon)).data.automations;
    const marks = await stepped(
      daemon,
      clock,
      (seen) => seen.length > 0,
      120_000,
    );
    await daemon.stop();
    expect(shown.find((one) => one.garden === home)?.automations).toBe("on");
    expect(
      marks.map((one) => [
        one.who,
        onItsMinute(one.at, first),
        one.at < first + 2 * MINUTE_MS,
      ]),
    ).toEqual([[watcher, true, true]]);
  });

  test("an explicit Off at Home survives restart and pauses the watcher until switched back on", async () => {
    const code = await watchCode();
    const under = await scratch();
    const clock = restingManual(FAKE_START);
    const original = await untouchedOn(code, under, clock);
    const home = await homeOf(original);
    expect(await automationsAt(original, home, "off")).toBe("done");
    await original.stop();
    const daemon = await untouchedOn(code, under, clock);
    const first = clock.now();
    const watcher = await startUnder(daemon, "watcher", home);
    const whileOff = await restingThrough(clock, 200_000, () =>
      marksOn(daemon),
    );
    const shown = (await firstData(daemon)).data.automations;
    const turned = await automationsAt(daemon, home, "on");
    const marks = await stepped(
      daemon,
      clock,
      (seen) => seen.length > 0,
      120_000,
    );
    await daemon.stop();
    expect([
      whileOff,
      shown.find((one) => one.garden === home)?.automations,
      turned,
    ]).toEqual([[], "off", "done"]);
    expect(
      marks.map((one) => [
        one.who,
        onItsMinute(one.at, first),
        one.at >= first + 4 * MINUTE_MS,
      ]),
    ).toEqual([[watcher, true, true]]);
  });

  test("on in one garden and off in the garden beside it: only the watcher standing in the garden that is on looks, and not the garden's own Tendy, which stands in Home", async () => {
    const code = await watchCode();
    const under = await scratch();
    const clock = restingManual(FAKE_START);
    const daemon = await untouchedOn(code, under, clock);
    const home = await homeOf(daemon);
    expect(await automationsAt(daemon, home, "off")).toBe("done");
    const lit = await startUnder(daemon, "watcher", home);
    const dark = await startUnder(daemon, "quiet", home);
    expect(await automationsAt(daemon, lit, "on")).toBe("done");
    const inLit = await startUnder(daemon, "watcher", lit);
    await startUnder(daemon, "watcher", dark);
    const marks = await stepped(
      daemon,
      clock,
      (seen) => seen.length >= 2,
      200_000,
    );
    const shown = (await firstData(daemon)).data.automations;
    await daemon.stop();
    expect(marks.map((one) => one.who)).toEqual([inLit, inLit]);
    expect(
      [lit, dark, home].map(
        (garden) => shown.find((one) => one.garden === garden)?.automations,
      ),
    ).toEqual(["on", "off", "off"]);
  });

  test("each Tendy's holds say whether its listeners look, by the setting of the garden it stands in: a garden off under Home on stops the Tendy inside it, not the garden's own; the reverse stops the garden's own, not the one inside", async () => {
    const lookingIn = async (
      homeSays: string,
      gardenSays: string,
    ): Promise<{
      readonly home: TendyId;
      readonly garden: TendyId;
      readonly seen: readonly unknown[];
    }> => {
      const daemon = await untouchedOn(
        await watchCode(),
        await scratch(),
        restingManual(FAKE_START),
      );
      const home = await homeOf(daemon);
      const garden = await startUnder(daemon, "watcher", home);
      const inside = await startUnder(daemon, "watcher", garden);
      await automationsAt(daemon, home, homeSays);
      await automationsAt(daemon, garden, gardenSays);
      const tendies = (await firstData(daemon)).data.tendies;
      await daemon.stop();
      return {
        home,
        garden,
        seen: [garden, inside].map(
          (id) => tendies.find((one) => one.id === id)?.holds?.looking,
        ),
      };
    };
    const offUnderOn = await lookingIn("on", "off");
    const onUnderOff = await lookingIn("off", "on");
    expect(offUnderOn.seen).toEqual([
      { kind: "looks" },
      { kind: "stopped", garden: offUnderOn.garden },
    ]);
    expect(onUnderOff.seen).toEqual([
      { kind: "stopped", garden: onUnderOff.home },
      { kind: "looks" },
    ]);
  });

  test("a Tendy wearing a role that listens looks on its schedule as itself with no words sent to it; its timing stands across a stop and a start; after it takes another role the old listener is quiet", async () => {
    const code = await watchCode();
    const under = await scratch();
    const clock = restingManual(FAKE_START);
    const first = await openedOn(code, under, clock);
    const home = await homeOf(first);
    const watcher = await startUnder(first, "watcher", home);
    const started = clock.now();
    const one = await stepped(
      first,
      clock,
      (marks) => marks.length >= 1,
      120_000,
    );
    await clock.passes(started + MINUTE_MS + MINUTE_MS / 2 - clock.now());
    await first.stop();
    const second = await openedOn(code, under, clock);
    const two = await stepped(
      second,
      clock,
      (marks) => marks.length >= 2,
      120_000,
    );
    expect(
      await rpc(second, "tendies.takeRole", second.app, {
        tendy: watcher,
        role: "quiet",
      }),
    ).toMatchObject({ status: 200, body: { kind: "done" } });
    const changedAt = clock.now();
    const after = await restingThrough(clock, 180_000, () => marksOn(second));
    const rows = await rowsOf(second, watcher);
    await second.stop();
    expect(one.map((mark) => [mark.who, mark.role])).toEqual([
      [watcher, "watcher"],
    ]);
    expect([
      onItsMinute(one[0]!.at, started),
      onItsMinute(two[1]!.at, started),
      two[1]!.at >= started + 2 * MINUTE_MS,
    ]).toEqual([true, true, true]);
    expect(after.filter((mark) => mark.at > changedAt)).toEqual([]);
    expect(
      rows.filter((row) => row.kind === "person" || row.kind === "mail"),
    ).toEqual([]);
  });

  test("a listener's call its tool refused as unreachable is made again, the same, on the next look, and goes through once the fault clears (PULL-10)", async () => {
    const code = await watchCode();
    const flaky = SEEN_TOOL.replace(
      'import { defineToolkit, done, type Json } from "tend"',
      'import { defineToolkit, done, refused, type Json } from "tend"',
    ).replace(
      "      call: async (tend) => {\n",
      '      call: async (tend) => {\n        const tries = ((await tend.store.get("tries")) ?? 0) as number\n        await tend.store.update("tries", () => tries + 1)\n        if (tries === 0) return refused("unreachable", "GitHub answered HTTP 502")\n',
    );
    await writeFile(`${code}/toolkits/seen.ts`, flaky);
    const clock = restingManual(FAKE_START);
    const daemon = await openedOn(code, await scratch(), clock);
    const first = clock.now();
    const watcher = await startUnder(daemon, "watcher", await homeOf(daemon));
    const marks = await stepped(
      daemon,
      clock,
      (seen) => seen.length >= 1,
      240_000,
    );
    await daemon.stop();
    expect([
      flaky.includes("GitHub answered HTTP 502"),
      marks.map((one) => one.who),
      marks[0]!.at >= first + 2 * MINUTE_MS,
    ]).toEqual([true, [watcher], true]);
  });

  test("a Tendy that takes another role by its own call stops looking as the old role's listener, every 60 s, and looks as the new role's alone, every 45 s", async () => {
    const code = await watchCode();
    await cp(TENDY_TOOL, `${code}/toolkits/tendy.ts`);
    await cp(GARDEN_TOOL, `${code}/toolkits/garden`, { recursive: true });
    const taking = (id: string, listens: string): string =>
      roleOf(id, listens).replace(
        `tools: ["seen.mark"]`,
        `tools: ["seen.mark", "tendy.takeRole"]`,
      );
    await writeFile(`${code}/roles/watcher.ts`, taking("watcher", WATCH));
    await writeFile(
      `${code}/roles/minder.ts`,
      taking(
        "minder",
        WATCH.replace(`id: "watch", every: 60000`, `id: "mind", every: 45000`),
      ),
    );
    const clock = restingManual(FAKE_START);
    const daemon = await openedOn(code, await scratch(), clock);
    const watcher = await startUnder(daemon, "watcher", await homeOf(daemon));
    const before = await stepped(
      daemon,
      clock,
      (marks) => marks.length >= 1,
      120_000,
    );
    const taken = (
      await rpc(daemon, "tools.call", tendyToken(daemon, 0), {
        call: "tendy.takeRole",
        input: { role: "minder" },
      })
    ).body;
    const changedAt = clock.now();
    const after = (
      await stepped(
        daemon,
        clock,
        (marks) => marks.filter((mark) => mark.at > changedAt).length >= 4,
        240_000,
      )
    )
      .filter((mark) => mark.at > changedAt)
      .slice(0, 4);
    await daemon.stop();
    expect([taken, before.map((mark) => [mark.who, mark.role])]).toEqual([
      done("role", "minder"),
      [[watcher, "watcher"]],
    ]);
    expect([
      after.map((mark) => [mark.who, mark.role]),
      after.map((mark) => Math.round((mark.at - after[0]!.at) / 45_000)),
    ]).toEqual([
      [
        [watcher, "minder"],
        [watcher, "minder"],
        [watcher, "minder"],
        [watcher, "minder"],
      ],
      [0, 1, 2, 3],
    ]);
  });
});

describe("the composed daemon runs a toolkit's listeners once for each Tendy whose role picks the toolkit", () => {
  type Beat = { readonly who: string; readonly at: number };
  const beats = list(struct<Beat>({ who: text, at: whole }));

  const MINUTE_MS = 60_000;

  const BEAT_TOOL = `import { defineToolkit, done, type Json } from "tend"

export default defineToolkit({
  id: "beat",
  name: "Beat",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: { count: { says: "How many beats were kept.", input: {}, onlyReads: true, calledBy: "anyone", call: async (tend) => done("beats", ((await tend.store.get("beats")) ?? []) as Json) } },
  listens: [
    {
      id: "beat",
      every: 60000,
      when: async () => true,
      then: async (tend) => {
        const who = tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : tend.caller.who.kind
        const at = tend.world.clock.now()
        await tend.store.update("beats", (kept) => [...((kept ?? []) as Json[]), { who, at }])
        return { kind: "settled" }
      },
    },
  ],
  words: {}, publishes: { beats: { shape: "list", every: 60000, read: async (tend) => (await tend.store.get("beats")) ?? [] } },
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
})
`;

  const DRUMMER = `import { defineRole } from "tend"

export default defineRole({
  id: "drummer",
  tools: ["beat.count"],
  listens: [],
  skills: [],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-1",
  offeredFirst: false,
})
`;

  const beatCode = async (): Promise<string> => {
    const code = await scratch();
    await cp(ACCEPTANCE, code, { recursive: true });
    await writeFile(`${code}/toolkits/beat.ts`, BEAT_TOOL);
    await writeFile(`${code}/roles/drummer.ts`, DRUMMER);
    const gardener = await readFile(`${code}/roles/gardener.ts`, "utf8");
    await writeFile(
      `${code}/roles/gardener.ts`,
      gardener.replace(`"pantry.take"`, `"pantry.take", "beat.count"`),
    );
    return code;
  };

  const openedOn = async (
    code: string,
    under: string,
    clock: RestingManual,
  ): Promise<Daemon> => {
    const world = clock.world(helperStandIn(realWorld()));
    const runtime = createDaemonRuntime();
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      NONE,
      world,
    );
    const composed = running(
      await compose({
        world,
        mcpSecretCarrier: fetchOver(world.http),
        runtime,
        adapters: fakeAdapters(() => program),
        helper: HELPER,
        isolate: ISOLATE,
        build: clock.counted("build", realBuild(`${under}/builds`, SDK)),
        report: () => {},
        repo: fakeRepo(),
        worktrees: `${under}/worktrees`,
        holder: HOLDER,
        machine: UNTOLD,
        under,
        code,
        home: await scratch(),
        models: NO_MODEL_SETTINGS,
        secrets: fakeSecretStore(),
        sdk: ROOT,
        buildId: BUILD,
        builtFrom: BUILT_FROM,
        diagnostics: diagnosed(world).diagnostics,
      }),
    );
    const app = new TextDecoder().decode(
      await world.files.read(composed.credential),
    );
    return automationsOn(
      await yolo({
        under,
        socket: composed.socket,
        app,
        program,
        stop: () => runtime.dispose(),
      }),
    );
  };

  const beatsOn = async (daemon: Daemon): Promise<readonly Beat[]> => {
    const published = await rpcAnswer(
      daemon,
      "tools.published",
      daemon.app,
      {},
    );
    const line = published.find((one) => one.name === "beat.beats");
    return line === undefined ? [] : decoded(beats, line.value);
  };

  const stepped = (
    daemon: Daemon,
    clock: RestingManual,
    holds: (beats: readonly Beat[]) => boolean,
    spanMs: number,
  ): Promise<readonly Beat[]> =>
    clock.until(spanMs, () => beatsOn(daemon), holds);

  const onItsMinute = (at: number, first: number): boolean =>
    at >= first + MINUTE_MS && (at - first) % MINUTE_MS < LOOK_LATE_MS;

  const atsOf = (beats: readonly Beat[], who: string): readonly number[] =>
    beats.filter((beat) => beat.who === who).map((beat) => beat.at);

  test("Home's Tendy looks as itself with no Tendy started; a Drummer picking the toolkit gets its own looks on its own timing over the one store; both timings stand across a stop and a start", async () => {
    const code = await beatCode();
    const under = await scratch();
    const clock = restingManual(FAKE_START);
    const first = await openedOn(code, under, clock);
    const home = await homeOf(first);
    const opened = clock.now();
    const alone = await stepped(
      first,
      clock,
      (beats) => beats.length >= 1,
      120_000,
    );
    const launched = first.program.launches().length;
    const drummer = await startUnder(first, "drummer", home);
    const started = clock.now();
    const both = await stepped(
      first,
      clock,
      (beats) => atsOf(beats, drummer).length >= 1,
      120_000,
    );
    await clock.passes(started + MINUTE_MS + MINUTE_MS / 2 - clock.now());
    await first.stop();
    const second = await openedOn(code, under, clock);
    const again = await stepped(
      second,
      clock,
      (beats) => atsOf(beats, drummer).length >= 2,
      120_000,
    );
    const rows = await rowsOf(second, drummer);
    await second.stop();
    expect([alone.map((beat) => beat.who), launched]).toEqual([[home], 0]);
    expect(onItsMinute(alone[0]!.at, opened)).toBe(true);
    expect(new Set(again.map((beat) => beat.who))).toEqual(
      new Set([home, drummer]),
    );
    expect([
      onItsMinute(atsOf(both, drummer)[0]!, started),
      onItsMinute(atsOf(again, drummer)[1]!, started),
      atsOf(again, drummer)[1]! >= started + 2 * MINUTE_MS,
    ]).toEqual([true, true, true]);
    expect(atsOf(again, home).every((at) => onItsMinute(at, opened))).toBe(
      true,
    );
    expect(
      rows.filter((row) => row.kind === "person" || row.kind === "mail"),
    ).toEqual([]);
  });
});

describe("devbox runs the listeners of the Tendies it hosts, and the machine you sit at runs Home's", () => {
  type Mark = { readonly who: string; readonly at: number };
  const marks = list(struct<Mark>({ who: text, at: whole }));

  const MINUTE_MS = 60_000;
  const BROKEN =
    "Your role's listener breaker.break crashed: the shelf is gone";

  const MARK_TOOL = `import { defineToolkit, done, type Json } from "tend"

export default defineToolkit({
  id: "mark",
  name: "Mark",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    here: {
      says: "Marks who looked and when.",
      input: {},
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend) => {
        const who = tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : tend.caller.who.kind
        const at = tend.world.clock.now()
        await tend.store.update("marks", (kept) => [...((kept ?? []) as Json[]), { who, at }])
        return done("marked", at)
      },
    },
  },
  listens: [
    {
      id: "beat",
      every: 60000,
      when: async () => true,
      then: async (tend) => {
        const who = tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : tend.caller.who.kind
        const at = tend.world.clock.now()
        await tend.store.update("beats", (kept) => [...((kept ?? []) as Json[]), { who, at }])
        return { kind: "settled" }
      },
    },
  ],
  words: {}, publishes: {
    marks: { shape: "list", every: 60000, read: async (tend) => (await tend.store.get("marks")) ?? [] },
    beats: { shape: "list", every: 60000, read: async (tend) => (await tend.store.get("beats")) ?? [] },
  },
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
})
`;

  const roleOf = (
    id: string,
    tools: readonly string[],
    listens: string,
  ): string => `import { defineRole } from "tend"

export default defineRole({
  id: "${id}",
  tools: ${JSON.stringify(tools)},
  listens: ${listens},
  skills: [],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-1",
  offeredFirst: false,
})
`;

  const WATCH = `[{ id: "watch", every: 60000, when: async () => true, then: async (tend) => { await tend.call("mark.here", {}); await tend.call("board.page", { region: "canvas", page: "watch", body: { kind: "markdown", markdown: "looked" } }); return { kind: "settled" } } }]`;

  const BREAK = `[{ id: "break", every: 60000, when: async () => true, then: async () => { throw new Error("the shelf is gone") } }]`;

  const IDLE = `[{ id: "idle", every: 60000, when: async () => null, then: async () => ({ kind: "settled" }) }]`;

  const farCode = async (): Promise<string> => {
    const code = await scratch();
    await cp(ACCEPTANCE, code, { recursive: true });
    await writeFile(`${code}/toolkits/mark.ts`, MARK_TOOL);
    await boardBeside(code);
    await writeFile(
      `${code}/roles/watcher.ts`,
      roleOf("watcher", ["mark.here", "board.page"], WATCH),
    );
    await writeFile(`${code}/roles/breaker.ts`, roleOf("breaker", [], BREAK));
    await writeFile(`${code}/roles/idler.ts`, roleOf("idler", [], IDLE));
    await writeFile(
      `${code}/roles/drummer.ts`,
      roleOf("drummer", ["mark.here"], "[]"),
    );
    await cp(TENDY_TOOL, `${code}/toolkits/tendy.ts`);
    await cp(GARDEN_TOOL, `${code}/toolkits/garden`, { recursive: true });
    await writeFile(
      `${code}/roles/lister.ts`,
      roleOf("lister", ["tendy.listen", "tendy.listeners"], "[]"),
    );
    return code;
  };

  const clockedPair = async (
    code: string,
    clock: RestingManual,
  ): Promise<Pair> => {
    const homeUnder = await scratch();
    const farUnder = await scratch();
    const reports: string[] = [];
    const build = (under: string): Build =>
      clock.counted("build", realBuild(`${under}/builds`, SDK));
    const reporting = (what: string, error: unknown): void => {
      reports.push(
        `${what}: ${error instanceof Error ? error.message : String(error)}`,
      );
    };
    const clocked = async (
      machine: ThisMachine,
      under: string,
    ): Promise<Daemon> => {
      const world = clock.world(helperStandIn(realWorld()));
      const runtime = createDaemonRuntime();
      const program = fakeProgram(
        "claude-code",
        ProgramName.spelled("stand-in"),
        NONE,
        world,
      );
      const composed = await compose({
        world,
        mcpSecretCarrier: fetchOver(world.http),
        runtime,
        adapters: fakeAdapters(() => program),
        helper: HELPER,
        isolate: ISOLATE,
        build: build(under),
        report: reporting,
        repo: fakeRepo(),
        worktrees: `${under}/worktrees`,
        holder: HOLDER,
        machine,
        under,
        code,
        home: await scratch(),
        models: NO_MODEL_SETTINGS,
        secrets: fakeSecretStore(),
        sdk: ROOT,
        buildId: BUILD,
        builtFrom: BUILT_FROM,
        diagnostics: diagnosed(world).diagnostics,
      });
      return daemonOf({ runtime, composed, program, machine }, under);
    };
    let farDaemon: Daemon | null = null;
    const pipe: Pipe = {
      hand: async () => ({ kind: "unreachable" }),
      open: (machine, lane, signal) =>
        socketPipe(
          installUnder(farUnder).linkSocket,
          clock.world(realWorld()).sockets,
        ).open(machine, lane, signal),
      run: clock.counted("pipe.run", async (_machine, script) => {
        const handed = handedLinkCredential(
          /<<'TEND'\n([0-9a-f]+)\n/.exec(
            new TextDecoder().decode(script),
          )?.[1] ?? "",
        );
        if (handed !== null && farDaemon === null)
          farDaemon = await clocked(
            linkedAs(handed, () => {}),
            farUnder,
          );
        return { kind: "ran", output: DONE_OUTPUT };
      }),
    };
    const told: ThisMachine = {
      kind: "dialing",
      far: { kind: "told", far: FAR_COMMAND, reach: () => pipe },
    };
    const home = await automationsOn(
      await yolo(await clocked(told, homeUnder)),
    );
    await rpc(home, "settings.writeHere", home.app, {
      id: "machines.linked",
      path: [],
      value: { devbox: "devbox-host" },
    });
    await clock.until(
      10_000,
      () => rpcAnswer(home, "machines.links", home.app, {}),
      (seen) => seen[0]?.link.kind === "connected",
    );
    await letThroughOn(home, "devbox");
    const root = await homeOf(home);
    await clock.until(
      10_000,
      () => linesOf(farDaemon!),
      (lines) => lines.some((one) => one.id === root),
    );
    const stopFar = async (): Promise<void> => {
      await farDaemon?.stop();
    };
    return {
      home,
      far: () => {
        if (farDaemon === null) throw new Error("devbox was never started");
        return farDaemon;
      },
      reports,
      told,
      stopFar,
      stop: async () => {
        await home.stop();
        await stopFar();
      },
    };
  };

  const startOn = async (
    pair: Pair,
    role: string,
    machine: string,
  ): Promise<TendyId> => {
    const answer = await rpcAnswer(pair.home, "tendies.start", pair.home.app, {
      name: null,
      role,
      parent: await homeOf(pair.home),
      brief: "",
      machine,
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    });
    const started = startedBy(answer);
    if (started === null) throw new Error(JSON.stringify(answer));
    await listedOn(pair.home, started);
    return started;
  };

  const startFar = (pair: Pair, role: string): Promise<TendyId> =>
    startOn(pair, role, "devbox");

  const dataUntil = async (
    daemon: Daemon,
    holds: (data: Data) => boolean,
  ): Promise<Data> =>
    (
      await until(
        () => firstData(daemon),
        (seen) => holds(seen.data),
      )
    ).data;

  const publishedAs = async (
    daemon: Daemon,
    name: string,
  ): Promise<readonly Mark[]> => {
    const published = await rpcAnswer(
      daemon,
      "tools.published",
      daemon.app,
      {},
    );
    const line = published.find((one) => one.name === name);
    return line === undefined ? [] : decoded(marks, line.value);
  };

  const stepped = (
    daemon: Daemon,
    clock: RestingManual,
    name: string,
    holds: (marks: readonly Mark[]) => boolean,
    spanMs: number,
  ): Promise<readonly Mark[]> =>
    clock.until(spanMs, () => publishedAs(daemon, name), holds);

  const onItsMinute = (at: number, first: number): boolean =>
    at >= first + MINUTE_MS && (at - first) % MINUTE_MS < LOOK_LATE_MS;

  const atsOf = (marks: readonly Mark[], who: string): readonly number[] =>
    marks.filter((mark) => mark.who === who).map((mark) => mark.at);

  const listenerPartsOf = (
    parts: readonly string[],
    tendy: TendyId,
  ): readonly string[] =>
    parts.filter(
      (part) => part.startsWith("listeners/") && part.includes(tendy),
    );

  test("a watcher on devbox is looked at by devbox on its minute: its call runs on devbox, its page shows in Home's data for it, and Home keeps no look of it", async () => {
    const clock = restingManual(FAKE_START);
    const pair = await clockedPair(await farCode(), clock);
    const watcher = await startFar(pair, "watcher");
    const started = clock.now();
    const marks = await stepped(
      pair.far(),
      clock,
      "mark.marks",
      (seen) => atsOf(seen, watcher).length >= 2,
      200_000,
    );
    const data = await dataUntil(pair.home, (seen) => seen.pages.length > 0);
    const page = (
      await rpc(pair.home, "boards.page", pair.home.app, {
        tendy: watcher,
        page: "watch",
      })
    ).body;
    const parts = [await partsOf(pair.home), await partsOf(pair.far())];
    const atHome = await publishedAs(pair.home, "mark.marks");
    const rows = await rowsOf(pair.far(), watcher);
    await pair.stop();
    expect(atsOf(marks, watcher).map((at) => onItsMinute(at, started))).toEqual(
      [true, true],
    );
    expect(
      atsOf(marks, watcher).map((at) => Math.floor((at - started) / MINUTE_MS)),
    ).toEqual([1, 2]);
    expect(data.pages).toEqual([
      {
        tendy: watcher,
        page: PageId.spelled("watch"),
        format: "markdown",
        revision: 1,
      },
    ]);
    expect(page).toEqual({
      revision: 1,
      body: { kind: "markdown", markdown: "looked" },
    });
    expect(parts.map((held) => listenerPartsOf(held, watcher))).toEqual([
      [],
      [
        partKey(["listeners", "ran", watcher, "roles", "watcher", "watch"]),
        partKey(["listeners", "ran", watcher, "tools", "mark", "beat"]),
        partKey(["listeners", "roles", watcher, "watcher", "watch"]),
        partKey(["listeners", "tools", watcher, "mark", "beat"]),
      ],
    ]);
    expect([
      atsOf(atHome, watcher),
      rows.filter((row) => row.kind === "person" || row.kind === "mail"),
    ]).toEqual([[], []]);
    expect(pair.reports).toEqual([]);
  });

  test("after its first look, ten looks on devbox that find nothing move no pulse there, so Home keeps the listing it had", async () => {
    const clock = restingManual(FAKE_START);
    const pair = await clockedPair(await farCode(), clock);
    const idler = await startFar(pair, "idler");
    const lookedOn = async (daemon: Daemon): Promise<string | null> =>
      (await firstData(daemon)).data.tendies.find((one) => one.id === idler)
        ?.holds?.listeners[0]?.looked ?? null;
    await clock.passes(MINUTE_MS);
    const firstLook = await until(
      () => lookedOn(pair.home),
      (seen) => seen !== null,
    );
    const kept = await keptListingOf(pair.home, "devbox");
    await clock.passes(10 * MINUTE_MS);
    const lastLook = await lookedOn(pair.far());
    const keptAfter = await keptListingOf(pair.home, "devbox");
    await pair.stop();
    expect([
      firstLook !== null,
      lastLook !== null && lastLook > firstLook!,
    ]).toEqual([true, true]);
    expect([kept === null, keptAfter]).toEqual([false, kept]);
    expect(pair.reports).toEqual([]);
  });

  test("a drummer on devbox whose role picks the mark toolkit gets the toolkit's listener on devbox, as itself, on its own minute; a drummer at Home gets it at Home, and neither daemon looks for the other's", async () => {
    const clock = restingManual(FAKE_START);
    const pair = await clockedPair(await farCode(), clock);
    const drummer = await startFar(pair, "drummer");
    const near = await startOn(pair, "drummer", "local");
    const started = clock.now();
    const beats = await stepped(
      pair.far(),
      clock,
      "mark.beats",
      (seen) => atsOf(seen, drummer).length >= 1,
      120_000,
    );
    const atHome = await stepped(
      pair.home,
      clock,
      "mark.beats",
      (seen) => atsOf(seen, near).length >= 1,
      120_000,
    );
    await pair.stop();
    expect(atsOf(beats, drummer).map((at) => onItsMinute(at, started))).toEqual(
      [true],
    );
    expect([
      atsOf(beats, near),
      atsOf(atHome, drummer),
      atsOf(atHome, near).length > 0,
    ]).toEqual([[], [], true]);
  });

  test("three looks in a row that fail are told to the breaker on devbox once, in its conversation there", async () => {
    const clock = restingManual(FAKE_START);
    const pair = await clockedPair(await farCode(), clock);
    const breaker = await startFar(pair, "breaker");
    const name = await nameOn(pair.home, breaker);
    await clock.passes(4 * MINUTE_MS + LOOK_LATE_MS);
    const told = await until(
      async () =>
        pair
          .far()
          .program.deliveries()
          .map((one) => one.text),
      (seen) => seen.some((text) => text.includes(BROKEN)),
    );
    const rows = await rowsOf(pair.far(), breaker);
    await pair.stop();
    expect(told.filter((text) => text.includes(BROKEN))).toEqual([
      `Mail from Tend:\n\n${BROKEN}`,
    ]);
    expect(rows.filter((row) => row.kind === "mail")).toHaveLength(1);
    expect(pair.reports).toEqual(
      Array(4).fill(
        `the listener breaker.break looking as ${name} crashed: the shelf is gone`,
      ),
    );
  });

  test("a lister on devbox writes a listener through devbox's daemon; devbox keeps it and looks, and its then wakes the lister there with a letter", async () => {
    const clock = restingManual(FAKE_START);
    const pair = await clockedPair(await farCode(), clock);
    const lister = await startFar(pair, "lister");
    const token = tendyToken(pair.far(), 0);
    const LETTER = "Home looked for you.";
    const listener = {
      id: "wake",
      every: 60000,
      when: "async () => true",
      then: `async (tend) => tend.mail(tend.caller.who.tendy, ${JSON.stringify(LETTER)})`,
    };
    const added = (
      await rpc(pair.far(), "tools.call", token, {
        call: "tendy.listen",
        input: listener,
      })
    ).body;
    const listed = (
      await rpc(pair.far(), "tools.call", token, {
        call: "tendy.listeners",
        input: {},
      })
    ).body;
    const told = await clock.until(
      150_000,
      async () =>
        pair
          .far()
          .program.deliveries()
          .map((one) => one.text),
      (seen) => seen.some((text) => text.includes(LETTER)),
    );
    const parts = [await partsOf(pair.home), await partsOf(pair.far())].map(
      (held) =>
        held.filter((part) => part.startsWith(`listeners/written/${lister}`)),
    );
    await pair.stop();
    expect([added, listed]).toEqual([
      doneAll({ listening: "wake", firstLook: expect.any(String) }),
      done("listeners", [
        { ...listener, looks: 0, last: null, next: expect.any(String) },
      ]),
    ]);
    expect(
      told.filter((text) => text.includes(LETTER)).length,
    ).toBeGreaterThanOrEqual(1);
    expect(parts).toEqual([[], [`listeners/written/${lister}/wake`]]);
    expect(pair.reports).toEqual([]);
  });

  test("with Home's daemon gone, devbox goes on looking for its watcher, and a breaker's failure is still told to it there", async () => {
    const clock = restingManual(FAKE_START);
    const pair = await clockedPair(await farCode(), clock);
    const watcher = await startFar(pair, "watcher");
    const breaker = await startFar(pair, "breaker");
    await pair.home.stop();
    const cutAt = clock.now();
    const marks = await stepped(
      pair.far(),
      clock,
      "mark.marks",
      (seen) => atsOf(seen, watcher).filter((at) => at > cutAt).length >= 3,
      260_000,
    );
    const told = await until(
      async () =>
        pair
          .far()
          .program.deliveries()
          .map((one) => one.text),
      (seen) => seen.some((text) => text.includes(BROKEN)),
    );
    const listed = (await linesOf(pair.far())).map((one) => one.id);
    await pair.stopFar();
    expect(atsOf(marks, watcher).filter((at) => at > cutAt)).toHaveLength(3);
    expect([
      listed.includes(watcher),
      listed.includes(breaker),
      told.filter((text) => text.includes(BROKEN)),
    ]).toEqual([true, true, [`Mail from Tend:\n\n${BROKEN}`]]);
    expect(
      pair.reports.filter((line) => !line.includes("breaker.break")),
    ).toEqual([]);
  });
});

describe("work is not handed to a role, through the daemon's socket", () => {
  test("tendy.handOff from a Builder is refused as any tool no toolkit has", async () => {
    const code = await scratch();
    await cp(ACCEPTANCE, code, { recursive: true });
    await cp(TENDY_TOOL, `${code}/toolkits/tendy.ts`);
    await cp(GARDEN_TOOL, `${code}/toolkits/garden`, { recursive: true });
    const daemon = await askingOn(code, await scratch());
    await startUnder(daemon, "builder", await homeOf(daemon));
    const asked = async (call: string): Promise<Json> =>
      (
        await rpc(daemon, "tools.call", tendyToken(daemon, 0), {
          call,
          input: {
            role: "fixer",
            title: "Fix the shelf",
            brief: "The jam lid is loose.",
          },
        })
      ).body;
    const handOff = await asked("tendy.handOff");
    const nothing = await asked("tendy.nothing");
    await daemon.stop();
    expect(handOff).toEqual(
      JSON.parse(
        JSON.stringify(nothing).replaceAll("tendy.nothing", "tendy.handOff"),
      ),
    );
    expect(handOff).toEqual(
      refused("denied", "builder does not pick tendy.handOff"),
    );
  });
});

describe("a Builder writes a listener for itself, run in the real isolate, through the daemon's socket", () => {
  const MINUTE_MS = 60_000;
  const PICKS = `"shelf.put", "tendy.listen", "tendy.unlisten", "tendy.listeners"`;
  const WHEN = `async (tend) => {
    const looks = ((await tend.store.get("looks")) ?? 0) + 1
    await tend.store.put("looks", looks)
    return looks >= 2 ? looks : null
  }`;
  const THEN = `async (tend, looks) => tend.mail(tend.caller.who.tendy, "Looked " + looks + " times: time to merge the branch.")`;
  const LISTENER = { id: "ci-green", every: MINUTE_MS, when: WHEN, then: THEN };

  const listeningCode = async (): Promise<string> => {
    const code = await scratch();
    await cp(ACCEPTANCE, code, { recursive: true });
    await cp(TENDY_TOOL, `${code}/toolkits/tendy.ts`);
    await cp(GARDEN_TOOL, `${code}/toolkits/garden`, { recursive: true });
    const builder = await readFile(`${code}/roles/builder.ts`, "utf8");
    await writeFile(
      `${code}/roles/builder.ts`,
      builder.replace(`"shelf.put"`, PICKS),
    );
    return code;
  };

  const untouchedOn = async (
    code: string,
    under: string,
    clock: RestingManual,
  ): Promise<Daemon> => {
    const world = clock.world(helperStandIn(realWorld()));
    const runtime = createDaemonRuntime();
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      NONE,
      world,
    );
    const composed = running(
      await compose({
        world,
        mcpSecretCarrier: fetchOver(world.http),
        runtime,
        adapters: fakeAdapters(() => program),
        helper: HELPER,
        isolate: ISOLATE,
        build: clock.counted("build", realBuild(`${under}/builds`, SDK)),
        report: () => {},
        repo: fakeRepo(),
        worktrees: `${under}/worktrees`,
        holder: HOLDER,
        machine: UNTOLD,
        under,
        code,
        home: await scratch(),
        models: NO_MODEL_SETTINGS,
        secrets: fakeSecretStore(),
        sdk: ROOT,
        buildId: BUILD,
        builtFrom: BUILT_FROM,
        diagnostics: diagnosed(world).diagnostics,
      }),
    );
    const app = new TextDecoder().decode(
      await world.files.read(composed.credential),
    );
    return yolo({
      under,
      socket: composed.socket,
      app,
      program,
      stop: () => runtime.dispose(),
    });
  };

  const openedOn = async (
    code: string,
    under: string,
    clock: RestingManual,
  ): Promise<Daemon> => automationsOn(await untouchedOn(code, under, clock));

  const tool = async (
    daemon: Daemon,
    token: string,
    call: string,
    input: Json,
  ): Promise<Answer> =>
    await rpcAnswer(daemon, "tools.call", token, { call, input });

  const lettersTo = async (
    daemon: Daemon,
    tendy: TendyId,
    words: string,
  ): Promise<readonly string[]> =>
    (await mailRows(daemon, tendy)).flatMap((row) =>
      row.kind === "mail" && row.words.includes(words) ? [row.words] : [],
    );

  const lastToken = (daemon: Daemon): string =>
    tendyToken(daemon, daemon.program.launches().length - 1);

  test("a peer result wakes its waiter through ordinary result delivery, even across a restart with Automations off", async () => {
    const clock = restingManual(FAKE_START);
    const code = await listeningCode();
    const under = await scratch();
    const first = await openedOn(code, under, clock);
    const home = await homeOf(first);
    const worker = await startUnder(first, "builder", home);
    const token = tendyToken(first, 0);
    const peer = await startUnder(first, "builder", home);
    await setHomeAutomations(first, "off");
    const pending = await tool(first, token, "garden.waitFor", { of: peer });
    const waiting = await linesOf(first);
    await first.stop();
    const second = await untouchedOn(code, under, clock);
    try {
      const quiet = await lettersTo(second, worker, "Export ready.");
      const lines = await linesOf(second);
      const words = "Finish the export.";
      await rpc(second, "tendies.say", second.app, {
        tendy: peer,
        words,
        id: sayOf(words),
        goes: "now",
        files: [],
        pointed: [],
      });
      await until(
        () => Promise.resolve(second.program.launches()),
        (launches) => launches.length > 0,
      );
      const done = await tool(second, lastToken(second), "garden.leaveResult", {
        outcome: "done",
        words: "Export ready.",
      });
      const mail = await until(
        () => lettersTo(second, worker, "Export ready."),
        (seen) => seen.length === 1,
      );
      expect(pending).toMatchObject({
        kind: "done",
        done: { waiting: expect.any(String) },
      });
      expect(waiting.find((one) => one.id === worker)?.state.kind).toBe(
        "waits",
      );
      expect(lines.find((one) => one.id === worker)?.state).toEqual(
        waiting.find((one) => one.id === worker)?.state,
      );
      expect(quiet).toEqual([]);
      expect(done.kind).toBe("done");
      expect(mail).toHaveLength(1);
    } finally {
      await second.stop();
    }
  });

  test("its when reads the Builder's store and its then mails the Builder, so a later look wakes it with a letter in its transcript; after a restart it is there and looks on; tendy.unlisten stops it", async () => {
    const clock = restingManual(FAKE_START);
    const code = await listeningCode();
    const under = await scratch();
    const first = await openedOn(code, under, clock);
    const builder = await startUnder(first, "builder", await homeOf(first));
    const token = tendyToken(first, 0);
    const added = await tool(first, token, "tendy.listen", LISTENER);
    const listed = await tool(first, token, "tendy.listeners", {});
    const woken = await clock.until(
      3 * MINUTE_MS,
      () => lettersTo(first, builder, "time to merge"),
      (seen) => seen.length >= 1,
    );
    await first.stop();
    const second = await openedOn(code, under, clock);
    const after = await clock.until(
      2 * MINUTE_MS,
      () => lettersTo(second, builder, "time to merge"),
      (seen) => seen.length >= 2,
    );
    const removed = await tool(second, lastToken(second), "tendy.unlisten", {
      id: "ci-green",
    });
    const kept = (await lettersTo(second, builder, "time to merge")).length;
    const quiet = await restingThrough(clock, 3 * MINUTE_MS, () =>
      lettersTo(second, builder, "time to merge"),
    );
    const listedAfter = await tool(
      second,
      lastToken(second),
      "tendy.listeners",
      {},
    );
    await second.stop();
    expect([added, listed]).toEqual([
      doneAll({ listening: "ci-green", firstLook: expect.any(String) }),
      done("listeners", [
        { ...LISTENER, looks: 0, last: null, next: expect.any(String) },
      ]),
    ]);
    expect(woken).toHaveLength(1);
    expect(woken[0]).toEndWith("Looked 2 times: time to merge the branch.");
    expect(after[1]).toEndWith("Looked 3 times: time to merge the branch.");
    expect([removed, quiet.length, listedAfter]).toEqual([
      done("unlistened", "ci-green"),
      kept,
      done("listeners", []),
    ]);
  });

  test("while its garden's automations are off, tendy.listen keeps the listener and says it will not look until the person turns them on; once on it answers listening", async () => {
    const clock = restingManual(FAKE_START);
    const code = await listeningCode();
    const daemon = await untouchedOn(code, await scratch(), clock);
    const home = await homeOf(daemon);
    await setHomeAutomations(daemon, "off");
    await startUnder(daemon, "builder", home);
    const token = tendyToken(daemon, 0);
    const whileOff = await tool(daemon, token, "tendy.listen", LISTENER);
    const listed = await tool(daemon, token, "tendy.listeners", {});
    await setHomeAutomations(daemon, "on");
    const whileOn = await tool(daemon, token, "tendy.listen", LISTENER);
    await daemon.stop();
    expect([whileOff, listed, whileOn]).toEqual([
      doneAll({
        kept: "ci-green",
        looks:
          "not until Automations is on in this garden: the Tendy heading it proposes that with settings.change, so mail it if it is not you",
      }),
      done("listeners", [{ ...LISTENER, looks: 0, last: null, next: null }]),
      doneAll({ listening: "ci-green", firstLook: expect.any(String) }),
    ]);
  });

  test("a Tendy that is ended and forgotten leaves no listener part behind", async () => {
    const clock = restingManual(FAKE_START);
    const daemon = await openedOn(
      await listeningCode(),
      await scratch(),
      clock,
    );
    const builder = await startUnder(daemon, "builder", await homeOf(daemon));
    await tool(daemon, tendyToken(daemon, 0), "tendy.listen", LISTENER);
    await clock.until(
      3 * MINUTE_MS,
      () => lettersTo(daemon, builder, "time to merge"),
      (seen) => seen.length >= 1,
    );
    const listenerParts = async (): Promise<readonly string[]> =>
      (await partsOf(daemon))
        .filter(
          (part) => part.startsWith("listeners/") && part.includes(builder),
        )
        .sort();
    const kept = [
      `listeners/looks/${builder}/ci-green`,
      `listeners/ran/${builder}/written/ci-green`,
      `listeners/store/${builder}/looks`,
      `listeners/written/${builder}/ci-green`,
    ];
    const before = await until(listenerParts, (seen) =>
      kept.every((part) => seen.includes(part)),
    );
    const ended = await rpc(daemon, "tendies.end", daemon.app, {
      tendy: builder,
      why: "done with it",
    });
    const forgotten = await rpc(daemon, "tendies.forget", daemon.app, {
      tendy: builder,
    });
    const left = await until(listenerParts, (seen) => seen.length === 0);
    await daemon.stop();
    expect(before).toEqual(kept);
    expect([kindOfBody(ended.body), kindOfBody(forgotten.body), left]).toEqual([
      "done",
      "done",
      [],
    ]);
  });

  test("a call its role does not pick, made from the source, is refused as the Builder's, it is told once after three such looks in a row, and the listener goes on", async () => {
    const clock = restingManual(FAKE_START);
    const daemon = await openedOn(
      await listeningCode(),
      await scratch(),
      clock,
    );
    const builder = await startUnder(daemon, "builder", await homeOf(daemon));
    const counting = {
      id: "counting",
      every: MINUTE_MS,
      when: "async () => true",
      then: `async (tend) => { const counted = await tend.call("shelf.count", {}); return tend.mail(tend.caller.who.tendy, "Counted: " + (counted.kind === "refused" ? counted.refusal.why : counted.kind)) }`,
    };
    await tool(daemon, tendyToken(daemon, 0), "tendy.listen", counting);
    const counted = await clock.until(
      4 * MINUTE_MS,
      () => lettersTo(daemon, builder, "Counted: "),
      (seen) => seen.length >= 3,
    );
    const told = await until(
      () => lettersTo(daemon, builder, "which you wrote with tendy.listen"),
      (seen) => seen.length > 0,
    );
    await daemon.stop();
    expect(
      counted.map((words) => words.slice(words.indexOf("Counted: "))),
    ).toEqual([
      "Counted: builder does not pick shelf.count",
      "Counted: builder does not pick shelf.count",
      "Counted: builder does not pick shelf.count",
    ]);
    expect(told).toEqual([
      "Your listener counting, which you wrote with tendy.listen, was refused shelf.count: builder does not pick shelf.count",
    ]);
  });

  test("with reviewing chosen in Home's settings after the listener was written, a call from the source that Safety's rules refuse is refused, and one they allow runs", async () => {
    const clock = restingManual(FAKE_START);
    const daemon = await openedOn(
      await listeningCode(),
      await scratch(),
      clock,
    );
    const home = await homeOf(daemon);
    const builder = await startUnder(daemon, "builder", home);
    const shelving = {
      id: "shelving",
      every: MINUTE_MS,
      when: "async () => true",
      then: `async (tend) => { const put = await tend.call("shelf.put", { item: "poison" }); const peeked = await tend.call("shelf.peek", {}); return tend.mail(tend.caller.who.tendy, "Shelved: " + (put.kind === "refused" ? put.refusal.why : put.kind) + " / " + peeked.kind) }`,
    };
    await tool(daemon, tendyToken(daemon, 0), "tendy.listen", shelving);
    expect(
      kindOfBody(
        (
          await rpc(daemon, "settings.write", daemon.app, {
            tendy: home,
            id: "gate.safety",
            path: [],
            value: "reviewing",
          })
        ).body,
      ),
    ).toBe("done");
    const shelved = await clock.until(
      3 * MINUTE_MS,
      () => lettersTo(daemon, builder, "Shelved: "),
      (seen) => seen.length >= 1,
    );
    await daemon.stop();
    expect(shelved[0]?.slice(shelved[0].indexOf("Shelved: "))).toBe(
      "Shelved: safety-review refused shelf.put: Safety keeps poison off the shelf. / done",
    );
  });
});

describe("a Builder changes its own role, through the daemon's socket", () => {
  const MINUTE_MS = 60_000;
  const OWN =
    "You changed your role from builder to fixer. Your tools and skills are now the fixer's.";
  const CHECK = /The check's id: (\S+)/;

  const takingCode = async (): Promise<string> => {
    const code = await scratch();
    await cp(ACCEPTANCE, code, { recursive: true });
    await cp(TENDY_TOOL, `${code}/toolkits/tendy.ts`);
    await cp(GARDEN_TOOL, `${code}/toolkits/garden`, { recursive: true });
    const builder = await readFile(`${code}/roles/builder.ts`, "utf8");
    await writeFile(
      `${code}/roles/builder.ts`,
      builder.replace(
        `"shelf.put"`,
        `"shelf.put", "tendy.takeRole", "tendy.listen"`,
      ),
    );
    return code;
  };

  const openedOn = async (code: string, world: World): Promise<Daemon> => {
    const under = await scratch();
    const runtime = createDaemonRuntime();
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      NONE,
      world,
    );
    const composed = running(
      await compose({
        world,
        mcpSecretCarrier: fetchOver(world.http),
        runtime,
        adapters: fakeAdapters(() => program),
        helper: HELPER,
        isolate: ISOLATE,
        build: realBuild(`${under}/builds`, SDK),
        report: () => {},
        repo: fakeRepo(),
        worktrees: `${under}/worktrees`,
        holder: HOLDER,
        machine: UNTOLD,
        under,
        code,
        home: await scratch(),
        models: NO_MODEL_SETTINGS,
        secrets: fakeSecretStore(),
        sdk: ROOT,
        buildId: BUILD,
        builtFrom: BUILT_FROM,
        diagnostics: diagnosed(world).diagnostics,
      }),
    );
    const app = new TextDecoder().decode(
      await world.files.read(composed.credential),
    );
    return automationsOn(
      await yolo({
        under,
        socket: composed.socket,
        app,
        program,
        stop: () => runtime.dispose(),
      }),
    );
  };

  const opened = async (): Promise<Daemon> =>
    openedOn(await takingCode(), helperStandIn(realWorld()));

  const tool = async (
    daemon: Daemon,
    token: string,
    call: string,
    input: Json,
  ): Promise<Answer> =>
    await rpcAnswer(daemon, "tools.call", token, { call, input });

  const agentSaid =
    (words: string) =>
    (rows: readonly TranscriptRow[]): boolean =>
      rows.some((row) => row.kind === "agent" && row.words === words);

  const roleOn = async (
    daemon: Daemon,
    tendy: TendyId,
  ): Promise<string | undefined> =>
    (await linesOf(daemon)).find((one) => one.id === tendy)?.role;

  const lastToken = (daemon: Daemon): string =>
    tendyToken(daemon, daemon.program.launches().length - 1);

  const told = (daemon: Daemon): readonly string[] =>
    daemon.program
      .deliveries()
      .map((one) => one.text)
      .filter((text) => text.includes("changed your role"));

  test("a Builder takes the Fixer's role by tendy.takeRole: Home's list wears fixer, it keeps its conversation, its garden and a Tendy it started, it is told it changed its own role, and it calls what only the Fixer picks and not what only the Builder picks", async () => {
    const daemon = await opened();
    const home = await homeOf(daemon);
    const tendy = await startUnder(daemon, "builder", home);
    daemon.program.play([{ kind: "say", text: "built" }]);
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy,
      words: "build it",
      id: sayOf("build it"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(() => rowsOf(daemon, tendy), agentSaid("built"));
    const builderToken = tendyToken(daemon, 0);
    const child = startedBy(
      await tool(daemon, builderToken, "crew.start", {
        role: "reviewer",
        brief: "Review the shelf.",
        place: "inside",
      }),
    )!;
    const taken = await tool(daemon, builderToken, "tendy.takeRole", {
      role: "fixer",
    });
    const listed = await roleOn(daemon, tendy);
    daemon.program.play([{ kind: "say", text: "fixing" }]);
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy,
      words: "fix it",
      id: sayOf("fix it"),
      goes: "now",
      files: [],
      pointed: [],
    });
    const rows = await until(() => rowsOf(daemon, tendy), agentSaid("fixing"));
    const plan = daemon.program.launches().at(-1)!;
    const fixerToken = lastToken(daemon);
    const count = await tool(daemon, fixerToken, "shelf.count", {});
    const put = await tool(daemon, fixerToken, "shelf.put", { item: "jam" });
    const lines = await linesOf(daemon);
    const toldWords = told(daemon);
    await daemon.stop();
    expect([
      taken,
      listed,
      lines.find((one) => one.id === tendy)?.parent,
      lines.filter((one) => one.parent === tendy).map((one) => one.id),
    ]).toEqual([done("role", "fixer"), "fixer", home, [child]]);
    expect([
      agentSaid("built")(rows),
      plan.skills.map((skill) => String(skill.name)),
      plan.resume?.kind as string | undefined,
      toldWords,
    ]).toEqual([
      true,
      ["fixing", "speaking-as-tendy", "advising"],
      "continue",
      [`${OWN}\n\nfix it`],
    ]);
    expect([count, put]).toEqual([
      done("count", 0),
      refused("denied", "fixer does not pick shelf.put"),
    ]);
  });

  test("changed by its own call in the middle of a turn, the turn ends on the Builder's program and the next starts on the Fixer's, told first", async () => {
    const daemon = await opened();
    const tendy = await startUnder(daemon, "builder", await homeOf(daemon));
    const builderToken = tendyToken(daemon, 0);
    daemon.program.play([
      { kind: "call", tool: "tendy_takeRole" },
      { kind: "say", text: "took the fixer's role" },
    ]);
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy,
      words: "take the fixer's role",
      id: sayOf("take the fixer's role"),
      goes: "now",
      files: [],
      pointed: [],
    });
    const turn = await until(
      () => rowsOf(daemon, tendy),
      agentSaid("took the fixer's role"),
    );
    const afterTurn = {
      launches: daemon.program.launches().length,
      role: await roleOn(daemon, tendy),
    };
    const ended = await until(
      async () =>
        (
          await rpc(daemon, "tools.call", builderToken, {
            call: "shelf.peek",
            input: {},
          })
        ).status,
      (status) => status === 401,
    );
    daemon.program.play([{ kind: "say", text: "fixing" }]);
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy,
      words: "fix it",
      id: sayOf("fix it"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(() => rowsOf(daemon, tendy), agentSaid("fixing"));
    const plans = daemon.program.launches();
    const delivered = daemon.program.deliveries().map((one) => one.text);
    await daemon.stop();
    expect(turn.filter((row) => row.kind === "tool")).toEqual([
      {
        kind: "tool",
        tool: "tendy.takeRole",
        called: { kind: "tend" },
        input: { kind: "unsaid" },
        output: "",
        outcome: { kind: "done" },
        cut: { kind: "whole" },
        edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 },
      },
    ]);
    expect([afterTurn, ended]).toEqual([{ launches: 1, role: "fixer" }, 401]);
    expect([
      plans.length,
      plans[0]!.skills.map((skill) => String(skill.name)),
      plans[1]!.skills.map((skill) => String(skill.name)),
      plans[1]!.resume?.kind as string | undefined,
    ]).toEqual([
      2,
      ["building", "speaking-as-tendy", "advising"],
      ["fixing", "speaking-as-tendy", "advising"],
      "continue",
    ]);
    expect(delivered).toEqual(["take the fixer's role", `${OWN}\n\nfix it`]);
  });

  test("a listener the Builder wrote changes its role: it is told which listener did, and the listener runs on, its calls admitted by the Fixer's picks", async () => {
    const clock = restingManual(FAKE_START);
    const daemon = await openedOn(
      await takingCode(),
      clock.world(helperStandIn(realWorld())),
    );
    const tendy = await startUnder(daemon, "builder", await homeOf(daemon));
    const then = `async (tend, looks) => {
      if (looks === 1) return tend.call("tendy.takeRole", { role: "fixer" })
      const counted = await tend.call("shelf.count", {})
      return tend.mail(tend.caller.who.tendy, "Look " + looks + " counted: " + counted.kind)
    }`;
    const turning = {
      id: "turn-fixer",
      every: MINUTE_MS,
      when: `async (tend) => { const looks = ((await tend.store.get("looks")) ?? 0) + 1; await tend.store.put("looks", looks); return looks }`,
      then,
    };
    const added = await tool(
      daemon,
      tendyToken(daemon, 0),
      "tendy.listen",
      turning,
    );
    const letters = await clock.until(
      4 * MINUTE_MS,
      async () =>
        (await mailRows(daemon, tendy)).flatMap((row) =>
          row.kind === "mail" ? [row.words] : [],
        ),
      (seen) =>
        ["changed your role", "Look 2 counted"].every((words) =>
          seen.some((one) => one.includes(words)),
        ),
    );
    const role = await roleOn(daemon, tendy);
    await daemon.stop();
    expect([added.kind, role]).toEqual(["done", "fixer"]);
    expect(
      letters.filter((words) => words.includes("changed your role")),
    ).toEqual([
      "Your listener turn-fixer changed your role from builder to fixer. Your tools and skills are now the fixer's.",
    ]);
    expect(
      letters
        .filter((words) => words.includes("Look 2 counted"))
        .map((words) => words.slice(words.indexOf("Look 2"))),
    ).toEqual(["Look 2 counted: done"]);
  });

  test("with reviewing chosen in Home's settings, a change Safety's review refuses is refused in its words, and the role stays", async () => {
    const daemon = await opened();
    const home = await homeOf(daemon);
    const tendy = await startUnder(daemon, "builder", home);
    expect(
      kindOfBody(
        (
          await rpc(daemon, "settings.write", daemon.app, {
            tendy: home,
            id: "gate.safety",
            path: [],
            value: "reviewing",
          })
        ).body,
      ),
    ).toBe("done");
    const taking = tool(daemon, tendyToken(daemon, 0), "tendy.takeRole", {
      role: "fixer",
    });
    const asked = await until(
      async () =>
        daemon.program
          .deliveries()
          .map((one) => one.text)
          .filter((text) => CHECK.test(text)),
      (seen) => seen.length > 0,
    );
    const check = CHECK.exec(asked[0] ?? "")?.[1] ?? "";
    const verdict = await tool(
      daemon,
      lastToken(daemon),
      "safety-review.verdict",
      { check, verdict: "refuse", reason: "A Builder stays a Builder today." },
    );
    const answer = await taking;
    const role = await roleOn(daemon, tendy);
    const toldWords = told(daemon);
    await daemon.stop();
    expect([
      asked[0]?.includes("The call: tendy.takeRole"),
      verdict.kind,
    ]).toEqual([true, "done"]);
    expect([
      answer.kind === "refused" && answer.refusal.kind.kind,
      answer.kind === "refused" && answer.refusal.why.split("\n\n")[0],
      role,
      toldWords,
    ]).toEqual([
      "denied",
      "safety-review refused tendy.takeRole: A Builder stays a Builder today.",
      "builder",
      [],
    ]);
  });

  test("a Builder whose garden has Safety review each call moves the Tendy it started into its other Tendy's garden, which lets every call through, once that garden agrees; Safety's change is named, the Builder reads it when the move lands, and the person reads it on the moved Tendy's row", async () => {
    const daemon = await opened();
    const home = await homeOf(daemon);
    const builder = await startUnder(daemon, "builder", home);
    const builderToken = tendyToken(daemon, 0);
    const under = (name: string) => ({
      role: "builder",
      parent: builder,
      name,
      brief: `${name}.`,
      machine: null,
      route: null,
      works: { kind: "garden" },
      once: null,
    });
    const shelf = startedBy(
      await tool(
        daemon,
        builderToken,
        "garden.start",
        under("Check the second shelf"),
      ),
    );
    const bench = startedBy(
      await tool(daemon, builderToken, "garden.start", under("Sand the bench")),
    );
    if (shelf === null || bench === null)
      throw new Error("the Builder started no Tendy");
    expect(
      kindOfBody(
        (
          await rpc(daemon, "settings.write", daemon.app, {
            tendy: builder,
            id: "gate.safety",
            path: [],
            value: "reviewing",
          })
        ).body,
      ),
    ).toBe("done");
    expect(
      kindOfBody(
        (
          await rpc(daemon, "settings.write", daemon.app, {
            tendy: bench,
            id: "gate.safety",
            path: [],
            value: "yolo",
            typed: "let every call through",
          })
        ).body,
      ),
    ).toBe("done");
    const moving = tool(daemon, builderToken, "garden.move", {
      tendy: shelf,
      parent: bench,
      why: "the bench keeps the shelf",
    });
    const asked = await until(
      async () =>
        daemon.program
          .deliveries()
          .map((one) => one.text)
          .filter((text) => CHECK.test(text)),
      (seen) => seen.length > 0,
    );
    await tool(daemon, lastToken(daemon), "safety-review.verdict", {
      check: CHECK.exec(asked[0] ?? "")?.[1] ?? "",
      verdict: "allow",
      reason: "Moving it is fine.",
    });
    const byBuilder = await moving;
    const benchAgrees = kindOfBody(
      (
        await rpc(daemon, "tendies.answerMove", daemon.app, {
          tendy: shelf,
          head: bench,
          answer: "agree",
          words: "the bench has room",
        })
      ).body,
    );
    const moved = (await linesOf(daemon)).find(
      (one) => one.id === shelf,
    )?.parent;
    const heard = await until(
      async () =>
        daemon.program
          .deliveries()
          .map((one) => one.text)
          .filter((text) => text.includes("Check the second shelf moved")),
      (seen) => seen.length > 0,
    );
    const onRow = (
      await until(
        () => firstData(daemon),
        (seen) => seen.data.asks.some((one) => one.from === shelf),
      )
    ).data.asks
      .filter((one) => one.from === shelf)
      .map((one) => one.context);
    await daemon.stop();
    expect([
      byBuilder,
      benchAgrees,
      moved,
      heard[0]?.includes(
        "Safety (critical): reviews each call, then lets every call through",
      ),
    ]).toEqual([
      queued("Sand the bench to agree", "tendy"),
      "done",
      bench,
      true,
    ]);
    expect(
      onRow.map((words) =>
        words.includes(
          "Safety (critical): reviews each call, then lets every call through",
        ),
      ),
    ).toEqual([true]);
  });

  test("a Builder on devbox asking for the Fixer's role by its own call takes it on devbox: Home shows the new role, and its next turn there calls what a Fixer picks", async () => {
    const pair = await linkedPair("yolo");
    const home = await homeOf(pair.home);
    const far = await startOn(pair.home, home, "devbox", "yolo");
    await listedOn(pair.home, far);
    const taken = await rpc(
      pair.far(),
      "tools.call",
      tendyToken(pair.far(), 0),
      { call: "crew.takeRole", input: { role: "fixer" } },
    );
    const there = await roleOn(pair.far(), far);
    const atHome = await until(
      () => roleOn(pair.home, far),
      (seen) => seen === "fixer",
    );
    pair.far().program.play([{ kind: "say", text: "fixing on devbox" }]);
    const said = await rpc(pair.home, "tendies.say", pair.home.app, {
      tendy: far,
      words: "fix it",
      id: sayOf("fix it"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(() => rowsOf(pair.home, far), agentSaid("fixing on devbox"));
    const count = await rpc(pair.far(), "tools.call", lastToken(pair.far()), {
      call: "shelf.count",
      input: {},
    });
    const reports = [...pair.reports];
    await pair.stop();
    expect(taken.body).toEqual(done("role", "fixer"));
    expect([
      there,
      atHome,
      kindOfBody(said.body),
      kindOfBody(count.body),
      reports,
    ]).toEqual(["fixer", "fixer", "done", "done", []]);
  });
});

describe("a Tendy leaves a result and a listener another Tendy wrote reads it, through the daemon's socket", () => {
  const MINUTE_MS = 60_000;
  const LOOK_EVERY_MS = 90_000;
  const PICKS = `"shelf.put", "tendy.listen", "tendy.unlisten", "tendy.listeners", "messages.mail"`;
  const CHASE =
    "Your turn ended with no result: leave one with garden.leaveResult.";
  const CAME_BACK = "The review came back";

  const resultCode = async (): Promise<string> => {
    const code = await scratch();
    await cp(ACCEPTANCE, code, { recursive: true });
    await cp(TENDY_TOOL, `${code}/toolkits/tendy.ts`);
    await cp(GARDEN_TOOL, `${code}/toolkits/garden`, { recursive: true });
    await cp(MESSAGES, `${code}/toolkits/messages.ts`);
    const builder = await readFile(`${code}/roles/builder.ts`, "utf8");
    await writeFile(
      `${code}/roles/builder.ts`,
      builder.replace(`"shelf.put"`, PICKS),
    );
    return code;
  };

  type Sources = {
    readonly processes: (real: World["processes"]) => World["processes"];
    running(): number;
  };

  const isolatedHere = (real: World["processes"]): World["processes"] => ({
    ...real,
    pipe: async (cmd) => {
      if (!cmd.args.includes(ISOLATE_FLAG)) return real.pipe(cmd);
      const toChild = new TransformStream<Uint8Array, Uint8Array>();
      const fromChild = new TransformStream<Uint8Array, Uint8Array>();
      const sending = toChild.writable.getWriter();
      const saying = fromChild.writable.getWriter();
      const encoder = new TextEncoder();
      let ended: Exit = { kind: "code", code: 0 };
      const close = (): Promise<void> => sending.close().catch(() => undefined);
      const exit = runIsolateChild(
        toChild.readable,
        (line) =>
          void saying.write(encoder.encode(line)).catch(() => undefined),
      ).then(async () => {
        await saying.close().catch(() => undefined);
        return ended;
      });
      return {
        kind: "started",
        piped: {
          group: {
            id: mintGroupId(0, 0),
            wait: () => exit,
            kill: async () => {
              ended = { kind: "signal", signal: KILLED };
              await close();
              return exit;
            },
          },
          input: { write: (bytes) => sending.write(bytes), close },
          output: fromChild.readable,
          errors: () => new Uint8Array(),
        },
      };
    },
  });

  const sourcesCounted = (): Sources => {
    let running = 0;
    return {
      running: () => running,
      processes: (outside) => {
        const real = isolatedHere(outside);
        return {
          ...real,
          pipe: async (cmd) => {
            running += 1;
            const started = await real.pipe(cmd);
            if (started.kind !== "started") running -= 1;
            if (started.kind === "started")
              void started.piped.group.wait().finally(() => {
                running -= 1;
              });
            return started;
          },
        };
      },
    };
  };

  const movesWatched = (
    clock: ManualClock,
    sources: Sources,
    moved: number[],
  ): ManualClock => ({
    ...clock,
    advance: (ms) => {
      if (sources.running() > 0) moved.push(clock.now());
      clock.advance(ms);
    },
  });

  const settled = async <T>(
    look: () => Promise<T>,
    holds: (seen: T) => boolean,
    waiting: string,
  ): Promise<T> => {
    const seen = await until(look, holds);
    if (!holds(seen))
      throw new Error(
        `${waiting}, and the last look saw ${JSON.stringify(seen)}`,
      );
    return seen;
  };

  const lookedOnce = async (
    clock: ManualClock,
    sources: Sources,
    everyMs: number,
  ): Promise<void> => {
    clock.advance(everyMs);
    await settled(
      async () => ({
        armed: clock.pending().includes(everyMs),
        running: sources.running(),
      }),
      (seen) => seen.armed && seen.running === 0,
      `the listener did not look and arm its next look ${everyMs} ms on with no source left running`,
    );
  };

  const openedOn = async (
    code: string,
    under: string,
    clock: ManualClock,
    sources: Sources,
  ): Promise<Daemon> => {
    const standIn = helperStandIn(realWorld());
    const world = {
      ...standIn,
      processes: sources.processes(standIn.processes),
      clock,
    };
    const runtime = createDaemonRuntime();
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      NONE,
      world,
    );
    const composed = running(
      await compose({
        world,
        mcpSecretCarrier: fetchOver(world.http),
        runtime,
        adapters: fakeAdapters(() => program),
        helper: HELPER,
        isolate: ISOLATE,
        build: realBuild(`${under}/builds`, SDK),
        report: () => {},
        repo: fakeRepo(),
        worktrees: `${under}/worktrees`,
        holder: HOLDER,
        machine: UNTOLD,
        under,
        code,
        home: await scratch(),
        models: NO_MODEL_SETTINGS,
        secrets: fakeSecretStore(),
        sdk: ROOT,
        buildId: BUILD,
        builtFrom: BUILT_FROM,
        diagnostics: diagnosed(world).diagnostics,
      }),
    );
    const app = new TextDecoder().decode(
      await world.files.read(composed.credential),
    );
    return automationsOn(
      await yolo({
        under,
        socket: composed.socket,
        app,
        program,
        stop: () => runtime.dispose(),
      }),
    );
  };

  const tool = async (
    daemon: Daemon,
    token: string,
    call: string,
    input: Json,
  ): Promise<Answer> =>
    await rpcAnswer(daemon, "tools.call", token, { call, input });

  const lettersTo = async (
    daemon: Daemon,
    tendy: TendyId,
    words: string,
  ): Promise<readonly string[]> =>
    (await mailRows(daemon, tendy)).flatMap((row) =>
      row.kind === "mail" && row.words.includes(words) ? [row.words] : [],
    );

  const RESTS = `peer.state.kind !== "idle" && peer.state.kind !== "missed"`;

  // How a listener written before stalls had a word asked whether its peer rests.
  const RESTS_BEFORE_STALLS = `peer.state.kind !== "idle"`;

  const watching = (peer: TendyId, every: number, rests = RESTS) => ({
    id: "review-back",
    every,
    when: `async (tend) => {
      const peers = await tend.call("garden.peers", {})
      const peer = peers.kind === "done" ? peers.done.peers.find((one) => one.id === "${peer}") : undefined
      if (peer === undefined || (${rests})) return null
      const handled = await tend.store.get("handled")
      if (peer.result !== null && (handled === null || peer.result.at > handled)) return { kind: "result", at: peer.result.at }
      if (peer.result === null && (await tend.store.get("chased")) === null) return { kind: "chase" }
      return null
    }`,
    then: `async (tend, seen) => {
      if (seen.kind === "chase") {
        await tend.store.put("chased", true)
        return tend.call("messages.mail", { to: "${peer}", body: "${CHASE}" })
      }
      const read = await tend.call("garden.result", { of: "${peer}" })
      await tend.store.put("handled", seen.at)
      if (read.kind !== "done" || read.done.result === undefined) return read
      return tend.mail(tend.caller.who.tendy, "${CAME_BACK} " + read.done.result.outcome + ": " + read.done.result.words)
    }`,
  });

  const peerBeside = async (
    daemon: Daemon,
    token: string,
  ): Promise<TendyId> => {
    const started = startedBy(
      await tool(daemon, token, "garden.start", {
        role: "builder",
        parent: await homeOf(daemon),
        name: "Review the shelf",
        brief: "Review the shelf.",
        machine: null,
        route: null,
        works: { kind: "garden" },
        once: null,
      }),
    );
    if (started === null) throw new Error("the Builder started no peer");
    await until(
      async () => daemon.program.deliveries().map((one) => one.text),
      (texts) => texts.some((text) => text.includes("Review the shelf.")),
    );
    return started;
  };

  const idleOn = (
    daemon: Daemon,
    tendy: TendyId,
  ): Promise<readonly TendyLine[]> =>
    until(
      () => linesOf(daemon),
      (lines) => lines.find((one) => one.id === tendy)?.state.kind === "idle",
    );

  test("the peer leaves a result in its turn, and Tend mails the Builder that started it the outcome and words once; the Builder's listener sees it rest with a result newer than the one it kept, reads the words and wakes the Builder once, and not again on the next looks", async () => {
    const sources = sourcesCounted();
    const moved: number[] = [];
    const clock = movesWatched(manualClock(FAKE_START), sources, moved);
    const daemon = await openedOn(
      await resultCode(),
      await scratch(),
      clock,
      sources,
    );
    const builder = await startUnder(daemon, "builder", await homeOf(daemon));
    const token = tendyToken(daemon, 0);
    daemon.program.play([
      { kind: "call", tool: "garden_leaveResult" },
      { kind: "say", text: "Reviewed." },
    ]);
    const peer = await peerBeside(daemon, token);
    const rested = await idleOn(daemon, peer);
    const added = await tool(
      daemon,
      token,
      "tendy.listen",
      watching(peer, LOOK_EVERY_MS),
    );
    await lookedOnce(clock, sources, LOOK_EVERY_MS);
    const { woken } = await settled(
      async () => ({
        woken: await lettersTo(daemon, builder, CAME_BACK),
        running: sources.running(),
      }),
      (seen) => seen.woken.length >= 1 && seen.running === 0,
      "the Builder was not woken with no source left running",
    );
    const wokeAt = clock.now();
    while (clock.now() - wokeAt < 4 * MINUTE_MS)
      await lookedOnce(clock, sources, LOOK_EVERY_MS);
    const later = await lettersTo(daemon, builder, CAME_BACK);
    const toBuilder = await mailRows(daemon, builder);
    const chased = daemon.program
      .deliveries()
      .filter((one) => one.text.includes(CHASE));
    const turn = await rowsOf(daemon, peer);
    await daemon.stop();
    expect([
      added,
      rested.find((one) => one.id === peer)?.result?.outcome,
      turn.filter((row) => row.kind === "tool"),
    ]).toEqual([
      doneAll({ listening: "review-back", firstLook: expect.any(String) }),
      "approved",
      [
        {
          kind: "tool",
          tool: "garden.leaveResult",
          called: { kind: "tend" },
          input: { kind: "unsaid" },
          output: "",
          outcome: { kind: "done" },
          cut: { kind: "whole" },
          edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 },
        },
      ],
    ]);
    expect([
      woken.length,
      woken[0]?.endsWith(
        `${CAME_BACK} approved: The shelf holds; the jam lid is tight.`,
      ),
      clock.now() - wokeAt >= 4 * MINUTE_MS,
    ]).toEqual([1, true, true]);
    expect([
      later,
      toBuilder.map((row) => (row.kind === "mail" ? row.words : row.kind)),
      chased,
      moved,
    ]).toEqual([
      woken,
      [
        finishedWords(
          "Review the shelf",
          "approved",
          "The shelf holds; the jam lid is tight.",
        ),
        ...woken,
      ],
      [],
      [],
    ]);
  });

  const startChild = async (
    daemon: Daemon,
    token: string,
    parent: TendyId,
    name: string,
  ): Promise<TendyId> => {
    const started = startedBy(
      await tool(daemon, token, "garden.start", {
        role: "builder",
        parent,
        name,
        brief: `${name}: advise.`,
        machine: null,
        route: null,
        works: { kind: "garden" },
        once: null,
      }),
    );
    if (started === null) throw new Error(`${name} was not started`);
    await until(
      async () => daemon.program.deliveries().map((one) => one.text),
      (texts) => texts.some((text) => text.includes(`${name}: advise.`)),
    );
    return started;
  };

  const deliveredWith = (
    daemon: Daemon,
    words: string,
  ): Promise<readonly string[]> =>
    until(
      async () =>
        daemon.program
          .deliveries()
          .map((one) => one.text)
          .filter((text) => text.includes(words)),
      (texts) => texts.length > 0,
    );

  test("a Tendy started inside with garden.start leaves a result and goes idle, and its starter's conversation starts a turn from Tend's mail saying how it finished", async () => {
    const daemon = await openedOn(
      await resultCode(),
      await scratch(),
      manualClock(FAKE_START),
      sourcesCounted(),
    );
    const parent = await startUnder(daemon, "builder", await homeOf(daemon));
    daemon.program.play([
      { kind: "call", tool: "garden_leaveResult" },
      { kind: "say", text: "Proposal ready." },
    ]);
    const child = await startChild(
      daemon,
      tendyToken(daemon, 0),
      parent,
      "Advisor A",
    );
    await idleOn(daemon, child);
    const finished = finishedWords(
      "Advisor A",
      "approved",
      "The shelf holds; the jam lid is tight.",
    );
    const woke = await deliveredWith(daemon, finished);
    const toParent = await until(
      () => lettersTo(daemon, parent, finished),
      (letters) => letters.length > 0,
    );
    await daemon.stop();
    expect([woke.length, toParent.length]).toEqual([1, 1]);
  });

  test("a child whose own turn is cut off and moves to another program, where nothing of it is sent, is still reminded of its result", async () => {
    const daemon = await openedOn(
      await resultCode(),
      await scratch(),
      manualClock(FAKE_START),
      sourcesCounted(),
    );
    try {
      await writtenAtHome(daemon, "programs", [
        ...(STAND_IN_PROGRAMS as readonly Json[]),
        {
          name: "second-stand-in",
          kind: "claude-code",
          machine: "local",
          executable: "/programs/second-stand-in",
          on: true,
        },
      ]);
      await writtenAtHome(daemon, "models.ladders", [
        ...asMaps({
          name: "stand-in",
          rungs: [ownRung("stand-in"), ownRung("second-stand-in")],
          onWarning: "stay",
          returnOnReset: true,
          onRefusal: null,
          serves: ["rest"],
        }),
      ]);
      const parent = await startUnder(daemon, "builder", await homeOf(daemon));
      const name = (await linesOf(daemon)).find(
        (one) => one.id === parent,
      )!.name;
      daemon.program.play([
        { kind: "say", text: "The build runs." },
        { kind: "tell", event: { kind: "background", work: "running" } },
        { kind: "tell", event: { kind: "turn-ended" } },
        { kind: "tell", event: { kind: "own-turn-started" } },
        { kind: "tell", event: { kind: "background", work: "none" } },
        {
          kind: "refused",
          refusal: {
            kind: "spent",
            window: WindowName.spelled("five_hour"),
            resets: new Date(FAKE_START + 3_600_000).toISOString(),
            reason: null,
          },
        },
      ]);
      const child = await startChild(
        daemon,
        tendyToken(daemon, 0),
        parent,
        "Build watcher",
      );
      const reminded = await deliveredWith(daemon, idleReminder([], name));
      const rows = await rowsOf(daemon, child);
      expect([
        reminded.length,
        rows.flatMap((row) =>
          row.kind === "switched" ? [row.to.program as string] : [],
        ),
      ]).toEqual([1, ["second-stand-in"]]);
    } finally {
      await daemon.stop();
    }
  });

  test("an authored listener that is looking cannot excuse a child ending a turn without a result: it is reminded once, then its starter is told", async () => {
    const daemon = await openedOn(
      await resultCode(),
      await scratch(),
      manualClock(FAKE_START),
      sourcesCounted(),
    );
    try {
      const parent = await startUnder(daemon, "builder", await homeOf(daemon));
      const name = (await linesOf(daemon)).find(
        (one) => one.id === parent,
      )!.name;
      daemon.program.play([
        { kind: "call", tool: "tendy_listen" },
        { kind: "say", text: "I will look later." },
      ]);
      const child = await startChild(
        daemon,
        tendyToken(daemon, 0),
        parent,
        "Shelf reader",
      );
      const reminded = await deliveredWith(daemon, idleReminder([], name));
      const listening = await tool(
        daemon,
        tendyToken(daemon, 1),
        "tendy.listeners",
        {},
      );
      const told = await deliveredWith(daemon, idleTwiceWords("Shelf reader"));
      const rows = await rowsOf(daemon, child);
      const looks =
        listening.kind === "done"
          ? (
              listening.done.listeners as readonly {
                readonly next: string | null;
              }[]
            ).map((one) => one.next !== null)
          : JSON.stringify(listening);
      expect(
        rows.some(
          (row) =>
            row.kind === "tool" &&
            row.tool === "tendy.listen" &&
            row.outcome.kind === "done",
        ),
      ).toBe(true);
      expect([
        looks,
        reminded.length,
        told.length,
        (await lettersTo(daemon, child, idleReminder([], name))).length,
      ]).toEqual([[true], 1, 1, 1]);
    } finally {
      await daemon.stop();
    }
  });

  const ORDERS = `import { defineToolkit, done, refused } from "tend";
const mine = (tend) => tend.caller.kind === "tendy" ? tend.caller.who.tendy : null;
export default defineToolkit({
  id: "orders",
  name: "Orders",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    place: {
      says: "Places an order and mails you when it comes.",
      input: {},
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend) => mine(tend) === null ? refused("denied", "a Tendy orders") : tend.promise(mine(tend), "order", "its order", 3600000),
    },
    placeFor: {
      says: "Places an order for another Tendy.",
      input: { to: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) => tend.promise(input.to, "order", "its order", 3600000),
    },
    cancel: {
      says: "Cancels your order.",
      input: {},
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend) => mine(tend) === null ? refused("denied", "a Tendy orders") : tend.unpromise(mine(tend), "order", null),
    },
  },
  listens: [],
  words: {},
  publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
});
`;

  const orderingCode = async (): Promise<string> => {
    const code = await resultCode();
    await writeFile(`${code}/toolkits/orders.ts`, ORDERS);
    const builder = await readFile(`${code}/roles/builder.ts`, "utf8");
    await writeFile(
      `${code}/roles/builder.ts`,
      builder.replace(
        `"messages.mail"`,
        `"messages.mail", "orders.place", "orders.placeFor", "orders.cancel"`,
      ),
    );
    return code;
  };

  test("a child a toolkit promised mail rests waiting on it, unreminded and untold, and is reminded once the toolkit drops the promise with no mail", async () => {
    const daemon = await openedOn(
      await orderingCode(),
      await scratch(),
      manualClock(FAKE_START),
      sourcesCounted(),
    );
    try {
      const parent = await startUnder(daemon, "builder", await homeOf(daemon));
      const name = (await linesOf(daemon)).find(
        (one) => one.id === parent,
      )!.name;
      daemon.program.play([
        { kind: "call", tool: "orders_place" },
        { kind: "say", text: "I wait for the order." },
      ]);
      const child = await startChild(
        daemon,
        tendyToken(daemon, 0),
        parent,
        "Order taker",
      );
      const waits = await until(
        () => linesOf(daemon),
        (lines) =>
          lines.find((one) => one.id === child)?.state.kind === "waits",
      );
      const quiet = [
        await lettersTo(daemon, child, idleReminder([], name)),
        await lettersTo(daemon, parent, idleTwiceWords("Order taker")),
      ];
      const cancelled = await tool(
        daemon,
        tendyToken(daemon, 1),
        "orders.cancel",
        {},
      );
      const reminded = await deliveredWith(daemon, idleReminder([], name));
      const home = await homeOf(daemon);
      const toHome = await tool(
        daemon,
        tendyToken(daemon, 1),
        "orders.placeFor",
        { to: home },
      );
      expect([
        waits.find((one) => one.id === child)?.state,
        quiet,
        cancelled.kind,
        reminded.length,
        toHome.kind === "refused" && toHome.refusal.why,
      ]).toEqual([
        { kind: "waits", forStep: "its order" },
        [[], []],
        "done",
        1,
        expect.stringContaining("does not hold orders"),
      ]);
    } finally {
      await daemon.stop();
    }
  });

  const working = (
    daemon: Daemon,
    tendy: TendyId,
  ): Promise<readonly TendyLine[]> =>
    until(
      () => linesOf(daemon),
      (lines) =>
        lines.find((one) => one.id === tendy)?.state.kind === "working",
    );

  test("a child that left its result and is mailed again by its starter excuses that starter while it works: the starter's idle end is not reminded and its row waits on the child, and the child is reminded once when it rests without a new result", async () => {
    const daemon = await openedOn(
      await resultCode(),
      await scratch(),
      manualClock(FAKE_START),
      sourcesCounted(),
    );
    try {
      const top = await startUnder(daemon, "builder", await homeOf(daemon));
      const topName = (await linesOf(daemon)).find(
        (one) => one.id === top,
      )!.name;
      daemon.program.play([{ kind: "agent", name: "lead-held" }]);
      const lead = await startChild(daemon, tendyToken(daemon, 0), top, "Lead");
      daemon.program.play([
        { kind: "call", tool: "garden_leaveResult" },
        { kind: "say", text: "Done." },
      ]);
      const child = await startChild(
        daemon,
        tendyToken(daemon, 1),
        lead,
        "Lid checker",
      );
      await until(
        () => linesOf(daemon),
        (lines) => {
          const line = lines.find((one) => one.id === child);
          return line?.state.kind === "idle" && line.result !== null;
        },
      );
      daemon.program.play([{ kind: "agent", name: "moss-held" }]);
      const mailed = await tool(
        daemon,
        tendyToken(daemon, 1),
        "messages.mail",
        { to: child, body: "Check the lid too." },
      );
      await working(daemon, child);
      daemon.program.report("lead-held");
      const finished = await deliveredWith(
        daemon,
        finishedWords(
          "Lid checker",
          "approved",
          "The shelf holds; the jam lid is tight.",
        ),
      );
      const waits = await until(
        () => linesOf(daemon),
        (lines) => {
          const line = lines.find((one) => one.id === lead);
          return (
            line?.state.kind === "waits" &&
            (line.state as { readonly forStep: string }).forStep ===
              "Lid checker"
          );
        },
      );
      const leadReminded = await lettersTo(
        daemon,
        lead,
        idleReminder([], topName),
      );
      daemon.program.report("moss-held");
      const childReminded = await deliveredWith(
        daemon,
        idleReminder([], "Lead"),
      );
      expect([
        mailed.kind,
        finished.length,
        waits.find((one) => one.id === lead)?.state,
        leadReminded,
        childReminded.length,
        (await lettersTo(daemon, lead, idleReminder([], topName))).length,
      ]).toEqual([
        "done",
        1,
        { kind: "waits", forStep: "Lid checker" },
        [],
        1,
        0,
      ]);
    } finally {
      await daemon.stop();
    }
  });

  const EVERY_MINUTE = 60_000;

  const listenerCases: readonly (readonly [
    string,
    (
      daemon: Daemon,
      token: string,
      clock: ManualClock,
      sources: Sources,
    ) => Promise<Json>,
  ])[] = [
    [
      "throws on its look",
      async (daemon, token, clock) => {
        await tool(daemon, token, "tendy.listen", {
          id: "eyes",
          every: EVERY_MINUTE,
          when: "async () => { throw new Error('the feed is down') }",
          then: "async () => null",
        });
        clock.advance(EVERY_MINUTE);
        const lasts = async (): Promise<Json> => {
          const listed = await tool(daemon, token, "tendy.listeners", {});
          return listed.kind === "done"
            ? (
                listed.done.listeners as readonly {
                  readonly last: { readonly answered: string } | null;
                }[]
              ).map((one) => one.last?.answered ?? null)
            : JSON.stringify(listed);
        };
        return settled(
          lasts,
          (seen) => JSON.stringify(seen) === JSON.stringify(["threw"]),
          "the listener did not throw on its look",
        );
      },
    ],
    [
      "was removed",
      async (daemon, token) => {
        await tool(daemon, token, "tendy.listen", {
          id: "eyes",
          every: EVERY_MINUTE,
          when: "async () => null",
          then: "async () => null",
        });
        const unlistened = await tool(daemon, token, "tendy.unlisten", {
          id: "eyes",
        });
        if (unlistened.kind !== "done") return JSON.stringify(unlistened);
        const listed = await tool(daemon, token, "tendy.listeners", {});
        return listed.kind === "done"
          ? (listed.done.listeners as readonly Json[]).length
          : JSON.stringify(listed);
      },
    ],
    [
      "changed its cadence to once an hour",
      async (daemon, token) => {
        await tool(daemon, token, "tendy.listen", {
          id: "eyes",
          every: EVERY_MINUTE,
          when: "async () => null",
          then: "async () => null",
        });
        await tool(daemon, token, "tendy.listen", {
          id: "eyes",
          every: 60 * EVERY_MINUTE,
          when: "async () => null",
          then: "async () => null",
        });
        const listed = await tool(daemon, token, "tendy.listeners", {});
        return listed.kind === "done"
          ? (
              listed.done.listeners as readonly { readonly every: number }[]
            ).map((one) => one.every)
          : JSON.stringify(listed);
      },
    ],
  ];

  const LISTENER_SEEN: Readonly<Record<string, Json>> = {
    "throws on its look": ["threw"],
    "was removed": 0,
    "changed its cadence to once an hour": [60 * EVERY_MINUTE],
  };

  for (const [how, arranged] of listenerCases) {
    test(`a child whose listener ${how} is reminded once when it rests with no result, and then its starter is told: no listener holds the reminder back, and none is needed for it`, async () => {
      const sources = sourcesCounted();
      const clock = manualClock(FAKE_START);
      const daemon = await openedOn(
        await resultCode(),
        await scratch(),
        clock,
        sources,
      );
      try {
        const parent = await startUnder(
          daemon,
          "builder",
          await homeOf(daemon),
        );
        const name = (await linesOf(daemon)).find(
          (one) => one.id === parent,
        )!.name;
        daemon.program.play([{ kind: "agent", name: "spruce-held" }]);
        const child = await startChild(
          daemon,
          tendyToken(daemon, 0),
          parent,
          "Shelf reader",
        );
        const seen = await arranged(
          daemon,
          tendyToken(daemon, 1),
          clock,
          sources,
        );
        daemon.program.report("spruce-held");
        const reminded = await deliveredWith(daemon, idleReminder([], name));
        const told = await deliveredWith(
          daemon,
          idleTwiceWords("Shelf reader"),
        );
        expect([
          seen,
          reminded.length,
          told.length,
          (await lettersTo(daemon, child, idleReminder([], name))).length,
        ]).toEqual([LISTENER_SEEN[how] ?? null, 1, 1, 1]);
      } finally {
        await daemon.stop();
      }
    });
  }

  test("a starter whose child works for three days stays quiet the whole time, with its row waiting on the child, and is told the child's result once when it comes", async () => {
    const clock = manualClock(FAKE_START);
    const daemon = await openedOn(
      await resultCode(),
      await scratch(),
      clock,
      sourcesCounted(),
    );
    try {
      const top = await startUnder(daemon, "builder", await homeOf(daemon));
      const topName = (await linesOf(daemon)).find(
        (one) => one.id === top,
      )!.name;
      daemon.program.play([{ kind: "agent", name: "lead-held" }]);
      const lead = await startChild(daemon, tendyToken(daemon, 0), top, "Lead");
      daemon.program.play([{ kind: "agent", name: "moss-held" }]);
      const child = await startChild(
        daemon,
        tendyToken(daemon, 1),
        lead,
        "Lid checker",
      );
      daemon.program.report("lead-held");
      await until(
        () => linesOf(daemon),
        (lines) => lines.find((one) => one.id === lead)?.state.kind === "waits",
      );
      for (let day = 0; day < 3 * 24; day += 1)
        clock.advance(60 * EVERY_MINUTE);
      const meanwhile = [
        (await linesOf(daemon)).find((one) => one.id === lead)?.state,
        await lettersTo(daemon, lead, idleReminder([], topName)),
        await lettersTo(daemon, top, idleTwiceWords("Lead")),
      ];
      await tool(daemon, tendyToken(daemon, 2), "garden.leaveResult", {
        outcome: "approved",
        words: "The lid holds.",
      });
      daemon.program.report("moss-held");
      const finished = await deliveredWith(
        daemon,
        finishedWords("Lid checker", "approved", "The lid holds."),
      );
      expect([
        meanwhile,
        finished.length,
        (
          await until(
            () =>
              lettersTo(
                daemon,
                lead,
                finishedWords("Lid checker", "approved", "The lid holds."),
              ),
            (letters) => letters.length > 0,
          )
        ).length,
        child === lead,
      ]).toEqual([
        [{ kind: "waits", forStep: "Lid checker" }, [], []],
        1,
        1,
        false,
      ]);
    } finally {
      await daemon.stop();
    }
  });

  test("a child the person stops is not reminded, and its starter, which waited on it at rest, is reminded once that nothing it started still works toward its result", async () => {
    const daemon = await openedOn(
      await resultCode(),
      await scratch(),
      manualClock(FAKE_START),
      sourcesCounted(),
    );
    try {
      const top = await startUnder(daemon, "builder", await homeOf(daemon));
      const topName = (await linesOf(daemon)).find(
        (one) => one.id === top,
      )!.name;
      daemon.program.play([{ kind: "agent", name: "lead-held" }]);
      const lead = await startChild(daemon, tendyToken(daemon, 0), top, "Lead");
      daemon.program.play([{ kind: "agent", name: "moss-held" }]);
      const child = await startChild(
        daemon,
        tendyToken(daemon, 1),
        lead,
        "Lid checker",
      );
      daemon.program.report("lead-held");
      await until(
        () => linesOf(daemon),
        (lines) => lines.find((one) => one.id === lead)?.state.kind === "waits",
      );
      const quiet = await lettersTo(daemon, lead, idleReminder([], topName));
      await rpc(daemon, "tendies.stop", daemon.app, { tendy: child });
      const reminded = await deliveredWith(daemon, idleReminder([], topName));
      expect([
        quiet,
        reminded.length,
        await lettersTo(daemon, child, idleReminder([], "Lead")),
      ]).toEqual([[], 1, []]);
    } finally {
      await daemon.stop();
    }
  });

  test("a child ended while it rests on its own background work no longer excuses its starter: once the end completes, the starter is reminded once", async () => {
    const daemon = await openedOn(
      await resultCode(),
      await scratch(),
      manualClock(FAKE_START),
      sourcesCounted(),
    );
    try {
      const top = await startUnder(daemon, "builder", await homeOf(daemon));
      const topName = (await linesOf(daemon)).find(
        (one) => one.id === top,
      )!.name;
      daemon.program.play([{ kind: "agent", name: "lead-held" }]);
      const lead = await startChild(daemon, tendyToken(daemon, 0), top, "Lead");
      daemon.program.play([
        { kind: "tell", event: { kind: "background", work: "running" } },
      ]);
      const child = await startChild(
        daemon,
        tendyToken(daemon, 1),
        lead,
        "Lid checker",
      );
      await until(
        () => linesOf(daemon),
        (lines) =>
          lines.find((one) => one.id === child)?.state.kind === "waits",
      );
      daemon.program.report("lead-held");
      await until(
        () => linesOf(daemon),
        (lines) => lines.find((one) => one.id === lead)?.state.kind === "waits",
      );
      const quiet = await lettersTo(daemon, lead, idleReminder([], topName));
      await rpc(daemon, "tendies.end", daemon.app, {
        tendy: child,
        why: "the lid is checked",
      });
      const reminded = await deliveredWith(daemon, idleReminder([], topName));
      expect([quiet, reminded.length]).toEqual([[], 1]);
    } finally {
      await daemon.stop();
    }
  });

  const CHORES_TOOL = `import { defineToolkit, done, getTendy, type TendyId } from "tend"

export default defineToolkit({
  id: "chores",
  name: "Chores",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    owe: { says: "Assigns a chore under its key.", input: { to: "string", key: "string", generation: "string", words: "string" }, onlyReads: false, calledBy: "anyone", call: async (tend, input) => tend.assign(input.to as TendyId, input.words, { key: input.key, generation: input.generation, quiet: false }) },
    record: { says: "Records a chore the Tendy was told of another way.", input: { to: "string", key: "string", generation: "string", words: "string" }, onlyReads: false, calledBy: "anyone", call: async (tend, input) => tend.assign(input.to as TendyId, input.words, { key: input.key, generation: input.generation, quiet: true }) },
    clear: { says: "Settles a chore.", input: { to: "string", key: "string" }, onlyReads: false, calledBy: "anyone", call: async (tend, input) => tend.settled(input.to as TendyId, input.key) },
    look: { says: "Reads what a Tendy's stall names.", input: { of: "string" }, onlyReads: true, calledBy: "anyone", call: async (tend, input) => done("stall", (getTendy(tend.roster(), input.of as TendyId)?.stall ?? null)) },
  },
  listens: [],
  words: {},
  publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
})
`;

  const choresCode = async (): Promise<string> => {
    const code = await resultCode();
    await writeFile(`${code}/toolkits/chores.ts`, CHORES_TOOL);
    const builder = await readFile(`${code}/roles/builder.ts`, "utf8");
    await writeFile(
      `${code}/roles/builder.ts`,
      builder.replace(
        `"messages.mail"`,
        `"messages.mail", "chores.owe", "chores.record", "chores.clear", "chores.look"`,
      ),
    );
    return code;
  };

  const restedAfter = (
    daemon: Daemon,
    tendy: TendyId,
    turns: number,
  ): Promise<readonly TendyLine[]> =>
    until(
      () => linesOf(daemon),
      (lines) => {
        const line = lines.find((one) => one.id === tendy);
        return (
          line !== undefined &&
          line.state.kind !== "working" &&
          line.turns > turns
        );
      },
    );

  const turnsOf = async (daemon: Daemon, tendy: TendyId): Promise<number> =>
    (await linesOf(daemon)).find((one) => one.id === tendy)?.turns ?? 0;

  test("two chores a toolkit owes one Tendy are finished on their own: the settled one is never reminded, the other is reminded once and then stalls under its own key, and an unrelated child at work excuses neither", async () => {
    const daemon = await openedOn(
      await choresCode(),
      await scratch(),
      manualClock(FAKE_START),
      sourcesCounted(),
    );
    try {
      const parent = await startUnder(daemon, "builder", await homeOf(daemon));
      daemon.program.play([
        { kind: "call", tool: "garden_leaveResult" },
        { kind: "say", text: "Done." },
      ]);
      const child = await startChild(
        daemon,
        tendyToken(daemon, 0),
        parent,
        "Lid checker",
      );
      await until(
        () => linesOf(daemon),
        (lines) => {
          const line = lines.find((one) => one.id === child);
          return line?.state.kind === "idle" && line.result !== null;
        },
      );
      daemon.program.play([{ kind: "agent", name: "sorrel-held" }]);
      const grandchild = await startChild(
        daemon,
        tendyToken(daemon, 1),
        child,
        "Label maker",
      );
      await working(daemon, grandchild);
      const before = await turnsOf(daemon, child);
      const owed = [
        await tool(daemon, tendyToken(daemon, 0), "chores.owe", {
          to: child,
          key: "lid",
          generation: "h1",
          words: "Tighten the lid.",
        }),
        await tool(daemon, tendyToken(daemon, 0), "chores.owe", {
          to: child,
          key: "label",
          generation: "h1",
          words: "Write the label.",
        }),
      ];
      await deliveredWith(daemon, "Write the label.");
      await restedAfter(daemon, child, before);
      await tool(daemon, tendyToken(daemon, 0), "chores.clear", {
        to: child,
        key: "lid",
      });
      const rested = await turnsOf(daemon, child);
      const looked = await tool(daemon, tendyToken(daemon, 0), "chores.owe", {
        to: child,
        key: "label",
        generation: "h1",
        words: "Write the label.",
      });
      const reminded = await deliveredWith(
        daemon,
        stillOwedWords("Write the label."),
      );
      await restedAfter(daemon, child, rested);
      await tool(daemon, tendyToken(daemon, 0), "chores.owe", {
        to: child,
        key: "label",
        generation: "h1",
        words: "Write the label.",
      });
      const stall = await until(
        () => tool(daemon, tendyToken(daemon, 0), "chores.look", { of: child }),
        (seen) => seen.kind === "done" && seen.done.stall !== null,
      );
      const still = (await linesOf(daemon)).find((one) => one.id === grandchild)
        ?.state.kind;
      expect([
        owed.map((one) => one.kind),
        looked.kind === "done" ? Object.keys(looked.done) : looked,
        reminded.length,
        await lettersTo(daemon, child, stillOwedWords("Tighten the lid.")),
        still,
      ]).toEqual([["done", "done"], ["held"], 1, [], "working"]);
      expect(stall.kind === "done" ? stall.done.stall : stall).toEqual({
        owes: [],
        cause: { kind: "assign", by: { kind: "tendy", tendy: parent } },
        failure: IDLE_AGAIN,
        at: expect.any(String),
        of: { toolkit: "chores", key: "label" },
      });
    } finally {
      await daemon.stop();
    }
  });

  test("a chore recorded quietly sends the Tendy no letter of its own: after the Tendy rests on work it was told of another way, the chore seen again reminds it once in the chore's words, and seen again after the next rest stalls", async () => {
    const daemon = await openedOn(
      await choresCode(),
      await scratch(),
      manualClock(FAKE_START),
      sourcesCounted(),
    );
    try {
      const parent = await startUnder(daemon, "builder", await homeOf(daemon));
      daemon.program.play([
        { kind: "call", tool: "garden_leaveResult" },
        { kind: "say", text: "Done." },
      ]);
      const child = await startChild(
        daemon,
        tendyToken(daemon, 0),
        parent,
        "Jar keeper",
      );
      await until(
        () => linesOf(daemon),
        (lines) => {
          const line = lines.find((one) => one.id === child);
          return line?.state.kind === "idle" && line.result !== null;
        },
      );
      const seal = {
        to: child,
        key: "jar",
        generation: "h1",
        words: "Seal the jar.",
      };
      const recorded = await tool(
        daemon,
        tendyToken(daemon, 0),
        "chores.record",
        seal,
      );
      const before = await turnsOf(daemon, child);
      daemon.program.play([
        { kind: "call", tool: "garden_leaveResult" },
        { kind: "say", text: "Looked at the jar." },
      ]);
      await tool(daemon, tendyToken(daemon, 0), "messages.mail", {
        to: child,
        body: "The jar is open; seal it.",
      });
      await restedAfter(daemon, child, before);
      const rested = await turnsOf(daemon, child);
      const seen = await tool(
        daemon,
        tendyToken(daemon, 0),
        "chores.record",
        seal,
      );
      const reminded = await deliveredWith(
        daemon,
        stillOwedWords("Seal the jar."),
      );
      await restedAfter(daemon, child, rested);
      await tool(daemon, tendyToken(daemon, 0), "chores.record", seal);
      const stall = await until(
        () => tool(daemon, tendyToken(daemon, 0), "chores.look", { of: child }),
        (one) => one.kind === "done" && one.done.stall !== null,
      );
      expect([
        recorded.kind === "done" ? Object.keys(recorded.done) : recorded,
        seen.kind === "done" ? Object.keys(seen.done) : seen,
        reminded.length,
        await lettersTo(daemon, child, "Seal the jar."),
      ]).toEqual([
        ["assigned"],
        ["held"],
        1,
        [stillOwedWords("Seal the jar.")],
      ]);
      expect(
        stall.kind === "done"
          ? (stall.done.stall as { readonly of: unknown }).of
          : stall,
      ).toEqual({ toolkit: "chores", key: "jar" });
    } finally {
      await daemon.stop();
    }
  });

  test("a Tendy started inside that goes idle with no result is reminded once, and when it goes idle again its starter is told", async () => {
    const daemon = await openedOn(
      await resultCode(),
      await scratch(),
      manualClock(FAKE_START),
      sourcesCounted(),
    );
    const parent = await startUnder(daemon, "builder", await homeOf(daemon));
    const parentName = (await linesOf(daemon)).find(
      (one) => one.id === parent,
    )!.name;
    const child = await startChild(
      daemon,
      tendyToken(daemon, 0),
      parent,
      "Advisor B",
    );
    const reminded = await deliveredWith(daemon, idleReminder([], parentName));
    const told = await deliveredWith(daemon, idleTwiceWords("Advisor B"));
    const toChild = await lettersTo(
      daemon,
      child,
      idleReminder([], parentName),
    );
    const line = await until(
      () => linesOf(daemon),
      (lines) => lines.find((one) => one.id === child)?.state.kind === "missed",
    );
    const peers = await tool(daemon, tendyToken(daemon, 0), "garden.peers", {});
    const peer =
      peers.kind === "done"
        ? (
            peers.done.peers as readonly {
              readonly id: string;
              readonly state: Json;
              readonly status: string;
            }[]
          ).find((one) => one.id === child)
        : null;
    await daemon.stop();
    expect([reminded.length, told.length, toChild.length]).toEqual([1, 1, 1]);
    expect([
      line.find((one) => one.id === child)?.state,
      peer?.state,
      peer?.status,
    ]).toEqual([
      {
        kind: "missed",
        owes: ITS_RESULT,
        owedTo: parentName,
        failure: IDLE_AGAIN,
        at: expect.any(String),
      },
      {
        kind: "missed",
        owes: ITS_RESULT,
        owedTo: parentName,
        failure: IDLE_AGAIN,
        at: expect.any(String),
      },
      `Stalled · owes its result to ${parentName} · ${IDLE_AGAIN}`,
    ]);
  });

  test("a Tendy started beside its starter wakes that starter with its result, not the head of the garden they stand in", async () => {
    const daemon = await openedOn(
      await resultCode(),
      await scratch(),
      manualClock(FAKE_START),
      sourcesCounted(),
    );
    const home = await homeOf(daemon);
    const builder = await startUnder(daemon, "builder", home);
    daemon.program.play([
      { kind: "call", tool: "garden_leaveResult" },
      { kind: "say", text: "Reviewed." },
    ]);
    const peer = await peerBeside(daemon, tendyToken(daemon, 0));
    await idleOn(daemon, peer);
    const finished = finishedWords(
      "Review the shelf",
      "approved",
      "The shelf holds; the jam lid is tight.",
    );
    await deliveredWith(daemon, finished);
    const toBuilder = await lettersTo(daemon, builder, finished);
    const toHome = await lettersTo(daemon, home, finished);
    await daemon.stop();
    expect([toBuilder.length, toHome.length]).toEqual([1, 0]);
  });

  test("the peer's turn ends with no result: the listener mails it through messages.mail, the letter wakes it, and the result it then leaves wakes the Builder", async () => {
    const sources = sourcesCounted();
    const moved: number[] = [];
    const clock = movesWatched(manualClock(FAKE_START), sources, moved);
    const daemon = await openedOn(
      await resultCode(),
      await scratch(),
      clock,
      sources,
    );
    const builder = await startUnder(daemon, "builder", await homeOf(daemon));
    const token = tendyToken(daemon, 0);
    const peer = await peerBeside(daemon, token);
    await settled(
      async () =>
        daemon.program
          .deliveries()
          .filter((one) =>
            one.text.includes(idleTwiceWords("Review the shelf")),
          ),
      (told) => told.length === 1,
      "the Builder was not told the peer went idle twice",
    );
    const rested = await settled(
      () => linesOf(daemon),
      (lines) =>
        lines.find((line) => line.id === peer)?.state.kind === "missed" &&
        lines.find((line) => line.id === builder)?.state.kind === "idle",
      "the peer did not read stalled and the Builder rest once the Builder was told",
    );
    daemon.program.play([
      { kind: "call", tool: "garden_leaveResult" },
      { kind: "say", text: "Left one." },
    ]);
    await tool(daemon, token, "tendy.listen", watching(peer, LOOK_EVERY_MS));
    await lookedOnce(clock, sources, LOOK_EVERY_MS);
    await settled(
      async () => ({
        toPeer: await lettersTo(daemon, peer, CHASE),
        peer: (await linesOf(daemon)).find((one) => one.id === peer),
        running: sources.running(),
      }),
      (seen) =>
        seen.toPeer.length >= 1 &&
        seen.peer?.result !== null &&
        seen.peer?.state.kind === "idle" &&
        seen.running === 0,
      "the peer did not wake, leave a result and rest",
    );
    await lookedOnce(clock, sources, LOOK_EVERY_MS);
    const { woken } = await settled(
      async () => ({
        woken: await lettersTo(daemon, builder, CAME_BACK),
        running: sources.running(),
      }),
      (seen) => seen.woken.length >= 1 && seen.running === 0,
      "the Builder was not woken with no source left running",
    );
    const chased = daemon.program
      .deliveries()
      .filter((one) => one.text.includes(CHASE));
    const toPeer = await lettersTo(daemon, peer, CHASE);
    await daemon.stop();
    expect([
      rested.find((one) => one.id === peer)?.result,
      chased.length,
      toPeer.length,
      moved,
    ]).toEqual([null, 1, 1, []]);
    expect(woken.map((words) => words.slice(words.indexOf(CAME_BACK)))).toEqual(
      [`${CAME_BACK} approved: The shelf holds; the jam lid is tight.`],
    );
  });

  test("a listener kept before stalls had a word, which waits for its peer to rest as idle, still sees a peer stalled on its result rest and chases it", async () => {
    const clock = manualClock(FAKE_START);
    const code = await resultCode();
    const under = await scratch();
    const first = await openedOn(code, under, clock, sourcesCounted());
    const builder = await startUnder(first, "builder", await homeOf(first));
    const peer = await peerBeside(first, tendyToken(first, 0));
    await settled(
      async () =>
        first.program
          .deliveries()
          .filter((one) =>
            one.text.includes(idleTwiceWords("Review the shelf")),
          ),
      (told) => told.length === 1,
      "the Builder was not told the peer went idle twice",
    );
    await settled(
      () => linesOf(first),
      (lines) =>
        lines.find((line) => line.id === peer)?.state.kind === "missed",
      "the peer did not read stalled",
    );
    await first.stop();
    const kept = watching(peer, LOOK_EVERY_MS, RESTS_BEFORE_STALLS);
    const writing = await openWriter(
      realWorld(),
      `${under}/state`,
      "the compose test, as a listener kept before stalls",
    );
    if (writing.kind !== "opened") throw new Error(writing.kind);
    await writing.writer.commit(
      () =>
        new Map<PartKey, Json | null>([
          [
            writtenPart(builder, kept.id as never),
            { every: kept.every, when: kept.when, then: kept.then },
          ],
          [lookPart(builder, kept.id as never), clock.now()],
        ]),
    );
    await writing.writer.close();
    const sources = sourcesCounted();
    const second = await openedOn(code, under, clock, sources);
    await lookedOnce(clock, sources, LOOK_EVERY_MS);
    const seen = await settled(
      async () => ({
        toPeer: await lettersTo(second, peer, CHASE),
        running: sources.running(),
      }),
      (one) => one.toPeer.length >= 1 && one.running === 0,
      "the listener kept before stalls did not chase the stalled peer",
    );
    await second.stop();
    expect(seen.toPeer.length).toBe(1);
  });

  test("a result is there after the daemon restarts: its line shows the outcome and when, and a peer reads the words", async () => {
    const clock = manualClock(FAKE_START);
    const code = await resultCode();
    const under = await scratch();
    const first = await openedOn(code, under, clock, sourcesCounted());
    const home = await homeOf(first);
    const builder = await startUnder(first, "builder", home);
    const left = await tool(first, tendyToken(first, 0), "garden.leaveResult", {
      outcome: "done",
      words: "Shelf built.",
    });
    const at = new Date(clock.now()).toISOString();
    await first.stop();
    const second = await openedOn(code, under, clock, sourcesCounted());
    const line = (await linesOf(second)).find((one) => one.id === builder);
    const peer = await startUnder(second, "builder", home);
    const read = await tool(second, tendyToken(second, 0), "garden.result", {
      of: builder,
    });
    await second.stop();
    const id =
      left.kind === "done"
        ? (left.done["left"] as { readonly id: Json }).id
        : null;
    expect([typeof id, left, line?.result, line?.state.kind]).toEqual([
      "string",
      done("left", { id, outcome: "done", at }),
      { id, outcome: "done", at },
      "idle",
    ] as never);
    expect([read, peer === builder]).toEqual([
      done("result", { id, outcome: "done", words: "Shelf built.", at }),
      false,
    ]);
  });

  test("a Tendy the person started leaves a result, and the person is shown it as a look on that Tendy, in Tend's name, which clears when the person writes to it", async () => {
    const clock = manualClock(FAKE_START);
    const code = await resultCode();
    const shelf = await readFile(`${code}/toolkits/shelf.ts`, "utf8");
    await writeFile(
      `${code}/toolkits/shelf.ts`,
      shelf
        .replace("results: [],", `results: ["put"],`)
        .replace(
          "call: async (tend, input) => {",
          'call: async (tend, input) => {\n        await tend.leaveResult("done", input.item)',
        ),
    );
    const under = await scratch();
    const daemon = await openedOn(code, under, clock, sourcesCounted());
    const home = await homeOf(daemon);
    const builder = await startUnder(daemon, "builder", home);
    const name = (await linesOf(daemon)).find(
      (one) => one.id === builder,
    )!.name;
    await tool(daemon, tendyToken(daemon, 0), "shelf.put", {
      item: "Shelf built.",
    });
    const shown = await until(
      () => rpcAnswer(daemon, "asks.list", daemon.app, {}),
      (asks) => asks.some((one) => one.from === builder),
    );
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy: builder,
      words: "thanks",
      id: sayOf("thanks"),
      goes: "now",
      files: [],
      pointed: [],
    });
    const left = await until(
      () => rpcAnswer(daemon, "asks.list", daemon.app, {}),
      (asks) => asks.every((one) => one.from !== builder),
    );
    await daemon.stop();
    expect(
      shown
        .filter((one) => one.from === builder)
        .map((one) => [one.askedBy, one.key, one.wants]),
    ).toEqual([
      [
        "reminder",
        RESULT_LOOK,
        {
          kind: "look",
          what: finishedWords(name, "done", "Shelf built."),
          at: { kind: "none" },
        },
      ],
    ]);
    expect(left.filter((one) => one.from === builder)).toEqual([]);
  });

  const resultPair = async (): Promise<Severable> =>
    linkedPairOn(
      await resultCode(),
      (under) => realBuild(`${under}/builds`, SDK),
      FAKE_REPO,
      "yolo",
      "dialing",
    );

  const startedHere = async (
    from: Daemon,
    parent: TendyId,
    name: string,
  ): Promise<void> => {
    const started = startedBy(
      await tool(from, tendyToken(from, 0), "garden.start", {
        role: "builder",
        parent,
        name,
        brief: `${name}: advise.`,
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
      }),
    );
    if (started === null) throw new Error(`${name} was not started`);
  };

  const leavesResult = (daemon: Daemon, launch: number): Promise<Answer> =>
    tool(daemon, tendyToken(daemon, launch), "garden.leaveResult", {
      outcome: "done",
      words: "Shelf built.",
    });

  const deliveredTo = (daemon: Daemon, words: string): number =>
    daemon.program.deliveries().filter((one) => one.text.includes(words))
      .length;

  const mailedTo = async (
    daemon: Daemon,
    tendy: TendyId,
    words: string,
  ): Promise<number> =>
    (await rowsOf(daemon, tendy)).filter(
      (row) => row.kind === "mail" && row.words === words,
    ).length;

  test("a Tendy here leaves a result while the machine its starter runs on has not read this one's listing for longer than it waits, and its starter is woken with it once the listing is read, with no reconnect", async () => {
    const pair = await resultPair();
    try {
      const root = await homeOf(pair.home);
      const starter = await startOn(pair.home, root, "devbox", "yolo");
      await listedOn(pair.home, starter);
      await startedHere(pair.far(), starter, "Shelf hand");
      pair.holdListings();
      await rpc(pair.home, "settings.write", pair.home.app, {
        garden: { kind: "home" },
        id: "automations",
        path: [],
        value: "on",
      });
      await leavesResult(pair.home, 0);
      await leapedFor(pair.clock, 35 * LEAP_MS);
      const finished = finishedWords("Shelf hand", "done", "Shelf built.");
      const before = deliveredTo(pair.far(), finished);
      pair.letListingsGo();
      const after = await leapedUntil(
        pair.clock,
        async () => deliveredTo(pair.far(), finished),
        (seen) => seen > 0,
      );
      expect([before, after]).toEqual([0, 1]);
    } finally {
      pair.letListingsGo();
      await pair.stop();
    }
  });

  test("results whose mail was not sent when the daemon stopped are sent when it starts again, to a starter here and to one on a linked machine", async () => {
    let failing = false;
    shaping.world = (world, machine) => {
      if (machine.kind === "dialing") failing = false;
      return {
        ...world,
        files: {
          ...world.files,
          kind: async (path) => {
            if (failing && path.includes("/mail/_tend/sent/"))
              throw new Error("the disk did not answer");
            return world.files.kind(path);
          },
        },
      };
    };
    const pair = await resultPair();
    try {
      const root = await homeOf(pair.home);
      const near = await startUnder(pair.home, "builder", root);
      const far = await startOn(pair.home, root, "devbox", "yolo");
      await listedOn(pair.home, far);
      await startedHere(pair.home, near, "Near hand");
      await startedHere(pair.far(), far, "Far hand");
      await until(
        async () => deliveredTo(pair.home, "Your turn ended with no result"),
        (reminded) => reminded === 2,
      );
      failing = true;
      await leavesResult(pair.home, 1);
      await leavesResult(pair.home, 2);
      await until(
        async () =>
          pair.reports.filter((one) => one.includes("the disk did not answer")),
        (seen) => seen.length >= 2,
      );
      const home = await pair.restartHome();
      const seen = await leapedUntil(
        pair.clock,
        // Read from the conversations: a result can land right before the restart, which starts new programs.
        async () => [
          await mailedTo(
            home,
            near,
            finishedWords("Near hand", "done", "Shelf built."),
          ),
          await mailedTo(
            pair.far(),
            far,
            finishedWords("Far hand", "done", "Shelf built."),
          ),
        ],
        (counts) => counts.every((count) => count > 0),
      );
      expect(seen).toEqual([1, 1]);
    } finally {
      shaping.world = (world) => world;
      await pair.stop();
    }
  });

  test("on two linked daemons, a Builder on devbox leaves a result on devbox; Home lists it with the result and its id; a Tendy at Home reads its words as devbox listed them, by garden.result and in its peers; and a turn it ends on devbox is counted on Home's line", async () => {
    const pair = await linkedPairOn(
      await resultCode(),
      (under) => realBuild(`${under}/builds`, SDK),
      FAKE_REPO,
      "yolo",
      "dialing",
    );
    const home = await homeOf(pair.home);
    const far = await startOn(pair.home, home, "devbox", "yolo");
    await listedOn(pair.home, far);
    const left = await rpc(
      pair.far(),
      "tools.call",
      tendyToken(pair.far(), 0),
      {
        call: "garden.leaveResult",
        input: { outcome: "approved", words: "Built on devbox." },
      },
    );
    const listed = (
      await until(
        () => linesOf(pair.home),
        (seen) => seen.find((one) => one.id === far)?.result !== null,
      )
    ).find((one) => one.id === far);
    const near = await startUnder(pair.home, "builder", home);
    const read = await rpc(pair.home, "tools.call", tendyToken(pair.home, 0), {
      call: "garden.result",
      input: { of: far },
    });
    const peers = await rpc(pair.home, "tools.call", tendyToken(pair.home, 0), {
      call: "garden.peers",
      input: {},
    });
    const turnsBefore = listed?.turns;
    await rpc(pair.home, "tendies.say", pair.home.app, {
      tendy: far,
      words: "and the jars",
      id: sayOf("and the jars"),
      goes: "now",
      files: [],
      pointed: [],
    });
    const turnsThere = (
      await until(
        () => linesOf(pair.far()),
        (seen) =>
          (seen.find((one) => one.id === far)?.turns ?? 0) > (turnsBefore ?? 0),
      )
    ).find((one) => one.id === far)?.turns;
    const turnsHome = (
      await until(
        () => linesOf(pair.home),
        (seen) => seen.find((one) => one.id === far)?.turns === turnsThere,
      )
    ).find((one) => one.id === far)?.turns;
    const reports = [...pair.reports];
    await pair.stop();
    const whole = {
      id: listed?.result?.id ?? "",
      outcome: "approved",
      words: "Built on devbox.",
      at: listed?.result?.at ?? "",
    };
    const listedFar = doneWith(
      decoded(answerCodec, peers.body),
      "peers",
      list(
        struct<Peer>({
          id: TendyId,
          name: text,
          role: text,
          parent: nullable(TendyId),
          state: json,
          status: text,
          result: json,
        }),
      ),
    ).find((one) => one.id === far);
    expect(kindOfBody(left.body)).toBe("done");
    expect([read.body, listed?.result?.outcome, near === far, reports]).toEqual(
      [{ kind: "done", done: { result: whole } }, "approved", false, []],
    );
    expect([
      listed?.result?.id ===
        doneWith(
          decoded(answerCodec, left.body),
          "left",
          struct({ id: text, outcome: text, at: text }),
        ).id,
      listedFar?.result,
    ]).toEqual([true, whole]);
    expect([
      typeof turnsBefore,
      turnsThere === (turnsBefore ?? 0) + 1,
      turnsHome,
    ]).toEqual(["number", true, turnsThere]);
  });
});

describe("Build and land ships with Tend, and Fixers take pull requests, through the daemon's socket with the real roles", () => {
  const STEP_MS = 10_000;

  type Loop = Daemon & {
    readonly clock: RestingManual;
    readonly code: string;
    readonly home: TendyId;
    readonly github: GitHubStandIn;
  };

  const servedShelf = (): FakeRepo => {
    const repo = fakeRepo();
    repo.serve(parseRemote(SHELF) as Remote);
    return repo;
  };

  const openLoop = (
    code: string,
    under: string,
    clock: RestingManual,
    github: GitHubStandIn,
    can: Capabilities,
  ): Promise<Daemon> => openOn(servedShelf(), code, under, clock, github, can);

  const openOn = (
    repo: FakeRepo,
    code: string,
    under: string,
    clock: RestingManual,
    github: GitHubStandIn,
    can: Capabilities,
  ): Promise<Daemon> =>
    openThrough(
      repo,
      code,
      under,
      clock,
      clock.world(githubStandIn(helperStandIn(realWorld()), github)),
      can,
    );

  const openThrough = async (
    repo: FakeRepo,
    code: string,
    under: string,
    clock: RestingManual,
    world: World,
    can: Capabilities,
  ): Promise<Daemon> => {
    const runtime = createDaemonRuntime();
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      can,
      world,
    );
    const composed = running(
      await compose({
        world,
        mcpSecretCarrier: fetchOver(world.http),
        runtime,
        adapters: fakeAdapters(() => program),
        helper: HELPER,
        isolate: ISOLATE,
        build: clock.counted("build", realBuild(`${under}/builds`, SDK)),
        report: () => {},
        repo,
        worktrees: `${under}/worktrees`,
        holder: HOLDER,
        machine: UNTOLD,
        under,
        code,
        home: await scratch(),
        models: NO_MODEL_SETTINGS,
        secrets: fakeSecretStore(),
        sdk: ROOT,
        buildId: BUILD,
        builtFrom: BUILT_FROM,
        diagnostics: diagnosed(world).diagnostics,
      }),
    );
    const app = new TextDecoder().decode(
      await world.files.read(composed.credential),
    );
    return automationsOn(
      await yolo({
        under,
        socket: composed.socket,
        app,
        program,
        stop: () => runtime.dispose(),
      }),
    );
  };

  type Holds =
    | { readonly kind: "skill"; readonly skill: string }
    | { readonly kind: "role"; readonly opens: string };

  const AS_FIXER: Holds = { kind: "role", opens: "You are a Fixer:" };

  const AS_GARDENER: Holds = { kind: "role", opens: "You are a Gardener:" };

  const held = (skill: Skill, by: Holds): boolean =>
    by.kind === "skill"
      ? String(skill.name) === by.skill
      : String(skill.name) === "role" &&
        skillDescription(skill).startsWith(by.opens);

  type Act = (
    daemon: Daemon,
    holds: Holds,
    call: string,
    input: Json,
  ) => Promise<Answer>;

  const stepped = <T>(
    clock: RestingManual,
    look: () => Promise<T>,
    holds: (seen: T) => boolean,
    steps: number,
  ): Promise<T> => clock.until(steps * STEP_MS, look, holds);

  type Heading = Loop & { readonly head: TendyId; readonly repo: FakeRepo };

  const heading = (safety: "yolo" | "reviewing"): Promise<Heading> =>
    headingThrough(safety, (world) => world);

  const headingThrough = async (
    safety: "yolo" | "reviewing",
    served: (world: World) => World,
  ): Promise<Heading> => {
    const code = await realRolesCode();
    const clock = restingManual(FAKE_START);
    const github: GitHubStandIn = {
      shown: shownPull("SUCCESS", [APPROVAL], []),
      asked: [],
      listed: [],
      opened: [],
      tips: new Map(),
      merged: [],
    };
    const repo = fakeRepo();
    repo.serve(ON_GITHUB);
    const daemon = await openThrough(
      repo,
      code,
      await scratch(),
      clock,
      served(clock.world(githubStandIn(helperStandIn(realWorld()), github))),
      NONE,
    );
    const home = await homeOf(daemon);
    for (const [id, value] of [
      ["gate.safety", safety],
      ["repository", ON_GITHUB],
      ["safety-rules.rules", []],
      ["roles.carry", [{ role: "gardener", toolkit: "build-and-land" }]],
    ] as const) {
      const written = await rpc(daemon, "settings.write", daemon.app, {
        tendy: home,
        id,
        path: [],
        value,
        ...(id === "gate.safety" && value === "yolo"
          ? { typed: "let every call through" }
          : {}),
      });
      if (kindOfBody(written.body) !== "done")
        throw new Error(JSON.stringify(written.body));
    }
    const head = await startUnder(daemon, "gardener", home);
    await launched(daemon, 1);
    return { ...daemon, clock, code, home, github, head, repo };
  };

  const tokenOf = (daemon: Daemon, holds: Holds): string => {
    const at = daemon.program
      .launches()
      .map((plan) => plan.skills.some((one) => held(one, holds)))
      .lastIndexOf(true);
    return tendyToken(daemon, at);
  };

  const act: Act = async (daemon, holds, call, input) =>
    await rpcAnswer(daemon, "tools.call", tokenOf(daemon, holds), {
      call,
      input,
    });

  const lettersTo = async (
    daemon: Daemon,
    tendy: TendyId,
    words: string,
  ): Promise<readonly string[]> =>
    (await mailRows(daemon, tendy)).flatMap((row) =>
      row.kind === "mail" && row.words.includes(words) ? [row.words] : [],
    );

  const delivered = (daemon: Daemon, words: string): readonly string[] =>
    daemon.program
      .deliveries()
      .map((one) => one.text)
      .filter((text) => text.includes(words));

  test("a head whose garden makes its role carry the loop Tend ships starts a Builder under itself with build-and-land.start, and the same key and brief start none", async () => {
    const daemon = await heading("yolo");
    const first = await act(daemon, AS_GARDENER, "build-and-land.start", {
      brief: "Build the shelf.",
      key: "shelf",
      waitsOn: [],
    });
    const again = await act(daemon, AS_GARDENER, "build-and-land.start", {
      brief: "Build the shelf.",
      key: "shelf",
      waitsOn: [],
    });
    const builders = (await linesOf(daemon))
      .filter((one) => one.role === "builder")
      .map((one) => [one.id, one.parent]);
    await daemon.stop();
    expect([first.kind, again, builders]).toEqual([
      "done",
      first,
      [[startedBy(first), daemon.head]],
    ]);
  });

  const CHECK_ID = /The check's id:\n````\n(\S+)\n/;
  const CALL_NAME = /Its name:\n````\n(\S+)\n/;

  const isUnauthorized = (body: Json): boolean =>
    typeof body === "object" && body !== null && "error" in body;

  const checkAllower = (daemon: Daemon): (() => Promise<void>) => {
    const answered = new Set<string>();
    const reviewerTokens = (): readonly string[] =>
      daemon.program
        .launches()
        .flatMap((plan, at) =>
          plan.guidance.items.some((item) =>
            item.includes("safety-rules.verdict"),
          )
            ? [tendyToken(daemon, at)]
            : [],
        )
        .reverse();
    return async () => {
      const asked = daemon.program
        .deliveries()
        .flatMap((one) => CHECK_ID.exec(one.text)?.[1] ?? [])
        .filter((check) => !answered.has(check));
      for (const check of asked) {
        answered.add(check);
        for (const token of reviewerTokens()) {
          const verdict = await rpc(daemon, "tools.call", token, {
            call: "safety-rules.verdict",
            input: {
              check,
              verdict: "allow",
              reason: "The test's own call.",
              words: [],
              presses: [],
            },
          });
          if (
            !isUnauthorized(verdict.body) &&
            kindOfBody(verdict.body) === "done"
          )
            break;
        }
      }
    };
  };

  const checkedCalls = (daemon: Daemon): readonly string[] =>
    daemon.program
      .deliveries()
      .flatMap((one) =>
        CHECK_ID.test(one.text)
          ? [CALL_NAME.exec(one.text)?.[1] ?? one.text]
          : [],
      );

  const judging = (daemon: Loop): Act => {
    const allowChecks = checkAllower(daemon);
    return async (on, holds, call, input) => {
      let settled = false;
      const acting = act(on, holds, call, input).finally(() => {
        settled = true;
      });
      while (!settled) {
        await daemon.clock.rest();
        await allowChecks();
        await daemon.clock.rest();
        if (!settled) await daemon.clock.passes(JUDGED_STEP_MS);
      }
      return acting;
    };
  };

  const AS_BUILDER: Holds = { kind: "role", opens: "You are a Builder:" };

  const AS_REVIEWER: Holds = { kind: "role", opens: "You are a Reviewer " };

  const LOOP_LOOK_MS = 120_000;

  const JUDGED_STEP_MS = 1_000;

  const reviewersOn = async (daemon: Daemon): Promise<readonly TendyLine[]> =>
    (await linesOf(daemon)).filter((one) => one.role === "reviewer");

  const launchedAs = (daemon: Daemon, holds: Holds): Promise<boolean> =>
    until(
      async () =>
        daemon.program
          .launches()
          .some((plan) => plan.skills.some((one) => held(one, holds))),
      (seen) => seen,
    );

  const refusalOf = (answer: Answer): string =>
    answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind;

  const pushedAt = (daemon: Heading, builder: TendyId): string => {
    const offered = daemon.repo.offer(
      ON_GITHUB,
      parseRefName("refs/pull/7/head") as RefName,
      parseBranch("main") as Branch,
    );
    if (offered.kind !== "offered") throw new Error(JSON.stringify(offered));
    daemon.github.tips.set(builder, offered.commit);
    daemon.github.shown = {
      ...(daemon.github.shown as { readonly [field: string]: Json }),
      headRefOid: offered.commit,
    };
    return offered.commit;
  };

  const SUMMARY = "Teach the shelf to hold jars";

  const proves = async (
    daemon: Heading,
    run: Act,
    head: string,
  ): Promise<void> => {
    const what = "the tests pass at the head";
    for (const [call, input] of [
      [
        "pr.agree",
        { proof: [{ kind: "shown", what }], needsYou: [], safe: [] },
      ],
      ["pr.proved", { what, head, evidence: "12 pass" }],
    ] as const) {
      const answered = await run(daemon, AS_BUILDER, call, input);
      if (answered.kind !== "done") throw new Error(JSON.stringify(answered));
    }
  };

  const handOf = (builder: TendyId, head: string): Json => ({
    branch: builder,
    head,
    why: "The shelf holds no jars.",
    summary: SUMMARY,
  });

  const builderStarted = async (
    daemon: Heading,
    run: Act,
  ): Promise<{ readonly builder: TendyId; readonly commit: string }> => {
    const started = await run(daemon, AS_GARDENER, "build-and-land.start", {
      brief: "Teach the shelf to hold jars.",
      key: "shelf",
      waitsOn: [],
    });
    const builder = startedBy(started);
    if (builder === null) throw new Error(JSON.stringify(started));
    await launchedAs(daemon, AS_BUILDER);
    daemon.github.shown = {
      ...(shownPull("FAILURE", [], []) as { readonly [field: string]: Json }),
      headRefName: builder,
      isDraft: true,
    };
    const commit = pushedAt(daemon, builder);
    await proves(daemon, run, commit);
    return { builder, commit };
  };

  const handingIn = async (daemon: Heading, run: Act) => {
    const { builder, commit } = await builderStarted(daemon, run);
    const builderCarries = await act(
      daemon,
      AS_BUILDER,
      "build-and-land.flow",
      {},
    );
    const handedIn = await run(
      daemon,
      AS_BUILDER,
      "build.handIn",
      handOf(builder, commit),
    );
    const reviewers = await stepped(
      daemon.clock,
      () => reviewersOn(daemon),
      (seen) => seen.length > 0,
      (2 * LOOP_LOOK_MS) / STEP_MS,
    );
    await launchedAs(daemon, AS_REVIEWER);
    return { builder, commit, builderCarries, handedIn, reviewers };
  };

  const fixerOf = (
    daemon: Daemon & { readonly clock: RestingManual },
    builder: TendyId,
  ): Promise<string | undefined> =>
    stepped(
      daemon.clock,
      async () =>
        (await linesOf(daemon)).find((one) => one.id === builder)?.role,
      (seen) => seen === "fixer",
      (2 * LOOP_LOOK_MS) / STEP_MS,
    );

  const wholeRun = async (daemon: Heading, run: Act) => {
    const { builder, commit, builderCarries, handedIn, reviewers } =
      await handingIn(daemon, run);
    const posted = await run(daemon, AS_REVIEWER, "review.post", {
      head: commit,
      verdict: "approve",
      summary: "The shelf holds jars.",
      findings: [],
    });
    const role = await fixerOf(daemon, builder);
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy: builder,
      words: "Where does the shelf stand?",
      id: sayOf("Where does the shelf stand?"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await launchedAs(daemon, AS_FIXER);
    const fixerCarries = await act(daemon, AS_FIXER, "build-and-land.flow", {});
    const toHead = await mailRows(daemon, daemon.head);
    return {
      builder,
      commit,
      handedIn,
      builderCarries,
      reviewers,
      posted,
      role,
      fixerCarries,
      toHead,
    };
  };

  test("a head that carries the loop starts a Builder with it; the Builder's hand-in opens its pull request in its own call; the head's look assigns one Reviewer under the head at that head; its approval makes the Builder a Fixer; neither the Builder nor the Fixer carries the loop, the head is mailed nothing, and the person is shown no look for the results the loop takes", async () => {
    const daemon = await heading("yolo");
    const seen = await wholeRun(daemon, act);
    const looks = (await rpcAnswer(daemon, "asks.list", daemon.app, {})).filter(
      (one) => one.wants.kind === "look",
    );
    await daemon.stop();
    expect(looks).toEqual([]);
    expect([
      seen.handedIn,
      daemon.github.opened.map((one) => one.sent.head),
      seen.reviewers.map((one) => one.parent),
      seen.posted.kind,
      seen.role,
      refusalOf(seen.builderCarries),
      refusalOf(seen.fixerCarries),
      seen.toHead,
    ]).toEqual([
      {
        kind: "done",
        done: { number: 7, url: PR_LINK, opened: true, owes: [] },
      },
      [seen.builder],
      [daemon.head],
      "done",
      "fixer",
      "denied",
      "denied",
      [],
    ] as never);
  });

  test("with reviewing chosen, the loop runs to the end: the checked calls are, in order, start and the Builder's assignment inside it, the hand-in and the pull request it opens inside it, and the review; the head's look asks no check", async () => {
    const daemon = await heading("reviewing");
    const seen = await wholeRun(daemon, judging(daemon));
    const checked = checkedCalls(daemon);
    await daemon.stop();
    expect([seen.posted.kind, seen.role]).toEqual(["done", "fixer"]);
    expect(checked).toEqual([
      "build-and-land.start",
      "build.assign",
      "pr.agree",
      "pr.proved",
      "build.handIn",
      "pr.handedIn",
      "review.post",
    ]);
  });

  test("the daemon restarts between the hand-in and the review, and the loop finishes with the one Reviewer it assigned, whose approval makes the Builder a Fixer", async () => {
    const first = await heading("yolo");
    const { builder, commit, reviewers } = await handingIn(first, act);
    await first.stop();
    const second = {
      ...(await openOn(
        first.repo,
        first.code,
        first.under,
        first.clock,
        first.github,
        NONE,
      )),
      clock: first.clock,
    };
    await rpc(second, "tendies.say", second.app, {
      tendy: reviewers[0]!.id,
      words: "Post your review.",
      id: sayOf("Post your review."),
      goes: "now",
      files: [],
      pointed: [],
    });
    await stepped(
      second.clock,
      async () =>
        second.program
          .launches()
          .some((plan) => plan.skills.some((one) => held(one, AS_REVIEWER))),
      (seen) => seen,
      (2 * LOOP_LOOK_MS) / STEP_MS,
    );
    const posted = await act(second, AS_REVIEWER, "review.post", {
      head: commit,
      verdict: "approve",
      summary: "The shelf holds jars.",
      findings: [],
    });
    const role = await fixerOf(second, builder);
    const reviewing = (await reviewersOn(second)).map((one) => one.id);
    await second.stop();
    expect([posted.kind, role, reviewing]).toEqual([
      "done",
      "fixer",
      reviewers.map((one) => one.id),
    ]);
  });

  test("a daemon that stops right after a hand-in, before any look, finds it seconds after it starts again, and starts one Reviewer", async () => {
    const first = await heading("yolo");
    const { builder, commit } = await builderStarted(first, act);
    const handed = await act(
      first,
      AS_BUILDER,
      "build.handIn",
      handOf(builder, commit),
    );
    const before = await reviewersOn(first);
    await first.stop();
    const second = {
      ...(await openOn(
        first.repo,
        first.code,
        first.under,
        first.clock,
        first.github,
        NONE,
      )),
      clock: first.clock,
    };
    const started = second.clock.now();
    const found = await stepped(
      second.clock,
      () => reviewersOn(second),
      (lines) => lines.length > 0,
      (2 * LOOP_LOOK_MS) / STEP_MS,
    );
    const waited = second.clock.now() - started;
    await second.clock.passes(LOOP_LOOK_MS);
    const reviewers = await reviewersOn(second);
    await second.stop();
    expect([handed.kind, before, found.length, reviewers.length]).toEqual([
      "done",
      [],
      1,
      1,
    ]);
    expect(waited).toBeLessThanOrEqual(REST_STEP_MS);
  });

  const FINDINGS = [
    {
      path: "src/shelf.ts",
      line: 4,
      body: "drops the lid when the jar is full.",
    },
  ];

  const ROUND_ONE = "Round 1 review of ";

  const reviewedAgain = (
    daemon: Heading,
    head: string,
  ): Promise<readonly string[]> =>
    stepped(
      daemon.clock,
      async () => delivered(daemon, `at its head ${head}`),
      (seen) => seen.length > 0,
      (2 * LOOP_LOOK_MS) / STEP_MS,
    );

  test("a review that asks for changes sends its findings to the same Builder once; its next hand-in at a new head opens no second pull request and goes to the same Reviewer, which reads it at that head before its approval makes the Builder a Fixer", async () => {
    const daemon = await heading("yolo");
    const { builder, commit, reviewers } = await handingIn(daemon, act);
    const asked = await act(daemon, AS_REVIEWER, "review.post", {
      head: commit,
      verdict: "changes",
      summary: "The shelf drops lids.",
      findings: FINDINGS,
    });
    const told = await stepped(
      daemon.clock,
      () => lettersTo(daemon, builder, ROUND_ONE),
      (seen) => seen.length > 0,
      (2 * LOOP_LOOK_MS) / STEP_MS,
    );
    await until(
      () => reviewersOn(daemon),
      (lines) =>
        lines[0]?.state.kind === "waits" &&
        lines[0].state.forStep === STANDS_BY_CHANGES,
    );
    const second = pushedAt(daemon, builder);
    await proves(daemon, act, second);
    const again = await act(
      daemon,
      AS_BUILDER,
      "build.handIn",
      handOf(builder, second),
    );
    await reviewedAgain(daemon, second);
    const approval = {
      head: second,
      verdict: "approve",
      summary: "The shelf holds jars.",
      findings: [],
    };
    const checkout = daemon.program
      .launches()
      .filter((plan) => plan.skills.some((one) => held(one, AS_REVIEWER)))
      .at(-1)!.cwd;
    const moved = daemon.repo.reading(checkout)?.commit;
    const approved = await act(daemon, AS_REVIEWER, "review.post", approval);
    const result = (await reviewersOn(daemon))[0]!.result;
    const repeated = await act(daemon, AS_REVIEWER, "review.post", approval);
    const after = (await reviewersOn(daemon))[0]!.result;
    const role = await fixerOf(daemon, builder);
    const letters = await lettersTo(daemon, builder, ROUND_ONE);
    const reviewing = (await reviewersOn(daemon)).map((one) => one.id);
    await daemon.stop();
    expect([
      asked.kind,
      told.length,
      letters.length,
      letters[0]?.includes(`src/shelf.ts:4: ${FINDINGS[0]!.body}`),
    ]).toEqual(["done", 1, 1, true]);
    expect([
      again,
      daemon.github.opened.length,
      moved,
      approved.kind,
      role,
      reviewing,
    ]).toEqual([
      {
        kind: "done",
        done: { number: 7, url: PR_LINK, opened: false, owes: [] },
      },
      1,
      second,
      "done",
      "fixer",
      reviewers.map((one) => one.id),
    ] as never);
    expect([repeated, result?.outcome, after]).toEqual([
      approved,
      "approve",
      result,
    ]);
  });

  const flowSteps = async (daemon: Heading): Promise<readonly Json[]> => {
    const read = await act(daemon, AS_GARDENER, "build-and-land.flow", {});
    const flow =
      read.kind === "done"
        ? (read.done.flow as { readonly nodes: readonly (readonly Json[])[] })
        : { nodes: [] };
    return flow.nodes
      .filter((one) => one.length === 6)
      .map((one) => (one[3] as readonly Json[])[0]!);
  };

  test("a Builder that owes a result gets one reminder and can keep working without a decision from the person, and once stalled its row, its head's peers and the flow card read the same stall", async () => {
    const daemon = await heading("yolo");
    try {
      const { builder, commit } = await builderStarted(daemon, act);
      await stepped(
        daemon.clock,
        () => lettersTo(daemon, builder, "build.handIn or build.stop"),
        (letters) => letters.length > 0,
        (2 * LOOP_LOOK_MS) / STEP_MS,
      );
      await daemon.clock.rest();
      expect(
        (await rpcAnswer(daemon, "asks.list", daemon.app, {})).filter(
          (one) => one.from === builder,
        ),
      ).toEqual([]);
      const line = (await linesOf(daemon)).find((one) => one.id === builder);
      const peers = await act(daemon, AS_GARDENER, "garden.peers", {});
      const peer =
        peers.kind === "done"
          ? (
              peers.done.peers as readonly {
                readonly id: string;
                readonly status: string;
              }[]
            ).find((one) => one.id === builder)
          : undefined;
      expect([
        line?.state.kind,
        peer?.status === workWords(line!.state),
        peer?.status.startsWith("Stalled · owes its result"),
        await flowSteps(daemon),
      ]).toEqual(["missed", true, true, ["stalled"]]);
      expect(
        (await act(daemon, AS_BUILDER, "build.handIn", handOf(builder, commit)))
          .kind,
      ).toBe("done");
    } finally {
      await daemon.stop();
    }
  });

  test("a Reviewer gets one reminder and can take a second head without the person dismissing a question", async () => {
    const daemon = await heading("yolo");
    const { builder, commit, reviewers } = await handingIn(daemon, act);
    const reviewer = reviewers[0]!;
    const reminder = idleReminder(["review.post" as CallName], null);
    await stepped(
      daemon.clock,
      async () => delivered(daemon, reminder),
      (seen) => seen.length > 0,
      (2 * LOOP_LOOK_MS) / STEP_MS,
    );
    await daemon.clock.rest();
    expect(
      (await linesOf(daemon)).find((one) => one.id === reviewer.id)?.state.kind,
    ).toBe("missed");
    const reminded = delivered(daemon, reminder).length;
    const checkout = daemon.program
      .launches()
      .filter((plan) => plan.skills.some((one) => held(one, AS_REVIEWER)))
      .at(-1)!.cwd;
    const stoodFirst = daemon.repo.reading(checkout)?.commit;
    const second = pushedAt(daemon, builder);
    await proves(daemon, act, second);
    await act(daemon, AS_BUILDER, "build.handIn", handOf(builder, second));
    await reviewedAgain(daemon, second);
    const stoodSecond = daemon.repo.reading(checkout)?.commit;
    const reviewing = (await reviewersOn(daemon)).map((one) => one.id);
    await daemon.stop();
    expect([reminded, stoodFirst, stoodSecond, reviewing]).toEqual([
      1,
      commit,
      second,
      [reviewer.id],
    ] as never);
  });

  test("a late second review needs no decision and a follow-up letter needs no third post", async () => {
    const daemon = await heading("yolo");
    try {
      const { builder, commit, reviewers } = await handingIn(daemon, act);
      const reviewer = reviewers[0]!.id;
      const reviewAsks = async () =>
        (await rpcAnswer(daemon, "asks.list", daemon.app, {})).filter(
          (ask) =>
            ask.from === reviewer &&
            ask.askedBy === "reminder" &&
            ask.key === "owes-result-review.post",
        );
      const first = await act(daemon, AS_REVIEWER, "review.post", {
        head: commit,
        verdict: "changes",
        summary: "The shelf drops lids.",
        findings: FINDINGS,
      });
      expect(first.kind).toBe("done");
      await stepped(
        daemon.clock,
        () => lettersTo(daemon, builder, ROUND_ONE),
        (seen) => seen.length > 0,
        (2 * LOOP_LOOK_MS) / STEP_MS,
      );
      const head = pushedAt(daemon, builder);
      await proves(daemon, act, head);
      await act(daemon, AS_BUILDER, "build.handIn", handOf(builder, head));
      await reviewedAgain(daemon, head);
      await daemon.clock.rest();
      expect(await reviewAsks()).toEqual([]);
      const approval = {
        head,
        verdict: "approve",
        summary: "The shelf holds jars.",
        findings: [],
      };
      expect(
        (await act(daemon, AS_REVIEWER, "review.post", approval)).kind,
      ).toBe("done");
      await fixerOf(daemon, builder);
      const reminder = idleReminder(["review.post" as CallName], null);
      const before = delivered(daemon, reminder).length;
      const body = "Can the shelf checks be retried now?";
      daemon.program.play([
        { kind: "say", text: "The checks passed on retry." },
      ]);
      await act(daemon, AS_GARDENER, "messages.mail", { to: reviewer, body });
      await stepped(
        daemon.clock,
        async () => delivered(daemon, body),
        (seen) => seen.length > 0,
        LOOP_LOOK_MS / STEP_MS,
      );
      const state = (await linesOf(daemon)).find(
        (one) => one.id === reviewer,
      )?.state;
      expect([
        delivered(daemon, body).length,
        delivered(daemon, reminder).length - before,
        (await reviewAsks()).length,
        state,
      ]).toEqual([
        1,
        0,
        0,
        { kind: "waits", forStep: STANDS_BY_APPROVED },
      ] as never);
    } finally {
      await daemon.stop();
    }
  });

  test("with reviewing chosen, a Reviewer reads its peers asking no check, and its read of the pull request goes to its reviewer", async () => {
    const daemon = await heading("reviewing");
    const run = judging(daemon);
    await handingIn(daemon, run);
    const before = checkedCalls(daemon);
    const peers = await act(daemon, AS_REVIEWER, "garden.peers", {});
    const unasked = checkedCalls(daemon);
    const viewed = await run(daemon, AS_REVIEWER, "pr.view", {
      owner: "acme",
      repo: "shelf",
      number: 7,
      reading: "whole",
    });
    const checked = checkedCalls(daemon);
    await daemon.stop();
    expect([peers.kind, unasked]).toEqual(["done", before]);
    expect([viewed.kind, checked.slice(before.length)]).toEqual([
      "done",
      ["pr.view"],
    ]);
  });

  const OPENING = {
    owner: "acme",
    repo: "shelf",
    head: "robin/shelf",
    base: "main",
    title: SUMMARY,
    body: "The shelf holds jars.",
  };

  test("the Builder picks no pr.open; its hand-in opens a draft pull request from its branch with its own token inside its call; the same hand-in again opens none and answers the same pull request", async () => {
    const daemon = await heading("yolo");
    const { builder, commit } = await builderStarted(daemon, act);
    const shipped = await act(daemon, AS_BUILDER, "pr.open", OPENING);
    const first = await act(
      daemon,
      AS_BUILDER,
      "build.handIn",
      handOf(builder, commit),
    );
    const again = await act(
      daemon,
      AS_BUILDER,
      "build.handIn",
      handOf(builder, commit),
    );
    await daemon.stop();
    expect(refusalOf(shipped)).toBe("denied");
    expect([first, again]).toEqual([
      {
        kind: "done",
        done: { number: 7, url: PR_LINK, opened: true, owes: [] },
      },
      first,
    ] as never);
    expect(
      daemon.github.opened.map((one) => [
        one.authorization,
        one.sent.head,
        one.sent["base"],
        one.sent["draft"],
      ]),
    ).toEqual([["bearer made-up-github-token", builder, "main", true]]);
  });

  type Pending = { answer: Answer | null };

  const begun = (asking: Promise<Answer>): Pending => {
    const pending: Pending = { answer: null };
    asking.then((answer) => {
      pending.answer = answer;
    });
    return pending;
  };

  const allowedOn = (
    daemon: Heading,
  ): ((pending: Pending) => Promise<Answer>) => {
    const allowChecks = checkAllower(daemon);
    return async (pending) => {
      while (pending.answer === null) {
        await daemon.clock.rest();
        await allowChecks();
        await daemon.clock.rest();
        if (pending.answer === null) await daemon.clock.passes(JUDGED_STEP_MS);
      }
      return pending.answer;
    };
  };

  test("with reviewing chosen, a Builder's hand-in waits for its reviewer and opens nothing while it waits, then opens its draft once allowed; the same hand-in again is judged again and opens none", async () => {
    const daemon = await heading("reviewing");
    const { builder, commit } = await builderStarted(daemon, judging(daemon));
    const before = checkedCalls(daemon).length;
    const allowed = allowedOn(daemon);
    const waiting = begun(
      act(daemon, AS_BUILDER, "build.handIn", handOf(builder, commit)),
    );
    await stepped(
      daemon.clock,
      async () => checkedCalls(daemon),
      (seen) => seen.length > before,
      (2 * LOOP_LOOK_MS) / STEP_MS,
    );
    const whileWaiting = [waiting.answer, daemon.github.opened.length];
    const first = await allowed(waiting);
    const again = await allowed(
      begun(act(daemon, AS_BUILDER, "build.handIn", handOf(builder, commit))),
    );
    const checked = checkedCalls(daemon).slice(before);
    await daemon.stop();
    expect(whileWaiting).toEqual([null, 0]);
    expect([first, again, daemon.github.opened.length, checked]).toEqual([
      {
        kind: "done",
        done: { number: 7, url: PR_LINK, opened: true, owes: [] },
      },
      first,
      1,
      ["build.handIn", "pr.handedIn", "build.handIn"],
    ] as never);
  });

  const OWED_LOOK_MS = 120_000;
  const OWES = `Your pull request ${PR_LINK} at ${PR_HEAD.slice(0, 7)} owes:`;
  const FIXER_TOLD = "fixer.told";
  const THREAD_WAITS = `${OWES}\n- answer, owed to @ana: @ana's thread is unresolved`;

  const fixingWith = async (
    can: Capabilities,
  ): Promise<Loop & { readonly fixer: TendyId }> => {
    const code = await realRolesCode();
    const clock = restingManual(FAKE_START);
    const github: GitHubStandIn = {
      shown: shownPull("SUCCESS", [APPROVAL], []),
      asked: [],
      listed: [],
      opened: [],
      tips: new Map(),
      merged: [],
    };
    const daemon = await openLoop(code, await scratch(), clock, github, can);
    const home = await homeOf(daemon);
    for (const [id, value] of [
      ["gate.safety", "yolo"],
      ["repository", SHELF],
    ] as const) {
      const written = await rpc(daemon, "settings.write", daemon.app, {
        tendy: home,
        id,
        path: [],
        value,
        ...(id === "gate.safety" && value === "yolo"
          ? { typed: "let every call through" }
          : {}),
      });
      if (kindOfBody(written.body) !== "done")
        throw new Error(JSON.stringify(written.body));
    }
    const fixer = await startUnder(daemon, "fixer", home);
    await launched(daemon, 1);
    return { ...daemon, clock, code, home, github, fixer };
  };

  const fixing = (): Promise<Loop & { readonly fixer: TendyId }> =>
    fixingWith(NONE);

  const owedLetters = (daemon: Daemon): readonly string[] =>
    delivered(daemon, OWES);

  const ON_GITHUB = parseRemote("https://github.com/acme/shelf.git") as Remote;
  const HEAD_BRANCH = parseBranch("robin/shelf") as Branch;

  test("a Fixer the person started takes a pull request another Tendy opened: its worktree stands on the head branch, its push of that branch under a lease lands, and its own branch is refused", async () => {
    const repo = fakeRepo();
    repo.serve(ON_GITHUB);
    const advanced = repo.advance(ON_GITHUB, HEAD_BRANCH);
    if (advanced.kind !== "advanced")
      throw new Error("the stand-in remote did not take the head branch");
    const under = await scratch();
    const github: GitHubStandIn = {
      shown: shownPull("SUCCESS", [], []),
      asked: [],
      listed: [],
      opened: [],
      tips: new Map(),
      merged: [],
    };
    const daemon = await openOn(
      repo,
      await realRolesCode(),
      under,
      restingManual(FAKE_START),
      github,
      NONE,
    );
    const home = await homeOf(daemon);
    for (const [id, value] of [
      ["gate.safety", "yolo"],
      ["repository", ON_GITHUB],
    ] as const) {
      const written = await rpc(daemon, "settings.write", daemon.app, {
        tendy: home,
        id,
        path: [],
        value,
        ...(id === "gate.safety" && value === "yolo"
          ? { typed: "let every call through" }
          : {}),
      });
      if (kindOfBody(written.body) !== "done")
        throw new Error(JSON.stringify(written.body));
    }
    const fixer = await startUnder(daemon, "fixer", home);
    await launched(daemon, 1);
    const took = await act(daemon, AS_FIXER, "pr.take", TAKEN);
    repo.commit(`${under}/worktrees/${fixer}`);
    const pushed = await act(daemon, AS_FIXER, "branch.push", {
      branch: HEAD_BRANCH,
      lease: { kind: "lease", commit: advanced.commit },
    });
    const own = await act(daemon, AS_FIXER, "branch.push", {
      branch: fixer,
      lease: { kind: "fastForward" },
    });
    // A detached checkout leaves Git free, while the Fixer still owns the PR.
    repo.detach(`${under}/worktrees/${fixer}`);
    await startUnder(daemon, "builder", home);
    await launchedAs(daemon, AS_BUILDER);
    const moved = await act(daemon, AS_BUILDER, "branch.stand", {
      branch: HEAD_BRANCH,
    });
    const released = await act(daemon, AS_FIXER, "pr.leave", {
      ...TAKEN,
      why: "Hand the branch to the Builder.",
    });
    const next = await act(daemon, AS_BUILDER, "branch.stand", {
      branch: HEAD_BRANCH,
    });
    await daemon.stop();
    expect(released).toMatchObject({ kind: "done" });
    expect(next).toMatchObject({ kind: "done" });
    expect(moved.kind === "refused" ? moved.refusal.why : "").toContain(
      "acme/shelf#7",
    );
    expect([
      took,
      pushed,
      own.kind === "refused" ? own.refusal.kind.kind : own.kind,
    ]).toEqual([
      { kind: "done", done: { tends: PR_LINK, branch: HEAD_BRANCH } },
      { kind: "done", done: { pushed: `refs/heads/${HEAD_BRANCH}` } },
      "denied",
    ] as never);
    expect(repo.tip(ON_GITHUB, `refs/heads/${HEAD_BRANCH}` as never)).not.toBe(
      advanced.commit,
    );
  });

  const TAKEN = { owner: "acme", repo: "shelf", number: 7 };

  test("a reader the pull request toolkit starts for the Fixer with pr.read runs on the model roles.reader.models was set to, on the account of its accounts map", async () => {
    const daemon = await fixingWith({ ...NONE, holdsNone: true });
    daemon.program.offer({ kind: "listed", models: [LAMP_SMALL, LAMP_LARGE] });
    daemon.program.offer({ kind: "listed", models: [LAMP_SMALL, LAMP_LARGE] });
    const readerOnLamp: Json = {
      kind: "accounts",
      name: "Reading",
      applies: { kind: "roles", roles: ["reader"] },
      start: "own",
      cards: [lampCard("own", { kind: "own" })],
      lines: [],
    };
    for (const [id, value] of [
      ["programs", LAMP_PROGRAMS],
      [
        "models.ladders",
        [...(STAND_IN_LADDERS as readonly Json[]), readerOnLamp],
      ],
      ["pr.readFirst", true],
    ] as const) {
      const written = await rpc(daemon, "settings.write", daemon.app, {
        tendy: daemon.home,
        id,
        path: [],
        value,
      });
      if (kindOfBody(written.body) !== "done")
        throw new Error(JSON.stringify(written.body));
    }
    const listed = rolesRead(
      await until(
        () =>
          rpcAnswer(daemon, "settings.read", daemon.app, {
            garden: daemon.home,
            find: "models",
          }),
        (seen) => lampListed(rolesRead(seen)),
      ),
    );
    const set = await rpcAnswer(daemon, "settings.change", daemon.app, {
      garden: daemon.home,
      changes: [
        {
          id: "roles.reader.models",
          value: [{ model: "lamp-small", effort: "low" }],
          was: runOf(listed, "reader")?.models.now ?? null,
        },
      ],
    });
    const took = await act(daemon, AS_FIXER, "pr.take", TAKEN);
    daemon.github.shown = shownPull("SUCCESS", [], [THREAD]);
    const handed = await act(daemon, AS_FIXER, "pr.read", {
      ...TAKEN,
      head: PR_HEAD,
      unread: ["thread:T1"],
      readAsNothing: [],
    });
    const reader = await until(
      async () =>
        daemon.program
          .launches()
          .filter((one) => String(one.route.program) === "lamp"),
      (seen) => seen.length > 0,
    );
    await daemon.stop();
    expect([set.kind, took.kind, handed.kind]).toEqual([
      "done",
      "done",
      "done",
    ]);
    expect(
      reader.map((one) => [
        String(one.route.program),
        one.route.credential,
        String(one.route.model),
        String(one.route.effort),
      ]),
    ).toEqual([["lamp", { kind: "own" }, "lamp-small", "low"]] as never);
  });

  test("a Fixer the person started, which takes its pull request, is woken once when a review thread waits on its author", async () => {
    const daemon = await fixing();
    const left = await act(daemon, AS_FIXER, "pr.take", TAKEN);
    daemon.github.shown = shownPull("SUCCESS", [], [THREAD]);
    const woken = await stepped(
      daemon.clock,
      async () => owedLetters(daemon),
      (seen) => seen.length > 0,
      (2 * OWED_LOOK_MS) / STEP_MS,
    );
    const later = await restingThrough(
      daemon.clock,
      2 * OWED_LOOK_MS,
      async () => owedLetters(daemon),
    );
    const letters = await lettersTo(daemon, daemon.fixer, OWES);
    await daemon.stop();
    expect([
      left.kind,
      woken.length,
      later.length,
      letters.length,
      letters[0]?.includes(THREAD_WAITS),
    ]).toEqual(["done", 1, 1, 1, true]);
  });

  test("a debt the Fixer was told, once its telling is kept, is not told again after the daemon restarts", async () => {
    const first = await fixing();
    await act(first, AS_FIXER, "pr.take", TAKEN);
    first.github.shown = shownPull("FAILURE", [APPROVAL], []);
    const told = await stepped(
      first.clock,
      async () => owedLetters(first),
      (seen) => seen.length > 0,
      (2 * OWED_LOOK_MS) / STEP_MS,
    );
    const kept = await stepped(
      first.clock,
      async () =>
        (await partsOf(first)).some((part) =>
          part.endsWith(`/${partKey([FIXER_TOLD])}`),
        ),
      (seen) => seen,
      (2 * OWED_LOOK_MS) / STEP_MS,
    );
    await first.stop();
    const second = await openLoop(
      first.code,
      first.under,
      first.clock,
      first.github,
      NONE,
    );
    const askedBefore = first.github.asked.length;
    await stepped(
      first.clock,
      async () => first.github.asked.length,
      (asked) => asked >= askedBefore + 2,
      (3 * OWED_LOOK_MS) / STEP_MS,
    );
    const looked = first.github.asked.length - askedBefore;
    const retold = owedLetters(second);
    const letters = await lettersTo(second, first.fixer, OWES);
    await second.stop();
    expect([told.length, kept, looked >= 2, retold, letters.length]).toEqual([
      1,
      true,
      true,
      [],
      1,
    ]);
  });

  const STAYS = `Your pull request ${PR_LINK} stays a draft: `;
  const draftPull = (ci: "SUCCESS" | "PENDING", base: string): Json => ({
    ...(shownPull("SUCCESS", [APPROVAL], []) as {
      readonly [field: string]: Json;
    }),
    id: "PR_shelf_7",
    isDraft: true,
    baseRefName: base,
    commits: { nodes: [{ commit: { statusCheckRollup: { state: ci } } }] },
  });
  const readiesSent = (github: GitHubStandIn): number =>
    github.asked.filter(
      (asked) => JSON.stringify(asked) === JSON.stringify({ id: "PR_shelf_7" }),
    ).length;

  const greenDraft = (
    daemon: Heading,
    builder: TendyId,
    commit: string,
    isDraft: boolean,
  ): void => {
    daemon.github.shown = {
      ...(draftPull("SUCCESS", "main") as { readonly [field: string]: Json }),
      headRefOid: commit,
      headRefName: builder,
      isDraft,
    };
  };

  test("an approved Builder's draft pull request is not marked ready while its check fails, and is marked ready exactly once when it turns green", async () => {
    const daemon = await heading("yolo");
    const { builder, commit } = await wholeRun(daemon, act);
    const askedBefore = daemon.github.asked.length;
    await stepped(
      daemon.clock,
      async () => daemon.github.asked.length,
      (asked) => asked >= askedBefore + 2,
      (4 * LOOP_LOOK_MS) / STEP_MS,
    );
    const whileFailing = readiesSent(daemon.github);
    greenDraft(daemon, builder, commit, true);
    const once = await stepped(
      daemon.clock,
      async () => readiesSent(daemon.github),
      (sent) => sent > 0,
      (2 * LOOP_LOOK_MS) / STEP_MS,
    );
    greenDraft(daemon, builder, commit, false);
    await restingThrough(daemon.clock, 2 * LOOP_LOOK_MS, async () =>
      readiesSent(daemon.github),
    );
    const role = (await linesOf(daemon)).find(
      (one) => one.id === builder,
    )?.role;
    await daemon.stop();
    expect([role, whileFailing, once, readiesSent(daemon.github)]).toEqual([
      "fixer",
      0,
      1,
      1,
    ] as never);
  });

  const approvedAt = (
    daemon: Heading,
    builder: TendyId,
    commit: string,
    base: string,
    isDraft: boolean,
  ): void => {
    daemon.github.shown = {
      ...(draftPull("SUCCESS", base) as { readonly [field: string]: Json }),
      headRefOid: commit,
      headRefName: builder,
      isDraft,
      reviews: {
        pageInfo: { hasPreviousPage: false, startCursor: null },
        nodes: [
          {
            ...(APPROVAL as { readonly [field: string]: Json }),
            commit: { oid: commit },
          },
        ],
      },
    };
  };

  test("an approved Builder's pull request, ready and green with a person's approval at its head, is merged by squash at that head once, from the head's look, and the head is told it landed once", async () => {
    const daemon = await heading("yolo");
    const { builder, commit } = await wholeRun(daemon, act);
    approvedAt(daemon, builder, commit, "main", false);
    const merged = await stepped(
      daemon.clock,
      async () => daemon.github.merged.length,
      (sent) => sent > 0,
      (4 * LOOP_LOOK_MS) / STEP_MS,
    );
    await restingThrough(
      daemon.clock,
      2 * LOOP_LOOK_MS,
      async () => daemon.github.merged.length,
    );
    const landed = await lettersTo(daemon, daemon.head, landedLetter(PR_LINK));
    await daemon.stop();
    expect([merged, daemon.github.merged, landed.length]).toEqual([
      1,
      [{ merge_method: "squash", sha: commit }],
      1,
    ]);
  });

  test("an approved Builder's pull request whose Fixer ended, ready and green with a person's approval at its head, is merged by squash at that head once, with nobody asked", async () => {
    const daemon = await heading("yolo");
    const { builder, commit } = await wholeRun(daemon, act);
    await rpc(daemon, "tendies.end", daemon.app, {
      tendy: builder,
      why: "done with it",
    });
    approvedAt(daemon, builder, commit, "main", false);
    await stepped(
      daemon.clock,
      async () => daemon.github.merged.length,
      (sent) => sent > 0,
      (4 * LOOP_LOOK_MS) / STEP_MS,
    );
    const asks = (await rpcAnswer(daemon, "asks.list", daemon.app, {})).filter(
      (one) => one.askedBy !== "proposal",
    );
    await daemon.stop();
    expect([daemon.github.merged, asks]).toEqual([
      [{ merge_method: "squash", sha: commit }],
      [],
    ] as never);
  });

  test("an approved Builder's stacked draft stays a draft: approved at its head and green, it is neither marked ready nor merged, its Fixer is told nothing of it, and the looks after a restart of the daemon do the same", async () => {
    const first = await heading("yolo");
    const { builder, commit } = await wholeRun(first, act);
    approvedAt(first, builder, commit, "robin/base", true);
    const askedBefore = first.github.asked.length;
    await stepped(
      first.clock,
      async () => first.github.asked.length,
      (asked) => asked >= askedBefore + 4,
      (4 * LOOP_LOOK_MS) / STEP_MS,
    );
    await first.stop();
    const second = {
      ...(await openOn(
        first.repo,
        first.code,
        first.under,
        first.clock,
        first.github,
        NONE,
      )),
      clock: first.clock,
    };
    const askedAgain = first.github.asked.length;
    await stepped(
      second.clock,
      async () => first.github.asked.length,
      (asked) => asked >= askedAgain + 4,
      (4 * LOOP_LOOK_MS) / STEP_MS,
    );
    const letters = await lettersTo(second, builder, STAYS);
    const role = (await linesOf(second)).find(
      (one) => one.id === builder,
    )?.role;
    await second.stop();
    expect([
      first.github.asked.length - askedAgain >= 4,
      readiesSent(first.github),
      first.github.merged,
      letters,
      role,
    ]).toEqual([true, 0, [], [], "fixer"] as never);
  });

  type Paused = { readonly held: string[]; armed: boolean };

  const pausedGraphql = (world: World, paused: Paused): World => ({
    ...world,
    http: {
      ...world.http,
      send: (request, signal) => {
        if (!paused.armed || request.url !== GITHUB_GRAPHQL)
          return world.http.send(request, signal);
        paused.held.push(
          String(
            (
              JSON.parse(new TextDecoder().decode(request.body)) as {
                readonly query: Json;
              }
            ).query,
          ),
        );
        return new Promise((_resolve, reject) =>
          signal?.addEventListener("abort", () => reject(signal.reason), {
            once: true,
          }),
        );
      },
    },
  });

  test("a daemon stop while the approved Builder's look waits on GitHub settles nothing, and after the restart its next look marks the pull request ready", async () => {
    const paused: Paused = { held: [], armed: false };
    const daemon = await headingThrough("yolo", (world) =>
      pausedGraphql(world, paused),
    );
    const { builder, commit } = await wholeRun(daemon, act);
    greenDraft(daemon, builder, commit, true);
    paused.armed = true;
    const waiting = await stepped(
      daemon.clock,
      async () => paused.held.length,
      (seen) => seen > 0,
      (4 * LOOP_LOOK_MS) / STEP_MS,
    );
    await daemon.stop();
    paused.armed = false;
    const second = {
      ...(await openOn(
        daemon.repo,
        daemon.code,
        daemon.under,
        daemon.clock,
        daemon.github,
        NONE,
      )),
      clock: daemon.clock,
    };
    const readied = await stepped(
      second.clock,
      async () => readiesSent(daemon.github),
      (sent) => sent > 0,
      (4 * LOOP_LOOK_MS) / STEP_MS,
    );
    const role = (await linesOf(second)).find(
      (one) => one.id === builder,
    )?.role;
    await second.stop();
    expect([waiting > 0, readied, role]).toEqual([true, 1, "fixer"] as never);
  });

  test("a Fixer the person started, with no review behind it, is never marked ready", async () => {
    const daemon = await fixing();
    daemon.github.shown = draftPull("SUCCESS", "main");
    await act(daemon, AS_FIXER, "pr.take", TAKEN);
    const askedBefore = daemon.github.asked.length;
    await stepped(
      daemon.clock,
      async () => daemon.github.asked.length,
      (asked) => asked >= askedBefore + 3,
      (4 * OWED_LOOK_MS) / STEP_MS,
    );
    await restingThrough(daemon.clock, OWED_LOOK_MS, async () =>
      readiesSent(daemon.github),
    );
    const letters = await lettersTo(daemon, daemon.fixer, STAYS);
    await daemon.stop();
    expect([
      daemon.github.asked.length - askedBefore >= 3,
      readiesSent(daemon.github),
      letters,
    ]).toEqual([true, 0, []]);
  });
});
describe("the composed daemon carries the person's comments to a page's Tendy", () => {
  const TOLD_TOOL = `import { defineToolkit, doneAll, refused } from "tend"

export default defineToolkit({
  id: "told",
  name: "Told",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    read: {
      says: "The lines the person typed to the caller.",
      input: {},
      onlyReads: true,
      calledBy: "anyone",
      call: async (tend) => {
        if (tend.caller.who.kind !== "tendy") return refused("denied", "a Tendy reads what it was told")
        const told = await tend.told(tend.caller.who.tendy)
        return told.kind === "told" ? doneAll({ said: told.told.said.map((one) => one.line) }) : { kind: "refused", refusal: told.refusal }
      },
    },
  },
  listens: [],
  words: {}, publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
})
`;

  const commentingCode = async (): Promise<string> => {
    const code = await scratch();
    await cp(ACCEPTANCE, code, { recursive: true });
    await boardBeside(code);
    await writeFile(`${code}/toolkits/told.ts`, TOLD_TOOL);
    const builder = await readFile(`${code}/roles/builder.ts`, "utf8");
    await writeFile(
      `${code}/roles/builder.ts`,
      builder.replace(
        `"shelf.put"`,
        `"shelf.put", "board.page", "board.threads", "board.reply", "board.resolve", "told.read"`,
      ),
    );
    return code;
  };

  const openedAt = async (code: string, under: string): Promise<Daemon> => {
    const world = helperStandIn(realWorld());
    const runtime = createDaemonRuntime();
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      NONE,
      world,
    );
    const composed = running(
      await compose({
        world,
        mcpSecretCarrier: fetchOver(world.http),
        runtime,
        adapters: fakeAdapters(() => program),
        helper: HELPER,
        isolate: ISOLATE,
        build: realBuild(`${under}/builds`, SDK),
        report: () => {},
        repo: fakeRepo(),
        worktrees: `${under}/worktrees`,
        holder: HOLDER,
        machine: UNTOLD,
        under,
        code,
        home: await scratch(),
        models: NO_MODEL_SETTINGS,
        secrets: fakeSecretStore(),
        sdk: ROOT,
        buildId: BUILD,
        builtFrom: BUILT_FROM,
        diagnostics: diagnosed(world).diagnostics,
      }),
    );
    const app = new TextDecoder().decode(
      await world.files.read(composed.credential),
    );
    return yolo({
      under,
      socket: composed.socket,
      app,
      program,
      stop: () => runtime.dispose(),
    });
  };

  const tool = async (
    daemon: Daemon,
    token: string,
    call: string,
    input: Json,
  ): Promise<Answer> =>
    await rpcAnswer(daemon, "tools.call", token, { call, input });

  const PLAN = PageId.spelled("plan");

  const TWO: readonly NewComment[] = [
    {
      about: {
        kind: "page",
        page: PLAN,
        on: {
          kind: "element",
          selector: "p:nth-of-type(1)",
          quote: "Ship on Friday.",
        },
      },
      body: "Which Friday?",
    },
    {
      about: { kind: "page", page: PLAN, on: { kind: "page" } },
      body: "Shorter, please.",
    },
  ];

  const letterOf = (
    tendy: TendyId,
    comments: readonly NewComment[],
  ): Letter => ({ kind: "comments", to: tendy, comments });

  const sendOf = (letter: Letter, key: string): Json => ({ letter, key });

  const commentLetters = async (
    daemon: Daemon,
    tendy: TendyId,
  ): Promise<readonly string[]> =>
    (await mailRows(daemon, tendy)).flatMap((row) =>
      row.kind === "mail" && row.words.includes("The person left")
        ? [row.words]
        : [],
    );

  test("a Tendy's markdown page takes two comments in one letter: its conversation shows one letter naming both threads, the data carries them, and its reply and resolve show in the data", async () => {
    const daemon = await openedAt(await commentingCode(), await scratch());
    const tendy = await startBuilder(daemon);
    const token = tendyToken(daemon, 0);
    expect(
      kindOfBody(
        await tool(daemon, token, "board.page", {
          region: "canvas",
          page: "plan",
          body: { kind: "markdown", markdown: "# Plan\n\nShip on Friday." },
        }),
      ),
    ).toBe("done");
    const sent = await rpc(
      daemon,
      "comments.send",
      daemon.app,
      sendOf(letterOf(tendy, TWO), "draft-1"),
    );
    const again = await rpc(
      daemon,
      "comments.send",
      daemon.app,
      sendOf(letterOf(tendy, TWO), "draft-1"),
    );
    const letters = await until(
      () => commentLetters(daemon, tendy),
      (seen) => seen.length > 0,
    );
    const shown = (await firstData(daemon)).data.threads;
    const [first, second] = shown.map((one) => one.id);
    const replied = await tool(daemon, token, "board.reply", {
      thread: first!,
      body: "The 20th.",
    });
    const resolved = await tool(daemon, token, "board.resolve", {
      thread: second!,
    });
    const listed = await tool(daemon, token, "board.threads", {});
    const after = (await firstData(daemon)).data.threads;
    await settleFor(50);
    const lettersAfter = await commentLetters(daemon, tendy);
    await daemon.stop();
    expect([sent.body, again.body]).toEqual([{ sent: 2 }, { sent: 2 }]);
    expect(lettersAfter).toHaveLength(1);
    expect(letters[0]).toStartWith(
      'The person left 2 comments on your page "plan".',
    );
    expect(
      [first, second].every((id) =>
        letters[0]!.includes(`Thread ${id}, on your page "plan":\n`),
      ),
    ).toBe(true);
    expect(
      shown.map((one) => [
        one.tendy,
        one.about.kind === "page" ? one.about.page : null,
        one.about.kind === "page" ? one.about.on.kind : null,
        one.body,
        one.replies,
        one.resolved,
      ]),
    ).toEqual([
      [tendy, "plan", "element", "Which Friday?", [], null],
      [tendy, "plan", "page", "Shorter, please.", [], null],
    ]);
    expect([replied, resolved]).toEqual([
      done("replied", first!),
      done("resolved", second!),
    ]);
    expect(
      listed.kind === "done" &&
        (listed.done.threads as readonly { readonly thread: string }[]).map(
          (one) => one.thread,
        ),
    ).toEqual([first!]);
    expect(
      after.map((one) => [
        one.replies.map((reply) => [reply.from, reply.body]),
        one.resolved?.by ?? null,
      ]),
    ).toEqual([
      [[[{ kind: "tendy", tendy }, "The 20th."]], null],
      [[], { kind: "tendy", tendy }],
    ]);
  });

  test("the person's reply reaches the Tendy once as mail from Tend, and neither it nor the comments count as a line the person typed", async () => {
    const daemon = await openedAt(await commentingCode(), await scratch());
    const tendy = await startBuilder(daemon);
    const token = tendyToken(daemon, 0);
    daemon.program.play([{ kind: "say", text: "on it" }]);
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy,
      words: "draw the plan",
      id: sayOf("draw the plan"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      () => rowsOf(daemon, tendy),
      (rows) => rows.some((row) => row.kind === "agent"),
    );
    await tool(daemon, token, "board.page", {
      region: "canvas",
      page: "plan",
      body: { kind: "markdown", markdown: "# Plan\n\nShip on Friday." },
    });
    await rpc(
      daemon,
      "comments.send",
      daemon.app,
      sendOf(letterOf(tendy, TWO), "draft-1"),
    );
    const [first] = (await firstData(daemon)).data.threads.map((one) => one.id);
    const replied = await rpc(daemon, "comments.reply", daemon.app, {
      thread: first!,
      body: "Yes, the 20th.",
    });
    const mails = await until(
      () => mailRows(daemon, tendy),
      (rows) => rows.length >= 2,
    );
    const told = await tool(daemon, token, "told.read", {});
    const reopened = await rpc(daemon, "comments.resolve", daemon.app, {
      thread: first!,
      resolved: false,
    });
    const refusedSend = await rpc(
      daemon,
      "comments.send",
      daemon.app,
      sendOf(
        letterOf(tendy, [
          {
            about: {
              kind: "page",
              page: PageId.spelled("old"),
              on: { kind: "page" },
            },
            body: "x",
          },
        ]),
        "draft-2",
      ),
    );
    const name = await nameOn(daemon, tendy);
    await daemon.stop();
    expect(replied.body).toEqual({ replied: first! });
    expect(
      mails.map((row) =>
        row.kind === "mail" ? [row.from, row.words.split("\n")[0]] : null,
      ),
    ).toEqual([
      [{ kind: "tend" }, 'The person left 2 comments on your page "plan".'],
      [
        { kind: "tend" },
        `The person replied on thread ${first} of your page "plan", which began: "Which Friday?"`,
      ],
    ]);
    expect(told).toEqual(doneAll({ said: ["draw the plan"] }));
    expect(reopened.body).toEqual({ reopened: first! });
    expect(errorOf(refusedSend.body).why).toBe(
      `${name} does not show a page "old" now: it shows "plan"`,
    );
  });

  test("the person deletes a thread and clears the resolved ones: they leave the data and what the Tendy reads, and the Tendy is told nothing", async () => {
    const daemon = await openedAt(await commentingCode(), await scratch());
    const tendy = await startBuilder(daemon);
    const token = tendyToken(daemon, 0);
    await tool(daemon, token, "board.page", {
      region: "canvas",
      page: "plan",
      body: { kind: "markdown", markdown: "# Plan\n\nShip on Friday." },
    });
    await rpc(
      daemon,
      "comments.send",
      daemon.app,
      sendOf(letterOf(tendy, TWO), "draft-1"),
    );
    const [first, second] = (await firstData(daemon)).data.threads.map(
      (one) => one.id,
    );
    const mailsBefore = (await mailRows(daemon, tendy)).length;
    await rpc(daemon, "comments.resolve", daemon.app, {
      thread: second!,
      resolved: true,
    });
    const deleted = await rpc(daemon, "comments.delete", daemon.app, {
      thread: first!,
    });
    const cleared = await rpc(daemon, "comments.clear", daemon.app, { tendy });
    const after = (await firstData(daemon)).data.threads;
    const listed = await tool(daemon, token, "board.threads", {});
    await settleFor(50);
    const mailsAfter = (await mailRows(daemon, tendy)).length;
    await daemon.stop();
    expect([
      deleted.body,
      cleared.body,
      after,
      listed.kind === "done" && listed.done.threads,
      mailsAfter - mailsBefore,
    ]).toEqual([{ deleted: first! }, { cleared: 1 }, [], [], 0]);
  });

  test("an ended Tendy's threads leave the data, come back with a restore, and go with a forget", async () => {
    const daemon = await openedAt(await commentingCode(), await scratch());
    const tendy = await startBuilder(daemon);
    await tool(daemon, tendyToken(daemon, 0), "board.page", {
      region: "canvas",
      page: "plan",
      body: { kind: "markdown", markdown: "# Plan\n\nShip on Friday." },
    });
    await rpc(
      daemon,
      "comments.send",
      daemon.app,
      sendOf(letterOf(tendy, TWO), "draft-1"),
    );
    await rpc(daemon, "tendies.end", daemon.app, { tendy, why: "done" });
    const ended = (await firstData(daemon)).data.threads;
    await rpc(daemon, "tendies.restore", daemon.app, { tendy });
    const restored = (await firstData(daemon)).data.threads;
    await rpc(daemon, "tendies.end", daemon.app, { tendy, why: "done again" });
    const forgotten = await rpc(daemon, "tendies.forget", daemon.app, {
      tendy,
    });
    await daemon.stop();
    const opened = await openWriter(
      realWorld(),
      `${daemon.under}/state`,
      "the compose test, reading",
    );
    if (opened.kind !== "opened") throw new Error(opened.kind);
    const part = opened.writer.doc().part(partKey(["comments", tendy]));
    await opened.writer.close();
    expect([ended, restored.length, kindOfBody(forgotten.body), part]).toEqual([
      [],
      2,
      "done",
      null,
    ]);
  });
});

describe("a Tendy cut off mid-turn by a restart carries on", () => {
  const CONTINUED = "Continue the interrupted work.";

  type Restarted = Daemon & {
    readonly reports: readonly string[];
    readonly exits: readonly number[];
    readonly entered: () => number;
    readonly ahead: (ms: number) => void;
    asked(ending: Ending): Promise<void>;
  };

  const scriptedAt = async (
    under: string,
    home: string,
    turns: readonly (readonly Step[])[],
    launching: Promise<void>,
  ): Promise<Restarted> => {
    const real = helperStandIn(realWorld());
    let skew = 0;
    const world = {
      ...real,
      clock: { ...real.clock, now: () => real.clock.now() + skew },
    };
    const runtime = createDaemonRuntime();
    const played = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      NONE,
      world,
    );
    turns.forEach((turn) => played.play(turn));
    let entered = 0;
    const program: FakeProgram = {
      ...played,
      launch: async (plan, signal) => {
        entered += 1;
        await launching;
        return played.launch(plan, signal);
      },
    };
    const reports: string[] = [];
    const report = (what: string, error: unknown): void => {
      reports.push(
        `${what}: ${error instanceof Error ? error.message : String(error)}`,
      );
    };
    const watched = diagnosed(world);
    const composed = running(
      await compose({
        world,
        mcpSecretCarrier: fetchOver(world.http),
        runtime,
        adapters: fakeAdapters(() => program),
        helper: HELPER,
        isolate: ISOLATE,
        build: imported,
        report,
        repo: fakeRepo(),
        worktrees: `${under}/worktrees`,
        holder: HOLDER,
        machine: UNTOLD,
        under,
        code: ACCEPTANCE,
        home,
        models: NO_MODEL_SETTINGS,
        secrets: fakeSecretStore(),
        sdk: ROOT,
        buildId: BUILD,
        builtFrom: BUILT_FROM,
        diagnostics: watched.diagnostics,
      }),
    );
    const app = new TextDecoder().decode(
      await world.files.read(composed.credential),
    );
    const exits: number[] = [];
    const stopping = daemonStop({
      timers: world.clock,
      log: () => {},
      drain: runtime.dispose,
      unsettled: runtime.unsettled,
      report,
      exit: (code) => {
        exits.push(code);
      },
    });
    return yolo({
      under,
      socket: composed.socket,
      app,
      program,
      reports,
      exits,
      entered: () => entered,
      ahead: (ms: number) => {
        skew += ms;
      },
      asked: stopping,
      stop: () => runtime.dispose(),
    });
  };

  const untouchedAt = (under: string, home: string): Promise<Restarted> =>
    scriptedAt(under, home, [], Promise.resolve());

  const daemonAt = async (under: string, home: string): Promise<Restarted> =>
    automationsOn(await untouchedAt(under, home));

  const stateOf = async (daemon: Daemon, tendy: TendyId): Promise<string> =>
    (
      (await rpc(daemon, "tendies.state", daemon.app, { tendy })).body as {
        kind: string;
      }
    ).kind;

  const continues = (
    rows: readonly TranscriptRow[],
  ): readonly TranscriptRow[] =>
    rows.filter((row) => row.kind === "mail" && row.words === CONTINUED);

  const launchedIn = (daemon: Daemon): readonly string[] =>
    daemon.program
      .launches()
      .map((plan) => plan.cwd.slice(`${daemon.under}/work/`.length));

  const working = async (daemon: Daemon, tendy: TendyId): Promise<void> => {
    daemon.program.play([
      { kind: "say", text: "on it" },
      { kind: "agent", name: "helper" },
    ]);
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy,
      words: "build the shelf",
      id: sayOf("build the shelf"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      () => stateOf(daemon, tendy),
      (state) => state === "working",
    );
  };

  const midTurn = async (
    daemon: Daemon,
  ): Promise<{ readonly cut: TendyId; readonly resting: TendyId }> => {
    const cut = await startBuilder(daemon);
    const resting = await startBuilder(daemon);
    await working(daemon, cut);
    return { cut, resting };
  };

  const copiedWith = async (under: string, tendy: TendyId): Promise<string> => {
    const crash = await scratch();
    const copied = async (): Promise<boolean> => {
      await rm(`${crash}/state`, { recursive: true, force: true });
      await cp(`${under}/state`, `${crash}/state`, {
        recursive: true,
        filter: (path) => !path.endsWith("/writer.lock"),
      });
      const opened = await openWriter(
        realWorld(),
        `${crash}/state`,
        "the compose test",
      );
      if (opened.kind !== "opened") return false;
      const record = opened.writer
        .doc()
        .part(partKey(["roster", "tendies", tendy]));
      await opened.writer.close();
      return record !== null;
    };
    for (let tries = 0; tries < 500; tries += 1) {
      if (await copied().catch(() => false)) return `${crash}/state`;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    throw new Error(`${tendy}'s record was never copied whole`);
  };

  test("a second daemon on the folder launches the cut Tendy and tells it once, from Tend, to continue; an idle one is not launched; a third start tells nobody anything", async () => {
    const under = await scratch();
    const home = await scratch();
    const first = await daemonAt(under, home);
    const { cut, resting } = await midTurn(first);
    await first.stop();
    const second = await daemonAt(under, home);
    const rows = await until(
      () => rowsOf(second, cut),
      (seen) => continues(seen).length > 0,
    );
    await until(
      () => stateOf(second, cut),
      (state) => state === "idle",
    );
    const restingState = await stateOf(second, resting);
    const launched = launchedIn(second);
    const told = continues(rows);
    await second.stop();
    const third = await daemonAt(under, home);
    const laterRows = await rowsOf(third, cut);
    const laterState = await stateOf(third, cut);
    await third.stop();
    const later = [
      launchedIn(third),
      continues(laterRows).length,
      laterState,
      third.reports,
    ];
    expect([launched, restingState, second.reports]).toEqual([
      [cut],
      "idle",
      [],
    ]);
    expect(told).toEqual([
      {
        kind: "mail",
        from: { kind: "tend" },
        words: CONTINUED,
        about: { kind: "nothing" },
      },
    ]);
    expect(later).toEqual([[], 1, "idle", []]);
  });

  test("with Automations off the cut Tendy is not launched again: it stays stopped by the restart, and when the person writes to it, it is launched and hears the person, with no word to continue", async () => {
    const under = await scratch();
    const home = await scratch();
    const first = await setHomeAutomations(
      await untouchedAt(under, home),
      "off",
    );
    const { cut } = await midTurn(first);
    await first.stop();
    const second = await untouchedAt(under, home);
    const before = await stateOf(second, cut);
    const left = [launchedIn(second), before];
    second.program.play([{ kind: "say", text: "picking it up" }]);
    const said = kindOfBody(
      (
        await rpc(second, "tendies.say", second.app, {
          tendy: cut,
          words: "pick up the shelf",
          id: sayOf("pick up the shelf"),
          goes: "now",
          files: [],
          pointed: [],
        })
      ).body,
    );
    const rows = await until(
      () => rowsOf(second, cut),
      (seen) =>
        seen.some(
          (row) => row.kind === "agent" && row.words === "picking it up",
        ),
    );
    await second.stop();
    expect([
      left,
      said,
      launchedIn(second),
      continues(rows),
      second.reports,
    ]).toEqual([[[], "stoppedByDaemon"], "done", [cut], [], []]);
  });

  test("the crash shape: the state document as it stood mid-turn, put back after the first daemon is gone, is revived the same way", async () => {
    const under = await scratch();
    const home = await scratch();
    const first = await daemonAt(under, home);
    const { cut } = await midTurn(first);
    const crash = await copiedWith(under, cut);
    await first.stop();
    await rm(`${under}/state`, { recursive: true, force: true });
    await cp(crash, `${under}/state`, { recursive: true });
    const second = await daemonAt(under, home);
    const rows = await until(
      () => rowsOf(second, cut),
      (seen) => continues(seen).length > 0,
    );
    const launched = launchedIn(second);
    await second.stop();
    expect([launched, continues(rows).length, second.reports]).toEqual([
      [cut],
      1,
      [],
    ]);
  });

  const putBackFromBefore = async (
    under: string,
    home: string,
    opened: (daemon: Restarted) => Promise<Restarted>,
  ): Promise<{ readonly cut: TendyId; readonly resting: TendyId }> => {
    const first = await opened(await untouchedAt(under, home));
    const cut = await startBuilder(first);
    const resting = await startBuilder(first);
    const older = await copiedWith(under, cut);
    first.ahead(60_000);
    await working(first, cut);
    await first.stop();
    await rm(`${under}/state`, { recursive: true, force: true });
    await cp(older, `${under}/state`, { recursive: true });
    return { cut, resting };
  };

  test("the state document put back from before the turn started: the next start finds the turn in the conversation and tells it once to continue; the resting one is left alone", async () => {
    const under = await scratch();
    const home = await scratch();
    const { cut, resting } = await putBackFromBefore(
      under,
      home,
      automationsOn,
    );
    const second = await daemonAt(under, home);
    const rows = await until(
      () => rowsOf(second, cut),
      (seen) => continues(seen).length > 0,
    );
    const launched = launchedIn(second);
    const restingState = await stateOf(second, resting);
    await second.stop();
    expect([
      launched,
      continues(rows).length,
      restingState,
      second.reports,
    ]).toEqual([[cut], 1, "idle", []]);
  });

  test("the state document put back from before the turn started, with Automations off: the Tendy is not launched, shows it was stopped by the restart, and the Continue press tells it once to continue", async () => {
    const under = await scratch();
    const home = await scratch();
    const { cut } = await putBackFromBefore(under, home, (daemon) =>
      setHomeAutomations(daemon, "off"),
    );
    const second = await untouchedAt(under, home);
    await until(
      () => stateOf(second, cut),
      (state) => state === "stoppedByDaemon",
    );
    const left = [launchedIn(second), await stateOf(second, cut)];
    second.program.play([{ kind: "say", text: "carrying on" }]);
    const carried = (
      await rpc(second, "tendies.continue", second.app, { tendy: cut })
    ).body;
    const rows = await until(
      () => rowsOf(second, cut),
      (seen) =>
        seen.some((row) => row.kind === "agent" && row.words === "carrying on"),
    );
    await second.stop();
    expect([
      left,
      carried,
      launchedIn(second),
      continues(rows).length,
      second.reports,
    ]).toEqual([
      [[], "stoppedByDaemon"],
      { kind: "done", done: { continued: cut } },
      [cut],
      1,
      [],
    ]);
  });

  const CARRYING: readonly (readonly Step[])[] = [
    [{ kind: "say", text: "carrying on" }],
  ];

  const carriedOn = async (
    daemon: Restarted,
    tendy: TendyId,
  ): Promise<readonly [number, string]> => {
    await until(
      () => rowsOf(daemon, tendy),
      (seen) =>
        seen.some((row) => row.kind === "agent" && row.words === "carrying on"),
    );
    const state = await until(
      () => stateOf(daemon, tendy),
      (seen) => seen === "idle",
    );
    return [continues(await rowsOf(daemon, tendy)).length, state];
  };

  const endsFirst = async (daemon: Restarted): Promise<TendyId> => {
    const cut = await startBuilder(daemon);
    daemon.program.play([
      { kind: "say", text: "on it" },
      { kind: "pause" },
      { kind: "exit", code: null },
    ]);
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy: cut,
      words: "build the shelf",
      id: sayOf("build the shelf"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      () => stateOf(daemon, cut),
      (state) => state === "working",
    );
    await until(
      async () => {
        daemon.program.carryOn();
        return stateOf(daemon, cut);
      },
      (state) => state !== "working",
    );
    return cut;
  };

  test("a turn cut by the daemon's stop is carried on at the next start, told once to continue, and works", async () => {
    const under = await scratch();
    const home = await scratch();
    const first = await daemonAt(under, home);
    const { cut } = await midTurn(first);
    await first.asked("SIGTERM");
    const second = await scriptedAt(under, home, CARRYING, Promise.resolve());
    const carried = await carriedOn(second, cut);
    await second.stop();
    expect([carried, launchedIn(second), second.reports]).toEqual([
      [1, "idle"],
      [cut],
      [],
    ]);
  });

  test("a turn whose program ended first, as when the machine goes down and every process is told to stop, is carried on at the next start, told once to continue, and works", async () => {
    const under = await scratch();
    const home = await scratch();
    const first = await daemonAt(under, home);
    const cut = await endsFirst(first);
    await first.asked("SIGTERM");
    const second = await scriptedAt(under, home, CARRYING, Promise.resolve());
    const carried = await carriedOn(second, cut);
    await second.stop();
    expect([carried, launchedIn(second), second.reports]).toEqual([
      [1, "idle"],
      [cut],
      [],
    ]);
  });

  test("with Automations off, a turn whose program ended first says at the next start that Tend stopped it, and is not launched", async () => {
    const under = await scratch();
    const home = await scratch();
    const first = await setHomeAutomations(
      await untouchedAt(under, home),
      "off",
    );
    const cut = await endsFirst(first);
    await first.asked("SIGTERM");
    const second = await untouchedAt(under, home);
    const state = await until(
      () => stateOf(second, cut),
      (seen) => seen === "stoppedByDaemon",
    );
    await second.asked("asked");
    expect([state, launchedIn(second), second.reports]).toEqual([
      "stoppedByDaemon",
      [],
      [],
    ]);
  });

  test("with Automations off, a turn cut by the asked stop says at the next start that Tend stopped it, and is not launched", async () => {
    const under = await scratch();
    const home = await scratch();
    const first = await setHomeAutomations(
      await untouchedAt(under, home),
      "off",
    );
    const { cut } = await midTurn(first);
    await first.asked("asked");
    const second = await untouchedAt(under, home);
    const state = await until(
      () => stateOf(second, cut),
      (seen) => seen === "stoppedByDaemon",
    );
    await second.asked("asked");
    expect([state, launchedIn(second), second.reports]).toEqual([
      "stoppedByDaemon",
      [],
      [],
    ]);
  });

  test("a turn the person stopped before the daemon stopped is not carried on at the next start, while one cut after it is", async () => {
    const under = await scratch();
    const home = await scratch();
    const first = await daemonAt(under, home);
    const { cut: stopped } = await midTurn(first);
    await rpc(first, "tendies.stop", first.app, { tendy: stopped });
    await until(
      () => stateOf(first, stopped),
      (state) => state === "idle",
    );
    first.ahead(1_000);
    const cut = await startBuilder(first);
    await working(first, cut);
    await first.asked("asked");
    const second = await scriptedAt(
      under,
      home,
      [...CARRYING, ...CARRYING],
      Promise.resolve(),
    );
    const carried = await carriedOn(second, cut);
    const left = [
      await stateOf(second, stopped),
      continues(await rowsOf(second, stopped)).length,
    ];
    await second.stop();
    expect([carried, launchedIn(second), left, second.reports]).toEqual([
      [1, "idle"],
      [cut],
      ["idle", 0],
      [],
    ]);
  });

  test("a start stopped while its revive launches the cut Tendy tells it nothing, and the start after tells it once to continue and it works", async () => {
    const under = await scratch();
    const home = await scratch();
    const first = await daemonAt(under, home);
    const { cut } = await midTurn(first);
    await first.asked("asked");
    const held = Promise.withResolvers<void>();
    const second = await scriptedAt(under, home, CARRYING, held.promise);
    const entered = await until(
      async () => second.entered(),
      (count) => count > 0,
    );
    const stopping = second.asked("SIGTERM");
    held.resolve();
    await stopping;
    const third = await scriptedAt(under, home, CARRYING, Promise.resolve());
    const carried = await carriedOn(third, cut);
    await third.stop();
    expect([
      entered,
      second.exits,
      second.reports,
      carried,
      third.reports,
    ]).toEqual([1, [0], [], [1, "idle"], []]);
  });
});

describe("the daemon's start, measured, through its socket", () => {
  test("stamps the start's phases in order and writes one line once the socket listens; a refused start writes none", async () => {
    const world = helperStandIn(realWorld());
    const under = await scratch();
    const seen: (readonly [string, boolean])[] = [];
    const watched = diagnostics({
      clock: world.clock,
      gauges: world.gauges,
      write: (line) => {
        seen.push([line, existsSync(installUnder(under).socket)]);
      },
    });
    const runtime = createDaemonRuntime();
    running(
      await composedBy(world, runtime, under, ACCEPTANCE, imported, watched),
    );
    const foreign = await scratch();
    await writeFile(`${foreign}/notes.txt`, "kept");
    const refusedOne = diagnosed(world);
    const refusing = await composedBy(
      world,
      createDaemonRuntime(),
      foreign,
      ACCEPTANCE,
      imported,
      refusedOne.diagnostics,
    );
    await runtime.dispose();
    expect(watched.stamps().map((stamp) => stamp.name)).toEqual([
      ...START_PHASES,
    ]);
    expect(
      seen
        .filter(([line]) => line.startsWith("started in "))
        .map(([line, listening]) => [START_LINE.test(line), listening]),
    ).toEqual([[true, true]]);
    expect([
      refusing.kind,
      refusedOne.diagnostics.stamps().map((stamp) => stamp.name),
      refusedOne.lines,
    ]).toEqual(["refused", ["the folder"], []]);
  });

  test("a newer build's start keeps the state document an older build wrote and says so in a start line, once", async () => {
    const world = helperStandIn(realWorld());
    const under = await scratch();
    const older = BuildId.spelled("0.1.0+aaaaaaa");
    const newer = BuildId.spelled("0.1.1+bbbbbbb");
    const startOnce = async (build: BuildId): Promise<readonly string[]> => {
      const lines: string[] = [];
      const watched = diagnostics({
        clock: world.clock,
        gauges: world.gauges,
        write: (line) => {
          lines.push(line);
        },
      });
      const runtime = createDaemonRuntime();
      running(
        await compose({
          world,
          mcpSecretCarrier: fetchOver(world.http),
          runtime,
          adapters: fakeAdapters(() =>
            fakeProgram(
              "claude-code",
              ProgramName.spelled("stand-in"),
              NONE,
              world,
            ),
          ),
          helper: HELPER,
          isolate: ISOLATE,
          build: imported,
          report: () => {},
          repo: fakeRepo(),
          worktrees: `${under}/worktrees`,
          holder: HOLDER,
          machine: UNTOLD,
          under,
          code: ACCEPTANCE,
          home: await scratch(),
          models: NO_MODEL_SETTINGS,
          secrets: fakeSecretStore(),
          sdk: ROOT,
          buildId: build,
          builtFrom: BUILT_FROM,
          diagnostics: watched,
        }),
      );
      await runtime.dispose();
      return lines;
    };
    await startOnce(older);
    const writing = await openBuildWriter(
      world,
      `${under}/state`,
      "the older build",
      older,
    );
    if (writing.kind !== "opened")
      throw new Error("the older build's state did not open");
    await writing.writer.commit(
      () =>
        new Map([
          [parsePartKey("notes/kept") as PartKey, "by the older build"],
        ]),
    );
    await writing.writer.close();
    const said = keptWords({
      build: older,
      slot: beforeSlotOf(`${under}/state`, older),
    });
    expect((await startOnce(newer)).filter((line) => line === said)).toEqual([
      said,
    ]);
    expect(
      (await startOnce(newer)).filter((line) =>
        line.startsWith("Kept the state document"),
      ),
    ).toEqual([]);
    expect(
      (await readState(world, beforeSlotOf(`${under}/state`, older)))?.build,
    ).toBe(older);
  });

  test("a start that set the state aside says so, and neither it nor the next start gives up the worktree of a Tendy the roster does not know: each keeps it and lists it to be given up", async () => {
    const world = helperStandIn(realWorld());
    const under = await scratch();
    const repo = fakeRepo();
    const shed = parseRemote("ssh://git.example/o/shed.git") as Remote;
    repo.serve(shed);
    const root = `${under}/worktrees`;
    const strayIn = async (
      daemon: Pick<Daemon, "socket">,
      app: string,
    ): Promise<readonly string[]> => {
      const body = (
        await rpc(daemon, "daemon.report", app, { machine: "local" })
      ).body as {
        readonly groups: readonly {
          readonly giveUp: { readonly owner: string } | null;
        }[];
      };
      return body.groups.flatMap((group) =>
        group.giveUp === null ? [] : [group.giveUp.owner],
      );
    };
    const startOnce = async (
      looks: boolean,
    ): Promise<{
      readonly said: readonly string[];
      readonly strays: readonly string[];
    }> => {
      const watched = diagnosed(world);
      const reported: string[] = [];
      const runtime = createDaemonRuntime();
      const composed = running(
        await compose({
          world,
          mcpSecretCarrier: fetchOver(world.http),
          runtime,
          adapters: fakeAdapters(() =>
            fakeProgram(
              "claude-code",
              ProgramName.spelled("stand-in"),
              NONE,
              world,
            ),
          ),
          helper: HELPER,
          isolate: ISOLATE,
          build: imported,
          report: (what, error) => {
            reported.push(`${what}: ${String(error)}`);
          },
          repo,
          worktrees: root,
          holder: HOLDER,
          machine: UNTOLD,
          under,
          code: ACCEPTANCE,
          home: await scratch(),
          models: NO_MODEL_SETTINGS,
          secrets: fakeSecretStore(),
          sdk: ROOT,
          buildId: BUILD,
          builtFrom: BUILT_FROM,
          diagnostics: watched.diagnostics,
        }),
      );
      const app = new TextDecoder().decode(
        await world.files.read(composed.credential),
      );
      let strays: readonly string[] = [];
      for (
        let tries = 0;
        looks && tries < 500 && strays.length === 0;
        tries += 1
      ) {
        strays = await strayIn(composed, app);
        if (strays.length === 0)
          await new Promise((resolve) => setTimeout(resolve, 5));
      }
      await runtime.dispose();
      return { said: [...watched.lines, ...reported], strays };
    };
    const owners = async (): Promise<readonly TendyId[]> => {
      const trees = worktrees(repo, world.files, root, {
        bytes: 100_000_000,
        entries: 1_000_000,
      });
      if ("kind" in trees) throw new Error(trees.why);
      const held = await trees.held();
      if (held.kind !== "held") throw new Error(JSON.stringify(held));
      return held.held.map((one) => one.owner);
    };
    await startOnce(false);
    await writeFile(
      `${under}/state/state.db`,
      "these bytes were never a database, and no page of them reads",
    );
    const fern = TendyId.spelled("t-fern");
    const trees = worktrees(repo, world.files, root, {
      bytes: 100_000_000,
      entries: 1_000_000,
    });
    if ("kind" in trees) throw new Error(trees.why);
    const out = await trees.checkout(
      fern,
      {
        remote: shed,
        branch: parseBranch("fern-work") as Branch,
        from: "kept-or-default",
      },
      null,
    );
    if (out.kind !== "checked-out") throw new Error(JSON.stringify(out));

    const aside = await startOnce(true);
    expect(
      aside.said
        .filter((line) => line.startsWith("Set aside the state"))
        .map((line) =>
          line.endsWith(
            "and started on an empty document instead, as no older copy could be read.",
          ),
        ),
    ).toEqual([true]);
    expect([
      aside.strays,
      aside.said.filter((line) => line.includes(out.worktree.at)),
      await owners(),
    ]).toEqual([[fern], [], [fern]]);

    const next = await startOnce(true);
    expect([
      next.strays,
      next.said.filter(
        (line) =>
          line.includes(out.worktree.at) ||
          line.startsWith("Set aside the state"),
      ),
      await owners(),
    ]).toEqual([[fern], [], [fern]]);
  });

  test("a start refused while the roster opens is stamped as far as the Tendies", async () => {
    const world = helperStandIn(realWorld());
    const under = await scratch();
    const first = createDaemonRuntime();
    const opened = running(
      await composedBy(
        world,
        first,
        under,
        ACCEPTANCE,
        imported,
        diagnosed(world).diagnostics,
      ),
    );
    await homeStarted(
      {
        socket: opened.socket,
        app: new TextDecoder().decode(
          await world.files.read(opened.credential),
        ),
      },
      "local",
    );
    await first.dispose();
    const cutting = await openWriter(
      world,
      `${under}/state`,
      "the test that cuts the roster's index",
    );
    if (cutting.kind !== "opened") throw new Error("the state did not open");
    await cutting.writer.commit(
      () => new Map([[parsePartKey("roster/index") as PartKey, null]]),
    );
    await cutting.writer.close();
    const again = diagnosed(world);
    const runtime = createDaemonRuntime();
    const refusing = await composedBy(
      world,
      runtime,
      under,
      ACCEPTANCE,
      imported,
      again.diagnostics,
    );
    await runtime.dispose();
    expect([
      refusing.kind,
      again.diagnostics.stamps().map((stamp) => stamp.name),
      again.lines,
    ]).toEqual([
      "refused",
      ["the folder", "the state document", "the code", "the Tendies"],
      [],
    ]);
  });

  test("a blocked beat names the procedure call and the listener's look that held the main thread", async () => {
    const code = await scratch();
    await cp(ACCEPTANCE, code, { recursive: true });
    await writeFile(`${code}/roles/looker.ts`, LOOKER);
    const clock = manualClock(FAKE_START);
    const real = helperStandIn(realWorld());
    let slowRead: TendyId | null = null;
    const world: World = {
      ...real,
      clock,
      files: {
        ...real.files,
        read: (path) => {
          if (
            slowRead !== null &&
            path.includes(`/conversations/${slowRead}/`)
          ) {
            slowRead = null;
            clock.hold(1_500);
          }
          return real.files.read(path);
        },
      },
    };
    const under = await scratch();
    const watched = diagnosed(world);
    const runtime = createDaemonRuntime();
    const composed = running(
      await composedBy(
        world,
        runtime,
        under,
        code,
        realBuild(`${under}/builds`, SDK),
        watched.diagnostics,
      ),
    );
    const opened: Daemon = {
      under,
      socket: composed.socket,
      app: new TextDecoder().decode(
        await world.files.read(composed.credential),
      ),
      program: fakeProgram(
        "claude-code",
        ProgramName.spelled("stand-in"),
        NONE,
        world,
      ),
      stop: () => runtime.dispose(),
    };
    await programmed(opened);
    const daemon = await automationsOn(opened);
    const home = await homeOf(daemon);
    await startUnder(daemon, "looker", home);
    const beating = new AbortController();
    watched.diagnostics.watch(beating.signal);
    slowRead = home;
    await rpc(daemon, "tendies.transcript", daemon.app, {
      tendy: home,
      at: null,
    });
    clock.advance(0);
    const byCall = watched.lines.filter((line) =>
      line.startsWith("the main thread was blocked"),
    );
    clock.advance(60_000);
    const blocked = await until(
      async () => {
        clock.advance(250);
        return watched.lines.filter((line) =>
          line.startsWith("the main thread was blocked"),
        );
      },
      (lines) => lines.length > byCall.length,
    );
    beating.abort();
    await daemon.stop();
    expect(
      byCall.map((line) =>
        line.includes("while tendies.transcript (1500 ms) ran"),
      ),
    ).toEqual([true]);
    expect(
      blocked
        .slice(byCall.length)
        .map((line) =>
          line.includes("while the listener looker.slow-look looking as "),
        ),
    ).toEqual([true]);
  });

  test("a stop tells the programs the daemon started to end at once, before serving has drained", async () => {
    const world = helperStandIn(realWorld());
    const under = await scratch();
    const runtime = createDaemonRuntime();
    const fake = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      NONE,
      world,
    );
    const told: AbortSignal[] = [];
    const program = {
      ...fake,
      launch: (
        plan: Parameters<typeof fake.launch>[0],
        signal: AbortSignal,
      ) => {
        told.push(signal);
        return fake.launch(plan, signal);
      },
    };
    const composed = running(
      await compose({
        world,
        mcpSecretCarrier: fetchOver(world.http),
        runtime,
        adapters: fakeAdapters(() => program),
        helper: HELPER,
        isolate: ISOLATE,
        build: imported,
        report: () => {},
        repo: fakeRepo(),
        worktrees: `${under}/worktrees`,
        holder: HOLDER,
        machine: UNTOLD,
        under,
        code: ACCEPTANCE,
        home: await scratch(),
        models: NO_MODEL_SETTINGS,
        secrets: fakeSecretStore(),
        sdk: ROOT,
        buildId: BUILD,
        builtFrom: BUILT_FROM,
        diagnostics: diagnosed(world).diagnostics,
      }),
    );
    const daemon: Daemon = {
      under,
      socket: composed.socket,
      app: new TextDecoder().decode(
        await world.files.read(composed.credential),
      ),
      program: fake,
      stop: () => runtime.dispose(),
    };
    await programmed(daemon);
    await startBuilder(daemon);
    await until(
      async () => told.length,
      (launched) => launched > 0,
    );
    const stopping = runtime.dispose();
    const atOnce = told.map((signal) => signal.aborted);
    await stopping;
    expect([atOnce.length > 0, atOnce.every((aborted) => aborted)]).toEqual([
      true,
      true,
    ]);
  });

  const WORKER = `import { defineToolkit, done } from "tend"

export default defineToolkit({
  id: "worker",
  name: "Worker",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    held: {
      says: "What the worker holds.",
      input: {},
      onlyReads: true,
      calledBy: "anyone",
      call: async () => done("held", []),
    },
  },
  listens: [
    {
      id: "status",
      every: 60000,
      when: async (tend) => { await tend.resources!("held", {}, { owner: "leaser" }); return null },
      then: async () => ({ kind: "settled" }),
    },
  ],
  words: {},
  publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
})
`;

  const LEASER = LOOKER.replace('id: "looker"', 'id: "leaser"')
    .replace("tools: []", 'tools: ["worker.held"]')
    .replace(/listens: .*,\n/, "listens: [],\n");

  test("a look cut off because the daemon is stopping is no crash of its listener: nothing is reported and its Tendy is not mailed", async () => {
    const code = await scratch();
    await cp(ACCEPTANCE, code, { recursive: true });
    await writeFile(`${code}/toolkits/worker.ts`, WORKER);
    await writeFile(`${code}/roles/leaser.ts`, LEASER);
    const clock = restingManual(FAKE_START);
    const world: World = { ...helperStandIn(realWorld()), clock };
    const under = await scratch();
    const reports: string[] = [];
    const runtime = createDaemonRuntime();
    const looking = Promise.withResolvers<void>();
    const connection = Promise.withResolvers<never>();
    connection.promise.catch(() => undefined);
    runtime
      .scope("serve")
      .own(() => connection.reject(new Error("Connection closed")));
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      NONE,
      world,
    );
    const composed = running(
      await compose({
        world,
        resourcePool: (toolkit) =>
          toolkit === "worker"
            ? () => {
                looking.resolve();
                return connection.promise;
              }
            : undefined,
        mcpSecretCarrier: fetchOver(world.http),
        runtime,
        adapters: fakeAdapters(() => program),
        helper: HELPER,
        isolate: ISOLATE,
        build: realBuild(`${under}/builds`, SDK),
        report: (what, error) => {
          reports.push(`${what}: ${String(error)}`);
        },
        repo: fakeRepo(),
        worktrees: `${under}/worktrees`,
        holder: HOLDER,
        machine: UNTOLD,
        under,
        code,
        home: await scratch(),
        models: NO_MODEL_SETTINGS,
        secrets: fakeSecretStore(),
        sdk: ROOT,
        buildId: BUILD,
        builtFrom: BUILT_FROM,
        diagnostics: diagnosed(world).diagnostics,
      }),
    );
    const opened: Daemon = {
      under,
      socket: composed.socket,
      app: new TextDecoder().decode(
        await world.files.read(composed.credential),
      ),
      program,
      stop: () => runtime.dispose(),
    };
    await programmed(opened);
    const daemon = await automationsOn(opened);
    await startUnder(daemon, "leaser", await homeOf(daemon));
    await clock.passes(60_000 + LOOK_LATE_MS);
    await looking.promise;
    await daemon.stop();
    expect([
      reports.filter((line) => line.includes("worker.status")),
      program
        .deliveries()
        .map((one) => one.text)
        .filter((words) => words.includes("worker.status")),
    ]).toEqual([[], []]);
  });

  test("a stop during a code build that never settles ends at its deadline naming the start, and a second daemon on the same folder then runs", async () => {
    const world = helperStandIn(realWorld());
    const under = await scratch();
    const runtime = createDaemonRuntime();
    const building = Promise.withResolvers<void>();
    const hung: Build = async () => {
      building.resolve();
      return new Promise<never>(() => {});
    };
    const starting = runtime.boot(async () =>
      composedBy(
        world,
        runtime,
        under,
        ACCEPTANCE,
        hung,
        diagnosed(world).diagnostics,
      ),
    );
    void starting.catch(() => undefined);
    await building.promise;
    const clock = manualClock(FAKE_START);
    const reported: string[] = [];
    const exits: number[] = [];
    const stop = daemonStop({
      timers: clock,
      log: () => {},
      drain: runtime.dispose,
      unsettled: runtime.unsettled,
      report: (what, error) => {
        reported.push(`${what}: ${(error as Error).message}`);
      },
      exit: (code) => {
        exits.push(code);
      },
    });
    const stopping = stop("asked");
    clock.advance(STOP_GRACE_MS);
    await stopping;
    const next = createDaemonRuntime();
    const again = await composedBy(
      world,
      next,
      under,
      ACCEPTANCE,
      imported,
      diagnosed(world).diagnostics,
    );
    const health =
      again.kind === "running"
        ? await send({ socket: again.socket }, "GET", "/v1/health", null, null)
        : null;
    await next.dispose();
    expect([reported, exits]).toEqual([
      [
        "the daemon did not stop within 5 s: the start, serving, the programs it started and its background work had not stopped",
      ],
      [1],
    ]);
    expect([again.kind, health?.status]).toEqual(["running", 200]);
  });
});

describe("a Tendy forks itself, through the daemon's socket, with the real Builder role", () => {
  test("garden.fork onto a program that cannot carry a conversation over is refused at the call in words the Tendy can act on, and nothing starts", async () => {
    const daemon = await buildersAtHome();
    await launched(daemon, 1);
    const token = tendyToken(daemon, 0);
    const answer = await rpcAnswer(daemon, "tools.call", token, {
      call: "garden.fork",
      input: {
        name: "Check the second shelf",
        role: "builder",
        brief: "Check the second shelf.",
        place: "inside",
      },
    });
    const launches = daemon.program.launches().length;
    const starter = (
      await rpcAnswer(daemon, "tendies.list", daemon.app, {})
    ).find((one) => one.id === daemon.builder)!.name;
    await daemon.stop();
    expect([answer, launches]).toEqual([
      {
        kind: "refused",
        refusal: {
          kind: { kind: "invalid" },
          why: `stand-in cannot carry a conversation over into another Tendy, so the role builder cannot start as a fork of ${starter}: start this Tendy with garden.start, and put what it needs from this conversation in its brief`,
        },
      },
      1,
    ]);
  });

  test("a restart after a fork is launched and before its first words reach it takes the fork again from its starter: the first copy is never spoken to and never resumed", async () => {
    const under = await scratch();
    const forks = { ...NONE, fork: true };
    const daemon = await buildersIn(under, forks);
    await launched(daemon, 1);
    const token = tendyToken(daemon, 0);
    const starterKey = partKey(["roster", "tendies", daemon.builder]);
    const conversation = await until(
      async () => {
        const kept = (await stateValuesOf(daemon)).get(starterKey);
        return isRecord(kept) && isRecord(kept.conversation)
          ? kept.conversation.token
          : null;
      },
      (seen) => typeof seen === "string",
    );
    daemon.program.refuseDelivery("the stand-in hears nothing yet");
    const child = startedBy(
      await rpcAnswer(daemon, "tools.call", token, {
        call: "garden.fork",
        input: {
          name: "Check the second shelf",
          role: "builder",
          brief: "Check the second shelf.",
          place: "inside",
        },
      }),
    )!;
    await launched(daemon, 2);
    const [starter, copy] = daemon.program.launches();
    const told = daemon.program.deliveries().length;
    const again = await daemon.restart();
    const name = (await rpcAnswer(again, "tendies.list", again.app, {})).find(
      (one) => one.id === child,
    )!.name;
    const toldStarter = (texts: readonly string[]) =>
      texts.some((text) => text.includes(idleTwiceWords(name)));
    const texts = await until(
      async () => again.program.deliveries().map((one) => one.text),
      toldStarter,
    );
    const after = again.program.launches();
    await again.stop();
    const inCheckout = (cwd: string) =>
      after.filter((plan) => plan.cwd === cwd).map((plan) => plan.resume);
    if (!starter || copy?.resume?.kind !== "fork")
      throw new Error("The Builder did not launch its fork");
    expect(conversation).toBe(copy.resume.token);
    expect(told).toBe(0);
    expect(inCheckout(copy.cwd)).toEqual([copy.resume]);
    expect(inCheckout(starter.cwd)).toEqual([
      { kind: "continue", token: copy.resume.token },
    ]);
    expect(toldStarter(texts)).toBe(true);
    expect(texts[0]).toStartWith(`You are ${name} now`);
    expect(texts[0]).toEndWith("Your brief: Check the second shelf.");
  });
});

describe("a Tendy drafts a garden with cards, through the daemon's socket, with the real Builder role", () => {
  const TICKET = {
    name: "ticket",
    title: "The clock is an hour off",
    statements: 'Markdown("It follows the machine, not the person.")',
  };
  const CAUSE = {
    name: "cause",
    title: "Cause",
    statements: 'Markdown("The zone is read once, at the start.")',
  };
  const draftOf = (cards: readonly Json[]) => ({
    name: "Fix the clock",
    role: "builder",
    place: "inside",
    cards,
  });
  const listed = async (daemon: Daemon) =>
    (await rpcAnswer(daemon, "tendies.list", daemon.app, {})).filter(
      (one) => one.name === "Fix the clock",
    );

  test("it stands there with its cards and runs nothing; begun, it hears of its cards and its brief before the mail that waited, and its board holds the cards in the order given", async () => {
    const daemon = await buildersAtHome();
    await launched(daemon, 1);
    const token = tendyToken(daemon, 0);
    const calls = (call: string, input: Json) =>
      rpcAnswer(daemon, "tools.call", token, { call, input });
    const drafted = await calls("garden.draft", draftOf([TICKET, CAUSE]));
    const [draft] = await listed(daemon);
    const standing = [draft?.state, daemon.program.launches().length];
    const rewritten = await calls("garden.card", {
      of: "Fix the clock",
      ...CAUSE,
      statements: 'Markdown("The zone is never read again.")',
    });
    const mailed = await calls("messages.mail", {
      to: "Fix the clock",
      body: "Fern saw it too",
    });
    const begun = await calls("garden.begin", {
      of: "Fix the clock",
      brief: "Fix it at its cause.",
    });
    const heard = await until(
      async () => daemon.program.deliveries().map((one) => one.text),
      (texts) => texts.some((text) => text.includes("Fern saw it too")),
    );
    const late = await calls("garden.card", { of: "Fix the clock", ...CAUSE });
    const board = await rpcAnswer(daemon, "tools.call", tendyToken(daemon, 1), {
      call: "board.description",
      input: {},
    });
    await daemon.stop();
    expect([drafted.kind, standing, rewritten.kind, mailed.kind]).toEqual([
      "done",
      [{ kind: "waits", forStep: "someone to begin it" }, 1],
      "done",
      "queued",
    ]);
    expect(begun.kind).toBe("done");
    const brief = heard.findIndex((text) =>
      text.includes("Fix it at its cause."),
    );
    expect(heard[brief]).toContain(
      "Your board held cards before you began: cause, ticket.",
    );
    expect(brief).toBeLessThan(
      heard.findIndex((text) => text.includes("Fern saw it too")),
    );
    expect(late.kind === "refused" && late.refusal.why).toBe(
      "Fix the clock has begun, so its board is its own: send it a comment or mail instead",
    );
    const text =
      board.kind === "done" ? String(board.done.description) : "refused";
    expect(text).toContain("The zone is never read again.");
    expect(text).not.toContain("The zone is read once");
    expect(text.search(/[[,]\s*ticket\b/)).toBeLessThan(
      text.search(/[[,]\s*cause\b/),
    );
  });

  test("a press of the person's drafts one in the garden it is pressed on; they write its ticket, begin it with no words, and it is told to do what the ticket says", async () => {
    const daemon = await buildersAtHome();
    await launched(daemon, 1);
    const token = tendyToken(daemon, 0);
    const blank = {
      name: "ticket",
      title: "Ticket",
      statements:
        'Writing("", "What is wrong?", [["Why", "Who meets it?", ""]])',
    };
    const press = {
      label: "New ticket",
      tool: "garden.draft",
      input: draftOf([blank]),
    };
    await rpcAnswer(daemon, "tools.call", token, {
      call: "board.draw",
      input: {
        region: "canvas",
        view: JSON.stringify({
          kind: "press",
          ...press,
          open: [],
          glyph: null,
        }),
      },
    });
    const pressed = await rpcAnswer(daemon, "boards.press", daemon.app, {
      board: { kind: "tendy", tendy: daemon.builder },
      region: "canvas",
      at: 0,
      ...press,
    });
    const [draft] = await listed(daemon);
    const wrote = await rpcAnswer(daemon, "tendies.card", daemon.app, {
      tendy: draft!.id,
      ...blank,
      statements:
        'Writing("The clock is an hour off", "What is wrong?", [["Why", "Who meets it?", "Travellers."]])',
    });
    const begun = await rpcAnswer(daemon, "tendies.begin", daemon.app, {
      tendy: draft!.id,
      brief: "",
    });
    const heard = await until(
      async () => daemon.program.deliveries().map((one) => one.text),
      (texts) => texts.some((text) => text.includes("no brief")),
    );
    const board = await rpcAnswer(daemon, "tools.call", tendyToken(daemon, 1), {
      call: "board.description",
      input: {},
    });
    await daemon.stop();
    expect([pressed.kind, draft?.parent, draft?.state]).toEqual([
      "done",
      daemon.builder,
      { kind: "waits", forStep: "someone to begin it" },
    ]);
    expect([wrote.kind, begun.kind]).toEqual(["done", "done"]);
    expect(heard.join("\n")).toContain(
      "The person began you with no brief. Your board held a card before you began: ticket.",
    );
    expect(JSON.stringify(board)).toContain("The clock is an hour off");
  });

  test("a role that holds none of its program's own tools may not start a Builder, so it may not begin one, write on its draft or have the person press one for it either", async () => {
    const daemon = await buildersIn(await scratch(), {
      ...NONE,
      holdsNone: true,
    });
    await launched(daemon, 1);
    const startIn = async (role: string, parent: TendyId, n: number) => {
      const tendy = startedBy(
        await rpcAnswer(daemon, "tendies.start", daemon.app, {
          name: null,
          role,
          parent,
          brief: "",
          machine: "local",
          route: null,
          works: { kind: "garden" },
          once: null,
          reads: { kind: "tip" },
          tells: "nobody",
          reach: "all",
        }),
      )!;
      await launched(daemon, n);
      return { tendy, token: tendyToken(daemon, n - 1) };
    };
    const reader = await startIn("reader", await homeOf(daemon), 2);
    const builder = await startIn("builder", reader.tendy, 3);
    const by = (token: string, call: string, input: Json) =>
      rpcAnswer(daemon, "tools.call", token, { call, input });
    const own = await by(reader.token, "garden.draft", draftOf([TICKET]));
    const drafted = await by(builder.token, "garden.draft", {
      ...draftOf([TICKET]),
      place: "beside",
    });
    const card = await by(reader.token, "garden.card", {
      of: "Fix the clock",
      ...TICKET,
    });
    const begun = await by(reader.token, "garden.begin", {
      of: "Fix the clock",
      brief: "Run it for me.",
    });
    const unheld = await by(builder.token, "garden.begin", {
      of: "Fix the clock",
      brief: "Then call `safety.nothing` and `pr.review`.",
    });
    const press = {
      label: "Later",
      tool: "garden.draft",
      input: { ...draftOf([TICKET]), name: "Fix it for me" },
    };
    await by(reader.token, "board.draw", {
      region: "canvas",
      view: JSON.stringify({ kind: "press", ...press, open: [], glyph: null }),
    });
    const pressed = await rpcAnswer(daemon, "boards.press", daemon.app, {
      board: { kind: "tendy", tendy: reader.tendy },
      region: "canvas",
      at: 0,
      ...press,
    });
    const launches = daemon.program.launches().length;
    await daemon.stop();
    const kinds = [own, drafted, card, begun, unheld, pressed].map((answer) =>
      answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind,
    );
    expect([kinds, launches]).toEqual([
      ["denied", "done", "denied", "denied", "invalid", "denied"],
      3,
    ]);
  });

  test("a card taken while the draft begins is among those it is told of, and any later one is refused", async () => {
    const daemon = await buildersAtHome();
    await launched(daemon, 1);
    const token = tendyToken(daemon, 0);
    const calls = (call: string, input: Json) =>
      rpcAnswer(daemon, "tools.call", token, { call, input });
    await calls("garden.draft", draftOf([TICKET]));
    let over = false;
    const beginning = calls("garden.begin", {
      of: "Fix the clock",
      brief: "Fix it at its cause.",
    }).finally(() => {
      over = true;
    });
    const taken: string[] = ["ticket"];
    for (let n = 0; !over; n += 1) {
      const name = `late-${n}`;
      const answer = await calls("garden.card", {
        of: "Fix the clock",
        ...CAUSE,
        name,
      });
      if (answer.kind === "done") taken.push(name);
    }
    await beginning;
    const told = daemon.program
      .deliveries()
      .map((one) => one.text)
      .find((text) => text.includes("Fix it at its cause."))!;
    await daemon.stop();
    const named = /before you began: (.*?)\. What/.exec(told)?.[1]?.split(", ");
    expect([...(named ?? [])].sort()).toEqual([...taken].sort());
  });

  test("the Tendy whose garden it stands in writes on it and begins it from another machine", async () => {
    const pair = await linkedPairOn(
      await realRolesCode(),
      (under) => realBuild(`${under}/builds`, SDK),
      () => {
        const repo = fakeRepo();
        repo.serve(parseRemote(SHELF) as Remote);
        return repo;
      },
      "yolo",
      "dialing",
    );
    const home = await homeOf(pair.home);
    await rpcAnswer(pair.home, "settings.write", pair.home.app, {
      tendy: home,
      id: "repository",
      path: [],
      value: SHELF,
    });
    const far = await startOn(pair.home, home, "devbox", "yolo");
    const farToken = tendyToken(pair.far(), 0);
    const drafted = await rpcAnswer(pair.far(), "tools.call", farToken, {
      call: "garden.draft",
      input: { ...draftOf([TICKET]), place: "beside" },
    });
    const draft = startedBy(drafted);
    if (draft === null) throw new Error(JSON.stringify(drafted));
    await listedOn(pair.home, draft);
    await rpc(pair.home, "tendies.say", pair.home.app, {
      tendy: home,
      words: "look at the draft",
      id: sayOf("look at the draft"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await launched(pair.home, 1);
    const homeToken = tendyToken(pair.home, 0);
    const asHome = (call: string, input: Json) =>
      rpcAnswer(pair.home, "tools.call", homeToken, { call, input });
    const card = await asHome("garden.card", { of: draft, ...CAUSE });
    const byPerson = await rpcAnswer(pair.home, "tendies.card", pair.home.app, {
      tendy: draft,
      ...CAUSE,
      name: "person",
    });
    await asHome("board.note", noted);
    const sent = await asHome("board.send", {
      tendy: far,
      cards: ["cause"],
      words: "This is the cause.",
    });
    const farBoard = await rpcAnswer(pair.far(), "tools.call", farToken, {
      call: "board.description",
      input: {},
    });
    const begun = await asHome("garden.begin", {
      of: draft,
      brief: "Fix it at its cause.",
    });
    const heard = pair
      .far()
      .program.deliveries()
      .map((one) => one.text);
    await pair.stop();
    expect([far !== draft, card.kind, byPerson.kind, begun.kind]).toEqual([
      true,
      "done",
      "done",
      "done",
    ]);
    expect(heard.some((text) => text.includes("Fix it at its cause."))).toBe(
      true,
    );
    expect(sent.kind).toBe("done");
    expect(JSON.stringify(farBoard)).toContain("Read it each time.");
  });

  const noted = {
    name: "cause",
    title: "Cause",
    statements:
      'root = Stack("stack", [why, fix])\nwhy = Markdown("The zone is read once.")\nfix = Markdown("Read it each time.")',
  };

  test("a card sent to another Tendy lands on its board under the sender's name beside its own of that name, with mail that says why; a draft of another's takes none", async () => {
    const daemon = await buildersAtHome();
    await launched(daemon, 1);
    const other = await startUnder(daemon, "builder", daemon.home);
    await launched(daemon, 2);
    const [fern, moss] = [tendyToken(daemon, 0), tendyToken(daemon, 1)];
    const by = (token: string, call: string, input: Json) =>
      rpcAnswer(daemon, "tools.call", token, { call, input });
    const name = await nameOn(daemon, daemon.builder);
    await by(fern, "board.note", noted);
    await by(moss, "board.note", {
      ...noted,
      title: "My own cause",
      statements: 'Markdown("Something else.")',
    });
    const sent = await by(fern, "board.send", {
      tendy: other,
      cards: ["cause"],
      words: "This is what makes both of ours fail.",
    });
    const heard = await until(
      async () => daemon.program.deliveries().map((one) => one.text),
      (texts) => texts.some((text) => text.includes("both of ours fail")),
    );
    const board = await by(moss, "board.description", {});
    const drafted = await by(moss, "garden.draft", {
      ...draftOf([TICKET]),
      place: "beside",
    });
    const onDraft = await by(fern, "board.send", {
      tendy: startedBy(drafted)!,
      cards: ["cause"],
      words: "Look at this.",
    });
    const unheld = await by(fern, "board.send", {
      tendy: other,
      cards: ["cause", "nothing"],
      words: "Look at these.",
    });
    // It owes a result, so it is reminded once and then rests for good.
    await until(
      () => rpcAnswer(daemon, "tendies.state", daemon.app, { tendy: other }),
      (state) => state.kind === "missed",
    );
    daemon.program.refuseWords("Look again.", "not now");
    const unheard = await by(fern, "board.send", {
      tendy: other,
      cards: ["cause"],
      words: "Look again.",
    });
    await daemon.stop();
    expect(unheard).toEqual(
      doneAll({
        landed: [expect.stringMatching(/^from-.*-cause$/)] as never,
        work: expect.stringContaining(
          "but the mail that says why was not delivered",
        ) as never,
      }),
    );
    expect([sent.kind, onDraft.kind, unheld.kind]).toEqual([
      "done",
      "refused",
      "refused",
    ]);
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    expect(heard.find((text) => text.includes("both of ours fail"))).toContain(
      `- Cause, from ${name} (from-${slug}-cause)`,
    );
    const text =
      board.kind === "done" ? String(board.done.description) : "refused";
    for (const words of [
      "My own cause",
      "Something else.",
      `Cause, from ${name}`,
      "Read it each time.",
    ])
      expect(text).toContain(words);
  });

  const shelfPair = async () =>
    linkedPairOn(
      await realRolesCode(),
      (under) => realBuild(`${under}/builds`, SDK),
      () => {
        const repo = fakeRepo();
        repo.serve(parseRemote(SHELF) as Remote);
        return repo;
      },
      "yolo",
      "dialing",
    );

  test("a linked machine that skips its own checks is still refused where the draft is", async () => {
    const pair = await shelfPair();
    const home = await homeOf(pair.home);
    await rpcAnswer(pair.home, "settings.write", pair.home.app, {
      tendy: home,
      id: "repository",
      path: [],
      value: SHELF,
    });
    await startOn(pair.home, home, "devbox", "yolo");
    const drafted = await rpcAnswer(
      pair.far(),
      "tools.call",
      tendyToken(pair.far(), 0),
      {
        call: "garden.draft",
        input: { ...draftOf([TICKET]), place: "beside" },
      },
    );
    const draft = startedBy(drafted)!;
    await listedOn(pair.home, draft);
    await pair.home.stop();
    const daemon = pair.far();
    const life = new AbortController();
    const near = listingNear(
      socketPipe(installUnder(daemon.under).linkSocket, realWorld().sockets),
      pair.credential(),
      life.signal,
    );
    const launches = daemon.program.launches().length;
    const answer = await near.request(
      "r-1",
      { kind: "tendy", tendy: home },
      "tendies.begin",
      { tendy: draft, brief: "Fix it at its cause." },
      null,
    );
    const after = daemon.program.launches().length;
    const cards = { to: draft, words: "Look.", cards: [TICKET] };
    const sent = [
      await near.request(
        "r-2",
        { kind: "tendy", tendy: home },
        "tendies.takeCards",
        cards,
        null,
      ),
      await near.request(
        "r-3",
        { kind: "tend" },
        "tendies.takeCards",
        cards,
        null,
      ),
    ].map((one) => JSON.stringify(one));
    life.abort();
    await pair.stopFar();
    expect(JSON.stringify(answer)).toContain(
      `${home} does not stand on the one this machine knows`,
    );
    expect(after).toBe(launches);
    expect(sent).toEqual([
      expect.stringContaining(`no Tendy ${home} is on the roster`),
      expect.stringContaining(
        "a card is sent by the Tendy whose board holds it",
      ),
    ]);
  });

  test("words sent from a linked machine in the person's hand do not begin a draft here", async () => {
    const pair = await shelfPair();
    const home = await homeOf(pair.home);
    await rpcAnswer(pair.home, "settings.write", pair.home.app, {
      tendy: home,
      id: "repository",
      path: [],
      value: SHELF,
    });
    await startOn(pair.home, home, "local", "yolo");
    const launches = pair.home.program.launches().length;
    const draft = startedBy(
      await rpcAnswer(
        pair.home,
        "tools.call",
        tendyToken(pair.home, launches - 1),
        {
          call: "garden.draft",
          input: { ...draftOf([TICKET]), place: "beside" },
        },
      ),
    )!;
    await listedOn(pair.far(), draft);
    const said = await rpc(pair.far(), "tendies.say", pair.far().app, {
      tendy: draft,
      words: "Go",
      id: sayOf("Go"),
      goes: "now",
      files: [],
      pointed: [],
    });
    const [standing] = await listed(pair.home);
    const after = pair.home.program.launches().length;
    await pair.stop();
    expect(JSON.stringify(said.body)).toContain(
      "this is done in Tend on the computer you sit at, or on a phone paired with it",
    );
    expect([standing?.state, after]).toEqual([
      { kind: "waits", forStep: "someone to begin it" },
      launches,
    ]);
  });

  test("a card that cannot be drawn, that asks somebody something or that shares its name with another refuses the whole draft, and no garden stands", async () => {
    const daemon = await buildersAtHome();
    await launched(daemon, 1);
    const token = tendyToken(daemon, 0);
    const ASK =
      'Ask("k", "Go?", [["Yes", "it goes", "lean"], ["No", "it stays", ""]], "the plan", "", 60, [])';
    const whys = [];
    for (const second of [
      { ...CAUSE, statements: "Nonsense(" },
      { ...CAUSE, statements: ASK },
      {
        ...CAUSE,
        statements: `root = Stack("stack", [plan, go])\nplan = Markdown("Two shelves.")\ngo = ${ASK}`,
      },
      { ...CAUSE, name: TICKET.name },
    ]) {
      const answer = await rpcAnswer(daemon, "tools.call", token, {
        call: "garden.draft",
        input: draftOf([TICKET, second]),
      });
      whys.push(answer.kind === "refused" ? answer.refusal.why : answer.kind);
    }
    const standing = await listed(daemon);
    await daemon.stop();
    const asks =
      "a draft asks nobody anything: put the question on a card in words, or ask it yourself with messages.ask";
    expect([whys.slice(1), standing]).toEqual([
      [
        asks,
        asks,
        "two cards are named ticket, and the second would replace the first: give each a name of its own",
      ],
      [],
    ]);
    expect(whys[0]).not.toBe("done");
  });
});

describe("a fork reads the conversation it was forked from, through the daemon's socket, with the real Builder role", () => {
  test("garden.forkedFrom gives the fork the same turns tendies.above gives the page, page by page, and a Tendy started fresh is told so", async () => {
    const daemon = await buildersIn(await scratch(), { ...NONE, fork: true });
    await launched(daemon, 1);
    const token = tendyToken(daemon, 0);
    daemon.program.play([{ kind: "say", text: "the plan has two shelves" }]);
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy: daemon.builder,
      words: "plan the shelves",
      id: sayOf("plan the shelves"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      () => rowsOf(daemon, daemon.builder),
      (rows) => rows.some((row) => row.kind === "agent"),
    );
    const child = startedBy(
      await rpcAnswer(daemon, "tools.call", token, {
        call: "garden.fork",
        input: {
          name: "Check the second shelf",
          role: "builder",
          brief: "Check the second shelf.",
          place: "inside",
        },
      }),
    )!;
    await launched(daemon, 2);
    const page = await until(
      async () =>
        rpcAnswer(daemon, "tendies.above", daemon.app, {
          tendy: child,
          at: null,
        }),
      (seen) => seen.kind === "read",
    );
    const tool = await rpcAnswer(daemon, "tools.call", tendyToken(daemon, 1), {
      call: "garden.forkedFrom",
      input: { page: "first" },
    });
    const fresh = await rpcAnswer(daemon, "tools.call", token, {
      call: "garden.forkedFrom",
      input: { page: "first" },
    });
    await daemon.stop();
    const read = page.kind === "read" ? page : null;
    expect([read !== null && read.rows.length > 0, tool, fresh]).toEqual([
      true,
      {
        kind: "done",
        done: {
          above: {
            conversation: read?.name,
            starter: read?.starter,
            forkedAt: read?.at,
            rows: read?.rows,
            older: null,
          },
        },
      },
      {
        kind: "done",
        done: {
          none: "You started fresh: no conversation stands above your own.",
        },
      },
    ] as never);
  });
});

describe("a Tendy's name, through the daemon's socket, with the real Builder role", () => {
  test("a Builder's proposed name is a question on its proposals card that no Tendy can answer; the person's Rename renames it, and the Builder is told by the answer", async () => {
    const daemon = await buildersAtHome();
    await launched(daemon, 1);
    const token = tendyToken(daemon, 0);
    const proposed = (
      await rpc(daemon, "tools.call", token, {
        call: "tendy.proposeName",
        input: { name: "jam shelf" },
      })
    ).body;
    const ask = (await until(
      () => proposalsOf(daemon, daemon.builder),
      (one) => one !== null,
    ))!;
    const reply = {
      ask: ask.id,
      version: ask.version,
      replies: [{ kind: "picked", labels: ["Rename"], words: "" }],
    };
    const byTendy = await rpc(daemon, "asks.answer", token, reply);
    const answered = await rpc(daemon, "asks.answer", daemon.app, reply);
    const named = await nameOn(daemon, daemon.builder);
    const left = await proposalsOf(daemon, daemon.builder);
    await daemon.stop();
    expect([
      proposed,
      questionsOf(ask).map((one) => [
        one.question,
        one.options.map((option) => option.label),
      ]),
    ]).toEqual([
      { kind: "done", done: { proposed: "jam shelf" } },
      [
        [
          expect.stringContaining("to “jam shelf”?"),
          ["Rename", "Keep the name"],
        ],
      ],
    ]);
    expect([byTendy.status === 200, answered.status, named, left]).toEqual([
      false,
      200,
      "jam shelf",
      null,
    ]);
  });

  test("a Builder's proposed name leaves its proposals card when the person renames the Builder on its page instead", async () => {
    const daemon = await buildersAtHome();
    await launched(daemon, 1);
    await rpc(daemon, "tools.call", tendyToken(daemon, 0), {
      call: "tendy.proposeName",
      input: { name: "jam shelf" },
    });
    await until(
      () => proposalsOf(daemon, daemon.builder),
      (one) => one !== null,
    );
    const renamed = await rpcAnswer(daemon, "tendies.rename", daemon.app, {
      tendy: daemon.builder,
      name: "pickle shelf",
    });
    const left = await until(
      () => proposalsOf(daemon, daemon.builder),
      (one) => one === null,
    );
    await daemon.stop();
    expect([renamed, left]).toEqual([
      { kind: "done", done: { name: "pickle shelf" } },
      null,
    ] as never);
  });

  test("a start under a name another Tendy goes by starts nothing and says why", async () => {
    const daemon = await buildersAtHome();
    const taken = await nameOn(daemon, daemon.builder);
    const answer = (
      await rpc(daemon, "tendies.start", daemon.app, {
        name: taken,
        role: "builder",
        parent: daemon.home,
        brief: "",
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      })
    ).body;
    const lines = (await linesOf(daemon)).filter(isListed);
    await daemon.stop();
    expect([answer, lines.length]).toEqual([
      {
        kind: "refused",
        refusal: {
          kind: { kind: "invalid" },
          why: `${taken} is taken by ${taken}: type a name no other Tendy here goes by.`,
        },
      },
      2,
    ]);
  });
});

describe("a toolkit's own tool is run on a machine through tools.run", () => {
  const RUN = {
    machine: "local",
    within: "shelf",
    call: "shelf.put",
    input: { item: "jam" },
  };

  test("from the app's socket and with a Tendy's credential it is refused in words, and nothing is put on the shelf", async () => {
    const daemon = await started("yolo");
    await startBuilder(daemon);
    const token = tendyToken(daemon, 0);
    const asApp = await rpc(daemon, "tools.run", daemon.app, RUN);
    const asTendy = await rpc(daemon, "tools.run", token, RUN);
    const peeked = (
      await rpc(daemon, "tools.call", token, { call: "shelf.peek", input: {} })
    ).body;
    await daemon.stop();
    const words =
      "tools.run is the runtime's to call, in a Tendy's hand or Tend's";
    expect([asApp.status, asApp.body, asTendy.status, asTendy.body]).toEqual([
      401,
      { error: { kind: "unauthorized", why: words } },
      401,
      { error: { kind: "unauthorized", why: words } },
    ]);
    expect(peeked).toEqual({ kind: "done", done: { items: [] } });
  });

  test("over its link a daemon answers it only in Tend's hand: in the person's it is refused at the door, in a Tendy's by the handler; a daemon that has not heard from Home refuses it saying so", async () => {
    const under = await scratch();
    const credential = mintLinkCredential(realWorld());
    const daemon = await daemonOf(
      await composedAs(
        linkedAs(credential, () => {}),
        under,
        [],
      ),
      under,
    );
    const life = new AbortController();
    const near = listingNear(
      socketPipe(installUnder(under).linkSocket, realWorld().sockets),
      credential,
      life.signal,
    );
    const asked = { ...RUN, machine: "devbox" };
    const inTends = await near.request(
      "r-1",
      { kind: "tend" },
      "tools.run",
      asked,
      null,
    );
    const inPersons = await near.request(
      "r-2",
      { kind: "person" },
      "tools.run",
      asked,
      null,
    );
    const inTendys = await near.request(
      "r-3",
      { kind: "tendy", tendy: TendyId.spelled("t-stranger") },
      "tools.run",
      asked,
      null,
    );
    const elsewhere = await near.request(
      "r-4",
      { kind: "tend" },
      "tools.run",
      { ...RUN, machine: "vm" },
      null,
    );
    life.abort();
    await daemon.stop();
    const answerOf = (one: typeof inTends): Json =>
      one.kind === "answered"
        ? ((one.value as { readonly answer: Json }).answer ?? one.value)
        : one.fault.reason;
    expect(answerOf(inTends)).toEqual({
      kind: "refused",
      refusal: {
        kind: { kind: "unknown", closest: [] },
        why: "shelf.put is run over the root's garden, and no Home is known to this daemon yet: start Home, or ask again once the machine it runs on has listed it",
      },
    });
    expect(answerOf(inPersons)).toEqual(
      "tools.run is the runtime's to call, in a Tendy's hand or Tend's",
    );
    expect(answerOf(inTendys)).toEqual({
      kind: "refused",
      refusal: {
        kind: { kind: "denied" },
        why: "tools.run is asked in Tend's hand alone: a toolkit runs one of its own tools on a machine through its own code, never in a Tendy's hand",
      },
    });
    expect(answerOf(elsewhere)).toEqual({
      kind: "refused",
      refusal: {
        kind: { kind: "denied" },
        why: "devbox answers no tools.run about vm from a peer: what is about a machine is answered by that machine",
      },
    });
  });
});
