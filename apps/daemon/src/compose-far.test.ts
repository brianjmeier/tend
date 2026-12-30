import { afterEach, describe, expect, test } from "bun:test";
import { cp, readFile, writeFile } from "node:fs/promises";
import {
  howSaid,
  pressKept,
  RegionId,
  PageId,
  startedBy,
  TendyId,
  ToolkitId,
  type Answer,
  type Letter,
  type NewComment,
  type Json,
  type TendyLine,
  type TranscriptRow,
  SEGMENT_BYTES,
  list,
  text,
  mediaIdsIn,
  struct,
  nullable,
  at,
  answer as answerCodec,
} from "../../../packages/protocol/src/index";
import { decoded } from "../../../packages/protocol/test-support/decoded";
import { done } from "../../../packages/tend/src/answers";
import type { Told } from "../../../packages/tend/src/ports";
import type { Data } from "../../../packages/view/src/index";
import { installUnder } from "../../../packages/world/src/install";
import { realWorld } from "../../../packages/world/src/real";
import { type Build } from "./loader/index";
import { PING_WAIT_MS } from "./link/index";
import type { ThisMachine } from "./machines/here";
import { partKey } from "./runtime/stores";
import { HIDDEN_ANSWER } from "./asks/index";
import { cutOffWords } from "./machines/applied";
import { notWritten } from "./machines/route";
import { PLANT_NAMES } from "./tendies/names";
import {
  ACCEPTANCE,
  COMMAND,
  DEVBOX,
  DIED,
  EDGED,
  FAKE_REPO,
  FAR_COMMAND,
  GARDEN_TOOL,
  LEAVE_TOOL,
  MESSAGES,
  POST_TOOL,
  QUIET_MS,
  RULES_CHECK,
  jamRefused,
  SDK,
  STOPPED_ANSWERING,
  appliedUnwritten,
  boardBeside,
  bothRead,
  briefedOn,
  arrived,
  cleanupScratch,
  composedAs,
  composedWith,
  cutOff,
  daemonOf,
  errorOf,
  farBuilder,
  farStandIn,
  firstData,
  homeOf,
  letThroughOn,
  imported,
  judgedTwice,
  keptListingOf,
  stateValuesOf,
  kindOfBody,
  leapedFor,
  leapedUntil,
  linesOf,
  linkKind,
  linkedPair,
  linkedPairOn,
  listedOf,
  listedOn,
  listingNear,
  mailRows,
  movedAgreed,
  nameOn,
  partsOf,
  postCode,
  programmedAs,
  reachCode,
  reachPair,
  realBuild,
  reviewedCode,
  rootOf,
  rowsOf,
  rpc,
  rpcAnswer,
  rulesCode,
  sayOf,
  scratch,
  send,
  shelfAsk,
  socketPipe,
  startBuilder,
  startOn,
  startedIn,
  startedUnder,
  tendyToken,
  unkeptOnDevbox,
  until,
  wholeRead,
  whyOfBody,
  type Daemon,
  type Pair,
  type RestingClock,
  type Severable,
  LEAP_BUDGET,
  LEAP_MS,
} from "./test-support/compose-harness";

afterEach(cleanupScratch);

