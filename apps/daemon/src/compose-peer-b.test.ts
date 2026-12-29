import { afterEach, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import {
  type Json,
  type ProcedureName,
} from "../../../packages/protocol/src/index";
import { installUnder } from "../../../packages/world/src/install";
import { realWorld } from "../../../packages/world/src/real";
import {
  ASK_DEADLINE_MS,
  FAR_HOME,
  FAR_HOME_BACK,
  homeOlderWords,
  homeUnreadWords,
  MOVE_AGAIN_MS,
} from "./tendies/home-move";
import {
  BOX2,
  DEVBOX,
  DIALING_HOME,
  LEAP_MS,
  REGISTERED,
  WORDS,
  accountsOn,
  accountsPair,
  asMaps,
  cleanupScratch,
  cutOff,
  errorOf,
  filesUnder,
  firstData,
  homeOf,
  kindOfBody,
  leapedFor,
  leapedUntil,
  leaping,
  linesOf,
  linkKind,
  linkedPair,
  linkedThreeOn,
  listingNear,
  ownRung,
  partsOf,
  rowsOf,
  rpc,
  rpcAnswer,
  sayOf,
  shaping,
  socketPipe,
  until,
} from "./test-support/compose-harness";
import {
  BUILT,
  CHOOSES,
  DISK_FULL,
  MOVING_TO_DEVBOX,
  SLOW_TRY_MS,
  WRITES_WAIT,
  boardOn,
  cycled,
  farAgain,
  firstVault,
  followed,
  heardHere,
  holdsHome,
  homeIdle,
  homeOnly,
  homeSettingsOf,
  homeState,
  keptWhileTaken,
  linkTo,
  movedTo,
  partValue,
  personWords,
  readsCounted,
  readsFailing,
  readsFailingIn,
  refusalOfBody,
  refusedWhy,
  rootCode,
  rootPair,
  rootSpoken,
  rootsOn,
  stopped,
  tookBeforeTheStop,
  twoHomes,
  writesFailing,
} from "./test-support/compose-peer-harness";

afterEach(cleanupScratch);

describe("what a daemon keeps for the Tendies it hosts is shown by its peer", () => {
  test("moving Home there and back uses each machine’s own Safety default and leaves the third machine alone", async () => {
    const three = await linkedThreeOn(await rootCode(), BUILT, DIALING_HOME);
    const home = three.home();
    const id = "gate.safety";
    const gate = async (machine: string) =>
      (await rpcAnswer(home, "settings.listOn", home.app, { machine })).find(
        (one) => one.setting.id === id,
      )?.setting.value;
    const choices = async () =>
      Promise.all(["local", "devbox", "box2"].map(gate));
    const homeGate = async () =>
      (await rpcAnswer(home, "settings.list", home.app, {})).find(
        (one) => one.setting.id === id,
      )?.setting.value;
    try {
      const before = await choices();
      const change = { machine: "box2", id, value: "yolo", was: null };
      const refused = await rpcAnswer(
        home,
        "settings.changeOn",
        home.app,
        change,
      );
      const saved = await rpcAnswer(home, "settings.changeOn", home.app, {
        ...change,
        typed: "let every call through",
      });
      const there = await movedTo(home, "devbox");
      const away = await homeGate();
      const during = await choices();
      const back = await movedTo(home, "local");
      expect([refused.kind, saved.kind, there.kind, back.kind]).toEqual([
        "refused",
        "done",
        "done",
        "done",
      ]);
      expect(before).toEqual(["yolo", "reviewing", "reviewing"]);
      expect([away, await homeGate()]).toEqual(["reviewing", "yolo"]);
      expect(during).toEqual(["yolo", "reviewing", "yolo"]);
      expect(await choices()).toEqual(during);
    } finally {
      await three.stop();
    }
  });

  test("while one copy of Home waits on devbox's answer, the cycles after it send none beside it", async () => {
    const pair = await rootPair();
    const root = await homeOf(pair.home);
    await homeIdle(pair.home, root);
    pair.holdCopiesOut();
    await rpc(pair.home, "boards.propose", pair.home.app, {
      board: { kind: "home" },
      edit: { kind: "remove", region: "asks" },
    });
    await cycled(pair);
    const first = await until(
      async () => pair.copiesOutHeld(),
      (seen) => seen > 0,
    );
    await cycled(pair);
    await cycled(pair);
    await cycled(pair);
    const after = pair.copiesOutHeld();
    await pair.stop();
    expect([first, after]).toEqual([1, 1]);
  });

  test("a move of Home is refused in whole words, and Home stays where it runs: while Home is in a turn, in a Tendy's hand, from a machine the person does not sit at, to a machine Tend does not link or that does not answer, and to the machine Home already runs on", async () => {
    const pair = await rootPair();
    const root = await homeOf(pair.home);
    const rootToken = await rootSpoken(pair, root);
    await homeIdle(pair.home, root);
    pair.home.program.play([{ kind: "say", text: "on it" }, { kind: "pause" }]);
    await rpc(pair.home, "tendies.say", pair.home.app, {
      tendy: root,
      words: "take your time",
      id: sayOf("take your time"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      () => linesOf(pair.home),
      (lines) => lines.find((one) => one.id === root)?.state.kind === "working",
    );
    const inTurn = refusalOfBody(
      (
        await rpc(pair.home, "tendies.moveHome", pair.home.app, {
          machine: "devbox",
        })
      ).body,
    );
    pair.home.program.carryOn();
    await homeIdle(pair.home, root);
    const byTendy = await rpc(pair.home, "tendies.moveHome", rootToken, {
      machine: "devbox",
    });
    const fromDevbox = refusalOfBody(
      (
        await rpc(pair.far(), "tendies.moveHome", pair.far().app, {
          machine: "devbox",
        })
      ).body,
    );
    const unlinked = refusalOfBody(
      (
        await rpc(pair.home, "tendies.moveHome", pair.home.app, {
          machine: "elsewhere",
        })
      ).body,
    );
    const there = refusalOfBody(
      (
        await rpc(pair.home, "tendies.moveHome", pair.home.app, {
          machine: "local",
        })
      ).body,
    );
    await cutOff(pair);
    const silent = refusalOfBody(
      (
        await rpc(pair.home, "tendies.moveHome", pair.home.app, {
          machine: "devbox",
        })
      ).body,
    );
    const roots = await rootsOn(pair.home);
    const parts = await partsOf(pair.home);
    await pair.stop();
    expect(inTurn).toEqual([
      "invalid",
      "Home is in a turn, so it was not moved: wait for the turn to end, or stop it, then move Home.",
    ]);
    expect([byTendy.status, errorOf(byTendy.body).why]).toEqual([
      401,
      "tendies.moveHome is the app's to call, with its own credential",
    ]);
    expect(fromDevbox).toEqual([
      "machine",
      "the machine you sit at refused it: this is done in Tend on the computer you sit at, so nothing was done",
    ]);
    expect(unlinked).toEqual([
      "unknown",
      "Home stays where it runs: Tend links no machine elsewhere.",
    ]);
    expect(there).toEqual([
      "invalid",
      "Home already runs on the machine you sit at, so there is nothing to move.",
    ]);
    expect(silent).toEqual([
      "unreachable",
      "Home stays where it runs: devbox does not answer, so move Home once it is connected again.",
    ]);
    expect([
      roots,
      parts.includes(`roster/tendies/${root}`),
      parts.includes("roster/handing"),
    ]).toEqual([[[root, "local"]], true, false]);
  });

  test("a move to a machine whose Tend cannot read the Home sent says that machine runs an older Tend, and Home stays", async () => {
    const pair = await rootPair();
    const root = await homeOf(pair.home);
    await homeIdle(pair.home, root);
    pair.readsOld(true);
    const moved = refusalOfBody(
      (
        await rpc(pair.home, "tendies.moveHome", pair.home.app, {
          machine: "devbox",
        })
      ).body,
    );
    const roots = await rootsOn(pair.home);
    await pair.stop();
    expect([moved, roots]).toEqual([
      ["invalid", homeOlderWords("devbox")],
      [[root, "local"]],
    ]);
  });

  test("a Home sent over the link that names a file outside its conversation, or a part that is not Home's, is refused before anything is written, and the machine takes no Home", async () => {
    const pair = await linkedPair("yolo");
    const root = await homeOf(pair.home);
    const record = await partValue(pair.home, `roster/tendies/${root}`);
    await pair.home.stop();
    const daemon = pair.far();
    const life = new AbortController();
    const near = listingNear(
      socketPipe(installUnder(daemon.under).linkSocket, realWorld().sockets),
      pair.credential(),
      life.signal,
    );
    const sent = (parts: Json, files: Json): Json => ({
      record,
      from: "local",
      at: { epoch: 0, by: "", generation: 1 },
      parts,
      files,
      secrets: [],
    });
    const climbing = await near.request(
      "r-1",
      { kind: "tend" },
      FAR_HOME,
      sent([], [{ path: "../../climbed.txt", bytes: btoa("out") }]),
      null,
    );
    const foreign = await near.request(
      "r-2",
      { kind: "tend" },
      FAR_HOME,
      sent([{ key: "settings/machine", value: { "machines.linked": {} } }], []),
      null,
    );
    const roots = await rootsOn(daemon);
    life.abort();
    await pair.stopFar();
    expect([climbing, foreign]).toEqual([
      {
        kind: "answered",
        value: {
          kind: "refused",
          about: {
            home: root,
            said: { kind: "none", seen: { epoch: 0, by: "", generation: 0 } },
          },
          why: "unread",
        },
      },
      {
        kind: "answered",
        value: {
          kind: "refused",
          about: {
            home: root,
            said: { kind: "none", seen: { epoch: 0, by: "", generation: 0 } },
          },
          why: "unread",
        },
      },
    ]);
    expect([
      roots.filter(([, machine]) => machine !== "local"),
      existsSync(join(daemon.under, "climbed.txt")),
      existsSync(join(daemon.under, "conversations", root)),
    ]).toEqual([[], false, false]);
  });

  test("a call-back about Home that names a machine other than the one the link is with is refused, and one that names it is answered", async () => {
    const pair = await linkedPair("yolo");
    const root = await homeOf(pair.home);
    await pair.home.stop();
    const daemon = pair.far();
    const life = new AbortController();
    const near = listingNear(
      socketPipe(installUnder(daemon.under).linkSocket, realWorld().sockets),
      pair.credential(),
      life.signal,
    );
    const hello = (from: string): Json => ({
      from,
      message: {
        kind: "hello",
        home: root,
        said: { kind: "holds", at: { epoch: 0, by: "", generation: 0 } },
      },
    });
    const named = await near.request(
      "r-1",
      { kind: "tend" },
      FAR_HOME_BACK,
      hello("pod"),
      null,
    );
    const own = await near.request(
      "r-2",
      { kind: "tend" },
      FAR_HOME_BACK,
      hello("local"),
      null,
    );
    life.abort();
    await pair.stopFar();
    expect([named.kind, own]).toEqual([
      "fault",
      {
        kind: "answered",
        value: {
          home: root,
          said: { kind: "none", seen: { epoch: 0, by: "", generation: 0 } },
        },
      },
    ]);
  });

  test("the machine Home runs on stops after it marked Home as moving and before it sent it: started again it sends Home on, devbox takes it, and Home runs on devbox alone with its settings and its conversation's text; pressed again, the move is refused as already done", async () => {
    let failing = false;
    shaping.world = readsFailing(() => failing);
    try {
      const pair = await rootPair();
      const root = await homeOf(pair.home);
      await rootSpoken(pair, root);
      await homeIdle(pair.home, root);
      const settings = await homeSettingsOf(pair.home);
      const words = personWords(await rowsOf(pair.home, root));
      failing = true;
      const pressed = await rpc(pair.home, "tendies.moveHome", pair.home.app, {
        machine: "devbox",
      });
      const stopped = [
        await holdsHome(pair.home, root),
        await holdsHome(pair.far(), root),
      ];
      failing = false;
      const was = pair.far();
      const home = await pair.restartHome();
      const far = await farAgain(pair, was);
      const roots = await homeOnly(pair, home, "devbox");
      const after = [await holdsHome(home, root), await holdsHome(far, root)];
      const there = {
        settings: await homeSettingsOf(far),
        words: personWords(await rowsOf(far, root)),
      };
      const again = refusalOfBody(
        (await rpc(home, "tendies.moveHome", home.app, { machine: "devbox" }))
          .body,
      );
      await home.stop();
      await pair.stopFar();
      expect([pressed.body, stopped]).toEqual([
        {
          kind: "queued",
          condition: {
            waitsFor: homeUnreadWords("devbox"),
            on: { kind: "delivery" },
          },
        },
        [
          [true, true],
          [false, false],
        ],
      ]);
      expect([roots, after]).toEqual([
        [[[root, "devbox"]], [[root, "devbox"]]],
        [
          [false, false],
          [true, false],
        ],
      ]);
      expect(there).toEqual({ settings, words });
      expect(again).toEqual([
        "invalid",
        "Home already runs on devbox, so there is nothing to move.",
      ]);
    } finally {
      shaping.world = (world) => world;
    }
  });

  test("the machine Home runs on stops after devbox wrote Home and before it heard so: both hold Home's record until it is started again and asks devbox once more, devbox answers that it holds it, and only then the first machine drops its own; Home runs on devbox alone with its settings and its conversation's text", async () => {
    const pair = await rootPair();
    const root = await homeOf(pair.home);
    await rootSpoken(pair, root);
    await homeIdle(pair.home, root);
    const settings = await homeSettingsOf(pair.home);
    const words = personWords(await rowsOf(pair.home, root));
    pair.stall();
    const pressing = rpc(pair.home, "tendies.moveHome", pair.home.app, {
      machine: "devbox",
    }).catch(() => null);
    await until(
      async () => (await holdsHome(pair.far(), root))[0],
      (held) => held === true,
    );
    const was = pair.far();
    const home = await pair.restartHome();
    await pressing;
    const both = [await holdsHome(home, root), await holdsHome(was, root)];
    pair.mend();
    const far = await farAgain(pair, was);
    const roots = await homeOnly(pair, home, "devbox");
    const after = [await holdsHome(home, root), await holdsHome(far, root)];
    const there = {
      settings: await homeSettingsOf(far),
      words: personWords(await rowsOf(far, root)),
    };
    await home.stop();
    await pair.stopFar();
    expect(both).toEqual([
      [true, true],
      [true, false],
    ]);
    expect([roots, after]).toEqual([
      [[[root, "devbox"]], [[root, "devbox"]]],
      [
        [false, false],
        [true, false],
      ],
    ]);
    expect(there).toEqual({ settings, words });
  });

  test("devbox stops after it wrote Home and before its answer was heard: started again it holds Home, the first machine asks once more, hears that devbox holds it, and drops its own; Home runs on devbox alone", async () => {
    const pair = await rootPair();
    const root = await homeOf(pair.home);
    await rootSpoken(pair, root);
    await homeIdle(pair.home, root);
    const words = personWords(await rowsOf(pair.home, root));
    pair.stall();
    const pressing = rpc(pair.home, "tendies.moveHome", pair.home.app, {
      machine: "devbox",
    }).catch(() => null);
    await until(
      async () => (await holdsHome(pair.far(), root))[0],
      (held) => held === true,
    );
    const far = await pair.restartFar();
    pair.mend();
    await pressing;
    const roots = await homeOnly(pair, pair.home, "devbox");
    const after = [
      await holdsHome(pair.home, root),
      await holdsHome(far, root),
    ];
    const there = personWords(await rowsOf(far, root));
    await pair.stop();
    expect([roots, after, there]).toEqual([
      [[[root, "devbox"]], [[root, "devbox"]]],
      [
        [false, false],
        [true, false],
      ],
      words,
    ]);
  });

  test("an answer that is not taken ends the move: devbox on an older Tend that serves no move, and devbox failing to write what it was sent, each end it in whole words; Home stays on the first machine awake, no move waits, and devbox holds no Home", async () => {
    let failing = false;
    shaping.world = writesFailing(() => failing);
    try {
      const pair = await rootPair();
      const root = await homeOf(pair.home);
      await rootSpoken(pair, root);
      await homeIdle(pair.home, root);
      pair.older(true);
      const older = refusalOfBody(
        (
          await rpc(pair.home, "tendies.moveHome", pair.home.app, {
            machine: "devbox",
          })
        ).body,
      );
      pair.older(false);
      const afterOlder = [
        await holdsHome(pair.home, root),
        await holdsHome(pair.far(), root),
      ];
      failing = true;
      const unwritten = refusalOfBody(
        (
          await rpc(pair.home, "tendies.moveHome", pair.home.app, {
            machine: "devbox",
          })
        ).body,
      );
      failing = false;
      const afterUnwritten = [
        await holdsHome(pair.home, root),
        await holdsHome(pair.far(), root),
      ];
      const awake = await heardHere(pair.home, root, "still here, Home?");
      const roots = await rootsOn(pair.home);
      await pair.stop();
      expect(older).toEqual([
        "invalid",
        "Home stays where it runs: devbox runs an older Tend that cannot take Home, so update Tend there first, then move Home again.",
      ]);
      expect([
        unwritten,
        pair.reports.some((one) => one.includes(DISK_FULL)),
      ]).toEqual([
        [
          "invalid",
          "Home stays where it runs: devbox could not take it, so nothing was moved. What it answered is in Tend's report.",
        ],
        true,
      ]);
      expect([afterOlder, afterUnwritten]).toEqual([
        [
          [true, false],
          [false, false],
        ],
        [
          [true, false],
          [false, false],
        ],
      ]);
      expect([awake, roots]).toEqual([true, [[root, "local"]]]);
    } finally {
      shaping.world = (world) => world;
    }
  });

  test("a move that waits is not sent again because its own store changed: it is tried again on a slow timer of the clock it is handed, and once Home can be read it moves", async () => {
    let failing = false;
    const tried = { reads: 0 };
    shaping.world = readsCounted(() => failing, tried);
    try {
      const pair = await rootPair();
      const root = await homeOf(pair.home);
      await rootSpoken(pair, root);
      await homeIdle(pair.home, root);
      failing = true;
      const pressed = kindOfBody(
        (
          await rpc(pair.home, "tendies.moveHome", pair.home.app, {
            machine: "devbox",
          })
        ).body,
      );
      const once = tried.reads;
      for (const relay of [
        "https://one.relay.test",
        "https://two.relay.test",
        "https://three.relay.test",
      ])
        await rpc(pair.home, "settings.writeHere", pair.home.app, {
          id: "phone.relay",
          path: [],
          value: relay,
        });
      await linesOf(pair.home);
      const changed = tried.reads;
      pair.clock.leap(SLOW_TRY_MS);
      const timed = await until(
        async () => tried.reads,
        (reads) => reads > changed,
      );
      failing = false;
      pair.clock.leap(SLOW_TRY_MS);
      const roots = await homeOnly(pair, pair.home, "devbox");
      await pair.stop();
      expect([pressed, once > 0, changed === once, timed === 2 * once]).toEqual(
        ["queued", true, true, true],
      );
      expect(roots).toEqual([[[root, "devbox"]], [[root, "devbox"]]]);
    } finally {
      shaping.world = (world) => world;
    }
  });

  test("a second press while a move runs or waits is refused in words naming where Home is already moving, whichever machine the press names", async () => {
    let failing = false;
    shaping.world = readsFailing(() => failing);
    try {
      const stalled = await rootPair();
      const root = await homeOf(stalled.home);
      await rootSpoken(stalled, root);
      await homeIdle(stalled.home, root);
      stalled.stall();
      const pressing = rpc(stalled.home, "tendies.moveHome", stalled.home.app, {
        machine: "devbox",
      }).catch(() => null);
      await until(
        async () => (await holdsHome(stalled.home, root))[1],
        (marked) => marked === true,
      );
      const running = await Promise.all(
        ["devbox", "local", "elsewhere"].map(async (machine) =>
          refusalOfBody(
            (
              await rpc(stalled.home, "tendies.moveHome", stalled.home.app, {
                machine,
              })
            ).body,
          ),
        ),
      );
      await stalled.stop();
      await pressing;
      const waiting = await rootPair();
      const waitingRoot = await homeOf(waiting.home);
      await rootSpoken(waiting, waitingRoot);
      await homeIdle(waiting.home, waitingRoot);
      failing = true;
      const first = kindOfBody(
        (
          await rpc(waiting.home, "tendies.moveHome", waiting.home.app, {
            machine: "devbox",
          })
        ).body,
      );
      const again = await Promise.all(
        ["devbox", "local"].map(async (machine) =>
          refusalOfBody(
            (
              await rpc(waiting.home, "tendies.moveHome", waiting.home.app, {
                machine,
              })
            ).body,
          ),
        ),
      );
      failing = false;
      await waiting.stop();
      expect(running).toEqual([
        ["invalid", MOVING_TO_DEVBOX],
        ["invalid", MOVING_TO_DEVBOX],
        ["invalid", MOVING_TO_DEVBOX],
      ]);
      expect([first, again]).toEqual([
        "queued",
        [
          ["invalid", MOVING_TO_DEVBOX],
          ["invalid", MOVING_TO_DEVBOX],
        ],
      ]);
    } finally {
      shaping.world = (world) => world;
    }
  });

  test("while Home is moving, every write to it on the machine it leaves is refused in whole words: a setting, the board, a comment, held words, a draft and a message; once the move completes, Home on devbox has exactly what it had before", async () => {
    const pair = await rootPair();
    const root = await homeOf(pair.home);
    await rootSpoken(pair, root);
    await homeIdle(pair.home, root);
    const before = {
      settings: await homeSettingsOf(pair.home),
      board: boardOn((await firstData(pair.home)).data, root),
      words: personWords(await rowsOf(pair.home, root)),
    };
    pair.stall();
    const pressing = rpc(pair.home, "tendies.moveHome", pair.home.app, {
      machine: "devbox",
    }).catch(() => null);
    await until(
      async () => (await holdsHome(pair.far(), root))[0],
      (held) => held === true,
    );
    const letter = {
      kind: "comments",
      to: root,
      comments: [
        {
          about: { kind: "page", page: "plan", on: { kind: "page" } },
          body: "Which Friday?",
        },
      ],
    };
    const writes = [
      await rpc(pair.home, "settings.write", pair.home.app, {
        tendy: root,
        id: "automations",
        path: [],
        value: "on",
      }),
      await rpc(pair.home, "boards.propose", pair.home.app, {
        board: { kind: "home" },
        edit: { kind: "remove", region: "asks" },
      }),
      await rpc(pair.home, "comments.send", pair.home.app, {
        letter,
        key: "draft-moving",
      }),
      await rpc(pair.home, "shares.receive", pair.home.app, {
        id: "moving-share",
        text: "Incoming",
      }),
      await rpc(pair.home, "shares.begin", pair.home.app, {
        upload: "moving-upload",
        name: "photo.jpg",
        mimeType: "image/jpeg",
        sizeBytes: 10,
      }),
      await rpc(pair.home, "tendies.say", pair.home.app, {
        tendy: root,
        words: "after the move",
        id: sayOf("after the move"),
        goes: "after",
        files: [],
        pointed: [],
      }),
      await rpc(pair.home, "tendies.keepDraft", pair.home.app, {
        tendy: root,
        draft: "half a thought",
      }),
      await rpc(pair.home, "tendies.say", pair.home.app, {
        tendy: root,
        words: "are you there",
        id: sayOf("are you there"),
        goes: "now",
        files: [],
        pointed: [],
      }),
    ].map((one) => refusedWhy(one.body));
    await leapedUntil(
      pair.clock,
      () => linkKind(pair.home),
      (kind) => kind !== "connected",
    );
    pair.mend();
    const roots = await homeOnly(pair, pair.home, "devbox");
    await pressing;
    const there = {
      settings: await homeSettingsOf(pair.far()),
      board: boardOn((await firstData(pair.far())).data, root),
      words: personWords(await rowsOf(pair.far(), root)),
    };
    const draft = (
      await rpc(pair.far(), "tendies.draft", pair.far().app, { tendy: root })
    ).body;
    await pair.stop();
    expect(writes).toEqual(Array(8).fill(WRITES_WAIT));
    expect([roots, there, draft]).toEqual([
      [[[root, "devbox"]], [[root, "devbox"]]],
      before,
      "",
    ]);
  });

  test("a waiting move that devbox never took is ended by the person's stop: Home is awake where it ran, devbox holds no Home, a second stop finds nothing to stop, and unlinking devbox while the move waited was refused", async () => {
    await readsFailingIn(async (failing) => {
      const never = await rootPair();
      const root = await homeOf(never.home);
      await rootSpoken(never, root);
      await homeIdle(never.home, root);
      failing(true);
      const waits = kindOfBody(
        (
          await rpc(never.home, "tendies.moveHome", never.home.app, {
            machine: "devbox",
          })
        ).body,
      );
      const unlinked = refusalOfBody(
        (
          await rpc(never.home, "settings.writeHere", never.home.app, {
            id: "machines.linked",
            path: [],
            value: {},
          })
        ).body,
      );
      const cleared = refusalOfBody(
        (
          await rpc(never.home, "settings.changeHere", never.home.app, {
            id: "machines.linked",
            value: null,
            was: { devbox: "devbox" },
          })
        ).body,
      );
      const shown = JSON.stringify(
        (await linesOf(never.home)).find((one) => one.id === root)?.state,
      );
      const stoppedNever = await stopped(never.home, "ask");
      failing(false);
      const after = {
        held: [
          await holdsHome(never.home, root),
          await holdsHome(never.far(), root),
        ],
        awake: await heardHere(never.home, root, "you stayed"),
        again: refusalOfBody(await stopped(never.home, "ask")),
      };
      await never.stop();
      expect(cleared).toEqual(unlinked);
      expect([waits, unlinked, shown]).toEqual([
        "queued",
        [
          "invalid",
          "Home is moving to devbox, so it stays linked: stop the move on its row first, then unlink it.",
        ],
        JSON.stringify({ kind: "moving", to: "devbox" }),
      ]);
      expect([stoppedNever, after]).toEqual([
        { kind: "done", done: { stopped: "devbox" } },
        {
          held: [
            [true, false],
            [false, false],
          ],
          awake: true,
          again: [
            "invalid",
            "Home is not moving: it runs on the machine you sit at, so there is nothing to stop.",
          ],
        },
      ]);
    });
  });

  test("a waiting move that devbox took completes as soon as devbox is heard again, and a stop pressed then is answered by devbox, which says Home runs there: Home runs on devbox alone", async () => {
    await readsFailingIn(async (failing) => {
      const took = await rootPair();
      const root = await homeOf(took.home);
      await rootSpoken(took, root);
      await homeIdle(took.home, root);
      took.stall();
      const pressing = rpc(took.home, "tendies.moveHome", took.home.app, {
        machine: "devbox",
      }).catch(() => null);
      await until(
        async () => (await holdsHome(took.far(), root))[0],
        (held) => held === true,
      );
      failing(true);
      await leapedUntil(
        took.clock,
        () => linkKind(took.home),
        (kind) => kind !== "connected",
      );
      await pressing;
      took.mend();
      await leapedUntil(
        took.clock,
        () => linkKind(took.home),
        (kind) => kind === "connected",
      );
      const stoppedTook = await stopped(took.home, "ask");
      failing(false);
      const roots = await homeOnly(took, took.home, "devbox");
      await took.stop();
      expect([refusalOfBody(stoppedTook), roots]).toEqual([
        [
          "invalid",
          "Home is not moving: it runs on devbox, so there is nothing to stop.",
        ],
        [[[root, "devbox"]], [[root, "devbox"]]],
      ]);
    });
  });

  test("from the moment Home's drop commits, before the machine you sit at has read devbox's listing again, Home is known to run on devbox and a call to Home's board is routed there", async () => {
    const pair = await rootPair();
    const root = await homeOf(pair.home);
    await rootSpoken(pair, root);
    await homeIdle(pair.home, root);
    pair.holdListingsOut();
    const moved = await leaping(pair.clock, movedTo(pair.home, "devbox"));
    const unread = pair.listingsOutHeld();
    const roots = await rootsOn(pair.home);
    const stoppedNow = refusalOfBody(await stopped(pair.home, "ask"));
    await pair.stop();
    expect([moved.kind, unread > 0, roots, stoppedNow]).toEqual([
      "done",
      true,
      [[root, "devbox"]],
      [
        "invalid",
        "Home is not moving: it runs on devbox, so there is nothing to stop.",
      ],
    ]);
  });

  test("a stop that reaches devbox before the take it stops is remembered there: the take arriving after it is refused, devbox never holds Home, and Home stays where it runs", async () => {
    const pair = await rootPair();
    const root = await homeOf(pair.home);
    await rootSpoken(pair, root);
    await homeIdle(pair.home, root);
    pair.holdTakes();
    const pressed = new AbortController();
    const pressing = realWorld()
      .http.send(
        {
          method: "POST",
          url: "http://tend/v1/rpc/tendies.moveHome",
          redirects: "follow",
          socket: pair.home.socket,
          headers: [["authorization", `Bearer ${pair.home.app}`]],
          body: new TextEncoder().encode(JSON.stringify({ machine: "devbox" })),
        },
        pressed.signal,
      )
      .catch(() => null);
    await until(
      async () => pair.takesHeld(),
      (held) => held === 1,
    );
    pressed.abort();
    await pressing;
    const answer = await stopped(pair.home, "ask");
    pair.letTakesGo();
    const late = await until(
      async () =>
        pair
          .heard()
          .filter(
            (line) =>
              line.includes('"why":"behind"') ||
              line.includes('"kind":"taken"'),
          ),
      (lines) => lines.length === 1,
    );
    const after = {
      held: [
        await holdsHome(pair.home, root),
        await holdsHome(pair.far(), root),
      ],
      roots: await rootsOn(pair.far()),
    };
    await pair.stop();
    expect([answer, late[0]!.includes('"why":"behind"'), after]).toEqual([
      { kind: "done", done: { stopped: "devbox" } },
      true,
      {
        held: [
          [true, false],
          [false, false],
        ],
        roots: [[root, "local"]],
      },
    ]);
  });

  test("in the choice after devbox took Home, a Leave that devbox does not answer says so without doubting that devbox took Home, and the choice stands", async () => {
    await readsFailingIn(async (failing) => {
      const pair = await rootPair();
      const root = await homeOf(pair.home);
      await rootSpoken(pair, root);
      await homeIdle(pair.home, root);
      const took = await tookBeforeTheStop(pair, root, failing);
      pair.stall();
      await leapedUntil(
        pair.clock,
        () => linkKind(pair.home),
        (kind) => kind !== "connected",
      );
      const left = refusalOfBody(await stopped(pair.home, "leave"));
      const state = await homeState(pair.home, root);
      await pair.stop();
      expect([took, left, state]).toEqual([
        { kind: "done", done: { took: "devbox" } },
        [
          "unreachable",
          "Home is not left on devbox yet, because devbox does not answer now: press Leave again once it is connected, or keep Home on the machine you sit at.",
        ],
        CHOOSES,
      ]);
    });
  });

  test("in the choice after devbox took Home, a Leave pressed while an earlier Leave still waits on devbox is answered in the Leave's own words, and the choice stands", async () => {
    await readsFailingIn(async (failing) => {
      const pair = await rootPair();
      const root = await homeOf(pair.home);
      await rootSpoken(pair, root);
      await homeIdle(pair.home, root);
      const took = await tookBeforeTheStop(pair, root, failing);
      pair.holdCallBacksOut();
      const first = stopped(pair.home, "leave");
      await until(
        async () => pair.callBacksOutHeld(),
        (held) => held === 1,
      );
      await pair.clock.rest();
      const armed = pair.clock.armedFor(ASK_DEADLINE_MS);
      const second = stopped(pair.home, "leave");
      const both = await until(
        async () => pair.clock.armedFor(ASK_DEADLINE_MS),
        (now) => now > armed,
      );
      expect(both).toBeGreaterThan(armed);
      pair.clock.leap(ASK_DEADLINE_MS);
      const left = (
        await leaping(pair.clock, Promise.all([second, first]))
      ).map(refusalOfBody);
      const state = await homeState(pair.home, root);
      pair.letCallBacksGo();
      await pair.stop();
      const words = [
        "unreachable",
        "Home is not left on devbox yet, because devbox does not answer now: press Leave again once it is connected, or keep Home on the machine you sit at.",
      ];
      expect([took, left, state]).toEqual([
        { kind: "done", done: { took: "devbox" } },
        [words, words],
        CHOOSES,
      ]);
    });
  });

  test("in the choice after devbox took Home, a Leave whose answer is refused does not say Home is not moving: the choice stands and the words say devbox did not answer the Leave", async () => {
    await readsFailingIn(async (failing) => {
      const pair = await rootPair();
      const root = await homeOf(pair.home);
      await rootSpoken(pair, root);
      await homeIdle(pair.home, root);
      const took = await tookBeforeTheStop(pair, root, failing);
      pair.refuseCallBacksOut(true);
      const left = refusalOfBody(await stopped(pair.home, "leave"));
      pair.refuseCallBacksOut(false);
      const state = await homeState(pair.home, root);
      await pair.stop();
      expect([took, left, state]).toEqual([
        { kind: "done", done: { took: "devbox" } },
        [
          "unreachable",
          "Home is not left on devbox yet, because devbox does not answer now: press Leave again once it is connected, or keep Home on the machine you sit at.",
        ],
        CHOOSES,
      ]);
    });
  });

  test("in the choice after devbox took Home, a Leave answered that devbox no longer holds it ends the choice in the same step: Home rests and takes turns on the machine you sit at, and the answer says so", async () => {
    await readsFailingIn(async (failing) => {
      const pair = await rootPair();
      const root = await homeOf(pair.home);
      await rootSpoken(pair, root);
      await homeIdle(pair.home, root);
      const took = await tookBeforeTheStop(pair, root, failing);
      const under = pair.far().under;
      await pair.stopFar();
      await rm(join(under, "state"), { recursive: true });
      await pair.restartFar();
      await leapedUntil(
        pair.clock,
        () => linkKind(pair.home),
        (kind) => kind === "connected",
      );
      const left = await stopped(pair.home, "leave");
      const state = await homeState(pair.home, root);
      const roots = await rootsOn(pair.home);
      await pair.stop();
      expect([took, left]).toEqual([
        { kind: "done", done: { took: "devbox" } },
        {
          kind: "done",
          done: {
            stays:
              "Home stays on the machine you sit at and takes turns there again: devbox no longer holds it, so there is nothing to leave there.",
          },
        },
      ]);
      expect([state, roots]).toEqual([{ kind: "idle" }, [[root, "local"]]]);
    });
  });

  test("a stop answered that devbox took Home waits for the person: the slow timer and the link cut and back move nothing, and after both daemons restart it still waits; Leave then ends the move with Home on devbox alone", async () => {
    await readsFailingIn(async (failing) => {
      const pair = await rootPair();
      const root = await homeOf(pair.home);
      await rootSpoken(pair, root);
      await homeIdle(pair.home, root);
      const took = await tookBeforeTheStop(pair, root, failing);
      pair.clock.leap(MOVE_AGAIN_MS);
      await leapedFor(pair.clock, 3 * LEAP_MS);
      const afterTimer = await homeState(pair.home, root);
      await pair.cut();
      pair.mend();
      await leapedUntil(
        pair.clock,
        () => linkKind(pair.home),
        (kind) => kind === "connected",
      );
      await leapedFor(pair.clock, 3 * LEAP_MS);
      const afterLink = await homeState(pair.home, root);
      await pair.restartFar();
      const home = await pair.restartHome();
      await leapedUntil(
        pair.clock,
        () => linkKind(home),
        (kind) => kind === "connected",
      );
      const afterRestart = await homeState(home, root);
      const left = await stopped(home, "leave");
      const roots = await homeOnly(pair, home, "devbox");
      await pair.stop();
      expect([took, afterTimer, afterLink, afterRestart]).toEqual([
        { kind: "done", done: { took: "devbox" } },
        CHOOSES,
        CHOOSES,
        CHOOSES,
      ]);
      expect([left, roots]).toEqual([
        { kind: "done", done: { moved: "devbox" } },
        [[[root, "devbox"]], [[root, "devbox"]]],
      ]);
    });
  });

  test("a stop answered that devbox took Home, then Keep Home where it was: devbox drops its copy once heard, and Home runs where it was alone", async () => {
    await readsFailingIn(async (failing) => {
      const pair = await rootPair();
      const root = await homeOf(pair.home);
      await rootSpoken(pair, root);
      await homeIdle(pair.home, root);
      const took = await tookBeforeTheStop(pair, root, failing);
      const kept = await stopped(pair.home, "keep");
      const roots = await homeOnly(pair, pair.home, "local");
      const held = [
        await holdsHome(pair.home, root),
        await holdsHome(pair.far(), root),
      ];
      await pair.stop();
      expect([took, kept, roots, held]).toEqual([
        { kind: "done", done: { took: "devbox" } },
        { kind: "done", done: { kept: "devbox" } },
        [[[root, "local"]], [[root, "local"]]],
        [
          [true, false],
          [false, false],
        ],
      ]);
    });
  });

  test("a waiting move to a devbox that does not answer: the stop says so, kept anyway Home is awake where it ran, and devbox drops its copy once it is heard, so one Home stands", async () => {
    const silent = await rootPair();
    const root = await homeOf(silent.home);
    await rootSpoken(silent, root);
    await homeIdle(silent.home, root);
    silent.stall();
    const pressing = rpc(silent.home, "tendies.moveHome", silent.home.app, {
      machine: "devbox",
    }).catch(() => null);
    await until(
      async () => (await holdsHome(silent.far(), root))[0],
      (held) => held === true,
    );
    await leapedUntil(
      silent.clock,
      () => linkKind(silent.home),
      (kind) => kind !== "connected",
    );
    await pressing;
    const unanswered = refusalOfBody(await stopped(silent.home, "ask"));
    const kept = await stopped(silent.home, "keep");
    const awake = await heardHere(silent.home, root, "still with me");
    silent.mend();
    await leapedUntil(
      silent.clock,
      async () => (await holdsHome(silent.far(), root))[0],
      (held) => held === false,
    );
    const roots = await leapedUntil(
      silent.clock,
      async () => [await rootsOn(silent.home), await rootsOn(silent.far())],
      (seen) => seen.every((one) => one.length === 1 && one[0]![1] === "local"),
    );
    const held = [
      await holdsHome(silent.home, root),
      await holdsHome(silent.far(), root),
    ];
    await silent.stop();
    expect(unanswered).toEqual([
      "unreachable",
      "The move still waits: devbox does not answer, so it cannot say whether it took Home.",
    ]);
    expect([kept, awake, roots, held]).toEqual([
      { kind: "done", done: { kept: "devbox" } },
      true,
      [[[root, "local"]], [[root, "local"]]],
      [
        [true, false],
        [false, false],
      ],
    ]);
  });

  test("the second review's finding 1: Home kept where it runs while devbox holds the copy it took and the send waits for the link; once the link is back devbox drops its copy, one Home stands where it was kept, and a setting written after the keep is in it", async () => {
    const pair = await rootPair();
    const root = await homeOf(pair.home);
    await rootSpoken(pair, root);
    await homeIdle(pair.home, root);
    const kept = await keptWhileTaken(pair, root);
    const written = kindOfBody(
      (
        await rpc(pair.home, "settings.write", pair.home.app, {
          tendy: root,
          id: "automations",
          path: [],
          value: "on",
        })
      ).body,
    );
    const onDevbox = kindOfBody(
      (
        await rpc(pair.far(), "settings.write", pair.far().app, {
          tendy: root,
          id: "automations",
          path: [],
          value: "off",
        })
      ).body,
    );
    pair.mend();
    await leapedUntil(
      pair.clock,
      async () => (await holdsHome(pair.far(), root))[0],
      (held) => held === false,
    );
    const roots = await homeOnly(pair, pair.home, "local");
    const held = [
      await holdsHome(pair.home, root),
      await holdsHome(pair.far(), root),
    ];
    const automations = (await homeSettingsOf(pair.home)).find(
      ([id]) => id === "automations",
    )?.[1];
    await pair.stop();
    expect([kept, written, onDevbox]).toEqual([
      { kind: "done", done: { kept: "devbox" } },
      "done",
      "refused invalid",
    ]);
    expect([roots, held, automations]).toEqual([
      [[[root, "local"]], [[root, "local"]]],
      [
        [true, false],
        [false, false],
      ],
      "on",
    ]);
  });

  test("the second review's finding 2: Home kept where it runs while devbox holds the copy it took, a setting written, then moved to devbox again: devbox replaces its copy with the new one, Home runs there alone, and the setting written after the keep is in it", async () => {
    const pair = await rootPair();
    const root = await homeOf(pair.home);
    await rootSpoken(pair, root);
    await homeIdle(pair.home, root);
    const kept = await keptWhileTaken(pair, root);
    const written = kindOfBody(
      (
        await rpc(pair.home, "settings.write", pair.home.app, {
          tendy: root,
          id: "automations",
          path: [],
          value: "on",
        })
      ).body,
    );
    pair.mend();
    await leapedUntil(
      pair.clock,
      () => linkKind(pair.home),
      (kind) => kind === "connected",
    );
    const moved = await movedTo(pair.home, "devbox");
    const roots = await homeOnly(pair, pair.home, "devbox");
    const held = [
      await holdsHome(pair.home, root),
      await holdsHome(pair.far(), root),
    ];
    const automations = (await homeSettingsOf(pair.far())).find(
      ([id]) => id === "automations",
    )?.[1];
    await pair.stop();
    expect([kept, written, moved]).toEqual([
      { kind: "done", done: { kept: "devbox" } },
      "done",
      { kind: "done", done: { moved: "devbox" } },
    ]);
    expect([roots, held, automations]).toEqual([
      [[[root, "devbox"]], [[root, "devbox"]]],
      [
        [false, false],
        [true, false],
      ],
      "on",
    ]);
  });

  test("Home moves with models.ladders naming a chain on each machine and an account kept only on the first machine: Home's settings on devbox equal the first machine's value for value, the account stays where it was added, and a word to Home reaches it on devbox", async () => {
    const { pair } = await accountsPair(REGISTERED);
    const root = await homeOf(pair.home);
    const added = kindOfBody(
      (
        await rpc(pair.home, "accounts.add", pair.home.app, {
          machine: "local",
          program: "stand-in",
          name: "first",
        })
      ).body,
    );
    const ladders = [
      ...asMaps({
        name: "stand-in",
        rungs: [
          {
            program: "stand-in",
            credential: { kind: "home", name: "first" },
            model: null,
            effort: null,
          },
          ownRung("stand-in-devbox"),
        ],
        onWarning: "stay",
        returnOnReset: true,
        onRefusal: null,
        serves: ["rest"],
      }),
    ];
    const written = kindOfBody(
      (
        await rpc(pair.home, "settings.write", pair.home.app, {
          tendy: root,
          id: "models.ladders",
          path: [],
          value: ladders,
        })
      ).body,
    );
    await homeIdle(pair.home, root);
    const before = await homeSettingsOf(pair.home);
    const moved = kindOfBody(
      (
        await rpc(pair.home, "tendies.moveHome", pair.home.app, {
          machine: "devbox",
        })
      ).body,
    );
    await homeOnly(pair, pair.home, "devbox");
    const there = await homeSettingsOf(pair.far());
    const accounts = [
      JSON.stringify(await accountsOn(pair.home, "local")).includes('"first"'),
      JSON.stringify(await accountsOn(pair.home, "devbox")).includes('"first"'),
    ];
    const heard = await heardHere(
      pair.far(),
      root,
      "hello Home, on devbox now",
    );
    await pair.stop();
    expect([added, written, moved]).toEqual(["done", "done", "done"]);
    expect([
      there,
      before.find(([id]) => id === "models.ladders")?.[1],
    ]).toEqual([before, ladders]);
    expect([accounts, heard]).toEqual([[true, false], true]);
  });

  test("Home moves with a secret given on the first machine: the move names it by its label to give again on devbox, and its words never reach devbox", async () => {
    const pair = await rootPair();
    const root = await homeOf(pair.home);
    await rootSpoken(pair, root);
    await homeIdle(pair.home, root);
    const given = kindOfBody(
      (
        await rpc(pair.home, "settings.secret", pair.home.app, {
          id: "vault.key",
          value: WORDS,
        })
      ).body,
    );
    const moved = await movedTo(pair.home, "devbox");
    await homeOnly(pair, pair.home, "devbox");
    await pair.stop();
    const onDevbox = firstVault(await filesUnder(pair.far().under));
    expect([given, JSON.stringify(moved)]).toEqual([
      "done",
      JSON.stringify({
        kind: "done",
        done: {
          moved: "devbox",
          secrets:
            "Secrets never cross between machines, so give this one again on devbox for Home to use there: Vault key. It stays given on the machine Home left.",
        },
      }),
    ]);
    expect(onDevbox).toBe(false);
  });

  test("Home moved to devbox whose fallbacks name no card that runs there: its first message there is refused at once in words that name Fallbacks, and Home stays on devbox", async () => {
    const pair = await rootPair();
    const root = await homeOf(pair.home);
    await rootSpoken(pair, root);
    await homeIdle(pair.home, root);
    const ladders = [
      ...asMaps({
        name: "stand-in",
        rungs: [ownRung("stand-in")],
        onWarning: "stay",
        returnOnReset: true,
        onRefusal: null,
        serves: ["rest"],
      }),
    ];
    await rpc(pair.home, "settings.write", pair.home.app, {
      tendy: root,
      id: "models.ladders",
      path: [],
      value: ladders,
    });
    const moved = kindOfBody(
      (
        await rpc(pair.home, "tendies.moveHome", pair.home.app, {
          machine: "devbox",
        })
      ).body,
    );
    const roots = await homeOnly(pair, pair.home, "devbox");
    const said = refusalOfBody(
      (
        await rpc(pair.home, "tendies.say", pair.home.app, {
          tendy: root,
          words: "hello there",
          id: sayOf("hello there"),
          goes: "now",
          files: [],
          pointed: [],
        })
      ).body,
    );
    await pair.stop();
    expect([moved, roots]).toEqual([
      "done",
      [[[root, "devbox"]], [[root, "devbox"]]],
    ]);
    expect(said).toEqual([
      "unreachable",
      "The Accounts map stand-in has no account that runs on devbox, where this Tendy runs: add one for devbox to it under Model defaults.",
    ]);
  });

  test("the third review's order on three machines: Home moved to devbox whose answer is lost, kept where it runs, then moved to box2; once devbox is heard again it drops the copy it took, and Home runs on box2 alone", async () => {
    const three = await linkedThreeOn(await rootCode(), BUILT, DIALING_HOME);
    const home = three.home();
    const root = await homeOf(home);
    await homeIdle(home, root);
    three.stall(DEVBOX);
    const pressing = rpc(home, "tendies.moveHome", home.app, {
      machine: "devbox",
    }).catch(() => null);
    await until(
      async () => (await holdsHome(three.far(DEVBOX), root))[0],
      (held) => held === true,
    );
    await leapedUntil(
      three.clock,
      () => linkTo(home, "devbox"),
      (kind) => kind !== "connected",
    );
    await pressing;
    const unanswered = refusalOfBody(await stopped(home, "ask"));
    const kept = await stopped(home, "keep");
    const moved = await movedTo(home, "box2");
    three.holdCallBacksFrom(DEVBOX);
    three.mend(DEVBOX);
    await leapedUntil(
      three.clock,
      () => linkTo(home, "devbox"),
      (kind) => kind === "connected",
    );
    const stale = (
      await leapedUntil(
        three.clock,
        () => rootsOn(home),
        (seen) => seen.length === 2,
      )
    )
      .map(([id, machine]) => `${id} ${machine}`)
      .sort();
    three.holdListingsTo(DEVBOX);
    three.letCallBacksFromGo(DEVBOX);
    three.clock.leap(MOVE_AGAIN_MS);
    await leapedUntil(
      three.clock,
      async () => (await holdsHome(three.far(DEVBOX), root))[0],
      (still) => still === false,
    );
    three.letListingsToGo(DEVBOX);
    const onBox2 = [
      [
        [false, false],
        [false, false],
        [true, false],
      ],
      [[[root, "box2"]], [[root, "box2"]], [[root, "box2"]]],
    ];
    const settled = await leapedUntil(
      three.clock,
      async () => [
        [
          await holdsHome(home, root),
          await holdsHome(three.far(DEVBOX), root),
          await holdsHome(three.far(BOX2), root),
        ],
        [
          await rootsOn(home),
          await rootsOn(three.far(DEVBOX)),
          await rootsOn(three.far(BOX2)),
        ],
      ],
      (seen) => JSON.stringify(seen) === JSON.stringify(onBox2),
    );
    await three.stop();
    expect([unanswered[0], kept, moved, stale]).toEqual([
      "unreachable",
      { kind: "done", done: { kept: "devbox" } },
      { kind: "done", done: { moved: "box2" } },
      [`${root} box2`, `${root} devbox`],
    ]);
    expect<unknown>(settled).toEqual(onBox2);
  });

  test("the fourth review's case B on three machines: box2 runs a Home of its own at a lower generation; Home moves to devbox, and box2 says hello to the machine you sit at; box2 keeps its own Home, and devbox keeps the one moved there", async () => {
    const { three, root, own } = await twoHomes();
    const home = three.home();
    const moved = await movedTo(home, "devbox");
    await followed(three, 3);
    const roots = [
      await rootsOn(three.far(DEVBOX)),
      await rootsOn(three.far(BOX2)),
    ];
    await three.stop();
    expect<readonly unknown[]>([moved, roots]).toEqual([
      { kind: "done", done: { moved: "devbox" } },
      [[[root, "devbox"]], [[own, "box2"]]],
    ]);
  });

  test("the fourth review's case A on three machines: box2 runs a Home of its own; Home moves to devbox, then box2's own Home is moved to the machine you sit at and back, so its generation is above the one on devbox; both say hello to the machine you sit at, and each keeps its own Home", async () => {
    const { three, root, own } = await twoHomes();
    const home = three.home();
    const moved = await movedTo(home, "devbox");
    const there = await movedTo(three.far(BOX2), "local");
    await until(
      () => rootsOn(home),
      (roots) =>
        roots.some(([one, machine]) => one === own && machine === "local"),
    );
    const back = await movedTo(home, "box2");
    await followed(three, 3);
    const roots = [
      await rootsOn(three.far(DEVBOX)),
      await rootsOn(three.far(BOX2)),
    ];
    await three.stop();
    expect<readonly unknown[]>([moved, there, back]).toEqual([
      { kind: "done", done: { moved: "devbox" } },
      { kind: "done", done: { moved: "local" } },
      { kind: "done", done: { moved: "box2" } },
    ]);
    expect(roots).toEqual([[[root, "devbox"]], [[own, "box2"]]]);
  });

  test("after the first machine dropped Home, both daemons stopped and started again hold one Home, on devbox, with its settings and its conversation's text", async () => {
    const pair = await rootPair();
    const root = await homeOf(pair.home);
    await rootSpoken(pair, root);
    await homeIdle(pair.home, root);
    const settings = await homeSettingsOf(pair.home);
    const words = personWords(await rowsOf(pair.home, root));
    const moved = await movedTo(pair.home, "devbox");
    const was = await pair.restartFar();
    const home = await pair.restartHome();
    const far = await farAgain(pair, was);
    const roots = await homeOnly(pair, home, "devbox");
    const after = [await holdsHome(home, root), await holdsHome(far, root)];
    const there = {
      settings: await homeSettingsOf(far),
      words: personWords(await rowsOf(far, root)),
    };
    await home.stop();
    await pair.stopFar();
    expect([moved.kind, roots, after]).toEqual([
      "done",
      [[[root, "devbox"]], [[root, "devbox"]]],
      [
        [false, false],
        [true, false],
      ],
    ]);
    expect(there).toEqual({ settings, words });
  });
});

/** What was said against a call, at the door or in its answer, or the whole answer when nothing was. */
const against = (body: Json): string => {
  const said = body as {
    readonly error?: { readonly why: string };
    readonly refusal?: { readonly why: string };
  };
  return (said.error ?? said.refusal)?.why ?? JSON.stringify(body);
};

test("a linked machine asks nothing of the Mac's own in the person's hand: it pairs no phone, reads no pairing link, opens no terminal and changes no setting there, while the Mac does all of it for both", async () => {
  const pair = await linkedPair("yolo");
  try {
    const { home } = pair;
    const devbox = pair.far();
    const phoneOn = { id: "phone.on", path: [], value: "on" };
    for (const machine of ["local", "devbox"]) {
      expect(
        (await rpc(home, "settings.writeOn", home.app, { machine, ...phoneOn }))
          .body,
      ).toMatchObject({ kind: "done" });
      expect(
        (await rpc(home, "phone.state", home.app, { machine })).body,
      ).toMatchObject({ on: true });
    }
    const mac = { machine: "local" };
    const shell = {
      tendy: await homeOf(home),
      lease: "l-1",
      cols: 80,
      rows: 24,
    };
    const asked: readonly (readonly [ProcedureName, Json])[] = [
      ["settings.writeOn", { ...mac, ...phoneOn, value: "off" }],
      ["phone.state", mac],
      ["phone.pair", mac],
      ["phone.rekey", mac],
      ["phone.approve", { ...mac, ask: "ask-1" }],
      ["terminals.open", shell],
    ];
    const said: string[] = [];
    for (const [name, input] of asked)
      said.push(against((await rpc(devbox, name, devbox.app, input)).body));
    expect(said).toEqual(
      asked.map(
        () =>
          "the machine you sit at refused it: this is done in Tend on the computer you sit at, so nothing was done",
      ),
    );
    expect((await rpc(home, "phone.state", home.app, mac)).body).toMatchObject({
      on: true,
      pairing: null,
    });
  } finally {
    await pair.stop();
  }
});