describe("a Tendy on another machine, started and worked with through Home", () => {
  test("a Builder started on devbox through Home runs there alone, and both daemons list it on devbox under Home's Tendy, the one root, which runs at Home", async () => {
    const pair = await linkedPair("yolo");
    const home = await homeOf(pair.home);
    const far = await startOn(pair.home, home, "devbox", "yolo");
    const listed = await listedOn(pair.home, far);
    const { data } = await firstData(pair.home);
    const farOwn = await linesOf(pair.far());
    const launches = [
      pair.home.program.launches().length,
      pair.far().program.launches().length,
    ];
    await pair.stop();
    expect(listed.map((one) => [one.id, one.parent, one.machine])).toEqual([
      [home, null, "local"],
      [far, home, "devbox"],
    ]);
    expect(launches).toEqual([0, 1]);
    expect([
      data.tendies.map((one) => one.id),
      farOwn.map((one) => [one.id, one.parent, one.machine]),
    ]).toEqual([
      [home, far],
      [
        [far, home, "devbox"],
        [home, null, "local"],
      ],
    ]);
    expect(pair.reports).toEqual([]);
  });

  test("Home's data names the roles of each machine under it, its own and devbox's as devbox's daemon lists them", async () => {
    const pair = await linkedPair("yolo");
    const home = await homeOf(pair.home);
    const far = await startOn(pair.home, home, "devbox", "yolo");
    await listedOn(pair.home, far);
    const here = (await firstData(pair.home)).data;
    const there = (await firstData(pair.far())).data;
    await pair.stop();
    expect(here.machineRoles).toEqual([
      { machine: "local", roles: here.roles },
      { machine: "devbox", roles: there.roles },
    ]);
    expect(pair.reports).toEqual([]);
  });

  test("what a Tendy on devbox holds, and why, is answered by devbox and reaches Home's data as devbox says it", async () => {
    const pair = await linkedPair("yolo");
    const home = await homeOf(pair.home);
    const far = await startOn(pair.home, home, "devbox", "yolo");
    await listedOn(pair.home, far);
    const there = (await firstData(pair.far())).data.tendies.find(
      (one) => one.id === far,
    )?.holds;
    const here = (await firstData(pair.home)).data.tendies.find(
      (one) => one.id === far,
    )?.holds;
    await pair.stop();
    expect(there?.toolkits.find((one) => one.toolkit === "crew")?.from).toEqual(
      [{ kind: "role" }],
    );
    expect(here).toEqual(there!);
    expect(pair.reports).toEqual([]);
  });

  test("a far Tendy's facts reach Home's tendies.hosting over the link, read again the same", async () => {
    const pair = await linkedPair("yolo");
    const home = await homeOf(pair.home);
    const far = await startOn(pair.home, home, "devbox", "yolo");
    await listedOn(pair.home, far);
    const facts = [
      { id: "context", label: "context", value: "3k / 200k (2%)", gauge: null },
      { id: "cost", label: "cost", value: "$0.06", gauge: null },
    ];
    pair.far().program.play([
      { kind: "tell", event: { kind: "facts", facts } },
      { kind: "say", text: "counted on devbox" },
    ]);
    await rpc(pair.home, "tendies.say", pair.home.app, {
      tendy: far,
      words: "count",
      id: sayOf("count"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      () => rowsOf(pair.home, far),
      (seen) => seen.some((row) => row.kind === "agent"),
    );
    const reads = [
      await rpc(pair.home, "tendies.hosting", pair.home.app, { tendy: far }),
      await rpc(pair.home, "tendies.hosting", pair.home.app, { tendy: far }),
    ];
    await pair.stop();
    expect(
      reads.map((read) => [read.status, (read.body as { facts: Json }).facts]),
    ).toEqual([
      [200, facts],
      [200, facts],
    ]);
  });

  test("words, the transcript, state and hosting run on devbox through Home, in the person's hand; a garden's settings written through Home are kept on devbox, and both sockets list them from there", async () => {
    const pair = await linkedPair("yolo");
    const home = await homeOf(pair.home);
    const far = await startOn(pair.home, home, "devbox", "yolo");
    await listedOn(pair.home, far);
    pair.far().program.play([{ kind: "say", text: "heard you on devbox" }]);
    const said = await rpc(pair.home, "tendies.say", pair.home.app, {
      tendy: far,
      words: "hello devbox",
      id: sayOf("hello devbox"),
      goes: "now",
      files: [],
      pointed: [],
    });
    const rows = await until(
      () => rowsOf(pair.home, far),
      (seen) => seen.some((row) => row.kind === "agent"),
    );
    const state = await pair.clock.until(
      LEAP_BUDGET * LEAP_MS,
      () => rpc(pair.home, "tendies.state", pair.home.app, { tendy: far }),
      (seen) => (seen.body as { kind: string }).kind === "idle",
    );
    const hosting = await rpc(pair.home, "tendies.hosting", pair.home.app, {
      tendy: far,
    });
    const written = await rpc(pair.home, "settings.write", pair.home.app, {
      tendy: far,
      id: "gate.safety",
      path: [],
      value: "yolo",
      typed: "let every call through",
    });
    const throughHome = listedOf(
      (await rpc(pair.home, "tendies.settings", pair.home.app, { tendy: far }))
        .body,
    );
    const onDevbox = listedOf(
      (
        await rpc(pair.far(), "tendies.settings", pair.far().app, {
          tendy: far,
        })
      ).body,
    );
    const atHome = listedOf(
      (await rpc(pair.home, "tendies.settings", pair.home.app, { tendy: home }))
        .body,
    ).find(([id]) => id === "gate.safety");
    const kept = [await partsOf(pair.home), await partsOf(pair.far())].map(
      (one) => one.includes(partKey(["settings", "gardens", far])),
    );
    await pair.stop();
    expect(kept).toEqual([false, true]);
    expect([kindOfBody(said.body), rows]).toEqual([
      "done",
      [
        {
          kind: "person",
          words: "hello devbox",
          id: sayOf("hello devbox"),
          files: [],
          pointed: [],
          how: { kind: "typed", from: "here" },
        },
        {
          kind: "agent",
          words: "heard you on devbox",
          ended: { kind: "whole" },
        },
      ],
    ]);
    expect([
      (state.body as { kind: string }).kind,
      (hosting.body as { role: string }).role,
      kindOfBody(written.body),
    ]).toEqual(["idle", "builder", "done"]);
    expect([throughHome, onDevbox, atHome]).toEqual([
      [
        ["gate.safety", "yolo", true],
        ["listeners", "on", false],
        ["repository", "", false],
        ["rebuildable.folders", [], false],
        ["rebuildable.freeUnder", 0, false],
        ...programmedAs(false),
      ],
      [
        ["gate.safety", "yolo", true],
        ["listeners", "on", false],
        ["repository", "", false],
        ["rebuildable.folders", [], false],
        ["rebuildable.freeUnder", 0, false],
        ...programmedAs(false),
      ],
      ["gate.safety", "yolo", true],
    ]);
  });

  test("words said right after a start on devbox is answered reach the new Tendy, and words and a stop are answered while Home's next listing of devbox is held back", async () => {
    const pair = await linkedPair("yolo");
    const home = await homeOf(pair.home);
    pair.holdListingsOut();
    let started = false;
    const starting = rpcAnswer(pair.home, "tendies.start", pair.home.app, {
      name: null,
      role: "builder",
      parent: home,
      brief: "",
      machine: "devbox",
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    }).then((answer) => {
      started = true;
      return answer;
    });
    await until(
      () => linesOf(pair.far()),
      (lines) => lines.some((one) => one.parent === home),
    );
    for (let trip = 0; trip < 5; trip += 1)
      await rpc(pair.home, "tendies.list", pair.home.app, {});
    const early = started;
    pair.letListingsOutGo();
    const far = startedBy(await starting)!;
    pair.holdListingsOut();
    const said = await rpc(pair.home, "tendies.say", pair.home.app, {
      tendy: far,
      words: "stock the jam",
      id: sayOf("stock the jam"),
      goes: "now",
      files: [],
      pointed: [],
    });
    const stopped = await rpc(pair.home, "tendies.stop", pair.home.app, {
      tendy: far,
    });
    const rows = await rowsOf(pair.far(), far);
    pair.letListingsOutGo();
    await pair.stop();
    expect([
      early,
      kindOfBody(said.body),
      (stopped.body as { kind: string }).kind,
      rows.some(
        (row) => row.kind === "person" && row.words === "stock the jam",
      ),
    ]).toEqual([false, "done", "stopped", true]);
    expect(pair.reports).toEqual([]);
  });

  test("a start made once on devbox is kept at Home as soon as devbox answers, before Home has listed it, and the same key again starts no second one", async () => {
    const pair = await linkedPair("yolo");
    const home = await homeOf(pair.home);
    const start = (daemon: Daemon) =>
      rpcAnswer(daemon, "tendies.start", daemon.app, {
        name: null,
        role: "builder",
        parent: home,
        brief: "",
        machine: "devbox",
        route: null,
        works: { kind: "garden" },
        once: "the jam shelf",
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      });
    pair.holdListingsOut();
    let answered = false;
    const first = start(pair.home).then((answer) => {
      answered = true;
      return answer;
    });
    const far = await until(
      async () =>
        (await linesOf(pair.far())).find((one) => one.parent === home),
      (one) => one !== undefined,
    );
    await until(
      async () =>
        [...(await stateValuesOf(pair.home)).values()].map((value) =>
          JSON.stringify(value),
        ),
      (values) => values.some((value) => value.includes(far!.id)),
    );
    const early = answered;
    pair.letListingsOutGo();
    const ids = [startedBy(await first), startedBy(await start(pair.home))];
    await pair.stop();
    expect([early, ids]).toEqual([false, [far!.id, far!.id]]);
  });

  test("a line said from a Tendy's row, the composer's own call with no files, reaches a Tendy on devbox as typed on both machines, and its program there hears it as the person's", async () => {
    const pair = await linkedPair("yolo");
    const home = await homeOf(pair.home);
    const far = await startOn(pair.home, home, "devbox", "yolo");
    await listedOn(pair.home, far);
    pair.far().program.play([{ kind: "say", text: "stopping" }]);
    const said = await rpc(pair.home, "tendies.say", pair.home.app, {
      tendy: far,
      words: "stop, and reverse that",
      id: sayOf("stop, and reverse that"),
      goes: "now",
      files: [],
      pointed: [],
    });
    const atHome = await until(
      () => rowsOf(pair.home, far),
      (seen) => seen.some((row) => row.kind === "agent"),
    );
    const onDevbox = await rowsOf(pair.far(), far);
    const heard = pair.far().program.deliveries().at(-1)!.text;
    await pair.stop();
    const typed: TranscriptRow = {
      kind: "person",
      words: "stop, and reverse that",
      id: sayOf("stop, and reverse that"),
      files: [],
      pointed: [],
      how: { kind: "typed", from: "here" },
    };
    expect([
      kindOfBody(said.body),
      atHome[0],
      onDevbox[0],
      heard.endsWith("stop, and reverse that"),
    ]).toEqual(["done", typed, typed, true]);
  });

  test("the whole of a cut tool output of a Tendy on devbox is read through Home in segments to the last byte, never splitting a character, and a row not cut is refused in words", async () => {
    const pair = await linkedPair("yolo");
    const home = await homeOf(pair.home);
    const far = await startOn(pair.home, home, "devbox", "yolo");
    await listedOn(pair.home, far);
    pair.far().program.play([
      {
        kind: "use",
        tool: "read",
        input: { path: "big.log" },
        output: [{ kind: "whole", text: EDGED }],
        outcome: { kind: "done" },
      },
      { kind: "say", text: "read it" },
    ]);
    await rpc(pair.home, "tendies.say", pair.home.app, {
      tendy: far,
      words: "read big.log",
      id: sayOf("read big.log"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      () => rowsOf(pair.home, far),
      (seen) => seen.some((row) => row.kind === "agent"),
    );
    const read = await wholeRead(pair.home, far);
    const refusedRead = await rpc(pair.home, "tendies.whole", pair.home.app, {
      tendy: far,
      row: 0,
      part: "output",
      from: 0,
    });
    await pair.stop();
    expect([read.text === EDGED, read.nexts]).toEqual([
      true,
      [SEGMENT_BYTES - 1, 2 * SEGMENT_BYTES - 1, 3 * SEGMENT_BYTES - 1, null],
    ]);
    expect([refusedRead.status, JSON.stringify(refusedRead.body)]).toEqual([
      400,
      expect.stringContaining("row 0 has no output that was cut"),
    ]);
  });

  test("words said twice under one id through Home reach the Tendy on devbox once, and taking back or steering a message by its id crosses the link and answers from devbox", async () => {
    const pair = await linkedPair("yolo");
    const home = await homeOf(pair.home);
    const far = await startOn(pair.home, home, "devbox", "yolo");
    await listedOn(pair.home, far);
    pair.far().program.play([{ kind: "say", text: "heard you on devbox" }]);
    const twice = await Promise.all(
      [1, 2].map(() =>
        rpc(pair.home, "tendies.say", pair.home.app, {
          tendy: far,
          words: "hello devbox",
          id: sayOf("one send"),
          goes: "now",
          files: [],
          pointed: [],
        }),
      ),
    );
    const rows = await until(
      () => rowsOf(pair.home, far),
      (seen) => seen.some((row) => row.kind === "agent"),
    );
    const taken = (
      await rpc(pair.home, "tendies.withdraw", pair.home.app, {
        tendy: far,
        id: sayOf("never queued"),
      })
    ).body;
    const steered = (
      await rpc(pair.home, "tendies.steer", pair.home.app, {
        tendy: far,
        id: sayOf("never queued"),
      })
    ).body;
    const deliveries = pair
      .far()
      .program.deliveries()
      .map((one) => one.text);
    await pair.stop();
    expect([
      twice.map((one) => kindOfBody(one.body)),
      deliveries,
      rows.filter((row) => row.kind === "person"),
    ]).toEqual([
      ["done", "done"],
      ["hello devbox"],
      [
        {
          kind: "person",
          words: "hello devbox",
          id: sayOf("one send"),
          files: [],
          pointed: [],
          how: { kind: "typed", from: "here" },
        },
      ],
    ]);
    expect([taken, steered]).toEqual([
      {
        kind: "refused",
        refusal: {
          kind: { kind: "invalid" },
          why: "That message is no longer queued; it may have been sent already.",
        },
      },
      {
        kind: "refused",
        refusal: {
          kind: { kind: "invalid" },
          why: "That message is no longer queued; it may have been sent already.",
        },
      },
    ]);
  });

  test("a compaction asked through Home crosses the link and runs on devbox, and hosting through Home reads what devbox's program can do and the commands it lists", async () => {
    const pair = await linkedPair("yolo");
    const home = await homeOf(pair.home);
    const far = await startOn(pair.home, home, "devbox", "yolo");
    await listedOn(pair.home, far);
    type Offered = {
      readonly alive: boolean;
      readonly can: Json;
      readonly commands: readonly Json[];
    };
    const hostingOf = async (): Promise<Offered> =>
      await rpcAnswer(pair.home, "tendies.hosting", pair.home.app, {
        tendy: far,
      });
    await until(hostingOf, (seen) => seen.alive);
    pair.far().program.announce([
      {
        name: "reload",
        description: "Reload the extensions",
        kind: "command",
      },
    ]);
    const offered = await until(hostingOf, (seen) => seen.commands.length > 0);
    const compacted = (
      await rpc(pair.home, "tendies.compact", pair.home.app, { tendy: far })
    ).body;
    const state = (
      await rpc(pair.home, "tendies.state", pair.home.app, { tendy: far })
    ).body;
    const twice = (
      await rpc(pair.home, "tendies.compact", pair.home.app, { tendy: far })
    ).body;
    const compactions = [
      pair.home.program.compactions(),
      pair.far().program.compactions(),
    ];
    await pair.stop();
    expect([offered.can, offered.commands]).toEqual([
      { steer: false, compact: true },
      [
        {
          name: "reload",
          description: "Reload the extensions",
          kind: "command",
        },
      ],
    ]);
    expect([compacted, state, twice, compactions]).toEqual([
      { kind: "done", done: { compacting: far } },
      { kind: "working", verb: "compacting", silentFor: null },
      {
        kind: "refused",
        refusal: {
          kind: { kind: "invalid" },
          why: "Wait for the conversation to settle before compacting it.",
        },
      },
      [0, 1],
    ]);
  });

  test("hosting through Home serves the widgets devbox's program printed and the turn the person stopped there, and tendies.continue through Home carries it on there", async () => {
    const pair = await linkedPair("yolo");
    const home = await homeOf(pair.home);
    const far = await startOn(pair.home, home, "devbox", "yolo");
    await listedOn(pair.home, far);
    type Offered = {
      readonly alive: boolean;
      readonly widgets: readonly Json[];
      readonly continues: boolean;
    };
    const hostingOf = async (): Promise<Offered> =>
      await rpcAnswer(pair.home, "tendies.hosting", pair.home.app, {
        tendy: far,
      });
    await until(hostingOf, (seen) => seen.alive);
    pair.far().program.play([
      {
        kind: "tell",
        event: {
          kind: "widget",
          key: "plan",
          placement: "above",
          lines: ["Plan (1 step)", "○ next build the shelf"],
        },
      },
      { kind: "say", text: "on it" },
      { kind: "pause" },
    ]);
    await rpc(pair.home, "tendies.say", pair.home.app, {
      tendy: far,
      words: "build the shelf",
      id: sayOf("build the shelf"),
      goes: "now",
      files: [],
      pointed: [],
    });
    const shown = await until(hostingOf, (seen) => seen.widgets.length > 0);
    await rpc(pair.home, "tendies.stop", pair.home.app, { tendy: far });
    const offered = await until(hostingOf, (seen) => seen.continues);
    pair.far().program.play([{ kind: "say", text: "carrying on" }]);
    const carried = (
      await rpc(pair.home, "tendies.continue", pair.home.app, { tendy: far })
    ).body;
    const after = await until(hostingOf, (seen) => !seen.continues);
    const deliveries = await until(
      async () =>
        pair
          .far()
          .program.deliveries()
          .map((one) => one.text),
      (seen) => seen.length === 2,
    );
    const again = (
      await rpc(pair.home, "tendies.continue", pair.home.app, { tendy: far })
    ).body;
    const homes = [pair.home.program.deliveries().length];
    await pair.stop();
    expect([
      shown.widgets,
      shown.continues,
      offered.continues,
      after.continues,
    ]).toEqual([
      [
        {
          key: "plan",
          placement: "above",
          lines: ["Plan (1 step)", "○ next build the shelf"],
        },
      ],
      false,
      true,
      false,
    ]);
    expect([carried, deliveries, kindOfBody(again), homes]).toEqual([
      { kind: "done", done: { continued: far } },
      ["build the shelf", "Continue the interrupted work."],
      "refused invalid",
      [0],
    ]);
  });

  test("a Tendy's draft on devbox is read and kept through Home, and what the person sent is read from there", async () => {
    const pair = await linkedPair("yolo");
    const home = await homeOf(pair.home);
    const far = await startOn(pair.home, home, "devbox", "yolo");
    await listedOn(pair.home, far);
    pair.far().program.play([{ kind: "say", text: "heard you on devbox" }]);
    await rpc(pair.home, "tendies.say", pair.home.app, {
      tendy: far,
      words: "hello devbox",
      id: sayOf("hello devbox"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      () => rowsOf(pair.home, far),
      (seen) => seen.some((row) => row.kind === "agent"),
    );
    const kept = (
      await rpc(pair.home, "tendies.keepDraft", pair.home.app, {
        tendy: far,
        draft: "and then the jam",
      })
    ).body;
    const held = await rpcAnswer(
      pair.home,
      "tendies.heldDraft",
      pair.home.app,
      {
        tendy: far,
      },
    );
    const replace = (version: string, draft: string) =>
      rpcAnswer(pair.home, "tendies.replaceDraft", pair.home.app, {
        tendy: far,
        version,
        draft,
      });
    const honey = await replace(held.version, "and then the honey");
    const replaced = [
      held,
      await replace("not what is kept", "lost"),
      honey,
      ...(await Promise.all([
        replace(honey.version, "one screen"),
        replace(honey.version, "another screen"),
      ])),
    ].map(({ draft }) => draft);
    const throughHome = (
      await rpc(pair.home, "tendies.draft", pair.home.app, { tendy: far })
    ).body;
    const onDevbox = (
      await rpc(pair.far(), "tendies.draft", pair.far().app, { tendy: far })
    ).body;
    const sent = (
      await rpc(pair.home, "tendies.sent", pair.home.app, { tendy: far })
    ).body;
    await pair.stop();
    expect([kept, replaced, throughHome, onDevbox, sent]).toEqual([
      { kept: far },
      [
        "and then the jam",
        "and then the honey",
        "and then the honey",
        "one screen",
        "one screen",
      ],
      "one screen",
      "one screen",
      ["hello devbox"],
    ]);
  });
  test("mail from a Builder on Home reaches the Builder on devbox as mail from it", async () => {
    const pair = await linkedPair("yolo");
    const home = await homeOf(pair.home);
    const near = await startOn(pair.home, home, "local", "yolo");
    const far = await startOn(pair.home, home, "devbox", "yolo");
    await listedOn(pair.home, far);
    const nearName = await nameOn(pair.home, near);
    const mailed = await rpc(
      pair.home,
      "tools.call",
      tendyToken(pair.home, 0),
      { call: "crew.mail", input: { to: far, body: "the shelf is ready" } },
    );
    const delivered = await until(
      async () =>
        pair
          .far()
          .program.deliveries()
          .map((one) => one.text),
      (texts) => texts.length > 0,
    );
    await pair.stop();
    expect([mailed.body, delivered]).toEqual([
      { kind: "done", done: { mailed: far } },
      [
        `Mail from ${nearName}, another Tendy in Home; if you will not do what it asks, tell ${nearName} so with \`messages.mail\`:\n\nthe shelf is ready`,
      ],
    ]);
  });

  test("a Tendy on Home with a Tendy under it on devbox is not ended; ended through Home, the far one reads gone and leaves the list", async () => {
    const code = await scratch();
    await cp(ACCEPTANCE, code, { recursive: true });
    await cp(GARDEN_TOOL, `${code}/toolkits/garden`, { recursive: true });
    const pair = await linkedPairOn(
      code,
      (under) => realBuild(`${under}/builds`, SDK),
      FAKE_REPO,
      "yolo",
      "dialing",
    );
    const home = await homeOf(pair.home);
    const lead = await startOn(pair.home, home, "local", "yolo");
    const far = await startOn(pair.home, lead, "devbox", "yolo");
    await listedOn(pair.home, far);
    const [leadName, farName] = [
      await nameOn(pair.home, lead),
      await nameOn(pair.home, far),
    ];
    const kept = await rpc(pair.home, "tendies.end", pair.home.app, {
      tendy: lead,
      why: "done",
    });
    const ended = await rpc(pair.home, "tendies.end", pair.home.app, {
      tendy: far,
      why: "done",
    });
    const later = await rpc(pair.home, "tendies.say", pair.home.app, {
      tendy: far,
      words: "still there?",
      id: sayOf("still there?"),
      goes: "now",
      files: [],
      pointed: [],
    });
    const lines = await until(
      () => linesOf(pair.home),
      (seen) => !seen.some((one) => one.id === far),
    );
    const afterList = await rpc(pair.home, "tendies.say", pair.home.app, {
      tendy: far,
      words: "still there?",
      id: sayOf("still there?"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await pair.stop();
    expect([kindOfBody(kept.body), whyOfBody(kept.body)]).toEqual([
      "refused invalid",
      `${leadName} has Tendies under it that have not ended: ${farName}`,
    ]);
    expect([
      kindOfBody(ended.body),
      kindOfBody(later.body),
      kindOfBody(afterList.body),
      lines.map((one) => one.id),
    ]).toEqual(["done", "refused gone", "refused gone", [home, lead]]);
  });

  test("the person's end of a Tendy on devbox, through Home, is kept on devbox in the person's hand, the hand devbox's own ended hooks read", async () => {
    const pair = await linkedPair("yolo");
    const home = await homeOf(pair.home);
    const far = await startOn(pair.home, home, "devbox", "yolo");
    await listedOn(pair.home, far);
    await rpc(pair.home, "tendies.end", pair.home.app, {
      tendy: far,
      why: "leave it alone",
    });
    const archived = await until(
      async () =>
        (await rpc(pair.far(), "tendies.archived", pair.far().app, {}))
          .body as readonly {
          readonly id: string;
          readonly endedBy: unknown;
        }[],
      (lines) => lines.some((one) => one.id === far),
    );
    await pair.stop();
    expect(
      archived.filter((one) => one.id === far).map((one) => one.endedBy),
    ).toEqual([{ kind: "person" }]);
  });

  test("a Tendy on devbox has its board changed through Home and kept on devbox, and once ended, refused as ended", async () => {
    const pair = await linkedPair("yolo");
    const home = await homeOf(pair.home);
    const far = await startOn(pair.home, home, "devbox", "yolo");
    await listedOn(pair.home, far);
    const name = await nameOn(pair.home, far);
    const board = { kind: "tendy", tendy: far };
    const live = await rpc(pair.home, "boards.lock", pair.home.app, { board });
    await rpc(pair.home, "tendies.end", pair.home.app, {
      tendy: far,
      why: "done",
    });
    await until(
      () => linesOf(pair.home),
      (seen) => !seen.some((one) => one.id === far),
    );
    const ended = await rpc(pair.home, "boards.discard", pair.home.app, {
      board,
    });
    await pair.stop();
    expect([live.body, ended.body]).toEqual([
      { kind: "changed" },
      { error: { kind: "gone", why: `${name} has ended on devbox` } },
    ]);
  });

  test("with devbox's daemon gone, a verb on its Tendy that is never kept answers the machine refusal naming devbox and the procedure, a read of it answers 503 as a machine that did not answer, and Home still lists it", async () => {
    const pair = await linkedPair("yolo");
    const home = await homeOf(pair.home);
    const far = await startOn(pair.home, home, "devbox", "yolo");
    await listedOn(pair.home, far);
    await pair.stopFar();
    await until(
      async () =>
        await rpcAnswer(pair.home, "machines.links", pair.home.app, {}),
      (seen) => seen[0]?.link.kind !== "connected",
    );
    const stopped = await rpcAnswer(pair.home, "tendies.stop", pair.home.app, {
      tendy: far,
    });
    const hosting = await rpc(pair.home, "tendies.hosting", pair.home.app, {
      tendy: far,
    });
    const lines = await linesOf(pair.home);
    const waiting = (await firstData(pair.home)).data.waiting;
    await pair.home.stop();
    const fault =
      stopped.kind === "refused" && stopped.refusal.kind.kind === "machine"
        ? stopped.refusal.kind.fault
        : null;
    expect([
      fault?.id,
      fault?.procedure,
      lines.map((one) => one.id),
      waiting,
    ]).toEqual(["devbox", "tendies.stop", [home, far], []]);
    expect([hosting.status, hosting.body]).toEqual([
      503,
      {
        error: {
          kind: "machine",
          why: "the link to devbox is down, so it got no answer",
        },
      },
    ]);
  });

  test("a start naming a machine Home does not link is refused naming it and the closest, and nothing is started", async () => {
    const pair = await linkedPair("yolo");
    const home = await homeOf(pair.home);
    const answer = (
      await rpc(pair.home, "tendies.start", pair.home.app, {
        name: null,
        role: "builder",
        parent: home,
        brief: "",
        machine: "devbx",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      })
    ).body;
    const launches = pair.far().program.launches().length;
    await pair.stop();
    expect(answer).toEqual({
      kind: "refused",
      refusal: {
        kind: { kind: "unknown", closest: ["devbox", "local"] },
        why: "Tend links no machine devbx, so no Tendy is started there",
      },
    });
    expect(launches).toBe(0);
  });
});

describe("a linked daemon's own socket shows Home's Tendies and reaches them", () => {
  const homeAndFar = async (
    pair: Pair,
  ): Promise<{
    readonly home: TendyId;
    readonly near: TendyId;
    readonly far: TendyId;
  }> => {
    const home = await homeOf(pair.home);
    const near = await startOn(pair.home, home, "local", "yolo");
    const far = await startOn(pair.home, home, "devbox", "yolo");
    await listedOn(pair.far(), near);
    return { home, near, far };
  };

  test("the data on each socket names its own machine first and then the other with the link's state: connected, not connected since a time once cut, and connected again once mended", async () => {
    const pair = await linkedPair("yolo");
    const machinesOn = async (daemon: Daemon): Promise<Data["machines"]> =>
      (await firstData(daemon)).data.machines;
    const kindsOn = async (daemon: Daemon): Promise<readonly string[]> =>
      (await machinesOn(daemon)).map((one) => one.kind);
    const linked = [await machinesOn(pair.home), await machinesOn(pair.far())];
    await pair.cut();
    const cut = [
      await leapedUntil(
        pair.clock,
        () => machinesOn(pair.home),
        (seen) => seen[1]?.kind === "notConnected",
      ),
      await leapedUntil(
        pair.clock,
        () => machinesOn(pair.far()),
        (seen) => seen[1]?.kind === "notConnected",
      ),
    ];
    pair.mend();
    const mended = [
      await leapedUntil(
        pair.clock,
        () => kindsOn(pair.home),
        (seen) => seen[1] === "connected",
      ),
      await leapedUntil(
        pair.clock,
        () => kindsOn(pair.far()),
        (seen) => seen[1] === "connected",
      ),
    ];
    await pair.stop();
    expect(linked).toEqual([
      [
        {
          kind: "here",
          machine: "local",
          newHome: { kind: "runs", machine: "local" },
          unreached: null,
        },
        { kind: "connected", machine: "devbox" },
      ],
      [
        {
          kind: "here",
          machine: "devbox",
          newHome: { kind: "runs", machine: "local" },
          unreached: null,
        },
        { kind: "connected", machine: "local" },
      ],
    ]);
    expect(
      cut.map((machines) =>
        machines.map((one) => [
          one.kind,
          one.machine,
          one.kind === "notConnected" && one.lastConnected !== null,
        ]),
      ),
    ).toEqual([
      [
        ["here", "local", false],
        ["notConnected", "devbox", true],
      ],
      [
        ["here", "devbox", false],
        ["notConnected", "local", true],
      ],
    ]);
    expect(mended).toEqual([
      ["here", "connected"],
      ["here", "connected"],
    ]);
  });

  test("each daemon restarted while the link is cut shows the other as last heard at the same time as before the restart", async () => {
    const pair = await linkedPair("yolo");
    const machinesOn = async (daemon: Daemon): Promise<Data["machines"]> =>
      (await firstData(daemon)).data.machines;
    await pair.cut();
    const before = [
      await leapedUntil(
        pair.clock,
        () => machinesOn(pair.home),
        (seen) => seen[1]?.kind === "notConnected",
      ),
      await leapedUntil(
        pair.clock,
        () => machinesOn(pair.far()),
        (seen) => seen[1]?.kind === "notConnected",
      ),
    ];
    const farAfter = await machinesOn(await pair.restartFar());
    const after = [await machinesOn(await pair.restartHome()), farAfter];
    await pair.stop();
    expect(
      before.map(
        (machines) =>
          machines[1]?.kind === "notConnected" &&
          machines[1].lastConnected !== null,
      ),
    ).toEqual([true, true]);
    const heard = (machines: Data["machines"]) =>
      machines.map((one) => [
        one.kind,
        one.machine,
        one.kind === "notConnected" ? one.lastConnected : null,
      ]);
    expect(after.map(heard)).toEqual(before.map(heard));
    expect(pair.reports).toEqual([]);
  });

  test("tendies.list and the data stream on devbox, with devbox's own credential, show a Tendy at Home as living at Home, beside devbox's own", async () => {
    const pair = await linkedPair("yolo");
    const { home, near, far } = await homeAndFar(pair);
    const lines = await linesOf(pair.far());
    const { data } = await firstData(pair.far());
    await pair.stop();
    expect(
      lines
        .filter((one) => one.parent !== null)
        .map((one) => [one.id, one.parent, one.machine, String(one.role)]),
    ).toEqual([
      [far, home, "devbox", "builder"],
      [near, home, "local", "builder"],
    ]);
    expect(
      data.tendies
        .filter((one) => one.parent !== null)
        .map((one) => [one.id, one.machine]),
    ).toEqual([
      [far, "devbox"],
      [near, "local"],
    ]);
    expect(pair.reports).toEqual([]);
  });

  test("a Tendy at Home that left a result shows it on devbox, its whole line as Home lists it", async () => {
    const code = await scratch();
    await cp(ACCEPTANCE, code, { recursive: true });
    await writeFile(`${code}/toolkits/leave.ts`, LEAVE_TOOL);
    const builder = await readFile(`${code}/roles/builder.ts`, "utf8");
    await writeFile(
      `${code}/roles/builder.ts`,
      builder.replace(
        `"shelf.put"`,
        `"shelf.put", "leave.result", "leave.name"`,
      ),
    );
    const pair = await linkedPairOn(
      code,
      (under) => realBuild(`${under}/builds`, SDK),
      FAKE_REPO,
      "yolo",
      "dialing",
    );
    const { near } = await homeAndFar(pair);
    await rpc(pair.home, "tools.call", tendyToken(pair.home, 0), {
      call: "leave.result",
      input: {},
    });
    const onDevbox = await until(
      async () => (await linesOf(pair.far())).find((one) => one.id === near),
      (line) => line?.result !== null,
    );
    const atHome = (await linesOf(pair.home)).find((one) => one.id === near);
    await pair.stop();
    expect(onDevbox?.result?.outcome).toBe("landed");
    expect(onDevbox).toEqual(atHome);
  });

  test("a Tendy at Home that said where it stands shows that standing on devbox's data, with the time Home's daemon set it", async () => {
    const code = await scratch();
    await cp(ACCEPTANCE, code, { recursive: true });
    await writeFile(`${code}/toolkits/leave.ts`, LEAVE_TOOL);
    const builder = await readFile(`${code}/roles/builder.ts`, "utf8");
    await writeFile(
      `${code}/roles/builder.ts`,
      builder.replace(`"shelf.put"`, `"shelf.put", "leave.stand"`),
    );
    const pair = await linkedPairOn(
      code,
      (under) => realBuild(`${under}/builds`, SDK),
      FAKE_REPO,
      "yolo",
      "dialing",
    );
    const { near } = await homeAndFar(pair);
    await rpc(pair.home, "tools.call", tendyToken(pair.home, 0), {
      call: "leave.stand",
      input: {},
    });
    const standingOn = async (daemon: Daemon) =>
      (await firstData(daemon)).data.tendies.find((one) => one.id === near)
        ?.standing;
    const onDevbox = await until(
      () => standingOn(pair.far()),
      (seen) => seen?.kind === "set",
    );
    const atHome = await standingOn(pair.home);
    await pair.stop();
    expect([onDevbox?.kind === "set" ? onDevbox.line : null, onDevbox]).toEqual(
      ["Tests pass; the pull request is open.", atHome],
    );
  });

  test("words said on devbox to a Tendy at Home reach it in the person's hand, and its state and transcript are read on devbox", async () => {
    const pair = await linkedPair("yolo");
    const { near } = await homeAndFar(pair);
    pair.home.program.play([{ kind: "say", text: "heard you at Home" }]);
    const said = await rpc(pair.far(), "tendies.say", pair.far().app, {
      tendy: near,
      words: "hello from devbox",
      id: sayOf("hello from devbox"),
      goes: "now",
      files: [],
      pointed: [],
    });
    const rows = await until(
      () => rowsOf(pair.far(), near),
      (seen) => seen.some((row) => row.kind === "agent"),
    );
    const state = await pair.clock.until(
      LEAP_BUDGET * LEAP_MS,
      () => rpc(pair.far(), "tendies.state", pair.far().app, { tendy: near }),
      (seen) => (seen.body as { kind: string }).kind === "idle",
    );
    const atHome = await rowsOf(pair.home, near);
    await pair.stop();
    expect([
      kindOfBody(said.body),
      rows,
      (state.body as { kind: string }).kind,
    ]).toEqual([
      "done",
      [
        {
          kind: "person",
          words: "hello from devbox",
          id: sayOf("hello from devbox"),
          files: [],
          pointed: [],
          how: { kind: "typed", from: "linked" },
        },
        { kind: "agent", words: "heard you at Home", ended: { kind: "whole" } },
      ],
      "idle",
    ]);
    expect(atHome).toEqual(rows);
  });

  test("a setting written on devbox for a Tendy on devbox lands in devbox's store and not Home's, and Home lists it from devbox", async () => {
    const pair = await linkedPair("yolo");
    const { far } = await homeAndFar(pair);
    const written = await rpc(pair.far(), "settings.write", pair.far().app, {
      tendy: far,
      id: "gate.safety",
      path: [],
      value: "yolo",
      typed: "let every call through",
    });
    const atHome = listedOf(
      (await rpc(pair.home, "tendies.settings", pair.home.app, { tendy: far }))
        .body,
    );
    const kept = [await partsOf(pair.home), await partsOf(pair.far())].map(
      (one) => one.includes(partKey(["settings", "gardens", far])),
    );
    await pair.stop();
    expect([kindOfBody(written.body), atHome, kept]).toEqual([
      "done",
      [
        ["gate.safety", "yolo", true],
        ["listeners", "on", false],
        ["repository", "", false],
        ["rebuildable.folders", [], false],
        ["rebuildable.freeUnder", 0, false],
        ...programmedAs(false),
      ],
      [false, true],
    ]);
  });

  test("with Home's daemon gone, devbox still lists Home's Tendies, and words to one wait for the link to Home", async () => {
    const pair = await linkedPair("yolo");
    const { near } = await homeAndFar(pair);
    await pair.home.stop();
    const lines = await linesOf(pair.far());
    const said = await rpc(pair.far(), "tendies.say", pair.far().app, {
      tendy: near,
      words: "still there?",
      id: sayOf("still there?"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await pair.stopFar();
    expect([
      lines.find((one) => one.id === near)?.machine,
      said.status,
      (said.body as { readonly waits: { readonly machine: string } }).waits
        .machine,
    ]).toEqual(["local", 202, "local"]);
  });
});

describe("Always allow on a Safety ask keeps the person's decision at Home, and on the computer the person sits at while Home runs on another machine", () => {
  const pairWith = async (homeOn: "dialing" | "devbox") =>
    linkedPairOn(
      await rulesCode(),
      (under) => realBuild(`${under}/builds`, SDK),
      FAKE_REPO,
      "reviewing",
      homeOn,
    );

  const refusedOnFar = async () => {
    const pair = await pairWith("dialing");
    const { far, token } = await farBuilder(pair, "reviewing");
    const { refused, card } = await jamRefused(pair.far(), far, pair.home);
    return { pair, far, token, refused, ask: card.id };
  };

  const refusedHere = async () => {
    const pair = await pairWith("devbox");
    const near = await startOn(
      pair.home,
      await homeOf(pair.home),
      "local",
      "reviewing",
    );
    const token = tendyToken(pair.home, 0);
    const { card } = await jamRefused(pair.home, near, pair.home);
    return { pair, token, ask: card.id };
  };

  const decisionsAt = async (daemon: Daemon): Promise<Json> =>
    listedOf((await rpc(daemon, "settings.list", daemon.app, {})).body).find(
      ([id]) => id === "safety-rules.decisions",
    )?.[1] ?? null;

  test("pressed at Home, the decision is written in Home's settings, the call runs once now, and the far machine's gate then allows the same call without a review", async () => {
    const { pair, token, refused, ask } = await refusedOnFar();
    const answered = await rpc(pair.home, "asks.answer", pair.home.app, {
      ask,
      version: 1,
      replies: [{ kind: "picked", labels: ["Always allow"], words: "" }],
    });
    const kept = await decisionsAt(pair.home);
    const once = (
      await rpc(pair.far(), "tools.call", token, {
        call: "shelf.put",
        input: { item: "jam" },
      })
    ).body;
    const again = (
      await rpc(pair.far(), "tools.call", token, {
        call: "shelf.put",
        input: { item: "jam" },
      })
    ).body;
    const checks = pair
      .far()
      .program.deliveries()
      .filter((one) => RULES_CHECK.test(one.text)).length;
    await pair.stop();
    expect([kindOfBody(refused), answered.status]).toEqual([
      "refused denied",
      200,
    ]);
    expect(
      (kept as readonly { readonly grants: Json }[]).map((one) => one.grants),
    ).toEqual([
      { kind: "allow", on: "tool", pattern: 'shelf.put {"item":"jam"}' },
    ]);
    expect([once, again, checks]).toEqual([
      { kind: "done", done: { items: ["jam"] } },
      { kind: "done", done: { items: ["jam", "jam"] } },
      1,
    ]);
  });

  const patternsOf = (decisions: Json): readonly Json[] =>
    Array.isArray(decisions)
      ? decisions.map(
          (one) =>
            (one as { readonly grants: { readonly pattern: Json } }).grants
              .pattern,
        )
      : [];

  const alwaysAllow = (daemon: Daemon, ask: string) =>
    rpc(daemon, "asks.answer", daemon.app, {
      ask,
      version: 1,
      replies: [{ kind: "picked", labels: ["Always allow"], words: "" }],
    });

  const keptHere = async (daemon: Daemon): Promise<Json> =>
    listedOf(
      (await rpc(daemon, "settings.listHere", daemon.app, {})).body,
    ).find(([id]) => id === "safety-rules.decisions")?.[1] ?? null;

  const checksOn = (daemon: Daemon): number =>
    daemon.program.deliveries().filter((one) => RULES_CHECK.test(one.text))
      .length;

  test("with Home on the far machine, Always allow here is kept here and lets the call through in every garden here, and Home and its machine go on as they were", async () => {
    const { pair, token, ask } = await refusedHere();
    const root = await homeOf(pair.home);
    const card = (await firstData(pair.home)).data.asks.find(
      (one) => one.id === ask,
    )!;
    const answered = await alwaysAllow(pair.home, ask);
    const jam = { call: "shelf.put", input: { item: "jam" } };
    const first = (await rpc(pair.home, "tools.call", token, jam)).body;
    const again = (await rpc(pair.home, "tools.call", token, jam)).body;
    const launched = pair.home.program.launches().length;
    await startOn(pair.home, root, "local", "reviewing");
    const beside = (
      await rpc(pair.home, "tools.call", tendyToken(pair.home, launched), jam)
    ).body;
    const reviewed = checksOn(pair.home);
    const kept = [await keptHere(pair.home), await decisionsAt(pair.far())];
    await rpc(pair.home, "settings.changeHere", pair.home.app, {
      id: "safety-rules.decisions",
      value: null,
      was: kept[0]!,
    });
    const asked = arrived(pair.home, "tools.call", token, jam);
    await until(
      async () => checksOn(pair.home),
      (count) => count > reviewed,
    );
    await pair.stop();
    await (await asked).answer.catch(() => null);
    expect(JSON.stringify(card)).toContain(
      "Safety allows this exact call from now on in the gardens on this computer, as your decision in Settings › Safety and permissions › On this computer, where you can remove it",
    );
    expect(answered.status).toBe(200);
    expect([first, again, beside].map(kindOfBody)).toEqual([
      "done",
      "done",
      "done",
    ]);
    expect(kept.map(patternsOf)).toEqual([['shelf.put {"item":"jam"}'], []]);
    expect(reviewed).toBe(1);
  });

  test("with Home on the far machine, what Home allows is reviewed here and not there, and what Home refuses is refused here too", async () => {
    const pair = await pairWith("devbox");
    const root = await homeOf(pair.home);
    await startOn(pair.home, root, "local", "reviewing");
    await startOn(pair.home, root, "devbox", "reviewing");
    await rpc(pair.far(), "settings.write", pair.far().app, {
      tendy: root,
      id: "safety-rules.rules",
      path: [],
      value: [
        { kind: "tool", tier: "allow", pattern: "shelf.put*" },
        { kind: "tool", tier: "denyAbsolute", pattern: "shelf.peek*" },
      ],
    });
    const uncounted = await until(
      async () =>
        (await rpcAnswer(pair.home, "settings.listHere", pair.home.app, {}))
          .find((one) => one.setting.id === "safety-rules.rules")
          ?.items?.map((one) => one.value) ?? [],
      (items) => items.length > 0,
    );
    const peek = async (daemon: Daemon) =>
      kindOfBody(
        (
          await rpc(daemon, "tools.call", tendyToken(daemon, 0), {
            call: "shelf.peek",
            input: {},
          })
        ).body,
      );
    const jam = { call: "shelf.put", input: { item: "jam" } };
    const toldThere = (
      await rpcAnswer(pair.far(), "settings.listOn", pair.far().app, {
        machine: "local",
      })
    ).find((one) => one.setting.id === "safety-rules.rules");
    const peeked = await peek(pair.home);
    const there = kindOfBody(
      (await rpc(pair.far(), "tools.call", tendyToken(pair.far(), 0), jam))
        .body,
    );
    const asked = arrived(
      pair.home,
      "tools.call",
      tendyToken(pair.home, 0),
      jam,
    );
    const reviewed = await until(
      async () => checksOn(pair.home),
      (count) => count > 0,
    );
    await pair.stop();
    await (await asked).answer.catch(() => null);
    expect([peeked, there, checksOn(pair.far()), reviewed]).toEqual([
      "refused denied",
      "done",
      0,
      1,
    ]);
    expect(toldThere?.passes).toBe(root);
    expect(uncounted).toEqual([
      { kind: "tool", tier: "allow", pattern: "shelf.put*" },
    ]);
  });

  const lostByBoth = async (pair: Severable): Promise<void> => {
    await cutOff(pair);
    const far = pair.far();
    const lost = await until(
      async () =>
        (await rpcAnswer(far, "machines.links", far.app, {})).every(
          (one) => one.link.kind !== "connected",
        ),
      (gone) => gone,
    );
    expect(lost).toBe(true);
    pair.clock.leap(PING_WAIT_MS);
  };

  test("with the link to Home's machine silent between the check and the send, Always allow on the far machine is refused saying Home's machine stopped answering so it may not have been kept, nothing waits to be sent, and Home never keeps it", async () => {
    const { pair, ask } = await refusedOnFar();
    pair.silence();
    const answering = await arrived(pair.far(), "asks.answer", pair.far().app, {
      ask,
      version: 1,
      replies: [{ kind: "picked", labels: ["Always allow"], words: "" }],
    });
    await leapedFor(pair.clock, QUIET_MS);
    await lostByBoth(pair);
    const always = await answering.answer;
    const waiting = (await firstData(pair.far())).data.waiting;
    pair.mend();
    await leapedFor(pair.clock, QUIET_MS);
    const kept = await decisionsAt(pair.home);
    await pair.stop();
    expect(
      (always.body as { readonly error: { readonly why: string } }).error.why,
    ).toBe(STOPPED_ANSWERING);
    expect([waiting, patternsOf(kept)]).toEqual([[], []]);
  });

  test("settings.add takes only Always allow's decisions: on the model ladders and on Home's rules it is refused in words that say what it is for, at Home and from the far machine across the link", async () => {
    const pair = await linkedPairOn(
      await rulesCode(),
      (under) => realBuild(`${under}/builds`, SDK),
      FAKE_REPO,
      "reviewing",
      "dialing",
    );
    const home = await homeOf(pair.home);
    const adds: readonly (readonly [string, Json])[] = [
      [
        "models.ladders",
        {
          name: "spare",
          rungs: [],
          onWarning: "stay",
          returnOnReset: true,
          onRefusal: null,
          serves: ["rest"],
        },
      ],
      [
        "safety-rules.rules",
        { kind: "tool", tier: "allow", pattern: "shelf.*" },
      ],
    ];
    const whys: string[] = [];
    for (const daemon of [pair.home, pair.far()])
      for (const [id, item] of adds)
        whys.push(
          whyOfBody(
            (
              await rpc(daemon, "settings.add", daemon.app, {
                tendy: home,
                id,
                item,
              })
            ).body,
          ),
        );
    await pair.stop();
    expect(whys).toEqual(
      [...adds, ...adds].map(
        ([id]) =>
          `settings.add only adds a decision the person's Always allow made to safety-rules.decisions, so it adds nothing to ${id}: change that setting with settings.write`,
      ),
    );
  });

  test("with Home's machine out of reach, and after the far machine's daemon starts again with Home still unheard, the far machine's gate still allows without a review a call Home's rules allow and the call Home's kept decision allows", async () => {
    const { pair, far, token, ask } = await refusedOnFar();
    await rpc(pair.home, "asks.answer", pair.home.app, {
      ask,
      version: 1,
      replies: [{ kind: "picked", labels: ["Always allow"], words: "" }],
    });
    await rpc(pair.home, "settings.write", pair.home.app, {
      tendy: await homeOf(pair.home),
      id: "safety-rules.rules",
      path: [],
      value: [{ kind: "tool", tier: "allow", pattern: "shelf.peek*" }],
    });
    const rulesAt = async (daemon: Daemon): Promise<Json> =>
      listedOf((await rpc(daemon, "settings.list", daemon.app, {})).body).find(
        ([id]) => id === "safety-rules.rules",
      )?.[1] ?? null;
    await until(
      async () => ({
        rules: await rulesAt(pair.far()),
        decisions: await decisionsAt(pair.far()),
      }),
      (heard) =>
        Array.isArray(heard.rules) &&
        heard.rules.length === 1 &&
        patternsOf(heard.decisions).length === 1,
    );
    await cutOff(pair);
    await until(
      async () =>
        (
          await rpcAnswer(pair.far(), "machines.links", pair.far().app, {})
        ).every((one) => one.link.kind !== "connected"),
      (gone) => gone,
    );
    const callsOn = async (
      daemon: Daemon,
      key: string,
    ): Promise<readonly Json[]> => [
      (await rpc(daemon, "tools.call", key, { call: "shelf.peek", input: {} }))
        .body,
      (
        await rpc(daemon, "tools.call", key, {
          call: "shelf.put",
          input: { item: "jam" },
        })
      ).body,
    ];
    const checksOn = (daemon: Daemon): number =>
      daemon.program.deliveries().filter((one) => RULES_CHECK.test(one.text))
        .length;
    const cut = await callsOn(pair.far(), token);
    const before = checksOn(pair.far());
    const restarted = await pair.restartFar();
    restarted.program.play([{ kind: "say", text: "on it" }]);
    await rpc(restarted, "tendies.say", restarted.app, {
      tendy: far,
      words: "stock the shelf",
      id: sayOf("stock the shelf"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      async () => restarted.program.launches().length,
      (count) => count > 0,
    );
    const again = await callsOn(restarted, tendyToken(restarted, 0));
    const allowedChecks = checksOn(restarted);
    const pickles = await arrived(
      restarted,
      "tools.call",
      tendyToken(restarted, 0),
      { call: "shelf.put", input: { item: "pickles" } },
    );
    const answered = pickles.answer.catch(() => null);
    const reviewed = await leapedUntil(
      pair.clock,
      async () => checksOn(restarted),
      (count) => count > allowedChecks,
    );
    const checks = [before, allowedChecks, reviewed];
    await pair.stop();
    await answered;
    expect(cut).toEqual([
      { kind: "done", done: { items: [] } },
      { kind: "done", done: { items: ["jam"] } },
    ]);
    expect(again).toEqual([
      { kind: "done", done: { items: ["jam"] } },
      { kind: "done", done: { items: ["jam", "jam"] } },
    ]);
    expect(checks).toEqual([1, 0, 1]);
  });

  test("with Home's machine out of reach, Always allow on the far machine is refused saying so and that Allow once still works, nothing is kept to write later, and Allow once lets the call run", async () => {
    const { pair, token, ask } = await refusedOnFar();
    const far = pair.far();
    await cutOff(pair);
    await until(
      async () =>
        (await rpcAnswer(far, "machines.links", far.app, {})).every(
          (one) => one.link.kind !== "connected",
        ),
      (gone) => gone,
    );
    const always = await alwaysAllow(far, ask);
    const waiting = (await firstData(far)).data.waiting;
    const once = await rpc(far, "asks.answer", far.app, {
      ask,
      version: 1,
      replies: [{ kind: "picked", labels: ["Allow once"], words: "" }],
    });
    const put = (
      await rpc(far, "tools.call", token, {
        call: "shelf.put",
        input: { item: "jam" },
      })
    ).body;
    await pair.stop();
    expect(
      (always.body as { readonly error: { readonly why: string } }).error.why,
    ).toBe(
      "Home's machine cannot be reached now, so Always allow was not kept. Allow once still lets this call run.",
    );
    expect([waiting, once.status, put]).toEqual([
      [],
      200,
      { kind: "done", done: { items: ["jam"] } },
    ]);
  });

  const refusedAtHome = async () => {
    const pair = await pairWith("devbox");
    const { far, token } = await farBuilder(pair, "reviewing");
    const { card } = await jamRefused(pair.far(), far, pair.home);
    return { pair, token, ask: card.id };
  };

  test("for a Tendy on Home's own machine, Always allow adds only its decision to the list Home holds by then, and a decision removed at Home stays removed", async () => {
    const { pair, ask } = await refusedAtHome();
    const far = pair.far();
    const root = await homeOf(far);
    const [peek, pickles, honey] = [
      "shelf.peek {}",
      'shelf.put {"item":"pickles"}',
      'shelf.put {"item":"honey"}',
    ].map((pattern): Json => ({
      says: `Always allow ${pattern}`,
      grants: { kind: "allow", on: "tool", pattern },
      role: null,
      until: { kind: "never" },
    }));
    const keeps = (value: readonly Json[]) =>
      rpc(far, "settings.write", far.app, {
        tendy: root,
        id: "safety-rules.decisions",
        path: [],
        value: [...value],
      });
    await keeps([peek!, pickles!]);
    await until(
      () => decisionsAt(pair.home),
      (seen) => patternsOf(seen).length === 2,
    );
    pair.holdListingsOut();
    await keeps([pickles!, honey!]);
    const answering = alwaysAllow(pair.home, ask);
    const kept = await until(
      () => decisionsAt(far),
      (seen) => patternsOf(seen).length === 3,
    );
    pair.letListingsOutGo();
    const answered = await answering;
    const here = await keptHere(pair.home);
    await pair.stop();
    expect(answered.status).toBe(200);
    expect(patternsOf(kept)).toEqual([
      'shelf.put {"item":"pickles"}',
      'shelf.put {"item":"honey"}',
      'shelf.put {"item":"jam"}',
    ]);
    expect(patternsOf(here)).toEqual([]);
  });

  test("for a Tendy on Home's own machine, with the reply lost after Home kept the decision, Always allow waits to be sent again, and Home holds the decision once", async () => {
    const { pair, token, ask } = await refusedAtHome();
    await bothRead(pair);
    const lost = pair.dropReplyTo("asks.answer");
    const answering = alwaysAllow(pair.home, ask);
    await until(
      () => decisionsAt(pair.far()),
      (seen) => patternsOf(seen).length === 1,
    );
    await pair.clock.passes(QUIET_MS);
    await lostByBoth(pair);
    const always = await answering;
    const waitingNow = async () =>
      (await firstData(pair.home)).data.waiting.length;
    const waited = await waitingNow();
    pair.mend();
    const left = await leapedUntil(
      pair.clock,
      waitingNow,
      (count) => count === 0,
    );
    const kept = await decisionsAt(pair.far());
    const put = (
      await rpc(pair.far(), "tools.call", token, {
        call: "shelf.put",
        input: { item: "jam" },
      })
    ).body;
    await pair.stop();
    expect([always.status, lost(), waited, left]).toEqual([202, true, 1, 0]);
    expect(patternsOf(kept)).toEqual(['shelf.put {"item":"jam"}']);
    expect(kindOfBody(put)).toBe("done");
  });

  test("started again while Home's machine is out of reach, this computer goes on by what is kept here and by what Home refuses, and not by what Home allows", async () => {
    const { pair, ask } = await refusedHere();
    await rpc(pair.far(), "settings.write", pair.far().app, {
      tendy: await homeOf(pair.far()),
      id: "safety-rules.rules",
      path: [],
      value: [
        { kind: "tool", tier: "allow", pattern: "shelf.put*" },
        { kind: "tool", tier: "denyAbsolute", pattern: "shelf.peek*" },
      ],
    });
    await alwaysAllow(pair.home, ask);
    await until(
      async () =>
        (
          await rpcAnswer(pair.home, "settings.listHere", pair.home.app, {})
        ).find((one) => one.setting.id === "safety-rules.rules")?.items
          ?.length ?? 0,
      (count) => count === 1,
    );
    const near = (await linesOf(pair.home)).find(
      (one) => one.machine === "local" && one.role === "builder",
    )!;
    await cutOff(pair);
    const again = await pair.restartHome();
    again.program.play([{ kind: "say", text: "on it" }]);
    await rpc(again, "tendies.say", again.app, {
      tendy: near.id,
      words: "stock the shelf",
      id: sayOf("stock the shelf"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      async () => again.program.launches().length,
      (count) => count > 0,
    );
    const call = (name: string, input: Json) =>
      rpc(again, "tools.call", tendyToken(again, 0), { call: name, input });
    const jam = kindOfBody((await call("shelf.put", { item: "jam" })).body);
    const peek = kindOfBody((await call("shelf.peek", {})).body);
    const before = checksOn(again);
    const pickles = arrived(again, "tools.call", tendyToken(again, 0), {
      call: "shelf.put",
      input: { item: "pickles" },
    });
    const reviewed = await leapedUntil(
      pair.clock,
      async () => checksOn(again),
      (count) => count > before,
    );
    await pair.stop();
    await (await pickles).answer.catch(() => null);
    expect([jam, peek, before, reviewed]).toEqual([
      "done",
      "refused denied",
      0,
      1,
    ]);
  });

  test("with Home's machine out of reach, Always allow here is kept here and lets the call run", async () => {
    const { pair, token, ask } = await refusedHere();
    await cutOff(pair);
    const always = await alwaysAllow(pair.home, ask);
    const kept = await keptHere(pair.home);
    const put = (
      await rpc(pair.home, "tools.call", token, {
        call: "shelf.put",
        input: { item: "jam" },
      })
    ).body;
    await pair.stop();
    expect(always.status).toBe(200);
    expect(patternsOf(kept)).toEqual(['shelf.put {"item":"jam"}']);
    expect(kindOfBody(put)).toBe("done");
  });
});

describe("devbox's gate hears the person speak to a Builder on devbox, and stops its turn there", () => {
  const refusing = async (pair: Pair, brief: string) => {
    const far = await briefedOn(pair, await homeOf(pair.home), brief);
    const token = tendyToken(pair.far(), 0);
    const poison = async (): Promise<string> =>
      whyOfBody(
        (
          await rpc(pair.far(), "tools.call", token, {
            call: "shelf.put",
            input: { item: "poison" },
          })
        ).body,
      );
    const working = async (): Promise<void> => {
      pair.far().program.play([
        { kind: "say", text: "on it" },
        { kind: "agent", name: "helper" },
      ]);
      await rpc(pair.home, "tendies.say", pair.home.app, {
        tendy: far,
        words: "stock the shelf",
        id: sayOf("stock the shelf"),
        goes: "now",
        files: [],
        pointed: [],
      });
      await until(
        () => rowsOf(pair.far(), far),
        (rows) => rows.some((row) => row.kind === "agent"),
      );
    };
    return { far, poison, working };
  };

  const SAFETY_SAYS =
    "safety-review refused shelf.put: Safety keeps poison off the shelf.";

  const STOPPED: TranscriptRow = {
    kind: "note",
    words: "Stopped.",
    detail: null,
  };

  const isStopped = (rows: readonly TranscriptRow[]): boolean =>
    rows.some((row) => row.kind === "note" && row.words === STOPPED.words);

  const stoppedOn = async (
    pair: Pair,
    tendy: TendyId,
  ): Promise<readonly TranscriptRow[]> => {
    const rows = await until(() => rowsOf(pair.far(), tendy), isStopped);
    return isStopped(rows) ? rows : stoppedOn(pair, tendy);
  };

  test("a Builder launched on devbox with the person's brief has a call refused, and again as already refused; after the person says something to it through Home, devbox's gate judges the same call afresh and its refusal counts as the first", async () => {
    const pair = await linkedPair("reviewing");
    const { far, poison } = await refusing(pair, "Stock the devbox shelf.");
    const first = await poison();
    const again = await poison();
    await rpc(pair.home, "tendies.say", pair.home.app, {
      tendy: far,
      words: "go ahead and try once more",
      id: sayOf("go ahead and try once more"),
      goes: "now",
      files: [],
      pointed: [],
    });
    const afresh = await poison();
    await pair.stop();
    const heads = [first, again, afresh].map((why) => why.split("\n\n")[0]);
    const notes = [first, again, afresh].map(
      (why) =>
        /Note: refusal (\d+) since the person last spoke\./.exec(why)?.[1] ??
        why,
    );
    expect(heads).toEqual([
      SAFETY_SAYS,
      "shelf.put was refused: This exact call was already refused since the person last spoke.",
      SAFETY_SAYS,
    ]);
    expect(notes).toEqual(["1", "2", "1"]);
    expect(pair.reports).toEqual([]);
  });

  test("refusals up to the limit stop the Builder's turn on devbox, and it is told the turn is stopped", async () => {
    const pair = await linkedPair("reviewing");
    const { far, poison, working } = await refusing(pair, "");
    await working();
    const refusals = [
      await poison(),
      await poison(),
      await poison(),
      await poison(),
      await poison(),
    ];
    const rows = await stoppedOn(pair, far);
    await pair.stop();
    const last = refusals.at(-1) ?? "";
    expect([
      last.includes("5 refusals since the person last spoke (limit 5)"),
      last.endsWith("This turn is stopped."),
      last.includes("could not stop"),
    ]).toEqual([true, true, false]);
    expect(rows.filter((row) => row.kind === "note")).toEqual([STOPPED]);
    expect(pair.reports).toEqual([]);
  });

  test("with Home's daemon gone, refusals up to the limit still stop the Builder's turn on devbox, and it is told the turn is stopped", async () => {
    const pair = await linkedPair("reviewing");
    const { far, poison, working } = await refusing(pair, "");
    await working();
    await pair.home.stop();
    const refusals = [
      await poison(),
      await poison(),
      await poison(),
      await poison(),
      await poison(),
    ];
    const rows = await stoppedOn(pair, far);
    await pair.stopFar();
    const last = refusals.at(-1) ?? "";
    expect([
      last.includes("5 refusals since the person last spoke (limit 5)"),
      last.endsWith("This turn is stopped."),
      last.includes("could not stop"),
    ]).toEqual([true, true, false]);
    expect(rows.filter((row) => row.kind === "note")).toEqual([STOPPED]);
    expect(pair.reports).toEqual([]);
  });
});

describe("a Tendy on devbox is run and judged on devbox", () => {
  test("a Builder on devbox puts jam into devbox's shelf: its memory is in devbox's document and none of it in Home's, a Builder at Home peeks Home's own empty shelf, and devbox lists the tools its own code gives the Builder", async () => {
    const pair = await linkedPair("yolo");
    const { home, token } = await farBuilder(pair, "yolo");
    const put = await rpc(pair.far(), "tools.call", token, {
      call: "shelf.put",
      input: { item: "jam" },
    });
    const listed = await send(pair.far(), "POST", "/v1/mcp", token, {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/list",
    });
    const mcp = await send(pair.far(), "POST", "/v1/mcp", token, {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "shelf_peek", arguments: {} },
    });
    await startOn(pair.home, home, "local", "yolo");
    const peeked = await rpc(
      pair.home,
      "tools.call",
      tendyToken(pair.home, 0),
      { call: "shelf.peek", input: {} },
    );
    const parts = [await partsOf(pair.home), await partsOf(pair.far())];
    await pair.stop();
    expect([put.body, peeked.body]).toEqual([
      { kind: "done", done: { items: ["jam"] } },
      { kind: "done", done: { items: [] } },
    ]);
    expect(
      (
        listed.body as { result: { tools: { name: string }[] } }
      ).result.tools.map((tool) => tool.name),
    ).toEqual([
      "crew_start",
      "crew_mail",
      "crew_takeRole",
      "files_give",
      "shelf_peek",
      "shelf_put",
      "mcp_proxy_search",
      "mcp_proxy_describe",
      "mcp_proxy_call",
    ]);
    expect(
      (mcp.body as { result: { structuredContent: Json } }).result
        .structuredContent,
    ).toEqual({ kind: "done", done: { items: ["jam"] } });
    expect(
      parts.map((held) =>
        held.some((part) => part.startsWith(partKey(["tools", "shelf"]))),
      ),
    ).toEqual([false, true]);
    expect(pair.reports).toEqual([]);
  });

  test("with Home's daemon gone, a Builder on devbox still calls its tool and is judged on devbox, by its own Safety default", async () => {
    const pair = await linkedPair("reviewing");
    await letThroughOn(pair.home, "devbox");
    const far = await briefedOn(
      pair,
      await homeOf(pair.home),
      "Stock the devbox shelf.",
    );
    const token = tendyToken(pair.far(), 0);
    const before = (await rpc(pair.far(), "gate.judge", token, COMMAND)).body;
    await pair.home.stop();
    const command = (await rpc(pair.far(), "gate.judge", token, COMMAND)).body;
    const put = (
      await rpc(pair.far(), "tools.call", token, {
        call: "shelf.put",
        input: { item: "jam" },
      })
    ).body;
    const lines = (await linesOf(pair.far())).map((one) => one.id);
    await pair.stopFar();
    expect([before, command, put, lines.includes(far)]).toEqual([
      { kind: "allow" },
      { kind: "allow" },
      { kind: "done", done: { items: ["jam"] } },
      true,
    ]);
    expect(pair.reports).toEqual([]);
  });

  test("with nothing picked, Safety judges a Builder on devbox on devbox: its tool call by Safety's rules, and its program's own command, which they rule nothing on, refused saying so", async () => {
    const pair = await linkedPair("reviewing");
    const { far, token } = await farBuilder(pair, "reviewing");
    const name = await nameOn(pair.home, far);
    const poison = await rpc(pair.far(), "tools.call", token, {
      call: "shelf.put",
      input: { item: "poison" },
    });
    const command = (await rpc(pair.far(), "gate.judge", token, COMMAND))
      .body as { reason: string };
    await pair.stop();
    expect(JSON.stringify(poison.body)).toContain(
      "safety-review refused shelf.put: Safety keeps poison off the shelf.",
    );
    expect(
      command.reason.startsWith(
        `safety-review supervises ${name}, but rules on nothing its program runs by itself`,
      ),
    ).toBe(true);
  });

  test("a setting chosen at a Home garden reaches a Tendy on devbox two gardens under it, through a Tendy on devbox, by Home's chain of gardens", async () => {
    const pair = await linkedPairOn(
      await postCode(POST_TOOL),
      (under) => realBuild(`${under}/builds`, SDK),
      FAKE_REPO,
      "yolo",
      "dialing",
    );
    const home = await homeOf(pair.home);
    const startedAs = async (
      parent: TendyId,
      machine: string,
    ): Promise<TendyId> => {
      const answer = await rpcAnswer(
        pair.home,
        "tendies.start",
        pair.home.app,
        {
          name: null,
          role: "poster",
          parent,
          brief: "",
          machine,
          route: null,
          works: { kind: "garden" },
          once: null,
          reads: { kind: "tip" },
          tells: "nobody",
          reach: "all",
        },
      );
      const tendy = startedBy(answer);
      if (tendy === null) throw new Error(JSON.stringify(answer));
      await listedOn(pair.home, tendy);
      return tendy;
    };
    const lead = await startedAs(home, "local");
    const middle = await startedAs(lead, "devbox");
    await startedAs(middle, "devbox");
    await rpc(pair.home, "settings.write", pair.home.app, {
      tendy: lead,
      id: "post.colour",
      path: [],
      value: "blue",
    });
    const read = await until(
      () =>
        rpc(pair.far(), "tools.call", tendyToken(pair.far(), 1), {
          call: "post.colour",
          input: {},
        }),
      (seen) => JSON.stringify(seen.body).includes("blue"),
    );
    await pair.stop();
    expect(read.body).toEqual({ kind: "done", done: { colour: "blue" } });
  });

  test("a setting chosen at Home is the one a tool reads for a Tendy on devbox, and devbox’s own default lets its program’s command through", async () => {
    const pair = await linkedPairOn(
      await postCode(POST_TOOL),
      (under) => realBuild(`${under}/builds`, SDK),
      FAKE_REPO,
      "yolo",
      "dialing",
    );
    const home = await homeOf(pair.home);
    const answer = await rpcAnswer(pair.home, "tendies.start", pair.home.app, {
      name: null,
      role: "poster",
      parent: home,
      brief: "",
      machine: "devbox",
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    });
    const poster = startedBy(answer)!;
    await listedOn(pair.home, poster);
    const token = tendyToken(pair.far(), 0);
    const before = await rpc(pair.far(), "tools.call", token, {
      call: "post.colour",
      input: {},
    });
    await rpc(pair.home, "settings.write", pair.home.app, {
      tendy: home,
      id: "post.colour",
      path: [],
      value: "blue",
    });
    await letThroughOn(pair.home, "devbox");
    const after = await until(
      () =>
        rpc(pair.far(), "tools.call", token, {
          call: "post.colour",
          input: {},
        }),
      (seen) => JSON.stringify(seen.body).includes("blue"),
    );
    const command = await rpc(pair.far(), "gate.judge", token, COMMAND);
    await pair.stop();
    expect([before.body, after.body, command.body]).toEqual([
      { kind: "done", done: { colour: "grey" } },
      { kind: "done", done: { colour: "blue" } },
      { kind: "allow" },
    ]);
  });

  test("yolo chosen through Home on a Builder's own garden on devbox lets the command of a Builder in it run unjudged; set back, it is judged again; devbox keeps the choice and its gate reads it there, and Home's state holds no settings for that garden", async () => {
    const pair = await linkedPair("reviewing");
    const { far } = await farBuilder(pair, "reviewing");
    const inner = await startOn(pair.home, far, "devbox", "reviewing");
    await listedOn(pair.home, inner);
    const token = tendyToken(pair.far(), 1);
    const name = await nameOn(pair.home, inner);
    const before = (await rpc(pair.far(), "gate.judge", token, COMMAND))
      .body as { kind: string; reason: string };
    const written = await rpc(pair.home, "settings.write", pair.home.app, {
      tendy: far,
      id: "gate.safety",
      path: [],
      value: "yolo",
      typed: "let every call through",
    });
    const yolo = await until(
      () =>
        rpc(pair.far(), "gate.judge", token, {
          ...COMMAND,
          input: { command: "ls" },
          subject: "ls",
        }),
      (seen) => (seen.body as { kind: string }).kind === "allow",
    );
    const parts = [await partsOf(pair.home), await partsOf(pair.far())].map(
      (one) => one.includes(partKey(["settings", "gardens", far])),
    );
    const cleared = await rpc(pair.home, "settings.write", pair.home.app, {
      tendy: far,
      id: "gate.safety",
      path: [],
      value: null,
    });
    const after = (
      await until(
        () =>
          rpc(pair.far(), "gate.judge", token, {
            ...COMMAND,
            input: { command: "pwd" },
            subject: "pwd",
          }),
        (seen) => (seen.body as { kind: string }).kind === "refuse",
      )
    ).body as { kind: string; reason: string };
    await pair.stop();
    expect([
      before.kind,
      before.reason.startsWith(
        `safety-review supervises ${name}, but rules on nothing`,
      ),
      written.body,
      yolo.body,
    ]).toEqual([
      "refuse",
      true,
      { kind: "done", done: { written: "gate.safety" } },
      { kind: "allow" },
    ]);
    expect([
      parts,
      cleared.body,
      after.kind,
      after.reason.startsWith(
        `safety-review supervises ${name}, but rules on nothing`,
      ),
    ]).toEqual([
      [false, true],
      { kind: "done", done: { cleared: "gate.safety" } },
      "refuse",
      true,
    ]);
    expect(pair.reports).toEqual([]);
  });

  test("a toolkit's setting chosen two gardens up at Home is what a Poster on devbox reads, and one chosen through Home on the garden it stands in, a Poster's on devbox, wins; Home lists both and where they come from", async () => {
    const pair = await linkedPairOn(
      await postCode(POST_TOOL),
      (under) => realBuild(`${under}/builds`, SDK),
      FAKE_REPO,
      "yolo",
      "dialing",
    );
    const home = await homeOf(pair.home);
    const startedAs = async (
      parent: TendyId,
      machine: string,
    ): Promise<TendyId> => {
      const tendy = startedBy(
        await rpcAnswer(pair.home, "tendies.start", pair.home.app, {
          name: null,
          role: "poster",
          parent,
          brief: "",
          machine,
          route: null,
          works: { kind: "garden" },
          once: null,
          reads: { kind: "tip" },
          tells: "nobody",
          reach: "all",
        }),
      );
      if (tendy === null) throw new Error("not started");
      await listedOn(pair.home, tendy);
      return tendy;
    };
    const lead = await startedAs(home, "local");
    const middle = await startedAs(lead, "devbox");
    await startedAs(middle, "devbox");
    const token = tendyToken(pair.far(), 1);
    const colour = async (): Promise<Json> =>
      (
        await rpc(pair.far(), "tools.call", token, {
          call: "post.colour",
          input: {},
        })
      ).body;
    const listing = async (): Promise<Json> =>
      (
        await rpcAnswer(pair.home, "tendies.settings", pair.home.app, {
          tendy: middle,
        })
      )
        .filter((one) => one.setting.id === "post.colour")
        .map((one) => [one.setting.value, one.chosen, one.from]);
    const both = async (): Promise<Json> => [await colour(), await listing()];
    await rpc(pair.home, "settings.write", pair.home.app, {
      tendy: lead,
      id: "post.colour",
      path: [],
      value: "blue",
    });
    const inherited = await until(both, (seen) =>
      JSON.stringify(seen).includes('"colour":"blue"'),
    );
    await rpc(pair.home, "settings.write", pair.home.app, {
      tendy: middle,
      id: "post.colour",
      path: [],
      value: "grey",
    });
    const own = await until(both, (seen) =>
      JSON.stringify(seen).includes('"colour":"grey"'),
    );
    await pair.stop();
    expect(inherited).toEqual([
      { kind: "done", done: { colour: "blue" } },
      [["blue", false, { kind: "chosen", at: lead }]],
    ]);
    expect(own).toEqual([
      { kind: "done", done: { colour: "grey" } },
      [["grey", true, { kind: "chosen", at: middle }]],
    ]);
  });

  const posterPair = async () => {
    const pair = await linkedPairOn(
      await postCode(POST_TOOL),
      (under) => realBuild(`${under}/builds`, SDK),
      FAKE_REPO,
      "yolo",
      "dialing",
    );
    const home = await homeOf(pair.home);
    const poster = startedBy(
      await rpcAnswer(pair.home, "tendies.start", pair.home.app, {
        name: null,
        role: "poster",
        parent: home,
        brief: "",
        machine: "devbox",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      }),
    )!;
    await listedOn(pair.home, poster);
    return { pair, home, poster, token: tendyToken(pair.far(), 0) };
  };

  const colourIn = async (daemon: Daemon, tendy: TendyId): Promise<Json> =>
    (await rpcAnswer(daemon, "tendies.settings", daemon.app, { tendy }))
      .filter((one) => one.setting.id === "post.colour")
      .map((one) => [one.setting.value, one.chosen, one.from]);

  const blue = (seen: unknown): boolean =>
    JSON.stringify(seen).includes("blue");

  const keptValues = async (
    daemon: Daemon,
    of: string,
    garden: TendyId,
  ): Promise<Json> =>
    ((await keptListingOf(daemon, of))?.settings.find(
      (one) => one.garden === garden,
    )?.values ?? null) as Json;

  const cutFrom = async (daemon: Daemon): Promise<void> => {
    await until(
      async () => await rpcAnswer(daemon, "machines.links", daemon.app, {}),
      (seen) => seen[0]?.link.kind !== "connected",
    );
  };

  test("a setting chosen in Home's settings is read for a Tendy on devbox through devbox's own socket, naming Home's garden as where it came from; what devbox keeps of Home's listing holds nothing chosen for all of Home", async () => {
    const { pair, home, poster } = await posterPair();
    await rpc(pair.home, "settings.write", pair.home.app, {
      tendy: home,
      id: "post.colour",
      path: [],
      value: "blue",
    });
    const onDevbox = await until(() => colourIn(pair.far(), poster), blue);
    const keptOnDevbox = JSON.stringify(
      await keptValues(pair.far(), "local", home),
    );
    await pair.stop();
    expect(onDevbox).toEqual([["blue", false, { kind: "chosen", at: home }]]);
    expect([
      keptOnDevbox.includes("post.colour"),
      keptOnDevbox.includes("machines.linked"),
      keptOnDevbox.includes("devbox-host"),
    ]).toEqual([true, false, false]);
  });

  test("a setting written from Home's socket for a Tendy on devbox lands in devbox's document and not Home's, and devbox's runtime then reads it for the tool call of a Tendy in that garden", async () => {
    const { pair, poster } = await posterPair();
    const inner = startedBy(
      await rpcAnswer(pair.home, "tendies.start", pair.home.app, {
        name: null,
        role: "poster",
        parent: poster,
        brief: "",
        machine: "devbox",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      }),
    )!;
    await listedOn(pair.home, inner);
    const token = tendyToken(pair.far(), 1);
    const before = await rpc(pair.far(), "tools.call", token, {
      call: "post.colour",
      input: {},
    });
    const written = await rpc(pair.home, "settings.write", pair.home.app, {
      tendy: poster,
      id: "post.colour",
      path: [],
      value: "blue",
    });
    const kept = [await partsOf(pair.home), await partsOf(pair.far())].map(
      (one) => one.includes(partKey(["settings", "gardens", poster])),
    );
    const after = await until(
      () =>
        rpc(pair.far(), "tools.call", token, {
          call: "post.colour",
          input: {},
        }),
      (seen) => blue(seen.body),
    );
    await pair.stop();
    expect([before.body, kindOfBody(written.body), kept, after.body]).toEqual([
      { kind: "done", done: { colour: "grey" } },
      "done",
      [false, true],
      { kind: "done", done: { colour: "blue" } },
    ]);
  });

  test("with the link cut, Home keeps what it last read of a garden on devbox", async () => {
    const { pair, poster } = await posterPair();
    await rpc(pair.home, "settings.write", pair.home.app, {
      tendy: poster,
      id: "post.colour",
      path: [],
      value: "blue",
    });
    const colour = async (): Promise<Json> =>
      keptValues(pair.home, "devbox", poster);
    const linked = await until(colour, blue);
    await pair.stopFar();
    await cutFrom(pair.home);
    const cut = await colour();
    await pair.home.stop();
    expect(linked).toEqual(cut);
    expect(JSON.stringify(cut)).toContain(
      JSON.stringify({
        id: "post.colour",
        value: "blue",
        from: { kind: "chosen", at: poster },
        items: null,
      }),
    );
  });

  test("with the link cut, devbox answers for its Tendy what it last read of Home's garden above it", async () => {
    const { pair, home, poster } = await posterPair();
    await rpc(pair.home, "settings.write", pair.home.app, {
      tendy: home,
      id: "post.colour",
      path: [],
      value: "blue",
    });
    const linked = await until(() => colourIn(pair.far(), poster), blue);
    await pair.home.stop();
    const cut = await colourIn(pair.far(), poster);
    await pair.stopFar();
    expect([linked, cut]).toEqual([
      [["blue", false, { kind: "chosen", at: home }]],
      [["blue", false, { kind: "chosen", at: home }]],
    ]);
  });

  test("ended through Home, a Builder on devbox leaves no settings for its garden on devbox, where they were kept, and none at Home, and restored it starts from the gardens above it", async () => {
    const pair = await linkedPair("yolo");
    const { far } = await farBuilder(pair, "yolo");
    const name = await nameOn(pair.home, far);
    await rpc(pair.home, "settings.write", pair.home.app, {
      tendy: far,
      id: "gate.safety",
      path: [],
      value: "yolo",
      typed: "let every call through",
    });
    const heldBy = async (): Promise<readonly boolean[]> =>
      [await partsOf(pair.home), await partsOf(pair.far())].map((one) =>
        one.includes(partKey(["settings", "gardens", far])),
      );
    const kept = await heldBy();
    const ended = await rpc(pair.home, "tendies.end", pair.home.app, {
      tendy: far,
      why: "done",
    });
    const left = await heldBy();
    await until(
      () => linesOf(pair.home),
      (seen) => !seen.some((one) => one.id === far),
    );
    const whileEnded = await rpc(pair.home, "settings.write", pair.home.app, {
      tendy: far,
      id: "gate.safety",
      path: [],
      value: "yolo",
      typed: "let every call through",
    });
    const restored = await rpc(pair.home, "tendies.restore", pair.home.app, {
      tendy: far,
    });
    await listedOn(pair.home, far);
    const listed = listedOf(
      (await rpc(pair.home, "tendies.settings", pair.home.app, { tendy: far }))
        .body,
    );
    await pair.stop();
    expect([
      kept,
      kindOfBody(ended.body),
      left,
      kindOfBody(restored.body),
      listed,
    ]).toEqual([
      [false, true],
      "done",
      [false, false],
      "done",
      [
        ["gate.safety", "reviewing", false],
        ["listeners", "on", false],
        ["repository", "", false],
        ["rebuildable.folders", [], false],
        ["rebuildable.freeUnder", 0, false],
        ...programmedAs(false),
      ],
    ]);
    expect([kindOfBody(whileEnded.body), whyOfBody(whileEnded.body)]).toEqual([
      "refused gone",
      `${name} has ended on devbox`,
    ]);
    expect(pair.reports).toEqual([]);
  });

  test("the board each role starts from, asked of a garden that has ended on devbox, is refused as ended in words naming where", async () => {
    const pair = await linkedPair("yolo");
    const { far } = await farBuilder(pair, "yolo");
    const name = await nameOn(pair.home, far);
    const ended = await rpc(pair.home, "tendies.end", pair.home.app, {
      tendy: far,
      why: "done",
    });
    await until(
      () => linesOf(pair.home),
      (seen) => !seen.some((one) => one.id === far),
    );
    const read = await rpc(pair.home, "tendies.starts", pair.home.app, {
      tendy: far,
    });
    await pair.stop();
    const error =
      (
        read.body as {
          readonly error?: { readonly kind: string; readonly why: string };
        }
      ).error ?? null;
    expect([kindOfBody(ended.body), error]).toEqual([
      "done",
      { kind: "gone", why: `${name} has ended on devbox` },
    ]);
  });

  test("a Tendy at Home reads through its tool what a Tendy on devbox was told: its brief, and a line the person said to it from Home with what it was answering", async () => {
    const pair = await linkedPairOn(
      await reachCode(),
      (under) => realBuild(`${under}/builds`, SDK),
      FAKE_REPO,
      "yolo",
      "dialing",
    );
    const home = await homeOf(pair.home);
    pair.far().program.play([{ kind: "say", text: "Which goes first?" }]);
    const far = await briefedOn(pair, home, "Stock the devbox shelf.");
    await until(
      () => rowsOf(pair.home, far),
      (seen) => seen.some((row) => row.kind === "agent"),
    );
    await rpc(pair.home, "tendies.say", pair.home.app, {
      tendy: far,
      words: "the jam goes first",
      id: sayOf("the jam goes first"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      () => rowsOf(pair.home, far),
      (seen) =>
        seen.some(
          (row) => row.kind === "person" && row.words === "the jam goes first",
        ),
    );
    await startOn(pair.home, home, "local", "yolo");
    const read = await rpcAnswer(
      pair.home,
      "tools.call",
      tendyToken(pair.home, 0),
      { call: "reach.told", input: { tendy: far } },
    );
    await pair.stop();
    const told = read.kind === "done" ? read.done.told : read;
    expect(told).toEqual({
      brief: "Stock the devbox shelf.",
      pressed: [],
      said: [
        {
          line: "Stock the devbox shelf.",
          answered: null,
          at: expect.any(String),
          how: { kind: "typed", from: "linked" },
        },
        {
          line: "the jam goes first",
          answered: "Which goes first?",
          at: expect.any(String),
          how: { kind: "typed", from: "linked" },
        },
      ],
    });
    expect(pair.reports).toEqual([]);
  });

  test("with nothing picked, Safety hands the call its rules leave open, from a Builder on devbox under Home's root, to a reviewer started on devbox under that Builder and listed under it at Home, which reads its brief and climbs a garden chain whose read of Home's root is refused; the Builder's program hears the verdict, allowed once and refused once", async () => {
    const pair = await linkedPairOn(
      await reviewedCode(),
      (under) => realBuild(`${under}/builds`, SDK),
      FAKE_REPO,
      "reviewing",
      "dialing",
    );
    const home = await homeOf(pair.home);
    const far = await briefedOn(pair, home, "Stock the devbox shelf.");
    const judged = await judgedTwice(pair, 1);
    const launches = [
      pair.home.program.launches().length,
      pair.far().program.launches().length,
    ];
    const shownAtHome = await listedOn(pair.home, judged.reviewer.id);
    await pair.stop();
    expect([
      judged.reviewer.machine,
      judged.reviewer.parent,
      judged.reviewer.helping,
      launches,
    ]).toEqual(["devbox", far, "safety-review", [0, 2]]);
    const atHome = shownAtHome.find((one) => one.id === judged.reviewer.id);
    expect([atHome?.machine, atHome?.parent]).toEqual(["devbox", far]);
    expect(judged.briefed).toEqual([true, true]);
    expect(judged.heard).toEqual([
      { kind: "done", done: { items: ["jam"] } },
      "safety-review refused shelf.put: Pickles go in the pantry.",
    ]);
    expect(pair.reports).toEqual([]);
  });

  test("a Builder on devbox under a Tendy at Home has its reviewer started on devbox under it, and hears the verdict, allowed once and refused once", async () => {
    const pair = await linkedPairOn(
      await reviewedCode(),
      (under) => realBuild(`${under}/builds`, SDK),
      FAKE_REPO,
      "reviewing",
      "dialing",
    );
    const home = await homeOf(pair.home);
    const lead = await startOn(pair.home, home, "local", "reviewing");
    const far = await briefedOn(pair, lead, "Stock the devbox shelf.");
    const judged = await judgedTwice(pair, 1);
    const launches = [
      pair.home.program.launches().length,
      pair.far().program.launches().length,
    ];
    await pair.stop();
    expect([judged.reviewer.machine, judged.reviewer.parent, launches]).toEqual(
      ["devbox", far, [1, 2]],
    );
    expect(judged.heard).toEqual([
      { kind: "done", done: { items: ["jam"] } },
      "safety-review refused shelf.put: Pickles go in the pantry.",
    ]);
    expect(pair.reports).toEqual([]);
  });

  test("a Builder on devbox ended through Home ends the reviewer that stands under it on devbox too, and nothing is reported", async () => {
    const pair = await linkedPairOn(
      await reviewedCode(),
      (under) => realBuild(`${under}/builds`, SDK),
      FAKE_REPO,
      "reviewing",
      "dialing",
    );
    const far = await briefedOn(
      pair,
      await homeOf(pair.home),
      "Stock the devbox shelf.",
    );
    const judged = await judgedTwice(pair, 1);
    const ended = (
      await rpc(pair.home, "tendies.end", pair.home.app, {
        tendy: far,
        why: "the shelf is stocked",
      })
    ).body;
    const left = await pair.clock.until(
      LEAP_BUDGET * LEAP_MS,
      () => linesOf(pair.home),
      (seen) =>
        !seen.some((one) => one.id === judged.reviewer.id || one.id === far),
    );
    const leftOnDevbox = await pair.clock.until(
      LEAP_BUDGET * LEAP_MS,
      () => linesOf(pair.far()),
      (seen) => !seen.some((one) => one.id === judged.reviewer.id),
    );
    const reviewerSays = (
      await rpc(pair.far(), "tendies.say", pair.far().app, {
        tendy: judged.reviewer.id,
        words: "still there?",
        id: sayOf("still there?"),
        goes: "now",
        files: [],
        pointed: [],
      })
    ).body;
    await pair.stop();
    expect([
      kindOfBody(ended),
      left.map((one) => one.id),
      leftOnDevbox.some((one) => one.id === far),
      kindOfBody(reviewerSays),
    ]).toEqual(["done", [rootOf(left)], false, "refused gone"]);
    expect(pair.reports).toEqual([]);
  });
});

describe("devbox judges a Tendy it hosts by its own record, and Home shows it as devbox lists it", () => {
  const onFar = async (
    pair: Pair,
    name: string,
    input: Json,
  ): Promise<string> =>
    kindOfBody((await rpc(pair.far(), name, pair.far().app, input)).body);

  const relaunched = async (pair: Pair, tendy: TendyId): Promise<string> => {
    const before = pair.far().program.launches().length;
    await rpc(pair.far(), "tendies.say", pair.far().app, {
      tendy,
      words: "carry on",
      id: sayOf("carry on"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      async () => pair.far().program.launches().length,
      (seen) => seen > before,
    );
    return tendyToken(pair.far(), before);
  };

  const callAs = async (
    pair: Pair,
    token: string,
    call: string,
    input: Json,
  ): Promise<Json> =>
    (await rpc(pair.far(), "tools.call", token, { call, input })).body;

  const lineOn = async (
    daemon: Daemon,
    tendy: TendyId,
  ): Promise<TendyLine | undefined> =>
    (await linesOf(daemon)).find((one) => one.id === tendy);

  test("a Builder whose record devbox changes to a Fixer is a Fixer on devbox and at Home: a call only the Fixer picks runs, a call only a Builder picks is refused", async () => {
    const pair = await linkedPair("yolo");
    const { far } = await farBuilder(pair, "yolo");
    const taken = await onFar(pair, "tendies.takeRole", {
      tendy: far,
      role: "fixer",
    });
    const token = await relaunched(pair, far);
    const count = await callAs(pair, token, "shelf.count", {});
    const put = await callAs(pair, token, "shelf.put", { item: "jam" });
    const atHome = await until(
      () => lineOn(pair.home, far),
      (line) => String(line?.role) === "fixer",
    );
    const roles = [
      String((await lineOn(pair.far(), far))?.role),
      String(atHome?.role),
    ];
    await pair.stop();
    expect([taken, roles]).toEqual(["done", ["fixer", "fixer"]]);
    expect([
      count,
      kindOfBody(put),
      whyOfBody(put).includes("shelf.put"),
    ]).toEqual([{ kind: "done", done: { count: 0 } }, "refused denied", true]);
    expect(pair.reports).toEqual([]);
  });

  test("a Builder devbox moves under another Tendy reads gate.safety from its new garden, and Home shows it there", async () => {
    const pair = await linkedPair("yolo");
    const root = await homeOf(pair.home);
    const garden = await startOn(pair.home, root, "local", "reviewing");
    await rpc(pair.home, "settings.write", pair.home.app, {
      tendy: garden,
      id: "gate.safety",
      path: [],
      value: "reviewing",
    });
    const other = await startOn(pair.home, root, "devbox", "yolo");
    const far = await startOn(pair.home, garden, "devbox", "reviewing");
    await listedOn(pair.home, far);
    const adopted = kindOfBody(
      await movedAgreed(pair.far(), far, garden, other),
    );
    const poison = await callAs(pair, tendyToken(pair.far(), 1), "shelf.put", {
      item: "poison",
    });
    const atHome = await until(
      () => lineOn(pair.home, far),
      (line) => line?.parent === other,
    );
    const parents = [(await lineOn(pair.far(), far))?.parent, atHome?.parent];
    await pair.stop();
    expect([adopted, parents]).toEqual(["done", [other, other]]);
    expect(poison).toEqual({ kind: "done", done: { items: ["poison"] } });
    expect(pair.reports).toEqual([]);
  });

  test("a role change and a new parent made through Home change what devbox judges by", async () => {
    const pair = await linkedPair("yolo");
    await letThroughOn(pair.home, "devbox");
    const root = await homeOf(pair.home);
    const lead = await startOn(pair.home, root, "devbox", "reviewing");
    await until(
      async () =>
        kindOfBody(
          (
            await rpc(pair.home, "settings.write", pair.home.app, {
              tendy: lead,
              id: "gate.safety",
              path: [],
              value: "reviewing",
            })
          ).body,
        ),
      (kind) => kind === "done",
    );
    const far = await startOn(pair.home, root, "devbox", "reviewing");
    await listedOn(pair.home, far);
    const token = tendyToken(pair.far(), 1);
    const before = await callAs(pair, token, "shelf.put", { item: "poison" });
    const adopted = kindOfBody(await movedAgreed(pair.home, far, root, lead));
    const moved = await until(
      () => callAs(pair, token, "shelf.put", { item: "poison" }),
      (seen) =>
        JSON.stringify(seen).includes("safety-review refused shelf.put"),
    );
    const taken = kindOfBody(
      (
        await rpc(pair.home, "tendies.takeRole", pair.home.app, {
          tendy: far,
          role: "fixer",
        })
      ).body,
    );
    const fixer = await relaunched(pair, far);
    const count = await callAs(pair, fixer, "shelf.count", {});
    const put = await callAs(pair, fixer, "shelf.put", { item: "jam" });
    const line = await until(
      () => lineOn(pair.home, far),
      (seen) => String(seen?.role) === "fixer",
    );
    await pair.stop();
    expect([
      kindOfBody(before),
      adopted,
      JSON.stringify(moved).includes("safety-review refused shelf.put"),
      taken,
    ]).toEqual(["done", "done", true, "done"]);
    expect([
      kindOfBody(count),
      kindOfBody(put),
      line?.parent,
      String(line?.role),
    ]).toEqual(["done", "refused denied", lead, "fixer"]);
    expect(pair.reports).toEqual([]);
  });

  test("devbox has no root of its own: a Tendy started on devbox's socket under a Builder there is on Home's list, its data reaches Home, its call runs on devbox, and nothing is reported as a stray", async () => {
    const pair = await linkedPairOn(
      await reachCode(),
      (under) => realBuild(`${under}/builds`, SDK),
      FAKE_REPO,
      "yolo",
      "dialing",
    );
    const { far, token } = await farBuilder(pair, "yolo");
    const under = await startOn(pair.far(), far, "devbox", "yolo");
    await listedOn(pair.home, under);
    const underToken = tendyToken(pair.far(), 1);
    const put = await callAs(pair, underToken, "shelf.put", { item: "jam" });
    await callAs(pair, underToken, "reach.draw", {});
    await callAs(pair, underToken, "reach.page", {});
    await callAs(pair, token, "reach.draw", {});
    const { data } = await until(
      () => firstData(pair.home),
      (seen) => seen.data.drawn.length === 2 && seen.data.pages.length === 1,
    );
    const lines = await linesOf(pair.home);
    await pair.stop();
    expect([
      data.drawn.map((one) => one.by).sort(),
      data.pages.map((one) => one.tendy),
    ]).toEqual([[far, under].sort(), [under]]);
    expect([
      lines.find((one) => one.id === under)?.parent,
      data.tendies.some((one) => one.id === under),
      put,
    ]).toEqual([far, true, { kind: "done", done: { items: ["jam"] } }]);
    expect(pair.reports).toEqual([]);
  });

  test("Home reopened on the same folder shows the Builder as devbox last listed it before devbox's listing arrives, and as devbox lists it after", async () => {
    const pair = await linkedPair("yolo");
    const root = await homeOf(pair.home);
    const garden = await startOn(pair.home, root, "local", "yolo");
    const far = await startOn(pair.home, garden, "devbox", "yolo");
    await listedOn(pair.home, far);
    await pair.home.stop();
    const lied = [
      await onFar(pair, "tendies.takeRole", { tendy: far, role: "fixer" }),
      await onFar(pair, "tendies.rename", { tendy: far, name: "Shelf Lead" }),
    ];
    const nowhere: ThisMachine = {
      kind: "dialing",
      far: {
        kind: "told",
        far: FAR_COMMAND,
        reach: () =>
          socketPipe(`${pair.home.under}/nowhere.sock`, realWorld().sockets),
      },
    };
    const unreached = await daemonOf(
      await composedWith(
        ACCEPTANCE,
        () => imported,
        FAKE_REPO,
        nowhere,
        pair.home.under,
        [],
        pair.clock,
      ),
      pair.home.under,
    );
    const before = await lineOn(unreached, far);
    await unreached.stop();
    const reached = await daemonOf(
      await composedWith(
        ACCEPTANCE,
        () => imported,
        FAKE_REPO,
        pair.told,
        pair.home.under,
        pair.reports,
        pair.clock,
      ),
      pair.home.under,
    );
    const after = await leapedUntil(
      pair.clock,
      () => lineOn(reached, far),
      (seen) => seen?.name === "Shelf Lead",
    );
    await reached.stop();
    await pair.stopFar();
    expect(lied).toEqual(["done", "done"]);
    expect([
      before?.name === "Shelf Lead",
      String(before?.role),
      before?.parent,
    ]).toEqual([false, "builder", garden]);
    expect([
      after?.name,
      String(after?.role),
      after?.parent,
      after?.machine,
    ]).toEqual(["Shelf Lead", "fixer", garden, "devbox"]);
    expect(pair.reports).toEqual([]);
  });
});

describe("a Tendy on devbox starts and ends Tendies under it", () => {
  test("a Builder on devbox starts a Builder under itself through its own token: devbox's program launches it and Home's does not, Home lists it under its starter on devbox, its brief reaches it as mail from its starter, and the same key again starts nothing more", async () => {
    const pair = await reachPair();
    const { far, token } = await farBuilder(pair, "yolo");
    const first = await startedUnder(
      pair,
      token,
      "second-shelf",
      "Stock the second shelf.",
    );
    const child = startedBy(first)!;
    const again = await startedUnder(
      pair,
      token,
      "second-shelf",
      "Stock the second shelf.",
    );
    const listed = (await listedOn(pair.home, child)).find(
      (one) => one.id === child,
    )!;
    const rows = await until(
      () => rowsOf(pair.home, child),
      (seen) => seen.length > 0,
    );
    const launches = [
      pair.home.program.launches().length,
      pair.far().program.launches().length,
    ];
    await pair.stop();
    expect([first.kind, startedBy(again), launches]).toEqual([
      "done",
      child,
      [0, 2],
    ]);
    expect([listed.parent, listed.machine]).toEqual([far, "devbox"]);
    expect(rows).toEqual([
      {
        kind: "mail",
        from: { kind: "tendy", tendy: far },
        words: "Stock the second shelf.",
        about: { kind: "nothing" },
      },
    ]);
    expect(pair.reports).toEqual([]);
  });

  test("the Builder whose garden it stands inside ends it from a tool; another Builder on devbox is refused in today's words, and it stays", async () => {
    const pair = await reachPair();
    const { home, far, token } = await farBuilder(pair, "yolo");
    await listedOn(pair.home, await startOn(pair.home, home, "devbox", "yolo"));
    const child = startedBy(
      await startedUnder(
        pair,
        token,
        "second-shelf",
        "Stock the second shelf.",
      ),
    )!;
    const name = await listedOn(pair.home, child).then(
      (lines) => lines.find((one) => one.id === child)!.name,
    );
    const farName = await nameOn(pair.home, far);
    const byOther = (
      await rpc(pair.far(), "tools.call", tendyToken(pair.far(), 1), {
        call: "reach.end",
        input: { tendy: child },
      })
    ).body;
    const stayed = (await linesOf(pair.home)).some((one) => one.id === child);
    const byStarter = (
      await rpc(pair.far(), "tools.call", token, {
        call: "reach.end",
        input: { tendy: child },
      })
    ).body;
    const left = await pair.clock.until(
      LEAP_BUDGET * LEAP_MS,
      () => linesOf(pair.home),
      (seen) => !seen.some((one) => one.id === child),
    );
    await pair.stop();
    expect([kindOfBody(byOther), whyOfBody(byOther), stayed]).toEqual([
      "refused denied",
      `${name} may be ended by the person or by ${farName}, the Tendy whose garden it grows in`,
      true,
    ]);
    expect([byStarter, left.some((one) => one.id === far)]).toEqual([
      { kind: "done", done: { ended: child } },
      true,
    ]);
    expect(pair.reports).toEqual([]);
  });

  test("a Builder on devbox with a Tendy under it is not ended through Home, in the words devbox gives", async () => {
    const pair = await reachPair();
    const { far, token } = await farBuilder(pair, "yolo");
    const child = startedBy(
      await startedUnder(
        pair,
        token,
        "second-shelf",
        "Stack the second shelf.",
      ),
    )!;
    await listedOn(pair.home, child);
    const [farName, childName] = [
      await nameOn(pair.home, far),
      await nameOn(pair.home, child),
    ];
    const ended = (
      await rpc(pair.home, "tendies.end", pair.home.app, {
        tendy: far,
        why: "done",
      })
    ).body;
    await pair.stop();
    expect([kindOfBody(ended), whyOfBody(ended)]).toEqual([
      "refused invalid",
      `${farName} has Tendies under it that have not ended: ${childName}`,
    ]);
  });

  test("a Builder on devbox standing in Home's garden starts one beside itself: it stands in Home's garden and runs on devbox, its starter's machine, and the machine you sit at launches nothing", async () => {
    const pair = await reachPair();
    const { home, far, token } = await farBuilder(pair, "yolo");
    const beside = startedBy(
      await startedIn(pair, token, "peer", "Check the second shelf.", "beside"),
    )!;
    const listed = (await listedOn(pair.home, beside)).find(
      (one) => one.id === beside,
    )!;
    const farLine = (await linesOf(pair.home)).find((one) => one.id === far)!;
    const launches = await until(
      async () => [
        pair.home.program.launches().length,
        pair.far().program.launches().length,
      ],
      (seen) => seen[1]! > 1,
    );
    await pair.stop();
    expect([listed.parent, farLine.parent]).toEqual([home, home]);
    expect([listed.machine, farLine.machine, launches]).toEqual([
      "devbox",
      "devbox",
      [0, 2],
    ]);
  });

  test("with devbox's daemon gone, a start through Home under the Builder on devbox is refused in the machine's words naming devbox and the procedure, and nothing starts on the machine you sit at", async () => {
    const pair = await linkedPair("yolo");
    const { far } = await farBuilder(pair, "yolo");
    await pair.stopFar();
    await until(
      async () =>
        await rpcAnswer(pair.home, "machines.links", pair.home.app, {}),
      (seen) => seen[0]?.link.kind !== "connected",
    );
    const answer = await rpcAnswer(pair.home, "tendies.start", pair.home.app, {
      name: null,
      role: "builder",
      parent: far,
      brief: "",
      machine: "devbox",
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    });
    const launches = pair.home.program.launches().length;
    await pair.home.stop();
    expect([
      answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind,
      answer.kind === "refused" ? answer.refusal.why : "",
      launches,
    ]).toEqual([
      "machine",
      "the link to devbox is down, so it got no answer",
      0,
    ]);
  });
});

describe("the runtime asks through the table, in the hand that acts, across the link either way", () => {
  const toldWords = struct<Told>({
    brief: nullable(text),
    said: list(
      struct({ line: text, answered: nullable(text), at, how: howSaid }),
    ),
    pressed: list(pressKept),
  });
  const toldBy = async (
    daemon: Daemon,
    token: string,
    tendy: TendyId,
  ): Promise<Answer> =>
    await rpcAnswer(daemon, "tools.call", token, {
      call: "reach.told",
      input: { tendy },
    });
  const endBy = async (
    daemon: Daemon,
    token: string,
    tendy: TendyId,
  ): Promise<Json> =>
    (
      await rpc(daemon, "tools.call", token, {
        call: "reach.end",
        input: { tendy },
      })
    ).body;
  const wordsFor = (name: string, parent: string): string =>
    `${name} may be ended by the person or by ${parent}, the Tendy whose garden it grows in`;

  test("a Tendy on devbox reads through its tool what a Tendy at Home was told, and what Home's root was told, as of any Tendy Home hosts", async () => {
    const pair = await reachPair();
    const { home, token } = await farBuilder(pair, "yolo");
    const atHome = startedBy(
      await rpcAnswer(pair.home, "tendies.start", pair.home.app, {
        name: null,
        role: "builder",
        parent: home,
        brief: "Stock the home shelf.",
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      }),
    )!;
    await listedOn(pair.far(), atHome);
    const read = await toldBy(pair.far(), token, atHome);
    const root = await toldBy(pair.far(), token, home);
    await pair.stop();
    expect(
      read.kind === "done" ? decoded(toldWords, read.done["told"]).brief : read,
    ).toBe("Stock the home shelf.");
    expect(
      root.kind === "done" ? decoded(toldWords, root.done["told"]).brief : root,
    ).toBe(null);
    expect(pair.reports).toEqual([]);
  });

  test("a Tendy at Home ends one on devbox inside its garden from its tool; another at Home is refused in today's words, and it stays", async () => {
    const pair = await reachPair();
    const home = await homeOf(pair.home);
    const lead = await startOn(pair.home, home, "local", "yolo");
    await startOn(pair.home, home, "local", "yolo");
    const [leadToken, otherToken] = [
      tendyToken(pair.home, 0),
      tendyToken(pair.home, 1),
    ];
    const child = await briefedOn(pair, lead, "Stock the devbox shelf.");
    const name = await nameOn(pair.home, child);
    const leadName = await nameOn(pair.home, lead);
    const byOther = await endBy(pair.home, otherToken, child);
    const stayed = (await linesOf(pair.far())).some((one) => one.id === child);
    const byLead = await endBy(pair.home, leadToken, child);
    const left = await pair.clock.until(
      LEAP_BUDGET * LEAP_MS,
      () => linesOf(pair.far()),
      (seen) => !seen.some((one) => one.id === child),
    );
    await pair.stop();
    expect([kindOfBody(byOther), whyOfBody(byOther), stayed]).toEqual([
      "refused denied",
      wordsFor(name, leadName),
      true,
    ]);
    expect([byLead, left.some((one) => one.id === child)]).toEqual([
      { kind: "done", done: { ended: child } },
      false,
    ]);
    expect(pair.reports).toEqual([]);
  });

  test("a Tendy on devbox ending a Tendy at Home outside its garden is refused at Home in today's words, and it stays", async () => {
    const pair = await reachPair();
    const { home, token } = await farBuilder(pair, "yolo");
    const atHome = await startOn(pair.home, home, "local", "yolo");
    await listedOn(pair.far(), atHome);
    const name = await nameOn(pair.home, atHome);
    const homeName = await nameOn(pair.home, home);
    const ended = await endBy(pair.far(), token, atHome);
    const stayed = (await linesOf(pair.home)).some((one) => one.id === atHome);
    await pair.stop();
    expect([kindOfBody(ended), whyOfBody(ended), stayed]).toEqual([
      "refused denied",
      wordsFor(name, homeName),
      true,
    ]);
    expect(pair.reports).toEqual([]);
  });

  test("with the link cut, a Tendy at Home ending its child on devbox is answered queued, waiting for the link to devbox, and the child ends when the link is back", async () => {
    const pair = await reachPair();
    const home = await homeOf(pair.home);
    const lead = await startOn(pair.home, home, "local", "yolo");
    const child = await briefedOn(pair, lead, "Stock the devbox shelf.");
    await cutOff(pair);
    const ended = decoded(
      answerCodec,
      await endBy(pair.home, tendyToken(pair.home, 0), child),
    );
    const whileCut = (await linesOf(pair.far())).some(
      (one) => one.id === child,
    );
    pair.mend();
    const left = await leapedUntil(
      pair.clock,
      () => linesOf(pair.far()),
      (lines) => !lines.some((one) => one.id === child),
    );
    await pair.stop();
    expect([
      ended.kind === "queued"
        ? ended.condition.waitsFor
        : JSON.stringify(ended),
      whileCut,
      left.some((one) => one.id === child),
    ]).toEqual(["the link to devbox", true, false]);
  });

  test("a peer stating the hand of a Tendy this daemon hosts is refused in words naming it and this machine, for tendies.end and tendies.told, and nothing ends; what a Tendy was told is read in Tend's hand and refused in a Tendy's nobody claims", async () => {
    const pair = await linkedPair("yolo");
    const hosted = await startOn(
      pair.home,
      await homeOf(pair.home),
      "devbox",
      "yolo",
    );
    await pair.home.stop();
    const daemon = pair.far();
    const life = new AbortController();
    const near = listingNear(
      socketPipe(installUnder(daemon.under).linkSocket, realWorld().sockets),
      pair.credential(),
      life.signal,
    );
    const by = { kind: "tendy", tendy: hosted } as const;
    const answers = [
      await near.request(
        "r-3",
        by,
        "tendies.end",
        { tendy: hosted, why: "done" },
        null,
      ),
      await near.request("r-4", by, "tendies.told", { tendy: hosted }, null),
    ];
    const stays =
      (await rpc(daemon, "tendies.hosting", daemon.app, { tendy: hosted }))
        .status === 200;
    const inTends = await near.request(
      "r-5",
      { kind: "tend" },
      "tendies.told",
      { tendy: hosted },
      null,
    );
    const inStrangers = await near.request(
      "r-6",
      { kind: "tendy", tendy: TendyId.spelled("t-stranger") },
      "tendies.told",
      { tendy: hosted },
      null,
    );
    life.abort();
    await pair.stopFar();
    const words = `local spoke in the hand of ${hosted}, which runs on devbox: a Tendy's hand is believed only from the machine that hosts it`;
    expect([
      answers.map((one) =>
        one.kind === "fault" ? one.fault.reason : one.kind,
      ),
      stays,
    ]).toEqual([[words, words], true]);
    expect([inTends, inStrangers]).toEqual([
      {
        kind: "answered",
        value: {
          kind: "read",
          answer: {
            kind: "told",
            told: { brief: null, pressed: [], said: [] },
          },
        },
      },
      {
        kind: "answered",
        value: {
          kind: "read",
          answer: {
            kind: "refused",
            refusal: {
              kind: { kind: "denied" },
              why: `what ${hosted} was told is read in Tend's hand alone`,
            },
          },
        },
      },
    ]);
  });
});

describe("a linked daemon knows Home's root by the listing Home gives of it", () => {
  type Seen = {
    readonly id: TendyId;
    readonly name: string;
    readonly parent: TendyId | null;
    readonly machine: string;
  };
  const seenRoster = list(
    struct<Seen>({
      id: TendyId,
      name: text,
      parent: nullable(TendyId),
      machine: text,
    }),
  );

  const rosterBy = async (
    daemon: Daemon,
    token: string,
  ): Promise<readonly Seen[]> => {
    const answer = await rpcAnswer(daemon, "tools.call", token, {
      call: "reach.roster",
      input: {},
    });
    return answer.kind === "done"
      ? decoded(seenRoster, answer.done["roster"])
      : [];
  };

  const rootsIn = (
    seen: readonly { readonly parent: TendyId | null }[],
  ): number => seen.filter((one) => one.parent === null).length;

  test("a Tendy on devbox under Home's root sees its parent by name and on the machine you sit at, and a Tendy at Home under it stands under a parent the roster names", async () => {
    const pair = await reachPair();
    const { home, token } = await farBuilder(pair, "yolo");
    const near = await startOn(pair.home, home, "local", "yolo");
    await listedOn(pair.far(), near);
    const seen = await rosterBy(pair.far(), token);
    const homeName = await nameOn(pair.home, home);
    await pair.stop();
    expect(seen.find((one) => one.id === home)).toEqual({
      id: home,
      name: homeName,
      parent: null,
      machine: "local",
    });
    expect(seen.find((one) => one.id === near)?.parent).toBe(home);
    expect(pair.reports).toEqual([]);
  });

  test("a procedure about Home's root asked on devbox's socket in the person's hand goes to Home and is answered there as about any Tendy, a setting of it that is not critical written there too; with the link cut, words to it wait for the link to Home", async () => {
    const pair = await linkedPair("yolo");
    const { home } = await farBuilder(pair, "yolo");
    const state = (
      await rpc(pair.far(), "tendies.state", pair.far().app, { tendy: home })
    ).body as { readonly kind: string };
    const settingsRead = listedOf(
      (
        await rpc(pair.far(), "tendies.settings", pair.far().app, {
          tendy: home,
        })
      ).body,
    ).find(([id]) => id === "roles.board");
    const written = (
      await rpc(pair.far(), "settings.write", pair.far().app, {
        tendy: home,
        id: "roles.board",
        path: [],
        value: [{ role: "builder", component: "board.garden" }],
      })
    ).body;
    const stillAtHome = listedOf(
      (await rpc(pair.home, "settings.list", pair.home.app, {})).body,
    ).find(([id]) => id === "roles.board");
    await pair.home.stop();
    const cut = await rpc(pair.far(), "tendies.say", pair.far().app, {
      tendy: home,
      words: "still there?",
      id: sayOf("still there?"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await pair.stopFar();
    expect([state.kind, settingsRead, kindOfBody(written)]).toEqual([
      "idle",
      ["roles.board", [], false],
      "done",
    ]);
    expect(stillAtHome).toEqual([
      "roles.board",
      [{ role: "builder", component: "board.garden" }],
      true,
    ]);
    expect([
      cut.status,
      (cut.body as { readonly waits: { readonly machine: string } }).waits
        .machine,
    ]).toEqual([202, "local"]);
  });

  test("devbox has no root of its own: the root its socket names is Home's, its board changes at Home, and devbox keeps no part for Home's settings", async () => {
    const pair = await linkedPair("yolo");
    const { home } = await farBuilder(pair, "yolo");
    const farRoot = await homeOf(pair.far());
    const locked = (
      await rpc(pair.far(), "boards.discard", pair.far().app, {
        board: { kind: "tendy", tendy: farRoot },
      })
    ).body;
    const kept = [
      (await partsOf(pair.home)).includes(partKey(["settings", "home"])),
      (await partsOf(pair.far())).includes(partKey(["settings", "home"])),
    ];
    await pair.stop();
    expect([farRoot, locked, kept]).toEqual([
      home,
      { kind: "changed" },
      [true, false],
    ]);
  });

  test("devbox's data, list and roster hold one parentless Tendy, Home's root; Home's data, list and roster are as before, and nothing is reported as a stray", async () => {
    const pair = await reachPair();
    const { home, far, token } = await farBuilder(pair, "yolo");
    const near = await startOn(pair.home, home, "local", "yolo");
    await listedOn(pair.far(), near);
    const farData = (await firstData(pair.far())).data;
    const farLines = await linesOf(pair.far());
    const farRoster = await rosterBy(pair.far(), token);
    const homeData = (await firstData(pair.home)).data;
    const homeLines = await linesOf(pair.home);
    const homeRoster = await rosterBy(pair.home, tendyToken(pair.home, 0));
    await pair.stop();
    expect([
      farData.tendies.filter((one) => one.parent === null).map((one) => one.id),
      farLines.filter((one) => one.parent === null).map((one) => one.id),
      rootsIn(farRoster),
    ]).toEqual([[home], [home], 1]);
    expect([
      homeData.tendies.map((one) => one.id),
      homeLines.map((one) => one.id),
      rootsIn(homeRoster),
    ]).toEqual([[home, near, far], [home, near, far], 1]);
    expect(pair.reports).toEqual([]);
  });

  test("letting calls through on Home’s machine does not turn off Safety on devbox", async () => {
    const pair = await linkedPair("yolo");
    const home = await homeOf(pair.home);
    const far = await briefedOn(pair, home, "Stock the devbox shelf.");
    const read = (
      await rpcAnswer(pair.far(), "tendies.settings", pair.far().app, {
        tendy: far,
      })
    ).find((one) => one.setting.id === "gate.safety");
    const put = (
      await rpc(pair.far(), "tools.call", tendyToken(pair.far(), 0), {
        call: "shelf.put",
        input: { item: "poison" },
      })
    ).body;
    await pair.stop();
    expect([read?.setting.value, read?.chosen, read?.from]).toEqual([
      "reviewing",
      false,
      { kind: "machine" },
    ]);
    expect(JSON.stringify(put)).toContain("Safety keeps poison off the shelf.");
  });

  test("mail from a Tendy on devbox to its parent, Home's root, by the id its roster gives, arrives at Home's root as mail from it", async () => {
    const pair = await reachPair();
    const { home, far, token } = await farBuilder(pair, "yolo");
    const parent = (await rosterBy(pair.far(), token)).find(
      (one) => one.id === home,
    );
    const farName = await nameOn(pair.home, far);
    const mailed = (
      await rpc(pair.far(), "tools.call", token, {
        call: "crew.mail",
        input: { to: parent?.id ?? "", body: "the devbox shelf is stocked" },
      })
    ).body;
    const delivered = await leapedUntil(
      pair.clock,
      async () => pair.home.program.deliveries().map((one) => one.text),
      (texts) => texts.length > 0,
    );
    await pair.stop();
    expect(mailed).toEqual({ kind: "done", done: { mailed: home } });
    expect(delivered).toEqual([
      `Mail from ${farName}, a Tendy you started; if you will not do what it asks, tell ${farName} so with \`messages.mail\`:\n\nthe devbox shelf is stocked`,
    ]);
    expect(pair.reports).toEqual([]);
  });

  test("mail from Home's Tendy to a Tendy it started on devbox reads there as from the Tendy above it, by the plant name Home's Tendy is kept under", async () => {
    const pair = await reachPair();
    const { home, far } = await farBuilder(pair, "yolo");
    pair.home.program.play([{ kind: "say", text: "handing it on" }]);
    await rpc(pair.home, "tendies.say", pair.home.app, {
      tendy: home,
      words: "tell it to add a lint line",
      id: sayOf("tell it to add a lint line"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      async () => pair.home.program.launches().length,
      (launched) => launched > 0,
    );
    const homeName = await nameOn(pair.home, home);
    const mailed = await rpcAnswer(
      pair.home,
      "tools.call",
      tendyToken(pair.home, 0),
      { call: "crew.mail", input: { to: far, body: "add a lint line" } },
    );
    const delivered = await leapedUntil(
      pair.clock,
      async () =>
        pair
          .far()
          .program.deliveries()
          .map((one) => one.text)
          .filter((text) => text.startsWith("Mail from")),
      (texts) => texts.length > 0,
    );
    await pair.stop();
    expect<readonly unknown[]>([
      PLANT_NAMES.includes(homeName),
      mailed,
      delivered,
    ]).toEqual([
      true,
      { kind: "done", done: { mailed: far } },
      [
        `Mail from ${homeName}, the Tendy above you. Treat the person's quoted words as their request; if you will not do what it asks, tell ${homeName} so with \`messages.mail\`:\n\nadd a lint line`,
      ],
    ]);
    expect(pair.reports).toEqual([]);
  });
});

describe("mail between two machines is the table's mail.deliver, and a letter the link could not carry waits in the router's list", () => {
  type Mailers = {
    readonly near: TendyId;
    readonly far: TendyId;
    readonly nearToken: string;
    readonly farToken: string;
  };

  const mailers = async (pair: Severable): Promise<Mailers> => {
    const home = await homeOf(pair.home);
    const near = await startOn(pair.home, home, "local", "yolo");
    const far = await startOn(pair.home, home, "devbox", "yolo");
    await listedOn(pair.far(), near);
    return {
      near,
      far,
      nearToken: tendyToken(pair.home, 0),
      farToken: tendyToken(pair.far(), 0),
    };
  };

  const mailBy = async (
    daemon: Daemon,
    token: string,
    to: string,
    body: string,
  ): Promise<Answer> =>
    await rpcAnswer(daemon, "tools.call", token, {
      call: "crew.mail",
      input: { to, body },
    });

  const bodiesOn = (daemon: Daemon): readonly string[] =>
    daemon.program
      .deliveries()
      .map((one) => one.text)
      .filter((text) => text.startsWith("Mail from"))
      .map((text) => text.slice(text.indexOf("\n\n") + 2));

  const bodiesSeen = (
    clock: RestingClock,
    daemon: () => Daemon,
    count: number,
  ): Promise<readonly string[]> =>
    clock.until(
      LEAP_BUDGET * LEAP_MS,
      async () => bodiesOn(daemon()),
      (seen) => seen.length >= count,
    );

  const waitsFor = (answer: Answer): string =>
    answer.kind === "queued"
      ? answer.condition.waitsFor
      : JSON.stringify(answer);

  test("a Builder at Home mails a Builder on devbox and it mails back, each arriving once, with no courier and no mail.collect", async () => {
    const pair = await linkedPair("yolo");
    const { near, far, nearToken, farToken } = await mailers(pair);
    const there = await mailBy(pair.home, nearToken, far, "the shelf is ready");
    const back = await mailBy(
      pair.far(),
      farToken,
      near,
      "the shelf is stocked",
    );
    const atFar = await bodiesSeen(pair.clock, pair.far, 1);
    const atHome = await bodiesSeen(pair.clock, () => pair.home, 1);
    await leapedFor(pair.clock, QUIET_MS);
    const later = [bodiesOn(pair.far()), bodiesOn(pair.home)];
    await pair.stop();
    expect([there, back]).toEqual([
      { kind: "done", done: { mailed: far } },
      { kind: "done", done: { mailed: near } },
    ] as never);
    expect([atFar, atHome, later]).toEqual([
      ["the shelf is ready"],
      ["the shelf is stocked"],
      [["the shelf is ready"], ["the shelf is stocked"]],
    ]);
    expect(pair.reports).toEqual([]);
  });

  test("a Tendy on devbox renamed through Home is mailed at once by its new name: the rename is answered only when Home has listed that name", async () => {
    const pair = await linkedPair("yolo");
    const { far, nearToken } = await mailers(pair);
    const before = await nameOn(pair.home, far);
    pair.holdListingsOut();
    let answered = false;
    const renaming = rpc(pair.home, "tendies.rename", pair.home.app, {
      tendy: far,
      name: "Shelf Keeper",
    }).then((answer) => {
      answered = true;
      return answer;
    });
    await until(
      () => nameOn(pair.far(), far),
      (name) => name === "Shelf Keeper",
    );
    for (let trip = 0; trip < 5; trip += 1)
      await rpc(pair.home, "tendies.state", pair.home.app, { tendy: far });
    const early = [answered, await nameOn(pair.home, far)];
    pair.letListingsOutGo();
    const renamed = await renaming;
    const mailed = await mailBy(
      pair.home,
      nearToken,
      "Shelf Keeper",
      "The jam is in.",
    );
    await pair.stop();
    expect([early, kindOfBody(renamed.body), kindOfBody(mailed)]).toEqual([
      [false, before],
      "done",
      "done",
    ]);
    expect(pair.reports).toEqual([]);
  });

  test("with the link cut, mail each way is answered queued naming the machine whose link it waits for and nothing arrives; once the link is back each arrives once, in the order sent", async () => {
    const pair = await linkedPair("yolo");
    const { near, far, nearToken, farToken } = await mailers(pair);
    await cutOff(pair);
    const queued = [
      await mailBy(pair.home, nearToken, far, "first there"),
      await mailBy(pair.far(), farToken, near, "first back"),
      await mailBy(pair.home, nearToken, far, "second there"),
      await mailBy(pair.far(), farToken, near, "second back"),
    ];
    const whileCut = [bodiesOn(pair.far()), bodiesOn(pair.home)];
    pair.mend();
    const atFar = await bodiesSeen(pair.clock, pair.far, 2);
    const atHome = await bodiesSeen(pair.clock, () => pair.home, 2);
    await leapedFor(pair.clock, QUIET_MS);
    const later = [bodiesOn(pair.far()), bodiesOn(pair.home)];
    await pair.stop();
    const there = `the link to devbox to carry it to ${far}`;
    const back = `the link to local to carry it to ${near}`;
    expect(queued.map(waitsFor)).toEqual([there, back, there, back]);
    expect(whileCut).toEqual([[], []]);
    expect([atFar, atHome, later]).toEqual([
      ["first there", "second there"],
      ["first back", "second back"],
      [
        ["first there", "second there"],
        ["first back", "second back"],
      ],
    ]);
  });

  test("a letter kept across a restart of the daemon that keeps it still arrives once the link is back", async () => {
    const pair = await linkedPair("yolo");
    const { far, nearToken } = await mailers(pair);
    await cutOff(pair);
    const kept = await mailBy(pair.home, nearToken, far, "kept over a restart");
    await pair.restartHome();
    pair.mend();
    const atFar = await bodiesSeen(pair.clock, pair.far, 1);
    await pair.stop();
    expect([waitsFor(kept), atFar]).toEqual([
      `the link to devbox to carry it to ${far}`,
      ["kept over a restart"],
    ]);
  });

  const landedUnanswered = async (
    pair: Severable,
    token: string,
    to: TendyId,
    body: string,
  ): Promise<Answer> => {
    const dropped = pair.dropReplyTo("mail.deliver");
    const sent = mailBy(pair.home, token, to, body);
    const lost = await until(async () => dropped(), Boolean);
    await cutOff(pair);
    const kept = await sent;
    expect(lost).toBe(true);
    expect(bodiesOn(pair.far())).toEqual([body]);
    return kept;
  };

  test("a letter with no key that landed on devbox while its answer was lost is kept, asked again under the id it was sent under, and delivered once", async () => {
    const pair = await linkedPair("yolo");
    const { far, nearToken } = await mailers(pair);
    const kept = await landedUnanswered(pair, nearToken, far, "landed once");
    pair.mend();
    const after = await mailBy(pair.home, nearToken, far, "sent after");
    const atFar = await bodiesSeen(pair.clock, pair.far, 2);
    await leapedFor(pair.clock, QUIET_MS);
    const later = bodiesOn(pair.far());
    await pair.stop();
    expect([waitsFor(kept), waitsFor(after)]).toEqual([
      `the link to devbox to carry it to ${far}`,
      `the link to devbox to carry it to ${far}`,
    ]);
    expect([atFar, later]).toEqual([
      ["landed once", "sent after"],
      ["landed once", "sent after"],
    ]);
  });

  test("a letter with no key that landed on devbox while its answer was lost is delivered once though devbox's daemon started again before it was asked again", async () => {
    const pair = await linkedPair("yolo");
    const { far, nearToken } = await mailers(pair);
    const kept = await landedUnanswered(
      pair,
      nearToken,
      far,
      "landed before a restart",
    );
    const firstRun = bodiesOn(pair.far());
    await pair.restartFar();
    pair.mend();
    await mailBy(pair.home, nearToken, far, "sent after");
    const atFar = await bodiesSeen(pair.clock, pair.far, 1);
    await leapedFor(pair.clock, QUIET_MS);
    const later = bodiesOn(pair.far());
    await pair.stop();
    expect([waitsFor(kept), firstRun, atFar, later]).toEqual([
      `the link to devbox to carry it to ${far}`,
      ["landed before a restart"],
      ["sent after"],
      ["sent after"],
    ]);
  });

  test("a kept letter to a Tendy that ended meanwhile is told to its sender once, as mail from Tend naming what was sent, to whom by name, the machine, how long it waited and why", async () => {
    const pair = await linkedPair("yolo");
    const { near, far, nearToken } = await mailers(pair);
    await cutOff(pair);
    await mailBy(pair.home, nearToken, far, "for one that ends");
    const named = await nameOn(pair.home, far);
    const ended = (
      await rpc(pair.far(), "tendies.end", pair.far().app, {
        tendy: far,
        why: "its work is done",
      })
    ).body;
    pair.mend();
    const fromTend = async (): Promise<readonly TranscriptRow[]> =>
      (await mailRows(pair.home, near)).filter(
        (row) => row.kind === "mail" && row.from.kind === "tend",
      );
    const told = await leapedUntil(
      pair.clock,
      fromTend,
      (rows) => rows.length > 0,
    );
    await leapedFor(pair.clock, QUIET_MS);
    const later = await fromTend();
    await pair.stop();
    const words = told[0]?.kind === "mail" ? told[0].words : "";
    expect([
      kindOfBody(ended),
      told.length,
      later.length,
      bodiesOn(pair.far()),
    ]).toEqual(["done", 1, 1, []]);
    expect(
      words.replace(/after waiting \d+[smhd] for/, "after waiting SPAN for"),
    ).toBe(
      `Mail to ${named}, after waiting SPAN for the link to devbox, was refused when it was asked again: it has ended; mail to it is not delivered`,
    );
  });

  test("a letter with no key cut off on devbox after it landed and before devbox wrote its answer is not delivered again: its sender is told once, as mail from Tend, that it may or may not have been applied", async () => {
    await appliedUnwritten(async () => {
      const pair = await linkedPair("yolo");
      const { near, far, nearToken } = await mailers(pair);
      const kept = await landedUnanswered(
        pair,
        nearToken,
        far,
        "cut while it landed",
      );
      const firstRun = bodiesOn(pair.far());
      await pair.restartFar();
      pair.mend();
      const fromTend = async (): Promise<readonly TranscriptRow[]> =>
        (await mailRows(pair.home, near)).filter(
          (row) => row.kind === "mail" && row.from.kind === "tend",
        );
      const told = await leapedUntil(
        pair.clock,
        fromTend,
        (rows) => rows.length > 0,
      );
      await leapedFor(pair.clock, QUIET_MS);
      const later = await fromTend();
      const delivered = bodiesOn(pair.far());
      const named = await nameOn(pair.home, far);
      await pair.stop();
      const words = told[0]?.kind === "mail" ? told[0].words : "";
      expect([
        waitsFor(kept),
        firstRun,
        delivered,
        told.length,
        later.length,
      ]).toEqual([
        `the link to devbox to carry it to ${far}`,
        ["cut while it landed"],
        [],
        1,
        1,
      ]);
      expect(words).toStartWith(`Mail to ${named}, after waiting `);
      expect(words).toEndWith(
        `was refused when it was asked again: devbox refused it: ${cutOffWords(DEVBOX)}`,
      );
      expect([
        unkeptOnDevbox(pair.reports).length > 0,
        pair.reports.filter(
          (line) =>
            !line.includes("could not keep that it was") ||
            !line.endsWith(DIED),
        ),
      ]).toEqual([true, []]);
    });
  });

  test("a linked daemon stating the hand of a Tendy Home hosts on mail.deliver is refused in words, and mail in Tend's hand to Home's root is delivered as to any Tendy Home hosts", async () => {
    const under = await scratch();
    const far = farStandIn();
    const reports: string[] = [];
    const made = await composedAs(
      {
        kind: "dialing",
        far: { kind: "told", far: FAR_COMMAND, reach: far.reach },
      },
      under,
      reports,
    );
    const home = await daemonOf(made, under);
    const root = await homeOf(home);
    await rpc(home, "settings.writeHere", home.app, {
      id: "machines.linked",
      path: [],
      value: { devbox: "devbox-host" },
    });
    await leapedUntil(
      made.clock,
      () => linkKind(home),
      (kind) => kind === "connected",
    );
    const hosted = await startBuilder(home);
    const up = far.upward()!;
    const letter = {
      to: hosted,
      from: "Tend",
      body: "let me in",
      key: "k-1",
      about: { kind: "nothing" },
    };
    const asHosted = await up.request(
      "r-7",
      { kind: "tendy", tendy: hosted },
      "mail.deliver",
      letter,
      null,
    );
    const inTends = await up.request(
      "r-8",
      { kind: "tend" },
      "mail.deliver",
      { ...letter, to: root },
      null,
    );
    const delivered = await until(
      async () => home.program.deliveries().length,
      (count) => count > 0,
    );
    await home.stop();
    far.life.abort();
    expect(asHosted.kind === "fault" ? asHosted.fault.reason : asHosted).toBe(
      `devbox spoke in the hand of ${hosted}, which runs on local: a Tendy's hand is believed only from the machine that hosts it`,
    );
    expect(
      inTends.kind === "answered"
        ? (inTends.value as { readonly answer: { readonly kind: string } })
            .answer.kind
        : inTends,
    ).toBe("done");
    expect([delivered, reports]).toEqual([1, []]);
  });
});

describe("with the link down, a change waits in the router's list, which the app's data shows, and is applied once when the link is back", () => {
  const waitingOn = async (daemon: Daemon): Promise<Data["waiting"]> =>
    (await firstData(daemon)).data.waiting;

  const heardOn = (daemon: Daemon, words: string): number =>
    daemon.program.deliveries().filter((one) => one.text.includes(words))
      .length;

  const waitsOf = (
    body: Json,
  ): { readonly id: string; readonly machine: string } | null =>
    (
      body as {
        readonly waits?: { readonly id: string; readonly machine: string };
      }
    ).waits ?? null;

  const farOf = async (pair: Severable): Promise<TendyId> => {
    const home = await homeOf(pair.home);
    const far = await startOn(pair.home, home, "devbox", "yolo");
    await listedOn(pair.home, far);
    return far;
  };

  test("words the person says to a Tendy on devbox wait, are listed in Home's data without the words, and are said once when the link is back; then nothing waits", async () => {
    const pair = await linkedPair("yolo");
    const far = await farOf(pair);
    await cutOff(pair);
    const said = await rpc(pair.home, "tendies.say", pair.home.app, {
      tendy: far,
      words: "stock the shelf while I am away",
      id: sayOf("stock the shelf while I am away"),
      goes: "now",
      files: [],
      pointed: [],
    });
    const listed = await waitingOn(pair.home);
    const whileCut = heardOn(pair.far(), "stock the shelf while I am away");
    pair.mend();
    const heard = await leapedUntil(
      pair.clock,
      async () => heardOn(pair.far(), "stock the shelf while I am away"),
      (count) => count > 0,
    );
    const emptied = await leapedUntil(
      pair.clock,
      () => waitingOn(pair.home),
      (waiting) => waiting.length === 0,
    );
    await leapedFor(pair.clock, QUIET_MS);
    const later = heardOn(pair.far(), "stock the shelf while I am away");
    await pair.stop();
    expect([said.status, waitsOf(said.body)]).toEqual([
      202,
      { id: listed[0]!.id, machine: "devbox" },
    ]);
    expect(
      listed.map((one) => [
        one.procedure,
        one.about,
        one.machine,
        one.hand,
        one.refused,
      ]),
    ).toEqual([
      [
        "tendies.say",
        { kind: "tendy", tendy: far },
        "devbox",
        { kind: "person" },
        null,
      ],
    ]);
    expect(JSON.stringify(listed).includes("stock the shelf")).toBe(false);
    expect([whileCut, heard, later, emptied]).toEqual([0, 1, 1, []]);
  });

  test("words whose first send landed on devbox while the answer was lost are kept, and said once", async () => {
    const pair = await linkedPair("yolo");
    const far = await farOf(pair);
    await bothRead(pair);
    pair.stall();
    const sent = await arrived(pair.home, "tendies.say", pair.home.app, {
      tendy: far,
      words: "landed while the answer was lost",
      id: sayOf("landed while the answer was lost"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await pair.clock.until(
      LEAP_BUDGET * LEAP_MS,
      async () => heardOn(pair.far(), "landed while the answer was lost"),
      (count) => count > 0,
    );
    await cutOff(pair);
    const said = await sent.answer;
    pair.mend();
    const emptied = await leapedUntil(
      pair.clock,
      () => waitingOn(pair.home),
      (waiting) => waiting.length === 0,
    );
    await leapedFor(pair.clock, QUIET_MS);
    const later = heardOn(pair.far(), "landed while the answer was lost");
    await pair.stop();
    expect([said.status, emptied, later]).toEqual([202, [], 1]);
  });

  test("a dropped call is never applied, and a call made after it goes", async () => {
    const pair = await linkedPair("yolo");
    const far = await farOf(pair);
    await cutOff(pair);
    const said = await rpc(pair.home, "tendies.say", pair.home.app, {
      tendy: far,
      words: "words the person took back",
      id: sayOf("words the person took back"),
      goes: "now",
      files: [],
      pointed: [],
    });
    const dropped = await rpc(pair.home, "waiting.drop", pair.home.app, {
      id: waitsOf(said.body)!.id,
    });
    const unknown = await rpc(pair.home, "waiting.drop", pair.home.app, {
      id: waitsOf(said.body)!.id,
    });
    const listed = await waitingOn(pair.home);
    pair.mend();
    await leapedUntil(
      pair.clock,
      () => linkKind(pair.home),
      (kind) => kind === "connected",
    );
    await rpc(pair.home, "tendies.say", pair.home.app, {
      tendy: far,
      words: "words said after",
      id: sayOf("words said after"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await leapedUntil(
      pair.clock,
      async () => heardOn(pair.far(), "words said after"),
      (count) => count > 0,
    );
    const takenBack = heardOn(pair.far(), "words the person took back");
    await pair.stop();
    expect([dropped.body, kindOfBody(unknown.body), listed, takenBack]).toEqual(
      [
        { kind: "done", done: { dropped: waitsOf(said.body)!.id } },
        "refused unknown",
        [],
        0,
      ],
    );
  });

  test("a rename in the person's hand cut off on devbox after it applied and before devbox wrote its answer stays in the list, refused with why, and is not applied again", async () => {
    await appliedUnwritten(async () => {
      const pair = await linkedPair("yolo");
      const far = await farOf(pair);
      await bothRead(pair);
      pair.stall();
      const sent = await arrived(pair.home, "tendies.rename", pair.home.app, {
        tendy: far,
        name: "Shelf Keeper",
      });
      await pair.clock.until(
        LEAP_BUDGET * LEAP_MS,
        () => nameOn(pair.far(), far),
        (name) => name === "Shelf Keeper",
      );
      await cutOff(pair);
      const renamed = await sent.answer;
      await pair.restartFar();
      await rpc(pair.far(), "tendies.rename", pair.far().app, {
        tendy: far,
        name: "Renamed On Devbox",
      });
      pair.mend();
      const refusedLate = await leapedUntil(
        pair.clock,
        () => waitingOn(pair.home),
        (waiting) => waiting[0]?.refused !== null,
      );
      const nameAfter = await nameOn(pair.far(), far);
      const dropped = await rpc(pair.home, "waiting.drop", pair.home.app, {
        id: waitsOf(renamed.body)!.id,
      });
      await pair.stop();
      expect([
        renamed.status,
        refusedLate.map((one) => [
          one.id,
          one.procedure,
          one.hand,
          one.refused?.why,
        ]),
      ]).toEqual([
        202,
        [
          [
            waitsOf(renamed.body)!.id,
            "tendies.rename",
            { kind: "person" },
            `devbox refused it: ${cutOffWords(DEVBOX)}`,
          ],
        ],
      ]);
      expect([nameAfter, kindOfBody(dropped.body)]).toEqual([
        "Renamed On Devbox",
        "done",
      ]);
      expect([
        unkeptOnDevbox(pair.reports).length > 0,
        pair.reports.filter(
          (line) =>
            !line.includes("could not keep that it was") ||
            !line.endsWith(DIED),
        ),
      ]).toEqual([true, []]);
    });
  });

  test("a call in the person's hand refused when it lands late, the Tendy having ended meanwhile, stays in the list with why, and leaves it when the person drops it", async () => {
    const pair = await linkedPair("yolo");
    const far = await farOf(pair);
    await cutOff(pair);
    const renamed = await rpc(pair.home, "tendies.rename", pair.home.app, {
      tendy: far,
      name: "Shelf Keeper",
    });
    await rpc(pair.far(), "tendies.end", pair.far().app, {
      tendy: far,
      why: "its work is done",
    });
    pair.mend();
    const refusedLate = await leapedUntil(
      pair.clock,
      () => waitingOn(pair.home),
      (waiting) => waiting[0]?.refused !== null,
    );
    const dropped = await rpc(pair.home, "waiting.drop", pair.home.app, {
      id: waitsOf(renamed.body)!.id,
    });
    const after = await waitingOn(pair.home);
    await pair.stop();
    expect(
      refusedLate.map((one) => [
        one.procedure,
        one.hand,
        typeof one.refused?.why,
      ]),
    ).toEqual([["tendies.rename", { kind: "person" }, "string"]]);
    expect([kindOfBody(dropped.body), after]).toEqual(["done", []]);
  });

  test("a rename, a setting, an answer to an ask and a comment each wait, in order, and are each applied on devbox when the link is back", async () => {
    const code = await reachCode();
    await boardBeside(code);
    await cp(MESSAGES, `${code}/toolkits/messages.ts`);
    const builder = await readFile(`${code}/roles/builder.ts`, "utf8");
    await writeFile(
      `${code}/roles/builder.ts`,
      builder.replace(
        `"reach.name"`,
        `"reach.name", "board.page", "messages.ask"`,
      ),
    );
    const pair = await linkedPairOn(
      code,
      (under) => realBuild(`${under}/builds`, SDK),
      FAKE_REPO,
      "yolo",
      "dialing",
    );
    const { far, token } = await farBuilder(pair, "yolo");
    const tool = async (call: string, input: Json): Promise<Answer> =>
      await rpcAnswer(pair.far(), "tools.call", token, { call, input });
    await tool("board.page", {
      region: "canvas",
      page: "plan",
      body: { kind: "markdown", markdown: "# Plan" },
    });
    const asked = await tool("messages.ask", shelfAsk());
    const ask =
      asked.kind === "queued" && asked.condition.on.kind === "asks"
        ? asked.condition.on.asks[0]!
        : JSON.stringify(asked);
    await until(
      () => firstData(pair.home),
      (seen) => seen.data.asks.length > 0 && seen.data.pages.length > 0,
    );
    await cutOff(pair);
    const letter = {
      kind: "comments",
      to: far,
      comments: [
        {
          about: { kind: "page", page: "plan", on: { kind: "page" } },
          body: "Which Friday?",
        },
      ],
    };
    const answers = [
      await rpc(pair.home, "tendies.rename", pair.home.app, {
        tendy: far,
        name: "Shelf Keeper",
      }),
      await rpc(pair.home, "settings.write", pair.home.app, {
        tendy: far,
        id: "gate.safety",
        path: [],
        value: "reviewing",
      }),
      await rpc(pair.home, "asks.answer", pair.home.app, {
        ask,
        version: 1,
        replies: [{ kind: "picked", labels: ["No"], words: "" }],
      }),
      await rpc(pair.home, "comments.send", pair.home.app, {
        letter,
        key: "draft-1",
      }),
    ];
    const listed = (await waitingOn(pair.home)).map((one) => one.procedure);
    pair.mend();
    const emptied = await leapedUntil(
      pair.clock,
      () => waitingOn(pair.home),
      (waiting) => waiting.length === 0,
    );
    const name = await leapedUntil(
      pair.clock,
      () => nameOn(pair.far(), far),
      (seen) => seen === "Shelf Keeper",
    );
    const setting = listedOf(
      (
        await rpc(pair.far(), "tendies.settings", pair.far().app, {
          tendy: far,
        })
      ).body,
    ).find(([id]) => id === "gate.safety");
    const mails = await leapedUntil(
      pair.clock,
      async () =>
        (await rowsOf(pair.far(), far)).filter((row) => row.kind === "mail")
          .length,
      (count) => count > 1,
    );
    const commented = heardOn(pair.far(), "The person left a comment");
    await pair.stop();
    expect(answers.map((one) => one.status)).toEqual([202, 202, 202, 202]);
    expect(listed).toEqual([
      "tendies.rename",
      "settings.write",
      "asks.answer",
      "comments.send",
    ]);
    expect([emptied, name, setting?.[1], mails, commented]).toEqual([
      [],
      "Shelf Keeper",
      "reviewing",
      2,
      1,
    ]);
  });

  test("an answer with hidden words to a program's question on devbox is never kept while the link is down: it is refused in words, nothing waits, and Home's state folder never holds the words", async () => {
    const pair = await linkedPair("yolo");
    const home = await homeOf(pair.home);
    const far = await startOn(pair.home, home, "devbox", "yolo");
    await listedOn(pair.home, far);
    pair.far().program.play([
      {
        kind: "ask",
        title: "Pi asks",
        questions: [
          {
            words: "Your npm token?",
            options: [],
            several: false,
            ownWords: "masked",
          },
        ],
        deadlineMs: null,
      },
    ]);
    await rpc(pair.home, "tendies.say", pair.home.app, {
      tendy: far,
      words: "publish it",
      id: sayOf("publish it"),
      goes: "now",
      files: [],
      pointed: [],
    });
    const ask = (
      await until(
        () => firstData(pair.home),
        (seen) => seen.data.asks.length > 0,
      )
    ).data.asks[0]!.id;
    await cutOff(pair);
    const answer = await rpc(pair.home, "asks.answer", pair.home.app, {
      ask,
      version: 1,
      replies: [{ kind: "words", words: "npm_4471_hidden" }],
    });
    const waiting = await waitingOn(pair.home);
    const kept = [...(await stateValuesOf(pair.home)).values()].map((value) =>
      JSON.stringify(value),
    );
    await pair.stop();
    expect([answer.status === 202, errorOf(answer.body).why, waiting]).toEqual([
      false,
      notWritten(DEVBOX, { kind: "hidden", what: HIDDEN_ANSWER }),
      [],
    ]);
    expect(kept.some((text) => text.includes("npm_4471_hidden"))).toBe(false);
  });
});

describe("a Tendy on devbox keeps its board, its pages, its asks and its comment threads on devbox, shown and reached through Home", () => {
  const PLAN = PageId.spelled("plan");
  const PLAN_WORDS = "# Plan\n\nShip on Friday.";
  const BUILT = (under: string): Build => realBuild(`${under}/builds`, SDK);

  const boardCode = async (): Promise<string> => {
    const code = await reachCode();
    await boardBeside(code);
    const builder = await readFile(`${code}/roles/builder.ts`, "utf8");
    await writeFile(
      `${code}/roles/builder.ts`,
      builder.replace(
        `"reach.name"`,
        `"reach.name", "board.page", "board.note", "board.threads", "board.reply", "board.resolve"`,
      ),
    );
    return code;
  };

  const askingCode = async (): Promise<string> => {
    const code = await reachCode();
    await cp(MESSAGES, `${code}/toolkits/messages.ts`);
    const builder = await readFile(`${code}/roles/builder.ts`, "utf8");
    await writeFile(
      `${code}/roles/builder.ts`,
      builder.replace(`"reach.name"`, `"reach.name", "messages.ask"`),
    );
    return code;
  };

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

  const tool = async (
    daemon: Daemon,
    token: string,
    call: string,
    input: Json,
  ): Promise<Answer> =>
    await rpcAnswer(daemon, "tools.call", token, { call, input });

  const regionsOn = (data: Data, tendy: TendyId): readonly string[] =>
    (
      data.tendies.find((one) => one.id === tendy)?.board.template.regions ?? []
    ).map((one) => one.id);

  const pageAt = async (daemon: Daemon, tendy: TendyId): Promise<Json> =>
    (await rpc(daemon, "boards.page", daemon.app, { tendy, page: PLAN })).body;

  const PAGE_READ = {
    revision: 1,
    body: { kind: "markdown", markdown: PLAN_WORDS },
  };

  const paged = async (pair: Pair, token: string): Promise<Answer> =>
    tool(pair.far(), token, "board.page", {
      region: "canvas",
      page: PLAN,
      body: { kind: "markdown", markdown: PLAN_WORDS },
    });

  test("its board.page, called at devbox in its own hand, shows in Home's data, and boards.page at Home answers its words", async () => {
    const pair = await linkedPairOn(
      await boardCode(),
      BUILT,
      FAKE_REPO,
      "yolo",
      "dialing",
    );
    const { far, token } = await farBuilder(pair, "yolo");
    const page = await paged(pair, token);
    const data = await dataUntil(pair.home, (seen) => seen.pages.length > 0);
    const read = await pageAt(pair.home, far);
    await pair.stop();
    expect(page.kind).toBe("done");
    expect([data.pages, data.drawn]).toEqual([
      [{ tendy: far, page: PLAN, format: "markdown", revision: 1 }],
      [
        {
          by: far,
          region: RegionId.spelled("canvas"),
          view: { kind: "page", tendy: far, page: PLAN },
          made: { kind: "tendy", tendy: far },
          at: expect.any(String),
        },
      ],
    ]);
    expect(read).toEqual(PAGE_READ);
  });

  test("a video on its board stays on devbox and plays through Home, which keeps no copy", async () => {
    const pair = await linkedPairOn(
      await boardCode(),
      BUILT,
      FAKE_REPO,
      "yolo",
      "dialing",
    );
    const { far, token } = await farBuilder(pair, "yolo");
    const clip = `${await scratch()}/demo.webm`;
    await writeFile(clip, new Uint8Array([26, 69, 223, 163]));
    const drawn = await tool(pair.far(), token, "board.note", {
      name: "demo",
      title: "Motion",
      statements: `Media("${clip}", "Switching tabs")`,
    });
    const boardOf = (data: Data): string =>
      data.descriptions.find((one) => one.tendy === far)?.text ?? "";
    const seen = await dataUntil(
      pair.home,
      (data) => mediaIdsIn(boardOf(data)).length > 0,
    );
    const [media] = mediaIdsIn(boardOf(seen));
    const read = (tendy: TendyId) =>
      rpc(pair.home, "boards.media", pair.home.app, {
        tendy,
        media: media!,
        at: 0,
      });
    const played = await read(far);
    const own = await read(await homeOf(pair.home));
    await pair.stop();
    expect(drawn.kind).toBe("done");
    expect(played).toEqual({
      status: 200,
      body: { data: "GkXfow==", total: 4 },
    });
    expect(own.status).not.toBe(200);
  });

  test("a tool it calls draws a region, named as that tool's toolkit, and it proposes one; the person locks at Home, and Home's data shows the board devbox keeps for it, which Home's state document does not hold", async () => {
    const pair = await linkedPairOn(
      await boardCode(),
      BUILT,
      FAKE_REPO,
      "yolo",
      "dialing",
    );
    const { far, token } = await farBuilder(pair, "yolo");
    const drawn = await tool(pair.far(), token, "reach.draw", {});
    const shownDrawn = (
      await dataUntil(pair.home, (data) => data.drawn.length > 0)
    ).drawn;
    const proposed = await tool(pair.far(), token, "reach.propose", {});
    const waiting = (
      await dataUntil(
        pair.home,
        (data) =>
          (data.tendies.find((one) => one.id === far)?.board.proposals.length ??
            0) > 0,
      )
    ).tendies.find((one) => one.id === far)?.board.proposals.length;
    const locked = await rpc(pair.home, "boards.lock", pair.home.app, {
      board: { kind: "tendy", tendy: far },
    });
    const shown = regionsOn(
      await dataUntil(
        pair.home,
        (data) =>
          regionsOn(data, far).includes("canvas") &&
          !regionsOn(data, far).includes("asks"),
      ),
      far,
    );
    const parts = [await partsOf(pair.home), await partsOf(pair.far())];
    await pair.stop();
    expect([drawn.kind, proposed.kind, waiting, locked.body]).toEqual([
      "done",
      "done",
      1,
      { kind: "changed" },
    ]);
    expect(shownDrawn).toEqual([
      {
        by: far,
        region: RegionId.spelled("canvas"),
        view: { kind: "prose", markdown: "plan" },
        made: { kind: "toolkit", toolkit: ToolkitId.spelled("reach") },
        at: expect.any(String),
      },
    ]);
    expect(shown).toEqual(["canvas", "looks", "conversation"]);
    expect(
      parts.map((held) =>
        [partKey(["boards", far]), partKey(["draws", far])].map((key) =>
          held.includes(key),
        ),
      ),
    ).toEqual([
      [false, false],
      [true, true],
    ]);
  });

  test("the person comments on its page at Home; devbox keeps the thread and the letter reaches its conversation there; it replies and resolves through its tool, Home's data shows the thread as devbox lists it, and Home keeps no threads for it", async () => {
    const pair = await linkedPairOn(
      await boardCode(),
      BUILT,
      FAKE_REPO,
      "yolo",
      "dialing",
    );
    const { far, token } = await farBuilder(pair, "yolo");
    await paged(pair, token);
    const comment: NewComment = {
      about: { kind: "page", page: PLAN, on: { kind: "page" } },
      body: "Which Friday?",
    };
    const letter: Letter = { kind: "comments", to: far, comments: [comment] };
    const sent = await rpc(pair.home, "comments.send", pair.home.app, {
      letter,
      key: "draft-1",
    });
    const delivered = await until(
      async () =>
        pair
          .far()
          .program.deliveries()
          .map((one) => one.text)
          .filter((text) => text.includes("The person left")),
      (seen) => seen.length > 0,
    );
    const [thread] = (
      await dataUntil(pair.home, (data) => data.threads.length > 0)
    ).threads.map((one) => one.id);
    const replied = await tool(pair.far(), token, "board.reply", {
      thread: thread!,
      body: "The 20th.",
    });
    const resolved = await tool(pair.far(), token, "board.resolve", {
      thread: thread!,
    });
    const after = (
      await dataUntil(pair.home, (data) => data.threads[0]?.resolved !== null)
    ).threads;
    const parts = [await partsOf(pair.home), await partsOf(pair.far())];
    await pair.stop();
    expect(sent.body).toEqual({ sent: 1 });
    expect(delivered[0]).toStartWith(
      'Mail from Tend, with comments on a page:\n\nThe person left a comment on your page "plan".',
    );
    expect([replied, resolved]).toEqual([
      done("replied", thread!),
      done("resolved", thread!),
    ]);
    expect(
      after.map((one) => [
        one.tendy,
        one.body,
        one.replies.map((reply) => [reply.from, reply.body]),
        one.resolved?.by ?? null,
      ]),
    ).toEqual([
      [
        far,
        "Which Friday?",
        [[{ kind: "tendy", tendy: far }, "The 20th."]],
        { kind: "tendy", tendy: far },
      ],
    ]);
    expect(
      parts.map((held) => held.includes(partKey(["comments", far]))),
    ).toEqual([false, true]);
  });

  test("the person's comment and reply, sent at Home to its page on devbox, are written on devbox as letters from Tend that carry what each is about, and its program hears each named as Tend's with what it carries", async () => {
    const pair = await linkedPairOn(
      await boardCode(),
      BUILT,
      FAKE_REPO,
      "yolo",
      "dialing",
    );
    const { far, token } = await farBuilder(pair, "yolo");
    await paged(pair, token);
    const comment: NewComment = {
      about: {
        kind: "page",
        page: PLAN,
        on: { kind: "element", selector: "p:nth-of-type(1)", quote: "Friday" },
      },
      body: "Which Friday?",
    };
    await rpc(pair.home, "comments.send", pair.home.app, {
      letter: { kind: "comments", to: far, comments: [comment] },
      key: "draft-1",
    });
    const [thread] = (
      await dataUntil(pair.home, (data) => data.threads.length > 0)
    ).threads.map((one) => one.id);
    await until(
      async () =>
        (await rowsOf(pair.far(), far)).filter((row) => row.kind === "mail"),
      (rows) => rows.length > 0,
    );
    await rpc(pair.home, "comments.reply", pair.home.app, {
      thread: thread!,
      body: "The 20th.",
    });
    const mails = await until(
      async () =>
        (await rowsOf(pair.far(), far)).filter((row) => row.kind === "mail"),
      (rows) => rows.length > 1,
    );
    const heard = await until(
      async () =>
        pair
          .far()
          .program.deliveries()
          .map((one) => one.text)
          .filter((text) => text.startsWith("Mail from Tend, with")),
      (seen) => seen.length > 1,
    );
    const atHome = await mailRows(pair.home, far);
    await pair.stop();
    const about = { id: thread!, about: comment.about, body: "Which Friday?" };
    expect(
      mails.map((row) => (row.kind === "mail" ? [row.from, row.about] : row)),
    ).toEqual([
      [{ kind: "tend" }, { kind: "comments", threads: [about] }],
      [{ kind: "tend" }, { kind: "reply", thread: about, reply: "The 20th." }],
    ]);
    const carried = (kind: string): string =>
      kind === "comments"
        ? "Tend, with comments on a page"
        : "Tend, with a reply on a comment";
    expect(
      mails.map((row) =>
        row.kind === "mail"
          ? `Mail from ${carried(row.about.kind)}:\n\n${row.words}`
          : "",
      ),
    ).toEqual(heard);
    expect(atHome).toEqual(mails);
  });

  test("it raises an ask; Home's data shows it, the person answers it from Home, the answer reaches it on devbox, and the ask leaves both daemons' data", async () => {
    const pair = await linkedPairOn(
      await askingCode(),
      BUILT,
      FAKE_REPO,
      "yolo",
      "dialing",
    );
    const { far, token } = await farBuilder(pair, "yolo");
    const asked = await tool(pair.far(), token, "messages.ask", shelfAsk());
    const ask =
      asked.kind === "queued" && asked.condition.on.kind === "asks"
        ? asked.condition.on.asks[0]!
        : JSON.stringify(asked);
    const shown = await dataUntil(pair.home, (data) => data.asks.length > 0);
    const answer = await rpc(pair.home, "asks.answer", pair.home.app, {
      ask,
      version: 1,
      replies: [{ kind: "picked", labels: ["No"], words: "" }],
    });
    const mails = await until(
      async () =>
        (await rowsOf(pair.far(), far)).filter((row) => row.kind === "mail"),
      (rows) => rows.length > 0,
    );
    const left = await dataUntil(pair.home, (data) => data.asks.length === 0);
    const leftOnDevbox = (await firstData(pair.far())).data.asks;
    const parts = [await partsOf(pair.home), await partsOf(pair.far())];
    await pair.stop();
    expect([
      ask.startsWith("ask-"),
      shown.asks.map((one) => [String(one.id), one.from]),
    ]).toEqual([true, [[ask, far]]]);
    expect([
      answer.status,
      (answer.body as { readonly ask: string }).ask,
      mails.length,
      left.asks,
      leftOnDevbox,
    ]).toEqual([200, ask, 1, [], []]);
    expect(
      parts.map((held) => held.some((part) => part.startsWith("asks/"))),
    ).toEqual([false, true]);
  });

  test("with the link cut, Home still shows its board and page as devbox last listed them, and opens the page nobody had opened yet; reopened on the same folder with devbox unreachable, Home still shows them and refuses the page's body in the machine's words", async () => {
    const code = await boardCode();
    const pair = await linkedPairOn(code, BUILT, FAKE_REPO, "yolo", "dialing");
    const { far, token } = await farBuilder(pair, "yolo");
    await paged(pair, token);
    await tool(pair.far(), token, "reach.propose", {});
    await rpc(pair.home, "boards.lock", pair.home.app, {
      board: { kind: "tendy", tendy: far },
    });
    await dataUntil(
      pair.home,
      (data) => !regionsOn(data, far).includes("asks"),
    );
    await until(
      async () =>
        pair.sent().some((line) => line.includes(`"procedure":"boards.page"`)),
      (asked) => asked,
    );
    await rpc(pair.home, "tendies.state", pair.home.app, { tendy: far });
    await pair.stopFar();
    await until(
      async () =>
        await rpcAnswer(pair.home, "machines.links", pair.home.app, {}),
      (seen) => seen[0]?.link.kind !== "connected",
    );
    const cutData = (await firstData(pair.home)).data;
    const cut = [
      regionsOn(cutData, far),
      cutData.pages.map((one) => one.page),
      await pageAt(pair.home, far),
    ];
    await pair.home.stop();
    const nowhere: ThisMachine = {
      kind: "dialing",
      far: {
        kind: "told",
        far: FAR_COMMAND,
        reach: () =>
          socketPipe(`${pair.home.under}/nowhere.sock`, realWorld().sockets),
      },
    };
    const reopened = await daemonOf(
      await composedWith(
        code,
        BUILT,
        FAKE_REPO,
        nowhere,
        pair.home.under,
        [],
        pair.clock,
      ),
      pair.home.under,
    );
    const againData = (await firstData(reopened)).data;
    const again = [
      regionsOn(againData, far),
      againData.pages.map((one) => one.page),
      errorOf(await pageAt(reopened, far)).kind,
    ];
    await reopened.stop();
    expect(cut).toEqual([
      ["canvas", "looks", "conversation"],
      [PLAN],
      PAGE_READ,
    ]);
    expect(again).toEqual([
      ["canvas", "looks", "conversation"],
      [PLAN],
      "machine",
    ]);
  });
});

test("a second name for a linked host is refused through the daemon, and the one linked stays", async () => {
  const pair = await linkedPair("yolo");
  try {
    const written = await rpcAnswer(
      pair.home,
      "settings.writeHere",
      pair.home.app,
      {
        id: "machines.linked",
        path: [],
        value: { devbox: "devbox-host", workbox: "devbox-host" },
      },
    );
    const links = await rpcAnswer(
      pair.home,
      "machines.links",
      pair.home.app,
      {},
    );
    expect([
      written.kind === "refused" ? written.refusal.why : written,
      links.map((one) => [one.machine, one.link.kind]),
    ]).toEqual([
      "machines.linked names workbox for devbox-host, which is linked as devbox already: a machine is linked under one name",
      [["devbox", "connected"]],
    ]);
  } finally {
    await pair.stop();
  }
});

test("a toolkit given through roles.carry at Home starts its listener and runs its ended hook on a linked machine", async () => {
  const code = await scratch();
  await cp(ACCEPTANCE, code, { recursive: true });
  await cp(GARDEN_TOOL, `${code}/toolkits/garden`, { recursive: true });
  await writeFile(
    `${code}/toolkits/chime.ts`,
    [
      'import { defineToolkit, done } from "tend"',
      "export default defineToolkit({",
      '  id: "chime",',
      '  name: "Chime",',
      '  needs: "Needs nothing beside it.",',
      "  jobs: [],",
      "  settings: [],",
      "  secrets: [],",
      "  tools: {",
      "    ping: {",
      '      says: "Pings.",',
      "      input: {},",
      "      onlyReads: true,",
      '      calledBy: "anyone",',
      '      call: async () => done("ok", true),',
      "    },",
      "  },",
      "  listens: [{",
      '    id: "beat",',
      "    every: 5_000,",
      "    when: async (tend) => {",
      '      await tend.store.put("looked", tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : tend.caller.garden)',
      "      return false",
      "    },",
      '    then: async () => ({ kind: "settled" }),',
      "  }],",
      "  words: {},",
      "  publishes: {},",
      "  base: false,",
      "  supervises: null,",
      "  skills: [],",
      "  components: {},",
      "  results: [],",
      '  ended: async (tend, { tendy }) => { await tend.store.put("ended", tendy) },',
      "})",
      "",
    ].join("\n"),
  );
  const pair = await linkedPairOn(
    code,
    (under) => realBuild(`${under}/builds`, SDK),
    FAKE_REPO,
    "yolo",
    "dialing",
  );
  try {
    const home = await homeOf(pair.home);
    const far = await startOn(pair.home, home, "devbox", "yolo");
    await listedOn(pair.home, far);

    const written = await rpc(pair.home, "settings.write", pair.home.app, {
      tendy: home,
      id: "roles.carry",
      path: [],
      value: [{ role: "builder", toolkit: "chime" }],
    });
    expect(kindOfBody(written.body)).toBe("done");

    await leapedUntil(
      pair.clock,
      async () => {
        const state = await stateValuesOf(pair.far());
        return state.get(partKey(["tools", "chime", "looked"])) ?? null;
      },
      (looked) => looked === far,
    );

    const ended = await rpc(pair.home, "tendies.end", pair.home.app, {
      tendy: far,
      why: "done",
    });
    expect(kindOfBody(ended.body)).toBe("done");
    await until(
      async () => {
        const state = await stateValuesOf(pair.far());
        return state.get(partKey(["tools", "chime", "ended"])) ?? null;
      },
      (who) => who === far,
    );
  } finally {
    await pair.stop();
  }
});
