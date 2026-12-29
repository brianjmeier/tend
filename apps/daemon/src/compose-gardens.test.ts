import { packedReader } from "../../../packages/protocol/src/packed";
import { plainOf } from "./serve/test-support/packed";
import { PACKED_DATA_STREAM } from "../../../packages/protocol/src/phone";
import {
  questionsOf,
  type WordCard,
} from "../../../packages/protocol/src/index";
import { afterEach, describe, expect, test } from "bun:test";
import { cp, mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  gardenProposal,
  type GardenProposal,
  type ProposedSays,
  shownRegions,
  DRAFT_BYTES,
  DRAFT_TOO_LARGE,
  ModelId,
  PageId,
  PLANT_WORDS,
  ProgramName,
  startedBy,
  TendyId,
  type Answer,
  type NewComment,
  type ArchivedLine,
  type GardenBoard,
  type Json,
  type Region,
  type MoveWaiting,
  type PaletteHistory,
  type TranscriptRow,
  list,
  text,
  struct,
  json,
  answer as answerCodec,
} from "../../../packages/protocol/src/index";
import { decoded } from "../../../packages/protocol/test-support/decoded";
import {
  fakeAdapters,
  fakeProgram,
  type FakeProgram,
} from "../../../packages/programs/src/fake";
import {
  done,
  doneAll,
  pagedAnswer,
  pagedFromFile,
  refused,
} from "../../../packages/tend/src/answers";
import { landedAnswer } from "../../../packages/tend/src/land";
import { Effort, NONE, type Route } from "../../../packages/programs/src/index";
import { fakeRepo } from "../../../packages/repo/src/fake";
import type { Data } from "../../../packages/view/src/index";
import { dataReader, errorFrame } from "../../../packages/client/src/index";
import {
  FAKE_START,
  manualClock,
  type ManualClock,
} from "../../../packages/world/src/fake";
import { parseBranch, parseCommitId } from "../../../packages/world/src/index";
import { realWorld } from "../../../packages/world/src/real";
import { compose, NO_MODEL_SETTINGS } from "./compose";
import { BEAT_MS } from "./loader/index";
import { mintLinkCredential } from "./link/index";
import type { ThisMachine } from "./machines/here";
import { partKey } from "./runtime/stores";
import { openWriter } from "./state/index";
import { createDaemonRuntime } from "./scope/daemon-runtime";
import { fakeSecretStore } from "./settings/fake";
import type { SecretStore } from "./settings/index";
import { fetchOver } from "./mcp-proxy/index";
import { NO_SECRET_CARRIED } from "./mcp-proxy/fake-server";
import {
  answerEdited,
  dataLines,
  homeTendyCarrying,
  SHELF,
  GUARDIANS,
  GUARDIANS_LABEL,
  guardiansOf,
  SHED_ROWS,
  ACCEPTANCE,
  ANSWERS,
  BUILD,
  BUILT_FROM,
  BUILT_THREE,
  FAKE_REPO,
  FAR_COMMAND,
  GITHUB_SHED,
  GIT_REPOS,
  HELPER,
  HOLDER,
  ISOLATE,
  KEEPER,
  KEEP_TOOL,
  LAMP_LADDERS,
  LAMP_LARGE,
  LAMP_SMALL,
  LAMP_TINY,
  LANDER,
  LARGE_NOW,
  LARGE_TARGET,
  NO_REVIEWER_LADDERS,
  ONE_OFF,
  OWN,
  POST_TOOL,
  REACH_TOOL,
  ROOT,
  SAT_AT,
  SDK,
  SETTINGS_PROPOSED,
  SHED,
  SHED_CARD,
  SMALL_NOW,
  SMALL_SET,
  SMALL_TARGET,
  STAND_IN_LADDERS,
  STAND_IN_PROGRAMS,
  THREE_ACCOUNTS,
  UNTOLD,
  WORK,
  answerCard,
  asking,
  automationsOn,
  bareRemote,
  boardBeside,
  chosen,
  cleanupScratch,
  clonesIn,
  composedAs,
  composedWith,
  daemonOf,
  diagnosed,
  doneWith,
  errorOf,
  farBuilder,
  farGardenCode,
  firstData,
  framed,
  git,
  helperStandIn,
  holding,
  homeOf,
  letThroughOn,
  filesUnder,
  homeTendyIn,
  setHomeAutomations,
  homeTendyOn,
  homeTendyOver,
  homeTendyWith,
  homeCallerOn,
  ownNotes,
  imported,
  keeperCode,
  keeperDaemon,
  keeperDaemonOver,
  keeperPair,
  kindOfBody,
  LEAP_BUDGET,
  LEAP_MS,
  lampCard,
  lampShed,
  lampShedOn,
  leaping,
  linesOf,
  linkedAs,
  linkedPair,
  linkedPairOn,
  listedAsks,
  listedOf,
  listedOn,
  mailRows,
  missing,
  movedAgreed,
  nameOn,
  oneOffStart,
  partsOf,
  plainRole,
  postCode,
  pressCard,
  endedCardOf,
  proposalsOf,
  raiseAsk,
  readRoles,
  realBuild,
  realRolesCode,
  restatedCard,
  rolesRead,
  rowsOf,
  rpc,
  rpcAnswer,
  runOf,
  running,
  sayOf,
  scratch,
  settingsCard,
  settleFor,
  shedChosen,
  shedCode,
  shedSet,
  socketPipe,
  startBuilder,
  startKeeper,
  startOn,
  startUnder,
  startedOn,
  startedOnceRead,
  tendyToken,
  threeAccounts,
  toldOf,
  until,
  whyOfBody,
  yolo,
  type Daemon,
  type Pair,
  type RolesRead,
  type Severable,
  type Shed,
} from "./test-support/compose-harness";
import { homeIdle } from "./test-support/compose-peer-harness";
import { SHOWN_CHANGED } from "./proposals/index";
import { NO_SET_WAITS, SETTINGS_WITHDRAWN } from "./settings/change";

afterEach(cleanupScratch);

const REVIEWING = { role: "gardener", toolkit: "reviewers" } as const;

describe("the person's folder is named by asking Home's Tendy", () => {
  test("a proposed folder that steps back out of a link is refused when the folder it reads as is not there", async () => {
    const own = await ownNotes();
    const away = await scratch();
    await mkdir(`${away}/deep`);
    await mkdir(`${away}/beside`);
    await symlink(`${away}/deep`, `${own}/link`);
    const { daemon, call } = await homeCallerOn(
      await realRolesCode(),
      fakeSecretStore(),
    );
    try {
      const proposed = await call("settings.change", {
        garden: daemon.home,
        changes: [
          { id: "code.own", value: `${own}/link/../beside`, was: null },
        ],
      });
      expect(proposed).toMatchObject({
        kind: "refused",
        refusal: {
          why: `${own}/beside is not a folder on local, so nothing was changed`,
        },
      });
    } finally {
      await daemon.stop();
    }
  });

  test("Home's Tendy reads this machine's settings beside Home's, proposes the folder, the question waits on its card with nothing written, and after Change the folder's code loads and the next read offers its toolkit and board", async () => {
    const own = await ownNotes();
    const { daemon, call } = await homeCallerOn(
      await realRolesCode(),
      fakeSecretStore(),
    );
    const read = await call("settings.read", {
      garden: daemon.home,
      find: "folder",
    });
    const machine =
      read.kind === "done"
        ? (read.done.thisMachine as {
            readonly settings: readonly {
              readonly id: string;
              readonly here: Json;
            }[];
          })
        : null;
    const proposed = await call("settings.change", {
      garden: daemon.home,
      changes: [{ id: "code.own", value: own, was: null }],
    });
    const card = await settingsCard(daemon, daemon.home);
    const before = (
      await rpcAnswer(daemon, "settings.listHere", daemon.app, {})
    ).find((one) => one.setting.id === "code.own")?.chosen;
    const pressed = await pressCard(daemon, daemon.home, card.presses[0]!);
    const after = (
      await rpcAnswer(daemon, "settings.listHere", daemon.app, {})
    ).find((one) => one.setting.id === "code.own")?.chosen;
    const offered = JSON.stringify(
      await until(
        () => {
          daemon.clock.advance(BEAT_MS);
          return call("settings.read", { garden: daemon.home, find: null });
        },
        (seen) => JSON.stringify(seen).includes('"notes.desk"'),
      ),
    );
    await daemon.stop();
    expect([
      machine?.settings.find((one) => one.id === "code.own")?.here,
      proposed,
    ]).toEqual([null, done("proposed", SETTINGS_PROPOSED)]);
    expect([
      card.words,
      card.presses.map((one) => one.label),
      before,
      pressed.kind,
      after,
    ]).toEqual([
      [
        "Change 1 setting on this machine (local)",
        `Your folder of toolkits/ and roles/: none → \`${own}\`; it decides what code Tend loads and runs. Tend runs it later, and Safety does not review it when it runs`,
      ],
      ["Save", "Drop"],
      false,
      "done",
      true,
    ]);
    expect([
      offered.includes('{"id":"notes","label":"Notes"}'),
      offered.includes('{"id":"notes.desk"'),
    ]).toEqual([true, true]);
  });

  test("a set of this machine's settings is written all or none: one this machine cannot take refuses the press, and the folder before it is not written", async () => {
    const own = await ownNotes();
    const { daemon, call } = await homeCallerOn(
      await realRolesCode(),
      fakeSecretStore(),
    );
    const linked = { devbox: "devbox.example" };
    const proposed = await call("settings.change", {
      garden: daemon.home,
      changes: [
        { id: "code.own", value: own, was: null },
        { id: "machines.linked", value: linked, was: null },
      ],
    });
    const card = await settingsCard(daemon, daemon.home);
    const pressed =
      card.presses.length === 0
        ? null
        : await pressCard(daemon, daemon.home, card.presses[0]!);
    const chosen = (
      await rpcAnswer(daemon, "settings.listHere", daemon.app, {})
    )
      .filter(
        (one) =>
          one.setting.id === "code.own" || one.setting.id === "machines.linked",
      )
      .map((one) => [String(one.setting.id), one.chosen]);
    await daemon.stop();
    expect([
      proposed.kind === "refused" || pressed?.kind === "refused",
      [...chosen].sort(),
    ]).toEqual([
      true,
      [
        ["code.own", false],
        ["machines.linked", false],
      ],
    ]);
  });
});

describe("a garden's repository is proposed by asking its Tendy", () => {
  const ORCHARD = "https://github.com/o/orchard.git";
  const repositoryOf = async (daemon: Daemon, garden: TendyId) =>
    listedOf(
      await rpcAnswer(daemon, "tendies.settings", daemon.app, {
        tendy: garden,
      }),
    ).find(([id]) => id === "repository");

  test("an address the machine does not hold is proposed for a garden with none of its own: the question waits, Drop writes nothing, and Change writes it", async () => {
    const { daemon, call, shed } = await homeTendyIn();
    const set = {
      garden: shed,
      changes: [{ id: "repository", value: ORCHARD, was: null }],
    };
    const proposed = await call("settings.change", set);
    const card = await settingsCard(daemon, daemon.home);
    await answerCard(daemon, daemon.home, ["Drop"]);
    const dropped = await repositoryOf(daemon, shed);
    await call("settings.change", set);
    const pressed = await answerCard(daemon, daemon.home, ["Save"]);
    const chosen = await repositoryOf(daemon, shed);
    await daemon.stop();
    expect([
      proposed,
      card.words[0],
      dropped?.[2],
      pressed.kind,
      chosen,
    ]).toEqual([
      done("proposed", SETTINGS_PROPOSED),
      `Change 1 setting in ${SHED}`,
      false,
      "done",
      ["repository", ORCHARD, true],
    ]);
  });

  test("Home's repository, and a garden's that it already has, are the person's: a set naming either is refused and nothing waits", async () => {
    const { daemon, call, shed } = await homeTendyIn();
    const home = await call("settings.change", {
      garden: daemon.home,
      changes: [{ id: "repository", value: ORCHARD, was: null }],
    });
    const written = await rpcAnswer(daemon, "settings.write", daemon.app, {
      tendy: shed,
      id: "repository",
      path: [],
      value: GITHUB_SHED,
    });
    const again = await call("settings.change", {
      garden: shed,
      changes: [{ id: "repository", value: ORCHARD, was: GITHUB_SHED }],
    });
    const card = await settingsCard(daemon, daemon.home);
    await daemon.stop();
    expect([written.kind, home, again, card.presses]).toEqual([
      "done",
      refused(
        "denied",
        "Home works in file:///shelf.git: changing it is the person's, on Home's board, so nothing was changed",
      ),
      refused(
        "denied",
        `${SHED} already works in ${GITHUB_SHED}: changing it is the person's, on ${SHED}'s board, so nothing was changed`,
      ),
      [],
    ]);
  });

  test("a garden two levels down is not Home's to give a repository, as garden.chooseRepository says: the set is refused in the same words and nothing waits", async () => {
    const { daemon, call, shed } = await homeTendyIn();
    const inner = startedBy(
      (
        await rpc(daemon, "tendies.start", daemon.app, {
          name: "Inner",
          role: "gardener",
          parent: shed,
          brief: "",
          machine: "local",
          route: null,
          works: { kind: "garden" },
          once: null,
          reads: { kind: "tip" },
          tells: "nobody",
          reach: "all",
        })
      ).body as Answer,
    );
    const proposed = await call("settings.change", {
      garden: inner,
      changes: [{ id: "repository", value: ORCHARD, was: null }],
    });
    const chose = await call("garden.chooseRepository", {
      garden: inner,
      repository: ORCHARD,
    });
    const card = await settingsCard(daemon, daemon.home);
    await daemon.stop();
    expect([
      proposed,
      chose.kind === "refused" ? chose.refusal.why : chose.kind,
      card.presses,
    ]).toEqual([
      refused(
        "denied",
        "Inner is neither your own garden nor one inside it: choose for your own garden or one inside it, so nothing was changed",
      ),
      expect.stringContaining(
        `Inner (${inner}) is not yours to choose a repository for: it stands one level down from ${SHED} (${shed}), who may choose one for it.`,
      ),
      [],
    ]);
  });
});

describe("a garden started on a repository of its own", () => {
  test("Home with no repository starts a keeper in a garden of its own on one the machine holds, in one call: asked twice with the same once key it is one keeper, working in a worktree of it, and its garden holds it as its own", async () => {
    const { daemon, call } = await homeCallerOn(
      await realRolesCode(),
      fakeSecretStore(),
    );
    const cleared = await rpcAnswer(daemon, "settings.write", daemon.app, {
      tendy: daemon.home,
      id: "repository",
      path: [],
      value: null,
    });
    const keeper = {
      role: "builder",
      parent: daemon.home,
      name: "Shelf keeper",
      brief: "Keep the shelf.",
      machine: null,
      route: null,
      works: { kind: "repository", repository: SHELF },
      once: "shelf-keeper",
    };
    const first = await call("garden.start", keeper);
    const second = await call("garden.start", keeper);
    const started = startedBy(first)!;
    const cwd = daemon.program.launches().at(-1)?.cwd ?? "";
    const own = listedOf(
      await rpcAnswer(daemon, "tendies.settings", daemon.app, {
        tendy: started,
      }),
    ).find(([id]) => id === "repository");
    const keepers = (await linesOf(daemon)).filter(
      (one) => one.name === keeper.name,
    ).length;
    await daemon.stop();
    expect([
      cleared.kind,
      startedBy(second) === started,
      keepers,
      cwd.includes(`worktrees`) && cwd.endsWith(started),
      own,
    ]).toEqual(["done", true, 1, true, ["repository", SHELF, true]]);
  });
});

describe("a Tendy searches a garden's settings with settings.read", () => {
  test("Home's Tendy names Home as home and finds the setting about spent keys; a search nothing in a garden matches is answered so in words; with no search it gets ids and labels by section, never a value", async () => {
    const { daemon, call, shed } = await homeTendyIn();
    const [atHome, inShed, listed] = await Promise.all([
      call("settings.read", { garden: "home", find: "spent" }),
      call("settings.read", { garden: shed, find: "invoice" }),
      call("settings.read", { garden: shed, find: null }),
    ]);
    await daemon.stop();
    const found =
      atHome.kind === "done"
        ? (
            atHome.done as unknown as {
              readonly settings: readonly { readonly id: string }[];
            }
          ).settings.map((one) => one.id)
        : [];
    const shedName =
      inShed.kind === "done"
        ? (inShed.done as unknown as { readonly garden: string }).garden
        : "";
    const sections =
      listed.kind === "done"
        ? (
            listed.done as unknown as {
              readonly sections: readonly { readonly items: readonly Json[] }[];
            }
          ).sections.flatMap((one) =>
            one.items.map((item) => Object.keys(item as object).join(",")),
          )
        : [];
    expect([found, inShed, [...new Set(sections)]]).toEqual([
      ["models.spent"],
      doneAll({
        garden: shedName,
        find: "invoice",
        none: `no setting of ${shedName} matches "invoice": nothing here is about it`,
      }),
      ["id,label"],
    ]);
  });
});

describe("a garden is set up by asking its Tendy: one settings.change, one question on its proposals card, the person's answer", () => {
  test("Home's Tendy starts a garden for o/shed and changes its settings in one set: nothing is written until the person answers Change on its own proposals card, whose question carries each setting as a row of the garden it changes, then everything is, and the Tendy is told by the answer", async () => {
    const { daemon, call, shed } = await homeTendyIn();
    const proposed = await call("settings.change", shedSet(shed));
    const before = await shedChosen(daemon, shed);
    const rows = questionsOf((await proposalsOf(daemon, daemon.home))!).find(
      (one) => one.settings !== null,
    )?.settings;
    const card = await settingsCard(daemon, daemon.home);
    const pressed = await pressCard(daemon, daemon.home, card.presses[0]!);
    const after = await shedChosen(daemon, shed);
    const told = await toldOf(
      daemon,
      daemon.home,
      "Change 4 settings in Shed reviews → Save",
    );
    const cardAfter = await settingsCard(daemon, daemon.home);
    await daemon.stop();
    expect(proposed).toEqual(done("proposed", SETTINGS_PROPOSED));
    expect(before).toEqual([
      ["automations", "off", false],
      ["roles.carry", [], false],
      ["roles.board", [], false],
    ]);
    expect([card.words, card.presses.map((one) => one.label), rows]).toEqual([
      SHED_CARD,
      ["Save", "Drop"],
      SHED_ROWS(shed),
    ] as never);
    expect(pressed.kind).toEqual("done");
    expect(after).toEqual([
      ["automations", "on", true],
      [
        "roles.carry",
        [
          { role: "gardener", toolkit: "reviewers" },
          { role: "gardener", toolkit: "github" },
        ],
        true,
      ],
      [
        "roles.board",
        [{ role: "gardener", component: "reviewers.desk" }],
        true,
      ],
      ["reviewers.autoReviewFor", "o/r", true],
    ]);
    expect([told.includes("[tend answer]"), cardAfter.presses]).toEqual([
      true,
      [],
    ]);
  });

  test("two Tendies Home's Tendy ends stand on one card of Tend's own, beside its settings change: one deleted, one kept, the chat holds only the person's own answer, no letter is sent and no turn starts, and the kept one never comes back", async () => {
    const { daemon, call, shed } = await homeTendyIn();
    const ended: TendyId[] = [];
    for (const name of ["Clover shelf", "Sorrel shelf"]) {
      const started = startedBy(
        await call("garden.start", {
          role: "gardener",
          parent: daemon.home,
          name,
          brief: "Check a shelf.",
          machine: null,
          route: null,
          works: { kind: "garden" },
          once: null,
        }),
      )!;
      await call("garden.end", { of: started, why: "the shelf is checked" });
      ended.push(started);
    }
    await call("settings.change", shedSet(shed));
    const ask = (await until(
      () => endedCardOf(daemon, daemon.home),
      (card) => card !== null && questionsOf(card).length === 2,
    ))!;
    const proposal = (await proposalsOf(daemon, daemon.home))!;
    const rowsBefore = await rowsOf(daemon, daemon.home);
    const launchesBefore = daemon.program.launches().length;
    const byTendy = await call("asks.answer", {});
    const answered = await rpc(daemon, "asks.answer", daemon.app, {
      ask: ask.id,
      version: ask.version,
      replies: ["Delete", "Keep"].map((label) => ({
        kind: "picked",
        labels: [label],
        words: "",
      })),
    });
    const left = await until(
      () => endedCardOf(daemon, daemon.home),
      (card) => card === null,
    );
    const archived = (
      await rpcAnswer(daemon, "tendies.archived", daemon.app, {})
    )
      .filter((one) => ended.includes(one.id))
      .map((one) => [one.name, one.deletion]);
    const rowsAfter = await rowsOf(daemon, daemon.home);
    const launchesAfter = daemon.program.launches().length;
    await daemon.stop();
    expect(
      questionsOf(ask).map((one) => [
        one.question,
        one.options.map((option) => [option.label, option.whole?.label]),
      ]),
    ).toEqual(
      ["Clover shelf", "Sorrel shelf"].map((name) => [
        `Delete ${name} for good?\nWhy it ended: the shelf is checked`,
        [
          ["Delete", "Delete all 2"],
          ["Keep", "Keep all 2"],
        ],
      ]),
    );
    expect(questionsOf(proposal).map((one) => one.question)).toEqual([
      SHED_CARD.join("\n"),
    ]);
    expect([
      byTendy.kind,
      answered.status,
      archived,
      left,
      rowsAfter.slice(rowsBefore.length).map((row) => row.kind),
      launchesAfter - launchesBefore,
    ]).toEqual(["refused", 200, [["Sorrel shelf", null]], null, ["answer"], 0]);
  });

  test("the person drops the set: nothing is written, the card leaves, the Tendy is told by the answer, and no answer runs again", async () => {
    const { daemon, call, shed } = await homeTendyIn();
    await call("settings.change", shedSet(shed));
    const card = await settingsCard(daemon, daemon.home);
    const ask = (await proposalsOf(daemon, daemon.home))!;
    const dropped = await pressCard(
      daemon,
      daemon.home,
      card.presses.find((one) => one.label === "Drop")!,
    );
    const after = await shedChosen(daemon, shed);
    const told = await toldOf(
      daemon,
      daemon.home,
      "Change 4 settings in Shed reviews → Drop",
    );
    const cardAfter = await settingsCard(daemon, daemon.home);
    const again = await rpc(daemon, "asks.answer", daemon.app, {
      ask: ask.id,
      version: ask.version,
      replies: [{ kind: "picked", labels: ["Save"], words: "" }],
    });
    await daemon.stop();
    expect(dropped.kind).toEqual("done");
    expect(after).toEqual([
      ["automations", "off", false],
      ["roles.carry", [], false],
      ["roles.board", [], false],
    ]);
    expect([
      told.includes("[tend answer]"),
      cardAfter,
      again.status === 200,
    ]).toEqual([true, { words: [], presses: [] }, false]);
  });

  test("the head of Shed reviews, started from the reviewers desk, changes its own Automations, and the question waits on its own proposals card, not Home's", async () => {
    const { daemon, call, shed } = await homeTendyIn();
    await call("settings.change", {
      garden: shed,
      changes: [
        {
          id: "roles.board",
          value: [{ role: "gardener", component: "reviewers.desk" }],
          was: null,
        },
      ],
    });
    const desk = await pressCard(
      daemon,
      daemon.home,
      (await settingsCard(daemon, daemon.home)).presses[0]!,
    );
    const token = tendyToken(daemon, daemon.program.launches().length - 1);
    const shedCall = (name: string, input: Json): Promise<Answer> =>
      rpcAnswer(daemon, "tools.call", token, { call: name, input });
    const proposed = await shedCall("settings.change", {
      garden: shed,
      changes: [{ id: "automations", value: "on", was: null }],
    });
    const card = await settingsCard(daemon, shed);
    const atHome = await proposalsOf(daemon, daemon.home);
    const pressed =
      card.presses.length === 0
        ? null
        : await pressCard(daemon, shed, card.presses[0]!);
    const after = await shedChosen(daemon, shed);
    await daemon.stop();
    expect([desk.kind, proposed, atHome]).toEqual([
      "done",
      done("proposed", SETTINGS_PROPOSED),
      null,
    ]);
    expect([
      card.words,
      card.presses.map((one) => one.label),
      pressed?.kind,
    ]).toEqual([
      ["Change 1 setting in Shed reviews", "Automations: Off → On"],
      ["Save", "Drop"],
      "done",
    ]);
    expect([
      after.find(([id]) => id === "automations"),
      after.find(([id]) => id === "roles.board"),
    ]).toEqual([
      ["automations", "on", true],
      [
        "roles.board",
        [{ role: "gardener", component: "reviewers.desk" }],
        true,
      ],
    ]);
  });

  test("a set with nothing critical in it waits all the same, and a Send with one row the person changed writes their value and the rest as proposed, and tells the Tendy what it proposed and what they set", async () => {
    const { daemon, call, shed } = await homeTendyCarrying(REVIEWING);
    const proposed = await call("settings.change", {
      garden: shed,
      changes: [
        { id: GUARDIANS, value: "hand", was: null },
        { id: "automations", value: "on", was: null },
      ],
    });
    const before = [
      await guardiansOf(daemon, shed),
      (await shedChosen(daemon, shed)).find(([id]) => id === "automations"),
    ];
    const ask = (await proposalsOf(daemon, daemon.home))!;
    const answered = await answerEdited(
      daemon,
      daemon.home,
      ["Save"],
      [{ id: GUARDIANS, value: "show" }],
    );
    const after = [
      await guardiansOf(daemon, shed),
      (await shedChosen(daemon, shed)).find(([id]) => id === "automations"),
    ];
    const letter = (
      await until(
        () => rowsOf(daemon, daemon.home),
        (rows) => JSON.stringify(rows).includes("[tend answer]"),
      )
    ).flatMap((row) =>
      row.kind === "mail" && row.words.startsWith("[tend answer]")
        ? [row.words]
        : [],
    );
    await daemon.stop();
    expect([proposed, before, answered.kind, after]).toEqual([
      done("proposed", SETTINGS_PROPOSED),
      [
        ["off", false],
        ["automations", "off", false],
      ],
      "done",
      [
        ["show", true],
        ["automations", "on", true],
      ],
    ]);
    expect(letter).toEqual([
      [
        `[tend answer] ${ask.id} — asked ${ask.raisedAt.slice(11, 16)} UTC`,
        "1. Change 2 settings in Shed reviews → Save",
        `   ${GUARDIANS_LABEL}: Off: every review is read here → Hand it to its guardian`,
        "   Automations: Off → On",
        "   The person changed what you proposed before it was written:",
        `   - ${GUARDIANS_LABEL}: you proposed Hand it to its guardian, they set Show who would guard it, and read it here`,
      ].join("\n"),
    ]);
  });

  test("a row the person changed and then dropped writes nothing, and the letter says Drop with nothing of the change", async () => {
    const { daemon, call, shed } = await homeTendyCarrying(REVIEWING);
    await call("settings.change", {
      garden: shed,
      changes: [{ id: GUARDIANS, value: "hand", was: null }],
    });
    const answered = await answerEdited(
      daemon,
      daemon.home,
      ["Drop"],
      [{ id: GUARDIANS, value: "show" }],
    );
    const after = await guardiansOf(daemon, shed);
    const told = await toldOf(daemon, daemon.home, "→ Drop");
    await daemon.stop();
    expect([answered.kind, after, told.includes("you proposed")]).toEqual([
      "done",
      ["off", false],
      false,
    ]);
  });

  test("an answer changing a setting the set does not hold, or one the field cannot take, is refused and writes nothing, and the set still waits", async () => {
    const { daemon, call, shed } = await homeTendyCarrying(REVIEWING);
    await call("settings.change", {
      garden: shed,
      changes: [
        { id: GUARDIANS, value: "hand", was: null },
        { id: "automations", value: "on", was: null },
      ],
    });
    const stray = await answerEdited(
      daemon,
      daemon.home,
      ["Save"],
      [{ id: "agents.sound", value: false }],
    );
    const twice = await answerEdited(
      daemon,
      daemon.home,
      ["Save"],
      [
        { id: GUARDIANS, value: "show" },
        { id: GUARDIANS, value: "hand" },
      ],
    );
    const unfit = await answerEdited(
      daemon,
      daemon.home,
      ["Save"],
      [{ id: "automations", value: "sideways" }],
    );
    const after = [
      await guardiansOf(daemon, shed),
      (await shedChosen(daemon, shed)).find(([id]) => id === "automations"),
    ];
    const left = await settingsCard(daemon, daemon.home);
    await daemon.stop();
    expect([stray, twice]).toEqual([
      refused(
        "invalid",
        '"agents.sound" is not a setting "Change 2 settings in Shed reviews" lets the person change before it is answered',
      ),
      refused(
        "invalid",
        `"${GUARDIANS}" is changed twice in one answer: change each setting once`,
      ),
    ]);
    expect([unfit.kind, after, left.presses.map((one) => one.label)]).toEqual([
      "refused",
      [
        ["off", false],
        ["automations", "off", false],
      ],
      ["Save", "Drop"],
    ]);
  });

  test("a value the person changed since the set was proposed refuses the answer saying so, writes nothing, and the card says why it can no longer be saved and offers only Drop", async () => {
    const { daemon, call, shed } = await homeTendyIn();
    await call("settings.change", shedSet(shed));
    const card = await settingsCard(daemon, daemon.home);
    const onPage = await rpcAnswer(daemon, "settings.change", daemon.app, {
      garden: shed,
      changes: [{ id: "automations", value: "on", was: null }],
    });
    const pressed = await pressCard(daemon, daemon.home, card.presses[0]!);
    const shown = await restatedCard(daemon, daemon.home, card);
    const after = await shedChosen(daemon, shed);
    const dropped = await pressCard(daemon, daemon.home, shown.presses[0]!);
    const cardAfter = await settingsCard(daemon, daemon.home);
    await daemon.stop();
    expect((onPage as Answer).kind).toEqual("done");
    expect([
      pressed,
      shown.words.includes("Automations: On → On"),
      shown.presses.map((one) => one.label),
    ]).toEqual([
      refused(
        "invalid",
        "What you answered changed since it was shown, so nothing was done: the card now shows it as it stands",
      ),
      true,
      ["Drop"],
    ]);
    expect(after).toEqual([
      ["automations", "on", true],
      ["roles.carry", [], false],
      ["roles.board", [], false],
    ]);
    expect([dropped.kind, cardAfter.presses]).toEqual(["done", []]);
  });

  test("a second set from the same Tendy while its first waits replaces the first on its card, and the Tendy is told that nothing of the first was written", async () => {
    const { daemon, call, shed } = await homeTendyIn();
    await call("settings.change", shedSet(shed));
    const second = await call("settings.change", {
      garden: shed,
      changes: [{ id: "automations", value: "on", was: null }],
    });
    const card = await settingsCard(daemon, daemon.home);
    await daemon.stop();
    expect(second).toEqual(
      done(
        "proposed",
        `${SETTINGS_PROPOSED} Your earlier set for Shed reviews was still waiting for the person's answer: it is replaced, and nothing of it was written.`,
      ),
    );
    expect(card.presses.map((one) => one.label)).toEqual(["Save", "Drop"]);
  });

  test("a Tendy withdraws its own waiting set: nothing is written, an answer to the card as it was shown is refused, and a second withdraw finds no set", async () => {
    const code = await shedCode();
    const { daemon, call } = await homeCallerOn(code, fakeSecretStore());
    await setHomeAutomations(daemon, "off");
    const shed = startedBy(
      await call("garden.start", {
        role: "gardener",
        parent: daemon.home,
        name: SHED,
        brief: "Review the pull requests of o/shed.",
        machine: null,
        route: null,
        works: { kind: "garden" },
        once: null,
      }),
    )!;
    await call("settings.change", shedSet(shed));
    const shown = (await proposalsOf(daemon, daemon.home))!;
    const withdrawn = await call("settings.withdraw", {});
    const stale = await rpc(daemon, "asks.answer", daemon.app, {
      ask: shown.id,
      version: shown.version,
      replies: [{ kind: "picked", labels: ["Save"], words: "" }],
    });
    const left = await proposalsOf(daemon, daemon.home);
    const after = await shedChosen(daemon, shed);
    const again = await call("settings.withdraw", {});
    await daemon.stop();
    expect([withdrawn, stale.status === 200, left, again]).toEqual([
      done("withdrawn", SETTINGS_WITHDRAWN(SHED)),
      false,
      null,
      refused("gone", NO_SET_WAITS),
    ]);
    expect(after).toEqual([
      ["automations", "off", false],
      ["roles.carry", [], false],
      ["roles.board", [], false],
    ]);
  });

  test("the card answered twice at once writes once: the second answer is refused, the card leaves, and the Tendy gets one letter", async () => {
    const { daemon, call, shed } = await homeTendyIn();
    await call("settings.change", shedSet(shed));
    const card = await settingsCard(daemon, daemon.home);
    const presses = await Promise.all([
      pressCard(daemon, daemon.home, card.presses[0]!),
      pressCard(daemon, daemon.home, card.presses[0]!),
    ]);
    const told = await toldOf(daemon, daemon.home, "→ Save");
    const cardAfter = await settingsCard(daemon, daemon.home);
    await daemon.stop();
    expect(presses.map((one) => one.kind).sort()).toEqual(["done", "refused"]);
    expect([told.split("→ Save").length - 1, cardAfter.presses]).toEqual([
      1,
      [],
    ]);
  });

  test("Safety's gate and the programs list are worded on the card and in settings.read as the select and the list they carry", async () => {
    const { daemon, call, shed } = await homeTendyIn();
    const programs = [
      {
        name: "lamp",
        kind: "pi",
        machine: "local",
        executable: "/programs/lamp",
        on: false,
      },
    ];
    const reads = await Promise.all(
      ["gate.safety", "programs"].map((find) =>
        call("settings.read", { garden: shed, find }),
      ),
    );
    await call("settings.change", {
      garden: shed,
      changes: [
        { id: "gate.safety", value: "reviewing", was: null },
        { id: "programs", value: programs, was: null },
      ],
    });
    const card = await settingsCard(daemon, daemon.home);
    await daemon.stop();
    const takes = reads
      .flatMap((read) =>
        read.kind === "done"
          ? (
              read.done as unknown as {
                readonly settings: readonly {
                  readonly id: string;
                  readonly takes: string;
                }[];
              }
            ).settings
          : [],
      )
      .filter((one) => one.id === "gate.safety" || one.id === "programs")
      .map((one) => [one.id, one.takes]);
    expect(takes).toEqual([
      [
        "gate.safety",
        'one of "reviewing" (Reviews each call), "yolo" (Lets every call through)',
      ],
      [
        "programs",
        'a list, each { "machine": text, "kind": text, "name": text, "executable": text, "on": true or false }',
      ],
    ]);
    expect(card.words.slice(1)).toEqual([
      "Safety: Lets every call through → Reviews each call",
      "Programs: Added `lamp` · Machine: `local` · Kind: `pi` · Path: `/programs/lamp` · Turned on: Off",
    ]);
  });

  test("a value a Tendy chose never draws as the question's own words: its newlines and marks show as written, and a long one is cut with its length said", async () => {
    const { daemon, call, shed } = await homeTendyIn();
    const policy = "Calm `work`.\n\n- **Safety**: Reviews each call";
    const ask = `@lint-owl ${"x".repeat(290)}`;
    await call("settings.change", {
      garden: shed,
      changes: [
        { id: "safety-rules.policy", value: policy, was: null },
        { id: "pr.botAsk", value: ask, was: null },
      ],
    });
    const card = await settingsCard(daemon, daemon.home);
    await daemon.stop();
    expect(card.words).toEqual([
      "Change 2 settings in Shed reviews",
      `What the reviewer is told ordinary work looks like: none → \`Calm \\u0060work\\u0060.\\u000A\\u000A- **Safety**: Reviews each call\``,
      `The comment that asks the review bot to review a head, up to three times, 15 minutes apart: none → \`${ask.slice(0, 120)}…\` (300 characters in all)`,
    ]);
  });

  test("a JSON setting a Tendy changes, though critical and never on the settings page, goes up on the card as its JSON code beside its name and why it is critical, Change writes the person's edit, and the letter says what was proposed and set as its JSON code", async () => {
    const { daemon, call, shed } = await homeTendyCarrying({
      role: "builder",
      toolkit: "databases",
    });
    const checkout = {
      envFile: ".env",
      env: {
        DATABASE_URL: "postgres://postgres:postgres@127.0.0.1:54322/postgres",
      },
      otherEnvFiles: {},
      seed: ["bun", "run", "db:seed", "--fixtures", "acceptance"],
      seedNeeds: "db",
      seedRequires: "",
    };
    const set = { ...checkout, seedRequires: "migrations" };
    const asked = await call("settings.change", {
      garden: shed,
      changes: [
        { id: "automations", value: "on", was: null },
        { id: "databases.checkout", value: checkout, was: null },
      ],
    });
    const card = await settingsCard(daemon, daemon.home);
    const says = (await heldOn(daemon, daemon.home))?.rows.map((row) =>
      row.kind === "setting" ? row.says : null,
    );
    const answered = await answerEdited(
      daemon,
      daemon.home,
      ["Save"],
      [{ id: "databases.checkout", value: set }],
    );
    const told = await toldOf(daemon, daemon.home, "you proposed");
    const onPage = listedOf(
      await rpcAnswer(daemon, "tendies.settings", daemon.app, { tendy: shed }),
    ).some(([id]) => id === "databases.checkout");
    const written = await call("settings.read", {
      garden: shed,
      find: "databases.checkout",
    });
    await daemon.stop();
    expect([
      asked.kind,
      card.words.at(-1)?.split("needs: ").at(-1)?.split("; "),
      answered.kind,
      onPage,
      JSON.stringify(written).includes(JSON.stringify(set)),
    ]).toEqual([
      "done",
      [
        '`envFile`: `""` → `".env"`',
        `\`seed\`: \`[]\` → \`${JSON.stringify(checkout.seed)}\``,
        `\`env.DATABASE_URL\`: none → \`"${checkout.env.DATABASE_URL}"\``,
      ],
      "done",
      false,
      true,
    ]);
    expect(says).toEqual([
      AUTOMATIONS_SAY,
      {
        label:
          "How a checkout is pointed at its database and seeded: the env files and their lines, and the seed command with what it needs",
        to: null,
        effect: [
          '`envFile`: `""` → `".env"`',
          `\`seed\`: \`[]\` → \`${JSON.stringify(checkout.seed)}\``,
          `\`env.DATABASE_URL\`: none → \`"${checkout.env.DATABASE_URL}"\``,
        ].join("\n"),
        critical: {
          why: "it names the command run to seed each database",
          runs: "later",
        },
      },
    ]);
    expect(told).toContain(
      JSON.stringify(
        `you proposed \`${JSON.stringify(checkout)}\`, they set \`${JSON.stringify(set)}\``,
      ).slice(1, -1),
    );
  });

  test("proposed by the name it had while a garden held it, a limit is refused with the name it has now", async () => {
    const { daemon, call, shed } = await homeTendyIn();
    const proposed = await call("settings.change", {
      garden: shed,
      changes: [{ id: "databases.maxRunning", value: 2, was: 8 }],
    });
    await daemon.stop();
    expect(JSON.stringify(proposed)).toContain(
      "which is resources.databases.maxRunning now",
    );
  });

  describe("the row of a proposed command", () => {
    const why = "it names the program run to build each database";
    const reviewed = {
      why: `${why}. Tend runs it later, and Safety reviews it before it first runs`,
      runs: "never" as const,
    };
    const promised = async (
      set: Readonly<Record<string, Json>>,
      beside: Readonly<Record<string, Json>> = {},
      atHome: Readonly<Record<string, Json>> = {},
    ) => {
      const { daemon, call, shed } = await homeTendyIn();
      for (const [tendy, values] of [
        [shed, set],
        [daemon.home, atHome],
      ] as const)
        for (const [id, value] of Object.entries(values))
          await rpcAnswer(daemon, "settings.write", daemon.app, {
            tendy,
            id,
            path: [],
            value,
            ...(id === "gate.safety" && value === "yolo"
              ? { typed: "let every call through" }
              : {}),
          });
      const proposed = await call("settings.change", {
        garden: shed,
        changes: [
          { id: "databases.cli", value: "/opt/supabase", was: null },
          ...Object.entries(beside).map(([id, value]) => ({
            id,
            value,
            was: set[id] ?? null,
          })),
        ],
      });
      const row = (await heldOn(daemon, daemon.home))?.rows[0];
      await daemon.stop();
      return row?.kind === "setting" ? row.says?.critical : proposed;
    };

    test("promises a review by Safety only in a garden that reviews each call", async () => {
      expect([
        await promised({ "gate.safety": "reviewing" }),
        await promised({ "gate.safety": "yolo" }),
      ]).toEqual([reviewed, { why, runs: "later" }]);
    });

    test("promises it by the accounts of the garden it is proposed in, not by those of the garden above", async () => {
      expect(
        await promised(
          { "gate.safety": "reviewing", "models.ladders": STAND_IN_LADDERS },
          {},
          { "models.ladders": NO_REVIEWER_LADDERS },
        ),
      ).toEqual(reviewed);
    });

    test("says nothing of a review where the same proposal changes the gate or Fallbacks, since saving it can leave the command unreviewed", async () => {
      const served = { "models.ladders": STAND_IN_LADDERS };
      const unserved = { "models.ladders": NO_REVIEWER_LADDERS };
      const gate = (value: string) => ({ "gate.safety": value });
      expect([
        await promised(gate("yolo"), gate("reviewing"), unserved),
        await promised({ ...gate("reviewing"), ...served }, unserved, unserved),
        await promised(gate("yolo"), gate("reviewing")),
      ]).toEqual([
        { why, runs: "never" },
        { why, runs: "never" },
        { why, runs: "never" },
      ]);
    });

    test("goes on saying Safety does not review it where Fallbacks are proposed beside it in a garden that lets every call through, since they leave that so", async () => {
      expect(
        await promised(
          { "gate.safety": "yolo" },
          { "models.ladders": STAND_IN_LADDERS },
        ),
      ).toEqual({ why, runs: "later" });
    });
  });

  test("an edit holding the proposed JSON with its fields in another order is no change: the letter says nothing of what the person changed", async () => {
    const { daemon, call, shed } = await homeTendyIn();
    const checkout = {
      envFile: ".env",
      env: {},
      seed: ["make", "seed"],
      seedNeeds: "db",
      seedRequires: "",
    };
    const reordered = {
      seedRequires: "",
      seedNeeds: "db",
      seed: ["make", "seed"],
      env: {},
      envFile: ".env",
    };
    await call("settings.change", {
      garden: shed,
      changes: [
        { id: "automations", value: "on", was: null },
        { id: "databases.checkout", value: checkout, was: null },
      ],
    });
    const answered = await answerEdited(
      daemon,
      daemon.home,
      ["Save"],
      [{ id: "databases.checkout", value: reordered }],
    );
    const told = await toldOf(daemon, daemon.home, "[tend answer]");
    await daemon.stop();
    expect([answered.kind, told.includes("you proposed")]).toEqual([
      "done",
      false,
    ]);
  });

  test("a Tendy's Safety decision for a role nothing offers is refused in words that name it, and goes up on no card", async () => {
    const { daemon, call, shed } = await homeTendyIn();
    const ghostly = {
      says: "Peek.",
      grants: { kind: "allow", on: "tool", pattern: "shelf.peek {}" },
      role: "ghost",
      until: { kind: "never" },
    };
    const asked = await call("settings.change", {
      garden: shed,
      changes: [{ id: "safety-rules.decisions", value: [ghostly], was: null }],
    });
    const card = await settingsCard(daemon, daemon.home);
    await daemon.stop();
    expect(asked).toEqual(
      refused(
        "invalid",
        "What Safety allows or refuses, as the person decided names the role ghost, which is not offered here: settings.read lists the roles, toolkits and boards it offers, so nothing was changed",
      ),
    );
    expect(card).toEqual({ words: [], presses: [] });
  });

  test("Safety's rules sent in their older object shape are worded on the card as the rows the answer writes, never as none", async () => {
    const { daemon, call, shed } = await homeTendyIn();
    const rows = [
      { kind: "command", tier: "allow", pattern: "git status" },
      { kind: "command", tier: "deny", pattern: "rm" },
    ];
    await call("settings.change", {
      garden: shed,
      changes: [{ id: "safety-rules.rules", value: rows, was: null }],
    });
    const asRows = await settingsCard(daemon, daemon.home);
    await pressCard(
      daemon,
      daemon.home,
      asRows.presses.find((one) => one.label === "Drop")!,
    );
    await call("settings.change", {
      garden: shed,
      changes: [
        {
          id: "safety-rules.rules",
          value: { bash: { allow: ["git status"], deny: ["rm"] } },
          was: null,
        },
      ],
    });
    const older = await settingsCard(daemon, daemon.home);
    await pressCard(daemon, daemon.home, older.presses[0]!);
    const written = listedOf(
      await rpcAnswer(daemon, "tendies.settings", daemon.app, { tendy: shed }),
    ).find(([id]) => id === "safety-rules.rules");
    await daemon.stop();
    expect([older.words, older.words[1]?.includes(": none (now")]).toEqual([
      asRows.words,
      false,
    ]);
    expect(written).toEqual(["safety-rules.rules", rows, true]);
  });

  test("who may carry a derived toolkit is its declaration's: Settings only a garden's head, so settings.read offers it to no role and roles.carry refuses it in words, and each toolkit it offers says what it needs", async () => {
    const { daemon, call, shed } = await homeTendyIn();
    const read = await call("settings.read", {
      garden: shed,
      find: "toolkits",
    });
    const carried = await call("settings.change", {
      garden: shed,
      changes: [
        {
          id: "roles.carry",
          value: [{ role: "builder", toolkit: "settings" }],
          was: null,
        },
      ],
    });
    await daemon.stop();
    const offered = JSON.stringify(read);
    expect([
      read.kind,
      offered.includes(
        '{"id":"github","name":"GitHub","needs":"Needs a GitHub sign-in that gh or git can use on the machine the garden runs on; carried beside pr."}',
      ),
      offered.includes('"id":"settings"'),
      offered.includes(
        '{"id":"reviewers","name":"Reviewers","needs":"Carried by the Gardener of a garden that reviews other people\'s pull requests, beside pr and github, with Review approval on its Reviewer: reviewers.setUp proposes all of it for a repository."}',
      ),
    ]).toEqual(["done", true, false, true]);
    expect(carried).toEqual(
      refused(
        "invalid",
        "Each role's toolkits here cannot take that value: Settings is carried only by the head of a garden, as its declaration says, so a garden does not add it to builder.",
      ),
    );
  });

  test("no toolkit is added to the Safety reviewer, whether every role holds it or none does, and nothing is asked of the person", async () => {
    const { daemon, call, shed } = await homeTendyIn();
    const adding = (toolkit: string): Promise<Answer> =>
      call("settings.change", {
        garden: shed,
        changes: [
          {
            id: "roles.carry",
            value: [{ role: "safety-reviewer", toolkit }],
            was: null,
          },
        ],
      });
    const answers = [await adding("garden"), await adding("github")];
    await daemon.stop();
    const refusing = refused(
      "invalid",
      "Each role's toolkits here cannot take that value: safety-reviewer is a helper safety-rules starts for the Tendies it supervises, so a garden adds no toolkit to it.",
    );
    expect(answers).toEqual([refusing, refusing]);
  });

  test("a Tendy changing the settings of a garden above its own is refused, and a secret named in a set is refused in words that say what to do instead", async () => {
    const { daemon, call, shed } = await homeTendyIn();
    const shedToken = tendyToken(daemon, daemon.program.launches().length - 1);
    const fromShed = await rpcAnswer(daemon, "tools.call", shedToken, {
      call: "settings.change",
      input: {
        garden: daemon.home,
        changes: [{ id: "automations", value: "on", was: null }],
      },
    });
    const secret = await call("settings.change", {
      garden: shed,
      changes: [
        { id: "tickets.linear.token", value: "lin_made_up", was: null },
      ],
    });
    const homeAfter = await shedChosen(daemon, daemon.home);
    await daemon.stop();
    expect([fromShed, secret]).toEqual([
      refused(
        "denied",
        "Home is not your garden nor one inside it: its settings are changed by the Tendy heading it or one above, so nothing was changed",
      ),
      refused(
        "invalid",
        'Linear API key is a secret, and a secret\'s value never passes through a Tendy: ask the person for it with secrets.ask, and pass the handle their answer gives as {"id":"<the secret\'s id>","secret":"<handle>"}',
      ),
    ]);
    expect(homeAfter.find(([id]) => id === "automations")).toEqual([
      "automations",
      "off",
      true,
    ]);
  });
});

const LINEAR = "tickets.linear.token";

const TYPED_KEY = "lin_made_up_key_4417";

const askedFor = (answer: Answer): string =>
  answer.kind === "queued" && answer.condition.on.kind === "asks"
    ? String(answer.condition.on.asks[0])
    : JSON.stringify(answer);

const handlesTold = async (
  daemon: Daemon,
  tendy: TendyId,
): Promise<readonly string[]> => [
  ...new Set(
    JSON.stringify(await rowsOf(daemon, tendy)).match(
      /secret-[A-Za-z0-9_-]+/g,
    ) ?? [],
  ),
];

const typedFor = async (
  shed: Shed,
  asked: Answer,
  words: string,
): Promise<string> => {
  const before = (await handlesTold(shed.daemon, shed.daemon.home)).length;
  await rpcAnswer(shed.daemon, "asks.answer", shed.daemon.app, {
    ask: askedFor(asked),
    version: 1,
    replies: [{ kind: "words", words }],
  });
  return (
    await until(
      () => handlesTold(shed.daemon, shed.daemon.home),
      (seen) => seen.length > before,
    )
  ).at(-1)!;
};

const typedOn = async (
  shed: Shed,
  garden: TendyId,
  words: string,
): Promise<string> =>
  typedFor(
    shed,
    await shed.call("secrets.ask", { garden, ids: [LINEAR] }),
    words,
  );

const letterWith = async (
  daemon: Daemon,
  tendy: TendyId,
  words: string,
): Promise<string> => {
  const rows = await until(
    () => rowsOf(daemon, tendy),
    (seen) =>
      seen.some((row) => row.kind === "mail" && row.words.includes(words)),
  );
  return rows
    .flatMap((row) =>
      row.kind === "mail" && row.words.includes(words) ? [row.words] : [],
    )
    .join("\n");
};

const secretSet = (garden: TendyId, handle: string): Json => ({
  garden,
  changes: [
    { id: "automations", value: "on", was: null },
    { id: LINEAR, secret: handle },
  ],
});

const AUTOMATIONS_SAY: ProposedSays = {
  label: "Automations",
  to: "On",
  effect: null,
  critical: {
    why: "it starts work on a clock and hands pull requests on to be fixed",
    runs: "never",
  },
};

const fallbacksSay = (effect: string): ProposedSays => ({
  label: "Model defaults",
  to: null,
  effect,
  critical: {
    why: "it spends your seats and names your accounts",
    runs: "never",
  },
});

const keptLinear = async (daemon: Daemon): Promise<boolean> =>
  (await rpcAnswer(daemon, "settings.list", daemon.app, {})).some(
    (one) => one.setting.id === LINEAR && one.from.kind === "chosen",
  );

const heldOn = async (
  daemon: Daemon,
  tendy: TendyId,
): Promise<GardenProposal | null> => {
  const proposals = await proposalsOf(daemon, tendy);
  return proposals === null
    ? null
    : gardenProposal(
        questionsOf(proposals).find((one) => one.settings !== null)?.settings ??
          null,
      );
};

const heldUntil = (
  daemon: Daemon,
  tendy: TendyId,
  holds: (seen: GardenProposal | null) => boolean,
): Promise<GardenProposal | null> => until(() => heldOn(daemon, tendy), holds);

const failingKeep = (): SecretStore => ({
  ...fakeSecretStore(),
  keep: async () => {
    throw new Error("the keychain is locked");
  },
});

describe("a Tendy asks for the secrets it needs up front, the person types them on the board, and the Tendy holds only a handle", () => {
  test("Home's Tendy asks for the Linear API key, the person types it, and the letter gives a handle; a set holding it waits on the proposals card, nothing is kept until Save, and Save keeps it beside the setting; the typed key is in no state file, stream, tool answer or letter", async () => {
    const secrets = fakeSecretStore();
    const shed = await homeTendyWith(secrets);
    const { daemon, call } = shed;
    const asked = await call("secrets.ask", {
      garden: shed.shed,
      ids: [LINEAR],
    });
    const handle = await typedFor(shed, asked, TYPED_KEY);
    const proposed = await call(
      "settings.change",
      secretSet(shed.shed, handle),
    );
    const waiting = await heldUntil(
      daemon,
      daemon.home,
      (seen) => seen !== null,
    );
    const before = [
      await secrets.read(LINEAR as never),
      await keptLinear(daemon),
    ];
    const saved = await answerCard(daemon, daemon.home, ["Save"]);
    const told = await letterWith(daemon, daemon.home, "Secrets:");
    const after = [
      await secrets.read(LINEAR as never),
      await keptLinear(daemon),
      (await shedChosen(daemon, shed.shed)).find(
        ([id]) => id === "automations",
      ),
    ];
    const read = await call("settings.read", {
      garden: shed.shed,
      find: "Linear",
    });
    const streamed = await firstData(daemon);
    await daemon.stop();
    const seen =
      JSON.stringify([asked, proposed, saved, read, told, streamed]) +
      (await filesUnder(daemon.under)).join("\n");
    expect([proposed.kind, waiting?.rows]).toEqual([
      "done",
      [
        {
          kind: "setting",
          id: "automations",
          value: "on",
          now: "Off",
          says: AUTOMATIONS_SAY,
        },
        { kind: "secret", id: LINEAR, label: "Linear API key", why: null },
      ],
    ] as never);
    expect([before, saved.kind, after]).toEqual([
      [null, false],
      "done",
      [TYPED_KEY, true, ["automations", "on", true]],
    ]);
    expect(told).toContain(
      "   Linear API key: typed by you\n   Secrets:\n   - Linear API key: typed by you, kept for every garden",
    );
    expect(JSON.stringify(read)).toContain(
      '{"id":"tickets.linear.token","label":"Linear API key","kept":true}',
    );
    expect(seen.includes(TYPED_KEY)).toBe(false);
  });

  test("a press on the earlier settings card cannot save a replacement secret with the same label", async () => {
    const secrets = fakeSecretStore();
    const shed = await homeTendyWith(secrets);
    const { daemon, call } = shed;
    const first = await typedOn(shed, shed.shed, TYPED_KEY);
    await call("settings.change", secretSet(shed.shed, first));
    const shown = (await proposalsOf(daemon, daemon.home))!;
    const replacement = await typedOn(shed, shed.shed, "second-example");
    await call("settings.change", secretSet(shed.shed, replacement));
    const current = (await proposalsOf(daemon, daemon.home))!;
    const stale = await rpc(daemon, "asks.answer", daemon.app, {
      ask: shown.id,
      version: shown.version,
      replies: [{ kind: "picked", labels: ["Save"], words: "" }],
    });
    const before = await secrets.read(LINEAR as never);
    const saved = await answerCard(daemon, daemon.home, ["Save"]);
    const after = await secrets.read(LINEAR as never);
    await daemon.stop();
    expect([
      questionsOf(current),
      stale.status === 200,
      before,
      saved.kind,
      after,
    ]).toEqual([questionsOf(shown), false, null, "done", "second-example"]);
    expect(current.version).toBeGreaterThan(shown.version);
  });

  test("a set holding only a secret's handle writes nothing until it is answered, and left out on Change keeps nothing and tells the Tendy so", async () => {
    const shed = await homeTendyIn();
    const handle = await typedOn(shed, shed.shed, TYPED_KEY);
    await shed.call("settings.change", {
      garden: shed.shed,
      changes: [{ id: LINEAR, secret: handle }],
    });
    await heldUntil(shed.daemon, shed.daemon.home, (seen) => seen !== null);
    const before = await keptLinear(shed.daemon);
    const saved = await answerEdited(
      shed.daemon,
      shed.daemon.home,
      ["Save"],
      [{ id: LINEAR, value: null }],
    );
    const told = await letterWith(shed.daemon, shed.daemon.home, "Secrets:");
    const after = [
      await keptLinear(shed.daemon),
      await heldUntil(shed.daemon, shed.daemon.home, (seen) => seen === null),
    ];
    const again = await shed.call("settings.change", {
      garden: shed.shed,
      changes: [{ id: LINEAR, secret: handle }],
    });
    await shed.daemon.stop();
    expect([before, saved.kind, after]).toEqual([false, "done", [false, null]]);
    expect(told).toContain(
      "Change 1 setting in Shed reviews → Save\n   Linear API key: typed by you\n   Secrets:\n   - Linear API key: you left it out",
    );
    expect(again).toEqual(
      refused(
        "invalid",
        `${handle} was left out of the change by the person, so nothing was changed: ask the person for Linear API key again with secrets.ask`,
      ),
    );
  });

  test("an answer that gives a secret row a value is refused, since the person only leaves a typed secret out", async () => {
    const shed = await homeTendyIn();
    const handle = await typedOn(shed, shed.shed, TYPED_KEY);
    await shed.call("settings.change", secretSet(shed.shed, handle));
    await heldUntil(shed.daemon, shed.daemon.home, (seen) => seen !== null);
    const answered = await answerEdited(
      shed.daemon,
      shed.daemon.home,
      ["Save"],
      [{ id: LINEAR, value: "lin_other" }],
    );
    const kept = await keptLinear(shed.daemon);
    await shed.daemon.stop();
    expect([answered, kept]).toEqual([
      refused(
        "invalid",
        `"${LINEAR}" is a secret the person typed: an answer only leaves it out, with null`,
      ),
      false,
    ]);
  });

  test("a handle named in a second change, passed by another Tendy, used for another garden, after Drop or an hour later is refused with why, and a change refused for another reason leaves it usable", async () => {
    const shed = await homeTendyIn();
    const { daemon, call } = shed;
    const shedToken = tendyToken(daemon, daemon.program.launches().length - 1);
    const handle = await typedOn(shed, shed.shed, TYPED_KEY);
    const why = (handle: string, words: string) =>
      refused(
        "invalid",
        `${handle} ${words}, so nothing was changed: ask the person for Linear API key again with secrets.ask`,
      );
    const wrongValue = await call("settings.change", {
      garden: shed.shed,
      changes: [
        { id: "automations", value: "sideways", was: null },
        { id: LINEAR, secret: handle },
      ],
    });
    const fromShed = await rpcAnswer(daemon, "tools.call", shedToken, {
      call: "settings.change",
      input: { garden: shed.shed, changes: [{ id: LINEAR, secret: handle }] },
    });
    const elsewhere = await call("settings.change", {
      garden: daemon.home,
      changes: [{ id: LINEAR, secret: handle }],
    });
    const first = await call("settings.change", secretSet(shed.shed, handle));
    const second = await call("settings.change", {
      garden: shed.shed,
      changes: [{ id: LINEAR, secret: handle }],
    });
    await heldUntil(daemon, daemon.home, (seen) => seen !== null);
    await answerCard(daemon, daemon.home, ["Drop"]);
    const dropped = await call("settings.change", secretSet(shed.shed, handle));
    const later = await typedOn(shed, shed.shed, TYPED_KEY);
    daemon.clock.advance(61 * 60_000);
    const expired = await call("settings.change", secretSet(shed.shed, later));
    await daemon.stop();
    expect([wrongValue.kind, first.kind]).toEqual(["refused", "done"]);
    expect([fromShed, elsewhere, second, dropped, expired]).toEqual([
      why(
        handle,
        "was typed for another Tendy's ask, and only the Tendy that asked passes it",
      ),
      why(handle, "was typed for another garden's settings"),
      why(handle, "is already in a change of yours that waits for the person"),
      why(handle, "was in a change the person dropped"),
      why(later, "was typed more than an hour ago, and is held no longer"),
    ]);
  });

  test("a newer change from the same Tendy forgets the handles of the one it took down, and two changes at once naming one handle bind it once and Change still keeps it", async () => {
    const shed = await homeTendyIn();
    const { daemon, call } = shed;
    const why = (handle: string, words: string) =>
      refused(
        "invalid",
        `${handle} ${words}, so nothing was changed: ask the person for Linear API key again with secrets.ask`,
      );
    const first = await typedOn(shed, shed.shed, TYPED_KEY);
    await call("settings.change", secretSet(shed.shed, first));
    await call("settings.change", {
      garden: shed.shed,
      changes: [{ id: "automations", value: "on", was: null }],
    });
    const replaced = await call("settings.change", {
      garden: shed.shed,
      changes: [{ id: LINEAR, secret: first }],
    });
    const second = await typedOn(shed, shed.shed, TYPED_KEY);
    const once = {
      garden: shed.shed,
      changes: [{ id: LINEAR, secret: second }],
    };
    const both = await Promise.all([
      call("settings.change", once),
      call("settings.change", once),
    ]);
    await heldUntil(
      daemon,
      daemon.home,
      (seen) => seen?.rows.some((row) => row.kind === "secret") ?? false,
    );
    const saved = await answerCard(daemon, daemon.home, ["Save"]);
    const kept = await until(
      () => keptLinear(daemon),
      (seen) => seen,
    );
    await daemon.stop();
    expect(replaced).toEqual(
      why(first, "was in a change of yours that a newer one took down"),
    );
    expect([
      both.map((one) => one.kind).sort(),
      both.find((one) => one.kind === "refused"),
      saved.kind,
      kept,
    ]).toEqual([
      ["done", "refused"],
      why(second, "is already in a change of yours that waits for the person"),
      "done",
      true,
    ] as never);
  });

  test("a set waiting with a typed secret across a restart of the daemon is changed without it: the secret asks again on the card, saying it was typed before Tend last started", async () => {
    const secrets = fakeSecretStore();
    const shed = await homeTendyWith(secrets);
    const handle = await typedOn(shed, shed.shed, TYPED_KEY);
    await shed.call("settings.change", secretSet(shed.shed, handle));
    await heldUntil(shed.daemon, shed.daemon.home, (seen) => seen !== null);
    const restarted = await shed.daemon.restart();
    await heldUntil(restarted, shed.daemon.home, (seen) => seen !== null);
    const saved = await answerCard(restarted, shed.daemon.home, ["Save"]);
    const waiting = await heldUntil(
      restarted,
      shed.daemon.home,
      (seen) => seen?.rows.length === 1,
    );
    const automations = (await shedChosen(restarted, shed.shed)).find(
      ([id]) => id === "automations",
    );
    const kept = await secrets.read(LINEAR as never);
    await restarted.stop();
    const why =
      "it is no secret the person typed since Tend last started: leave it out and pick Save, and the Tendy asks for it again";
    expect([saved.kind, waiting, automations, kept]).toEqual([
      "done",
      {
        kind: "garden",
        garden: shed.shed,
        rows: [{ kind: "secret", id: LINEAR, label: "Linear API key", why }],
      },
      ["automations", "on", true],
      null,
    ] as never);
  });

  test("a Change refused because a row moved since it was proposed keeps nothing and leaves the typed secret as it was: still on the card, its handle still bound to the set", async () => {
    const shed = await homeTendyIn();
    const { daemon, call } = shed;
    const handle = await typedOn(shed, shed.shed, TYPED_KEY);
    await call("settings.change", secretSet(shed.shed, handle));
    await heldUntil(daemon, daemon.home, (seen) => seen !== null);
    await rpc(daemon, "settings.write", daemon.app, {
      tendy: shed.shed,
      id: "automations",
      path: [],
      value: "off",
    });
    const moved = await answerCard(daemon, daemon.home, ["Save"]);
    const held = await heldOn(daemon, daemon.home);
    const kept = await keptLinear(daemon);
    const again = await call("settings.change", {
      garden: shed.shed,
      changes: [{ id: LINEAR, secret: handle }],
    });
    await daemon.stop();
    expect([
      moved,
      held?.rows.find((row) => row.kind === "secret"),
      kept,
    ]).toEqual([
      refused("invalid", SHOWN_CHANGED_WORDS),
      { kind: "secret", id: LINEAR, label: "Linear API key", why: null },
      false,
    ] as never);
    expect(again).toEqual(
      refused(
        "invalid",
        `${handle} is already in a change of yours that waits for the person, so nothing was changed: ask the person for Linear API key again with secrets.ask`,
      ),
    );
  });

  test("Change with a secret store that fails writes the settings, asks again with the secret's row alone and why, and the letter says what was kept and what was not", async () => {
    const shed = await homeTendyWith(failingKeep());
    const handle = await typedOn(shed, shed.shed, TYPED_KEY);
    await shed.call("settings.change", secretSet(shed.shed, handle));
    await heldUntil(shed.daemon, shed.daemon.home, (seen) => seen !== null);
    const saved = await answerCard(shed.daemon, shed.daemon.home, ["Save"]);
    const told = await letterWith(shed.daemon, shed.daemon.home, "Secrets:");
    const waiting = await heldUntil(
      shed.daemon,
      shed.daemon.home,
      (seen) => seen?.rows.length === 1,
    );
    const card = await settingsCard(shed.daemon, shed.daemon.home);
    const automations = (await shedChosen(shed.daemon, shed.shed)).find(
      ([id]) => id === "automations",
    );
    await shed.daemon.stop();
    const why =
      "the secret tickets.linear.token was not kept: the keychain is locked";
    expect([
      saved.kind,
      automations,
      waiting,
      card.presses.map((one) => one.label),
    ]).toEqual([
      "done",
      ["automations", "on", true],
      {
        kind: "garden",
        garden: shed.shed,
        rows: [{ kind: "secret", id: LINEAR, label: "Linear API key", why }],
      },
      ["Save", "Drop"],
    ] as never);
    expect(told).toContain(
      `   Secrets:\n   - Linear API key: typed by you, and not kept: ${why}`,
    );
  });

  test("a secret is asked for only by a Tendy, only for one it is declared as a secret, and not for a garden above its own", async () => {
    const shed = await homeTendyIn();
    const { daemon, call } = shed;
    const shedToken = tendyToken(daemon, daemon.program.launches().length - 1);
    const setting = await call("secrets.ask", {
      garden: shed.shed,
      ids: ["automations"],
    });
    const unknown = await call("secrets.ask", {
      garden: shed.shed,
      ids: ["tickets.nothing"],
    });
    const above = await rpcAnswer(daemon, "tools.call", shedToken, {
      call: "secrets.ask",
      input: { garden: daemon.home, ids: [LINEAR] },
    });
    const open = (await rpcAnswer(daemon, "asks.list", daemon.app, {})).length;
    await daemon.stop();
    expect([setting, unknown, above.kind, open]).toEqual([
      refused(
        "invalid",
        "Automations is a setting, not a secret: change it with settings.change",
      ),
      refused(
        "invalid",
        "nothing declares the secret tickets.nothing: settings.read lists the secrets under secrets",
      ),
      "refused",
      0,
    ] as never);
  });
});

const BUILDER_ON = (
  id: string,
  model: string,
  effort: string | null,
): Json => ({
  kind: "models",
  name: "Builder",
  applies: { kind: "roles", roles: ["builder"] },
  start: id,
  cards: [{ id, target: { kind: "model", model }, effort, at: { x: 0, y: 0 } }],
  lines: [],
});

const FIXER_ON = (model: string): Json => ({
  kind: "models",
  name: "Fixer",
  applies: { kind: "roles", roles: ["fixer"] },
  start: "f",
  cards: [
    {
      id: "f",
      target: { kind: "model", model },
      effort: null,
      at: { x: 0, y: 0 },
    },
  ],
  lines: [],
});

const writeShed = async (shed: Shed, value: Json): Promise<string> =>
  (
    await rpcAnswer(shed.daemon, "settings.write", shed.daemon.app, {
      tendy: shed.shed,
      id: "models.ladders",
      path: [],
      value,
    })
  ).kind;

const shedLadders = async (shed: Shed, own: number): Promise<readonly Json[]> =>
  (
    (listedOf(
      await rpcAnswer(shed.daemon, "tendies.settings", shed.daemon.app, {
        tendy: shed.shed,
      }),
    ).find(([id]) => id === "models.ladders")?.[1] ?? []) as readonly Json[]
  ).slice(0, own);

const SHOWN_CHANGED_WORDS =
  "What you answered changed since it was shown, so nothing was done: the card now shows it as it stands";

describe("a garden's head sets which program and model a role runs on, with settings.read and settings.change", () => {
  test("settings.read shows each role's models and accounts in the words the settings page uses, where each comes from, and the programs and models this machine offers", async () => {
    const shed = await lampShed();
    const read = await readRoles(shed);
    await shed.daemon.stop();
    expect(runOf(read, "builder")).toEqual({
      role: "builder",
      name: "Builder",
      models: {
        id: "roles.builder.models",
        label: "Builder's models",
        now: LARGE_NOW,
        words: "Lamp large · default effort",
        from: "Home",
        critical: "it changes what the role runs on and what it spends",
      },
      accounts: {
        id: "roles.builder.accounts",
        label: "Builder's accounts",
        now: [{ program: "lamp", account: { kind: "own" } }],
        words: "lamp · The machine's own sign-in",
        from: "Home",
        critical: "it spends your seats and names your accounts",
      },
    } as never);
    expect(read.machines).toEqual([
      {
        machine: "local",
        programs: [
          {
            program: "stand-in",
            name: "stand-in",
            on: true,
            models: [],
            accounts: [{ kind: "own" }],
          },
          {
            program: "lamp",
            name: "lamp",
            on: true,
            models: [
              {
                id: "lamp-small",
                name: "Lamp small",
                efforts: ["low", "high"],
              },
              { id: "lamp-large", name: "Lamp large", efforts: ["high"] },
            ],
            accounts: [{ kind: "own" }],
          },
          {
            program: "wick",
            name: "wick",
            on: true,
            models: [
              {
                id: "lamp-small",
                name: "Lamp small",
                efforts: ["low", "high"],
              },
              { id: "lamp-large", name: "Lamp large", efforts: ["high"] },
            ],
            accounts: [{ kind: "own" }],
          },
          {
            program: "taper",
            name: "taper",
            on: true,
            models: [
              {
                id: "lamp-small",
                name: "Lamp small",
                efforts: ["low", "high"],
              },
              { id: "lamp-large", name: "Lamp large", efforts: ["high"] },
            ],
            accounts: [{ kind: "own" }],
          },
        ],
      },
      {
        machine: "devbox",
        unanswered:
          "nothing is offered from devbox until it answers: Tend links no machine devbox, so tendies.picks is not asked there",
      },
    ] as never);
  });

  test("a head's set of the builder's model waits on the card, whose words name the models before and after and whose row is Fallbacks as the set would leave the garden's own maps; the press writes it, the next builder starts on the same account running it, and the fixer sharing the map and Home's maps are untouched", async () => {
    const shed = await lampShed();
    await readRoles(shed);
    const proposed = await shed.call(
      "settings.change",
      SMALL_SET(shed.shed, LARGE_NOW),
    );
    const before = runOf(await readRoles(shed), "builder")?.models.now;
    const card = await settingsCard(shed.daemon, shed.daemon.home);
    const rows = questionsOf(
      (await proposalsOf(shed.daemon, shed.daemon.home))!,
    )[0]?.settings;
    const pressed = await pressCard(
      shed.daemon,
      shed.daemon.home,
      card.presses[0]!,
    );
    const read = await readRoles(shed);
    const homeLadders = await rpcAnswer(
      shed.daemon,
      "tendies.settings",
      shed.daemon.app,
      { tendy: shed.daemon.home },
    );
    await startUnder(shed.daemon, "builder", shed.shed);
    const launched = await until(
      async () => shed.daemon.program.launches(),
      (all) => all.some((one) => String(one.route.model) === "lamp-small"),
    );
    await shed.daemon.stop();
    expect([proposed, before, pressed.kind]).toEqual([
      done("proposed", SETTINGS_PROPOSED),
      LARGE_NOW,
      "done",
    ] as never);
    expect([card.words, rows]).toEqual([
      [
        "Change 1 setting in Shed reviews",
        "Builder's models: Lamp large · default effort → Lamp small · high effort",
      ],
      {
        kind: "garden",
        garden: shed.shed,
        rows: [
          {
            kind: "setting",
            id: "models.ladders",
            value: [BUILDER_ON("model-1", "lamp-small", "high")],
            now: "a value only the settings page shows",
            says: fallbacksSay(
              "Builder's models: Lamp large · default effort → Lamp small · high effort",
            ),
          },
        ],
      },
    ] as never);
    expect([
      runOf(read, "builder")?.models,
      runOf(read, "fixer")?.models,
    ]).toEqual([
      {
        id: "roles.builder.models",
        label: "Builder's models",
        now: [{ model: "lamp-small", effort: "high" }],
        words: "Lamp small · high effort",
        from: "Shed reviews",
        critical: "it changes what the role runs on and what it spends",
      },
      {
        id: "roles.fixer.models",
        label: "Fixer's models",
        now: LARGE_NOW,
        words: "Lamp large · default effort",
        from: "Home",
        critical: "it changes what the role runs on and what it spends",
      },
    ] as never);
    expect(
      listedOf(homeLadders).find(([id]) => id === "models.ladders")?.[1],
    ).toEqual(LAMP_LADDERS);
    expect([
      launched.at(-1)?.route.program,
      launched.at(-1)?.route.credential,
      launched.at(-1)?.route.effort,
    ]).toEqual([
      ProgramName.spelled("lamp"),
      { kind: "own" },
      Effort.spelled("high"),
    ] as never);
  });

  test("a model set that changes the accounts the builder would try in order goes on the card, which names that order before and after, and the press writes it", async () => {
    const shed = await lampShedOn(THREE_ACCOUNTS);
    await readRoles(shed);
    const proposed = await shed.call("settings.change", {
      garden: shed.shed,
      changes: [
        { id: "roles.builder.models", value: SMALL_NOW, was: LARGE_NOW },
      ],
    });
    const before = runOf(await readRoles(shed), "builder")?.models.now;
    const card = await settingsCard(shed.daemon, shed.daemon.home);
    const rows = (await heldOn(shed.daemon, shed.daemon.home))?.rows;
    const pressed = await pressCard(
      shed.daemon,
      shed.daemon.home,
      card.presses[0]!,
    );
    const after = runOf(await readRoles(shed), "builder")?.models.now;
    await startUnder(shed.daemon, "builder", shed.shed);
    const launched = await until(
      async () => shed.daemon.program.launches(),
      (all) => all.some((one) => String(one.route.model) === "lamp-small"),
    );
    await shed.daemon.stop();
    expect([proposed, before]).toEqual([
      done("proposed", SETTINGS_PROPOSED),
      LARGE_NOW,
    ]);
    expect(rows).toEqual([
      {
        kind: "setting",
        id: "models.ladders",
        value: [BUILDER_ON("model-1", "lamp-small", null)],
        now: "a value only the settings page shows",
        says: fallbacksSay(
          "Builder's models: Lamp large · default effort → Lamp small · default effort",
        ),
      },
    ] as never);
    expect(card.words).toEqual([
      "Change 1 setting in Shed reviews",
      `Builder's models: Lamp large · default effort → Lamp small · default effort; the builder would try lamp · ${OWN}, then taper · ${OWN}, instead of lamp · ${OWN}, then wick · ${OWN}`,
    ]);
    expect([pressed.kind, after]).toEqual(["done", SMALL_NOW]);
    expect([
      launched.at(-1)?.route.program,
      launched.at(-1)?.route.credential,
    ]).toEqual([ProgramName.spelled("lamp"), { kind: "own" }]);
  });

  test("an answer after the accounts changed under the card writes nothing, says so and states the card again with its new words, and an answer to that card writes it", async () => {
    const shed = await lampShedOn(THREE_ACCOUNTS);
    await readRoles(shed);
    await shed.call("settings.change", {
      garden: shed.shed,
      changes: [
        { id: "roles.builder.models", value: SMALL_NOW, was: LARGE_NOW },
      ],
    });
    const shown = await settingsCard(shed.daemon, shed.daemon.home);
    const rewritten = await rpcAnswer(
      shed.daemon,
      "settings.write",
      shed.daemon.app,
      {
        tendy: shed.daemon.home,
        id: "models.ladders",
        path: [],
        value: threeAccounts([LARGE_TARGET, SMALL_TARGET]),
      },
    );
    const stale = await pressCard(
      shed.daemon,
      shed.daemon.home,
      shown.presses[0]!,
    );
    const between = runOf(await readRoles(shed), "builder")?.models.now;
    const redrawn = await restatedCard(shed.daemon, shed.daemon.home, shown);
    const pressed = await pressCard(
      shed.daemon,
      shed.daemon.home,
      redrawn.presses[0]!,
    );
    const after = runOf(await readRoles(shed), "builder")?.models.now;
    await shed.daemon.stop();
    expect([rewritten.kind, stale, between]).toEqual([
      "done",
      refused(
        "invalid",
        "What you answered changed since it was shown, so nothing was done: the card now shows it as it stands",
      ),
      LARGE_NOW,
    ]);
    expect(redrawn.words).toEqual([
      "Change 1 setting in Shed reviews",
      `Builder's models: Lamp large · default effort → Lamp small · default effort; the builder would try lamp · ${OWN}, then wick · ${OWN}, then taper · ${OWN}, instead of lamp · ${OWN}, then wick · ${OWN}`,
    ]);
    expect([pressed.kind, after]).toEqual(["done", SMALL_NOW]);
  });

  test("the person changes the builder's map on the card before Change: their maps are written, and the letter says what the builder runs as the Tendy proposed it and as they set it", async () => {
    const shed = await lampShed();
    await readRoles(shed);
    await shed.call("settings.change", SMALL_SET(shed.shed, LARGE_NOW));
    await heldUntil(shed.daemon, shed.daemon.home, (seen) => seen !== null);
    const saved = await answerEdited(
      shed.daemon,
      shed.daemon.home,
      ["Save"],
      [
        {
          id: "models.ladders",
          value: [BUILDER_ON("model-1", "lamp-large", null)],
        },
      ],
    );
    const after = runOf(await readRoles(shed), "builder")?.models.now;
    const told = await letterWith(
      shed.daemon,
      shed.daemon.home,
      "you proposed",
    );
    await shed.daemon.stop();
    expect([saved.kind, after]).toEqual(["done", LARGE_NOW]);
    expect(told).toContain(
      "- Builder's models: you proposed Lamp small · high effort, they set Lamp large · default effort",
    );
  });

  test("a card the person only moves on the card's canvas is written where they put it, and the letter says they changed the maps while every role runs as proposed", async () => {
    const shed = await lampShed();
    await readRoles(shed);
    await shed.call("settings.change", SMALL_SET(shed.shed, LARGE_NOW));
    await heldUntil(shed.daemon, shed.daemon.home, (seen) => seen !== null);
    const proposed = BUILDER_ON("model-1", "lamp-small", "high") as {
      readonly cards: readonly Json[];
    };
    const placed = {
      ...proposed,
      cards: [{ ...(proposed.cards[0] as object), at: { x: 120, y: 40 } }],
    };
    const saved = await answerEdited(
      shed.daemon,
      shed.daemon.home,
      ["Save"],
      [{ id: "models.ladders", value: [placed] }],
    );
    const kept = await shedLadders(shed, 1);
    const told = await letterWith(
      shed.daemon,
      shed.daemon.home,
      "you proposed",
    );
    await shed.daemon.stop();
    expect([saved.kind, kept]).toEqual(["done", [placed]]);
    expect(told).toContain(
      "- Model defaults: they changed the maps you proposed, and every role runs on what you proposed",
    );
  });

  test("a head's set of Fallbacks whole waits on the card as the canvas's maps, worded by what each role would run, never refused as a value the card cannot word", async () => {
    const shed = await lampShed();
    await readRoles(shed);
    const proposed = await shed.call("settings.change", {
      garden: shed.shed,
      changes: [
        {
          id: "models.ladders",
          value: [BUILDER_ON("small", "lamp-small", null)],
          was: null,
        },
      ],
    });
    const card = await settingsCard(shed.daemon, shed.daemon.home);
    const rows = (await heldOn(shed.daemon, shed.daemon.home))?.rows;
    await shed.daemon.stop();
    expect([proposed, card.words, rows]).toEqual([
      done("proposed", SETTINGS_PROPOSED),
      [
        "Change 1 setting in Shed reviews",
        "Builder's models: Lamp large · default effort → Lamp small · default effort",
      ],
      [
        {
          kind: "setting",
          id: "models.ladders",
          value: [BUILDER_ON("small", "lamp-small", null)],
          now: "a value only the settings page shows",
          says: fallbacksSay(
            "Builder's models: Lamp large · default effort → Lamp small · default effort",
          ),
        },
      ],
    ] as never);
  });

  test("an answer after the person changed another map the garden holds itself writes nothing and states the card again with their map beside the Tendy's, and Change on that card writes both", async () => {
    const shed = await lampShed();
    const kept = await writeShed(shed, [FIXER_ON("lamp-large")]);
    await readRoles(shed);
    await shed.call("settings.change", SMALL_SET(shed.shed, LARGE_NOW));
    const shown = await heldUntil(
      shed.daemon,
      shed.daemon.home,
      (seen) => seen !== null,
    );
    const edited = await writeShed(shed, [FIXER_ON("lamp-small")]);
    const stale = await answerCard(shed.daemon, shed.daemon.home, ["Save"]);
    const restated = await heldUntil(
      shed.daemon,
      shed.daemon.home,
      (seen) => JSON.stringify(seen) !== JSON.stringify(shown),
    );
    const saved = await answerCard(shed.daemon, shed.daemon.home, ["Save"]);
    const written = await shedLadders(shed, 2);
    await shed.daemon.stop();
    expect([kept, edited, stale, saved.kind]).toEqual([
      "done",
      "done",
      refused("invalid", SHOWN_CHANGED_WORDS),
      "done",
    ]);
    expect(
      restated?.rows.map((row) => (row.kind === "setting" ? row.value : null)),
    ).toEqual([
      [FIXER_ON("lamp-small"), BUILDER_ON("model-1", "lamp-small", "high")],
    ]);
    expect(written).toEqual([
      FIXER_ON("lamp-small"),
      BUILDER_ON("model-1", "lamp-small", "high"),
    ]);
  });

  test("an answer after the person changed the builder's models the Tendy read writes nothing, the card states it again in words alone, and its Change is refused as moved while the person's maps stand", async () => {
    const shed = await lampShed();
    await writeShed(shed, [FIXER_ON("lamp-large")]);
    await readRoles(shed);
    await shed.call("settings.change", SMALL_SET(shed.shed, LARGE_NOW));
    await heldUntil(shed.daemon, shed.daemon.home, (seen) => seen !== null);
    await writeShed(shed, [
      FIXER_ON("lamp-small"),
      BUILDER_ON("mine", "lamp-large", "high"),
    ]);
    const first = await answerCard(shed.daemon, shed.daemon.home, ["Save"]);
    const restated = await until(
      () => proposalsOf(shed.daemon, shed.daemon.home),
      (ask) => ask !== null && questionsOf(ask)[0]?.settings === null,
    );
    const written = await shedLadders(shed, 2);
    await shed.daemon.stop();
    expect(first).toEqual(refused("invalid", SHOWN_CHANGED_WORDS));
    expect(
      questionsOf(restated!)[0]?.options.map((one) => [
        one.label,
        one.consequence,
      ]),
    ).toEqual([
      [
        "Drop",
        "Builder's models changed since this was proposed, so it can no longer be saved.",
      ],
    ]);
    expect(questionsOf(restated!)[0]?.question.split("\n")[0]).toBe(
      "Change 1 setting in Shed reviews",
    );
    expect(written).toEqual([
      FIXER_ON("lamp-small"),
      BUILDER_ON("mine", "lamp-large", "high"),
    ]);
  });

  test("a model set that would leave the builder unable to start, such as the program's default no account serves, is refused saying why, and nothing is written", async () => {
    const shed = await lampShed();
    await readRoles(shed);
    const unstartable = await shed.call("settings.change", {
      garden: shed.shed,
      changes: [
        {
          id: "roles.builder.models",
          value: [{ model: null, effort: null }],
          was: LARGE_NOW,
        },
      ],
    });
    const read = await readRoles(shed);
    await shed.daemon.stop();
    expect(unstartable).toEqual(
      refused(
        "invalid",
        "Builder's models cannot be The program's default · default effort: the builder could not start, since no account it runs on serves The program's default (lamp · The machine's own sign-in serves Lamp small and Lamp large), so nothing was changed",
      ),
    );
    expect(runOf(read, "builder")?.models.now).toEqual(LARGE_NOW);
  });

  test("a model nothing offers is refused in words that list what is offered, the program's default takes no effort of the Tendy's, and a set read before a pressed change is refused, all writing nothing", async () => {
    const shed = await lampShed();
    await readRoles(shed);
    const unoffered = await shed.call("settings.change", {
      garden: shed.shed,
      changes: [
        {
          id: "roles.builder.models",
          value: [{ model: "lamp-huge", effort: null }],
          was: LARGE_NOW,
        },
      ],
    });
    const defaulted = await shed.call("settings.change", {
      garden: shed.shed,
      changes: [
        {
          id: "roles.builder.models",
          value: [{ model: null, effort: "**Approved**" }],
          was: LARGE_NOW,
        },
      ],
    });
    const first = await shed.call(
      "settings.change",
      SMALL_SET(shed.shed, LARGE_NOW),
    );
    const pressed = await pressCard(
      shed.daemon,
      shed.daemon.home,
      (await settingsCard(shed.daemon, shed.daemon.home)).presses[0]!,
    );
    const stale = await shed.call("settings.change", {
      garden: shed.shed,
      changes: [
        { id: "roles.builder.models", value: LARGE_NOW, was: LARGE_NOW },
      ],
    });
    const read = await readRoles(shed);
    await shed.daemon.stop();
    expect(unoffered).toEqual(
      refused(
        "invalid",
        "Builder's models cannot run lamp-huge: the builder runs on lamp, which offers Lamp small (lamp-small) and Lamp large (lamp-large), so nothing was changed",
      ),
    );
    expect(defaulted).toEqual(
      refused(
        "invalid",
        "Builder's models name the program's default with effort null, since the default runs at its own default effort, so nothing was changed",
      ),
    );
    expect([first.kind, pressed.kind, stale]).toEqual([
      "done",
      "done",
      refused(
        "invalid",
        "Builder's models changed since it was read, so nothing was changed: read it again with settings.read",
      ),
    ]);
    expect(runOf(read, "builder")?.models.now).toEqual([
      { model: "lamp-small", effort: "high" },
    ]);
  });

  test("a head's change of the builder's accounts to a program offering none of its models is refused naming what it offers; one to a program offering them waits on the card, which names the models it will run there, and the press moves the next builder's start onto that account", async () => {
    const shed = await lampShed();
    await readRoles(shed);
    const own = [{ program: "lamp", account: { kind: "own" } }];
    const moved = [{ program: "wick", account: { kind: "own" } }];
    const offersNone = await shed.call("settings.change", {
      garden: shed.shed,
      changes: [
        {
          id: "roles.builder.accounts",
          value: [{ program: "stand-in", account: { kind: "own" } }],
          was: own,
        },
      ],
    });
    const proposed = await shed.call("settings.change", {
      garden: shed.shed,
      changes: [{ id: "roles.builder.accounts", value: moved, was: own }],
    });
    const before = runOf(await readRoles(shed), "builder")?.accounts.now;
    const card = await settingsCard(shed.daemon, shed.daemon.home);
    const rows = (await heldOn(shed.daemon, shed.daemon.home))?.rows;
    const pressed = await pressCard(
      shed.daemon,
      shed.daemon.home,
      card.presses[0]!,
    );
    const after = runOf(await readRoles(shed), "builder")?.accounts;
    await startUnder(shed.daemon, "builder", shed.shed);
    const launched = await until(
      async () => shed.daemon.program.launches(),
      (all) => all.some((one) => String(one.route.program) === "wick"),
    );
    await shed.daemon.stop();
    expect(offersNone).toEqual(
      refused(
        "invalid",
        "Builder's accounts cannot be stand-in · The machine's own sign-in: stand-in offers none of the builder's models (Lamp large · default effort), it offers nothing, so nothing was changed",
      ),
    );
    expect([proposed, before]).toEqual([
      done("proposed", SETTINGS_PROPOSED),
      own,
    ]);
    expect(card.words).toEqual([
      "Change 1 setting in Shed reviews",
      "Builder's accounts: lamp · The machine's own sign-in → wick · The machine's own sign-in, running Lamp large · default effort",
    ]);
    expect(rows).toEqual([
      {
        kind: "setting",
        id: "models.ladders",
        value: [
          {
            kind: "accounts",
            name: "Builder",
            applies: { kind: "roles", roles: ["builder"] },
            start: "account-1",
            cards: [
              {
                id: "account-1",
                program: "wick",
                credential: { kind: "own" },
                serves: [LARGE_TARGET],
                restore: true,
                at: { x: 0, y: 0 },
              },
            ],
            lines: [],
          },
        ],
        now: "a value only the settings page shows",
        says: fallbacksSay(
          "Builder's accounts: lamp · The machine's own sign-in → wick · The machine's own sign-in",
        ),
      },
    ] as never);
    expect([pressed.kind, after?.now, after?.from]).toEqual([
      "done",
      moved,
      "Shed reviews",
    ]);
    expect([
      launched.at(-1)?.route.program,
      launched.at(-1)?.route.credential,
      launched.at(-1)?.route.model,
    ]).toEqual([
      ProgramName.spelled("wick"),
      { kind: "own" },
      ModelId.spelled("lamp-large"),
    ]);
  });

  const poolOn = (
    name: string,
    roles: readonly string[] | null,
    programs: readonly string[],
    models: readonly Json[],
  ): Json => ({
    kind: "fallbacks",
    name,
    applies: roles === null ? { kind: "everything" } : { kind: "roles", roles },
    accounts: programs.map((program) => ({
      program,
      credential: { kind: "own" },
    })),
    models: models.map((target) => ({ target, effort: null })),
  });
  const FIRST_RUN: Json = [
    poolOn("Standard", null, ["lamp"], [LARGE_TARGET]),
    poolOn("safety-reviewer", ["safety-reviewer"], ["taper"], []),
  ];
  const onProgram = (program: string): Json => [
    { program, account: { kind: "own" } },
  ];
  const builderStart = async (shed: Shed) => {
    await startUnder(shed.daemon, "builder", shed.shed);
    const route = shed.daemon.program.launches().at(-1)?.route;
    return `${route?.program} ${route?.model}`;
  };

  test("below a Home as a first run leaves it, settings.read names the account and models the builder starts on and that they are Home's", async () => {
    const shed = await lampShedOn(FIRST_RUN);
    const read = await readRoles(shed);
    const starts = await builderStart(shed);
    await shed.daemon.stop();
    const builder = runOf(read, "builder");
    const reviewer = runOf(read, "safety-reviewer");
    expect([
      builder?.accounts.now,
      builder?.accounts.from,
      builder?.models.now,
      builder?.models.from,
      reviewer?.accounts.now,
      reviewer?.accounts.from,
      starts,
    ]).toEqual([
      onProgram("lamp"),
      "Home",
      LARGE_NOW,
      "Home",
      onProgram("taper"),
      "Home",
      "lamp lamp-large",
    ]);
  });

  test.each<readonly [string, Json, Json]>([
    ["nothing of its own", FIRST_RUN, null],
    [
      "a pool of Home's for the builder",
      [
        ...(FIRST_RUN as readonly Json[]),
        poolOn("Builder", ["builder"], ["lamp"], [LARGE_TARGET]),
      ],
      null,
    ],
    [
      "an older list of its own for the builder and the fixer",
      FIRST_RUN,
      (LAMP_LADDERS as readonly Json[]).slice(-2),
    ],
    [
      "a pool of its own the builder shares with the fixer",
      FIRST_RUN,
      [poolOn("Shared", ["builder", "fixer"], ["lamp"], [LARGE_TARGET])],
    ],
  ])(
    "a head's change of the builder's models, then of its accounts, names what it changes from and moves the next start, in a garden with %s",
    async (_kept, home, own) => {
      const shed = await lampShedOn(home);
      if (own !== null) await writeShed(shed, own);
      const fixerRuns = (read: RolesRead) => [
        runOf(read, "fixer")?.models.now,
        runOf(read, "fixer")?.accounts.now,
      ];
      const fixer = fixerRuns(await readRoles(shed));
      const change = async (id: string, value: Json, was: Json) => {
        const proposed = await shed.call("settings.change", {
          garden: shed.shed,
          changes: [{ id, value, was }],
        });
        if (proposed.kind !== "done" || proposed.done.proposed === undefined)
          throw new Error(JSON.stringify(proposed));
        const card = await settingsCard(shed.daemon, shed.daemon.home);
        const rows = (await heldOn(shed.daemon, shed.daemon.home))?.rows;
        const row = rows?.[0];
        await pressCard(shed.daemon, shed.daemon.home, card.presses[0]!);
        return [
          card.words[1],
          row?.kind === "setting" ? row.says?.effect : null,
          await builderStart(shed),
        ];
      };
      const models = await change("roles.builder.models", SMALL_NOW, LARGE_NOW);
      const accounts = await change(
        "roles.builder.accounts",
        onProgram("wick"),
        onProgram("lamp"),
      );
      const read = await readRoles(shed);
      await shed.daemon.stop();
      const toSmall =
        "Builder's models: Lamp large · default effort → Lamp small · default effort";
      const toWick = `Builder's accounts: lamp · ${OWN} → wick · ${OWN}`;
      expect([models, accounts]).toEqual([
        [toSmall, toSmall, "lamp lamp-small"],
        [toWick, toWick, "wick lamp-small"],
      ]);
      expect([
        runOf(read, "builder")?.models.now,
        runOf(read, "builder")?.accounts.now,
        runOf(read, "builder")?.accounts.from,
        fixerRuns(read),
      ]).toEqual([SMALL_NOW, onProgram("wick"), "Shed reviews", fixer]);
    },
  );

  test("a role that leaves a set of model defaults with a ban on it: the question names the model, the set and the role, for a change of its accounts and for one of Fallbacks, and says nothing of a ban that still holds", async () => {
    const shed = await lampShedOn([
      // Keep the caller on its original program while replacing the Builder's
      // saved account set. Switching Home would retire its tool session.
      poolOn("Home", ["gardener"], ["stand-in"], []),
      poolOn(
        "Shared",
        ["builder", "fixer"],
        ["lamp"],
        [LARGE_TARGET, SMALL_TARGET],
      ),
    ]);
    const written = await rpcAnswer(
      shed.daemon,
      "settings.write",
      shed.daemon.app,
      {
        tendy: shed.daemon.home,
        id: "models.banned",
        path: [],
        value: [
          { model: "lamp-large", on: { kind: "pool", pool: "Shared" } },
          { model: "lamp-small" },
        ],
      },
    );
    await readRoles(shed);
    const asked = async (change: Json) => {
      const proposed = await shed.call("settings.change", {
        garden: shed.shed,
        changes: [change],
      });
      if (proposed.kind !== "done") throw new Error(JSON.stringify(proposed));
      const card = await settingsCard(shed.daemon, shed.daemon.home);
      const row = (await heldOn(shed.daemon, shed.daemon.home))?.rows[0];
      return [card.words[1], row?.kind === "setting" ? row.says?.effect : null];
    };
    const byRole = await asked({
      id: "roles.builder.accounts",
      value: onProgram("wick"),
      was: onProgram("lamp"),
    });
    const whole = await asked({
      id: "models.ladders",
      value: [poolOn("Mine", ["builder"], ["wick"], [])],
      was: null,
    });
    await shed.daemon.stop();
    const says = `Builder's accounts: lamp · ${OWN} → wick · ${OWN}; Lamp large is banned on Shared; Builder leaves Shared and may run it`;
    expect([written.kind, byRole, whole]).toEqual([
      "done",
      [says, says],
      [says, says],
    ]);
  });

  test("a role whose accounts run on devbox is offered devbox's programs and models, asked of devbox; with devbox silent, the read says so and a set is refused naming devbox, never offering this machine's list in its place, though a program here offers another list", async () => {
    const pair = await linkedPairOn(
      await realRolesCode(),
      BUILT_THREE,
      FAKE_REPO,
      "yolo",
      "dialing",
    );
    const home = await homeOf(pair.home);
    pair
      .far()
      .program.offer({ kind: "listed", models: [LAMP_SMALL, LAMP_LARGE] });
    pair.home.program.offer({ kind: "listed", models: [LAMP_TINY] });
    const lampOnDevbox = {
      name: "lamp",
      kind: "claude-code",
      machine: "devbox",
      executable: "/programs/lamp",
      on: true,
    };
    const wickHere = {
      name: "wick",
      kind: "claude-code",
      machine: "local",
      executable: "/programs/lamp",
      on: true,
    };
    const far: Json = {
      kind: "accounts",
      name: "Far",
      applies: { kind: "roles", roles: ["builder"] },
      start: "far",
      cards: [lampCard("far", { kind: "own" })],
      lines: [],
    };
    await rpcAnswer(pair.home, "settings.write", pair.home.app, {
      tendy: home,
      id: "programs",
      path: [],
      value: [
        ...(STAND_IN_PROGRAMS as readonly Json[]),
        wickHere,
        lampOnDevbox,
      ],
    });
    await rpcAnswer(pair.home, "settings.write", pair.home.app, {
      tendy: home,
      id: "models.ladders",
      path: [],
      value: [...(STAND_IN_LADDERS as readonly Json[]), far],
    });
    pair.home.program.play([{ kind: "say", text: "hello" }]);
    await rpc(pair.home, "tendies.say", pair.home.app, {
      tendy: home,
      words: "hello",
      id: sayOf("hello"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      () => rowsOf(pair.home, home),
      (rows) => rows.some((row) => row.kind === "agent"),
    );
    const token = tendyToken(
      pair.home,
      pair.home.program.launches().length - 1,
    );
    const call = (name: string, input: Json): Promise<Answer> =>
      rpcAnswer(pair.home, "tools.call", token, { call: name, input });
    const devbox = (read: RolesRead) =>
      read.machines.find((one) => one.machine === "devbox");
    const read = rolesRead(
      await until(
        () => call("settings.read", { garden: home, find: "models" }),
        (seen) =>
          JSON.stringify(devbox(rolesRead(seen)) ?? null).includes(
            "lamp-small",
          ),
      ),
    );
    const tiny = await call("settings.change", {
      garden: home,
      changes: [
        {
          id: "roles.builder.models",
          value: [{ model: "lamp-tiny", effort: null }],
          was: runOf(read, "builder")?.models.now ?? null,
        },
      ],
    });
    const set = await call("settings.change", {
      garden: home,
      changes: [
        {
          id: "roles.builder.models",
          value: [{ model: "lamp-small", effort: null }],
          was: runOf(read, "builder")?.models.now ?? null,
        },
      ],
    });
    const was = runOf(read, "builder")?.models.now ?? null;
    await pair.cut();
    const silent = rolesRead(
      await until(
        () => call("settings.read", { garden: home, find: "models" }),
        (seen) =>
          devbox(rolesRead(seen)) !== undefined &&
          "unanswered" in devbox(rolesRead(seen))!,
      ),
    );
    const unset = await call("settings.change", {
      garden: home,
      changes: [{ id: "roles.builder.models", value: LARGE_NOW, was }],
    });
    await pair.stop();
    expect(devbox(read)).toEqual({
      machine: "devbox",
      programs: [
        {
          program: "stand-in-devbox",
          name: "stand-in-devbox",
          on: true,
          models: [],
          accounts: [{ kind: "own" }],
        },
        {
          program: "lamp",
          name: "lamp",
          on: true,
          models: [
            { id: "lamp-small", name: "Lamp small", efforts: ["low", "high"] },
            { id: "lamp-large", name: "Lamp large", efforts: ["high"] },
          ],
          accounts: [{ kind: "own" }],
        },
      ],
    } as never);
    expect(
      read.machines
        .flatMap((one) =>
          "programs" in one && one.machine === "local" ? one.programs : [],
        )
        .find((one) => one.program === "wick")?.models,
    ).toEqual([
      { id: "lamp-tiny", name: "Lamp tiny", efforts: ["low"] },
    ] as never);
    expect(tiny).toEqual(
      refused(
        "invalid",
        "Builder's models cannot run lamp-tiny: the builder runs on lamp, which offers Lamp small (lamp-small) and Lamp large (lamp-large), so nothing was changed",
      ),
    );
    expect(set).toEqual(done("proposed", SETTINGS_PROPOSED));
    expect(devbox(silent)).toEqual({
      machine: "devbox",
      unanswered:
        "nothing is offered from devbox until it answers: the link to devbox is down, so it got no answer",
    });
    expect(unset).toEqual(
      refused(
        "invalid",
        "Builder's models cannot be chosen now: nothing is offered from devbox until it answers: the link to devbox is down, so it got no answer, so nothing was changed",
      ),
    );
  });
});

describe("a garden's repository, chosen by a Tendy among those its machine holds", () => {
  const of = (seen: Data["repositories"], garden: TendyId) =>
    seen.find((one) => one.garden === garden) ?? null;

  test("a Tendy reads the repositories its machine holds and chooses one for a garden it started, which then works in it; one not held is refused with the list", async () => {
    const daemon = await keeperDaemon(null);
    const home = await homeOf(daemon);
    await rpc(daemon, "settings.write", daemon.app, {
      tendy: home,
      id: "repository",
      path: [],
      value: daemon.remote,
    });
    const lead = await startUnder(daemon, "reader", home);
    const call = (name: string, input: Json): Promise<Answer> =>
      rpcAnswer(daemon, "tools.call", tendyToken(daemon, 0), {
        call: name,
        input,
      });
    const held = await call("garden.repositories", {});
    const inside = startedBy(
      await call("garden.start", {
        role: "reader",
        parent: lead,
        name: "Mossfield",
        brief: "read it",
        machine: null,
        route: null,
        works: { kind: "garden" },
        once: null,
      }),
    );
    const off = await call("garden.chooseRepository", {
      garden: "Mossfield",
      repository: "/work/quillworth",
    });
    const chosen = await call("garden.chooseRepository", {
      garden: "Mossfield",
      repository: daemon.remote,
    });
    const seen = (await firstData(daemon)).data.repositories;
    await daemon.stop();
    expect([held, off, chosen.kind]).toEqual([
      {
        kind: "done",
        done: { held: [daemon.remote], works: daemon.remote, from: "above" },
      },
      {
        kind: "refused",
        refusal: {
          kind: { kind: "invalid" },
          why: `"/work/quillworth" is not a repository this machine holds: name one of ${daemon.remote}`,
        },
      },
      "done",
    ] as never);
    expect(of(seen, inside!)).toEqual({
      garden: inside,
      repository: daemon.remote,
      from: { kind: "chosen", at: inside },
      above: { kind: "chosen", at: home },
    } as never);
    expect(of(seen, lead)?.from).toEqual({ kind: "chosen", at: home });
  });

  test("a garden the person gave a repository of its own, and Home, are never chosen for by a Tendy: each is refused naming what it works in, and the person's choice stands", async () => {
    const daemon = await keeperDaemon(null);
    const home = await homeOf(daemon);
    await rpc(daemon, "settings.write", daemon.app, {
      tendy: home,
      id: "repository",
      path: [],
      value: daemon.remote,
    });
    const lead = await startUnder(daemon, "reader", home);
    await rpc(daemon, "settings.write", daemon.app, {
      tendy: lead,
      id: "repository",
      path: [],
      value: "/work/orchard",
    });
    const leadName = await nameOn(daemon, lead);
    const over = await rpcAnswer(daemon, "tools.call", tendyToken(daemon, 0), {
      call: "garden.chooseRepository",
      input: { garden: "own", repository: daemon.remote },
    });
    daemon.program.play([{ kind: "say", text: "hello" }]);
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy: home,
      words: "hello",
      id: sayOf("hello"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      () => rowsOf(daemon, home),
      (rows) => rows.some((row) => row.kind === "agent"),
    );
    const atHome = await rpcAnswer(
      daemon,
      "tools.call",
      tendyToken(daemon, daemon.program.launches().length - 1),
      {
        call: "garden.chooseRepository",
        input: { garden: "own", repository: "/work/orchard" },
      },
    );
    const seen = (await firstData(daemon)).data.repositories;
    await daemon.stop();
    expect([over, atHome]).toEqual([
      refused(
        "denied",
        `${leadName} already works in /work/orchard: changing it is the person's, on ${leadName}'s board`,
      ),
      refused(
        "denied",
        `Home works in ${daemon.remote}: changing it is the person's, on Home's board`,
      ),
    ]);
    expect([of(seen, lead)?.repository, of(seen, home)?.repository]).toEqual([
      "/work/orchard",
      daemon.remote,
    ]);
  });

  test("a listing of the machine's clones that fails is passed on as unreachable, never as a machine that holds none", async () => {
    const daemon = await keeperDaemonOver(
      null,
      (repo) => ({
        ...repo,
        clones: async () => ({
          kind: "refused",
          why: "the record of clones cannot be read",
        }),
      }),
      KEEPER,
      "remote.git",
    );
    const home = await homeOf(daemon);
    await rpc(daemon, "settings.write", daemon.app, {
      tendy: home,
      id: "repository",
      path: [],
      value: daemon.remote,
    });
    const lead = await startUnder(daemon, "reader", home);
    const call = (name: string, input: Json): Promise<Answer> =>
      rpcAnswer(daemon, "tools.call", tendyToken(daemon, 0), {
        call: name,
        input,
      });
    await call("garden.start", {
      role: "reader",
      parent: lead,
      name: "Mossfield",
      brief: "read it",
      machine: null,
      route: null,
      works: { kind: "garden" },
      once: null,
    });
    const listed = await call("garden.repositories", {});
    const chose = await call("garden.chooseRepository", {
      garden: "Mossfield",
      repository: daemon.remote,
    });
    await daemon.stop();
    const unreachable = refused(
      "unreachable",
      "the repositories this machine holds cannot be listed: the record of clones cannot be read",
    );
    expect([lead !== null, listed, chose]).toEqual([
      true,
      unreachable,
      unreachable,
    ]);
  });
});

describe("a garden's own repository is the one its Reviewer reviews", () => {
  const of = (seen: Data["repositories"], garden: TendyId) =>
    seen.find((one) => one.garden === garden) ?? null;

  test("the head of a garden inside Home, its repository chosen for it by Home's Tendy and none at Home, takes a pull request of that repository as its own to review, and goes on to read it on GitHub", async () => {
    const { daemon, call, shed } = await homeTendyIn();
    const shedToken = tendyToken(
      daemon,
      (await until(
        async () => daemon.program.launches().length,
        (seen) => seen > 1,
      )) - 1,
    );
    await rpc(daemon, "settings.write", daemon.app, {
      tendy: daemon.home,
      id: "repository",
      path: [],
      value: GITHUB_SHED,
    });
    const chose = await call("garden.chooseRepository", {
      garden: SHED,
      repository: GITHUB_SHED,
    });
    await rpc(daemon, "settings.write", daemon.app, {
      tendy: daemon.home,
      id: "repository",
      path: [],
      value: "",
    });
    const started = await rpcAnswer(daemon, "tools.call", shedToken, {
      call: "pr.assignReview",
      input: {
        owner: "o",
        repo: "shed",
        number: 4,
        role: "reviewer",
        round: 1,
        reviewer: null,
        expectedHead: { kind: "current" },
        more: "",
        then: { kind: "post" },
      },
    });
    const lines = await linesOf(daemon);
    const works = (await firstData(daemon)).data.repositories;
    await daemon.stop();
    expect([
      chose.kind,
      of(works, shed)?.from,
      of(works, daemon.home)?.repository,
    ]).toEqual(["done", { kind: "chosen", at: shed }, ""]);
    expect([
      started.kind === "refused" ? started.refusal.why : started.kind,
      lines.filter((one) => one.parent === shed).length,
    ]).toEqual([
      "the machine this runs on has no GitHub sign-in that gh or git can use: run gh auth login on it",
      0,
    ]);
  });
});

describe("a garden hosted on another machine is set up by asking Home's Tendy", () => {
  const FAR_IDS = ["automations", "roles.carry"];
  const farSet = (garden: TendyId): Json => ({
    garden,
    changes: [
      { id: "automations", value: "on", was: null },
      {
        id: "roles.carry",
        value: [{ role: "gardener", toolkit: "shelf" }],
        was: null,
      },
    ],
  });
  const farChosen = async (pair: Severable, garden: TendyId) =>
    listedOf(
      await rpcAnswer(pair.far(), "tendies.settings", pair.far().app, {
        tendy: garden,
      }),
    ).filter(([id]) => FAR_IDS.includes(id));
  const farGarden = async () => {
    const { pair, home, call } = await homeTendyOver(
      await farGardenCode(),
      holding(false, true),
    );
    await setHomeAutomations(pair.home, "off");
    const garden = startedBy(
      await call("garden.start", oneOffStart(home, "devbox")),
    )!;
    await listedOn(pair.home, garden);
    const chose = await call("garden.chooseRepository", {
      garden: ONE_OFF,
      repository: WORK,
    });
    const read = await until(
      () => call("settings.read", { garden, find: "automations" }),
      (seen) => seen.kind === "done",
    );
    return { pair, home, call, garden, chose, read };
  };

  test("Home's Tendy starts a garden on the devbox, reads its settings from there, and proposes them: the question waits on Home's card with nothing written on the devbox, and one Change writes the whole set there", async () => {
    const { pair, home, call, garden, chose, read } = await farGarden();
    const proposed = await call("settings.change", farSet(garden));
    const card = await settingsCard(pair.home, home);
    const before = await farChosen(pair, garden);
    const pressed = await pressCard(pair.home, home, card.presses[0]!);
    const after = await farChosen(pair, garden);
    await pair.stop();
    const rows =
      read.kind === "done"
        ? (read.done.settings as readonly {
            readonly id: string;
            readonly here: Json;
          }[])
        : [];
    expect([
      chose.kind,
      rows.find((one) => one.id === "automations")?.here,
      proposed,
    ]).toEqual(["done", null, done("proposed", SETTINGS_PROPOSED)]);
    expect([
      card.words[0],
      card.presses.map((one) => one.label),
      before,
      pressed.kind,
    ]).toEqual([
      `Change 2 settings in ${ONE_OFF}`,
      ["Save", "Drop"],
      [
        ["automations", "off", false],
        ["roles.carry", [], false],
      ],
      "done",
    ]);
    expect(after).toEqual([
      ["automations", "on", true],
      ["roles.carry", [{ role: "gardener", toolkit: "shelf" }], true],
    ]);
  });

  test("a value moved on the devbox between the read and the press: the press is refused, the card shows it as it stands, and nothing of the set is written there", async () => {
    const { pair, home, call, garden } = await farGarden();
    await call("settings.change", farSet(garden));
    const before = await settingsCard(pair.home, home);
    const moved = await rpcAnswer(
      pair.far(),
      "settings.write",
      pair.far().app,
      { tendy: garden, id: "automations", path: [], value: "on" },
    );
    await until(
      async () => (await firstData(pair.home)).data.automations,
      (rows) =>
        rows.some((row) => row.garden === garden && row.automations === "on"),
    );
    const pressed = await answerCard(pair.home, home, ["Save"]);
    const after = await farChosen(pair, garden);
    const card = await restatedCard(pair.home, home, before);
    await pair.stop();
    expect([
      moved.kind,
      pressed.kind === "refused" ? pressed.refusal.why : pressed.kind,
      after,
      before.words[1],
      card.words[1],
      card.presses.map((one) => one.label),
    ]).toEqual([
      "done",
      SHOWN_CHANGED,
      [
        ["automations", "on", true],
        ["roles.carry", [], false],
      ],
      "Automations: Off → On",
      "Automations: On → On",
      ["Save", "Drop"],
    ]);
  });
});

describe("a garden asked for from Home stands on the machine that holds its repository", () => {
  test("Home's Tendy reads the machines, starts the garden on the one that holds the repository, chooses it there, and the garden's Tendy starts a worker in it, with no ask", async () => {
    const { pair, home, call } = await homeTendyOn(holding(false, true));
    const machines = await call("garden.machines", {});
    const garden = startedBy(
      await call("garden.start", oneOffStart(home, "devbox")),
    )!;
    const listed = await listedOn(pair.home, garden);
    await chosen(pair.home, garden, "yolo");
    const chose = await call("garden.chooseRepository", {
      garden: ONE_OFF,
      repository: WORK,
    });
    await until(
      async () => pair.far().program.launches().length,
      (seen) => seen > 0,
    );
    const farCall = (name: string, input: Json): Promise<Answer> =>
      rpcAnswer(pair.far(), "tools.call", tendyToken(pair.far(), 0), {
        call: name,
        input,
      });
    const read = await farCall("garden.repositories", {});
    const fromThere = await farCall("garden.machines", {});
    const worker = startedBy(
      await farCall("garden.start", {
        role: "keeper",
        parent: garden,
        name: "Draft pull request",
        brief: '"build on the draft pull request"',
        machine: null,
        route: null,
        works: { kind: "garden" },
        once: null,
      }),
    );
    const launched = await until(
      async () => pair.far().program.launches(),
      (seen) => seen.length > 1,
    );
    const asks = [
      (await firstData(pair.home)).data.asks,
      (await firstData(pair.far())).data.asks,
    ];
    await pair.stop();
    expect(machines).toEqual(
      done("machines", [
        {
          kind: "answers",
          name: SAT_AT,
          machine: "local",
          yours: true,
          held: [],
        },
        {
          kind: "answers",
          name: "devbox",
          machine: "devbox",
          yours: false,
          held: [WORK],
        },
      ]),
    );
    expect([listed.find((one) => one.id === garden)?.machine, chose]).toEqual([
      "devbox",
      done("chosen", WORK),
    ]);
    expect(read).toEqual({
      kind: "done",
      done: { held: [WORK], works: WORK, from: "own" },
    } as never);
    expect(fromThere).toEqual(
      done("machines", [
        {
          kind: "answers",
          name: "devbox",
          machine: "devbox",
          yours: true,
          held: [WORK],
        },
        {
          kind: "answers",
          name: SAT_AT,
          machine: "local",
          yours: false,
          held: [],
        },
      ]),
    );
    expect([
      worker !== null,
      launched[1]!.cwd.includes("worktrees"),
      asks,
    ]).toEqual([true, true, [[], []]]);
  });

  test("a machine that does not answer is listed with why, never left out", async () => {
    const { pair, call } = await homeTendyOn(holding(false, true));
    await pair.stopFar();
    await until(
      async () =>
        await rpcAnswer(pair.home, "machines.links", pair.home.app, {}),
      (seen) => seen[0]?.link.kind !== "connected",
    );
    const machines = await call("garden.machines", {});
    await pair.stop();
    const rows = (
      machines.kind === "done" ? machines.done.machines : []
    ) as readonly {
      readonly kind: string;
      readonly name: string;
      readonly why: string;
    }[];
    expect(
      rows.map((one) => [
        one.kind,
        one.name,
        one.kind === "silent" ? one.why.length > 0 : true,
      ]),
    ).toEqual([
      ["answers", SAT_AT, true],
      ["silent", "devbox", true],
    ]);
  });

  test("a repository both machines hold is listed on each", async () => {
    const { pair, call } = await homeTendyOn(holding(true, true));
    const machines = await call("garden.machines", {});
    await pair.stop();
    expect(machines).toEqual(
      done("machines", [
        {
          kind: "answers",
          name: SAT_AT,
          machine: "local",
          yours: true,
          held: [WORK],
        },
        {
          kind: "answers",
          name: "devbox",
          machine: "devbox",
          yours: false,
          held: [WORK],
        },
      ]),
    );
  });

  test("a repository neither machine holds is refused for a garden on the other machine, in words that say what is held where, and nothing is chosen", async () => {
    const { pair, home, call } = await homeTendyOn(holding(false, false));
    const garden = startedBy(
      await call("garden.start", oneOffStart(home, "devbox")),
    )!;
    await listedOn(pair.home, garden);
    const chose = await call("garden.chooseRepository", {
      garden: ONE_OFF,
      repository: WORK,
    });
    const seen =
      (await firstData(pair.home)).data.repositories.find(
        (one) => one.garden === garden,
      )?.repository ?? "";
    await pair.stop();
    expect([chose, seen]).toEqual([
      refused(
        "invalid",
        `devbox holds no repository yet, so ${JSON.stringify(WORK)} cannot be chosen with garden.chooseRepository: the Tendy heading the garden proposes it as the garden's repository with settings.change, and the person's Save writes it; garden.machines answers what each machine holds`,
      ),
      "",
    ]);
  });

  for (const [held, on, mine] of [
    ["the other machine", "devbox", true],
    ["the machine the person sits at", "local", false],
  ] as const) {
    test(`with Home on the other machine and the repository held only on ${held}, Home's Tendy reads the machines from there, starts the garden on ${held} and chooses its repository there, with no ask`, async () => {
      const pair = await linkedPairOn(
        await farGardenCode(),
        (under) => realBuild(`${under}/builds`, SDK),
        holding(!mine, mine),
        "yolo",
        "devbox",
      );
      const home = await homeOf(pair.home);
      pair.far().program.play([{ kind: "say", text: "hello" }]);
      await rpc(pair.home, "tendies.say", pair.home.app, {
        tendy: home,
        words: "hello",
        id: sayOf("hello"),
        goes: "now",
        files: [],
        pointed: [],
      });
      await until(
        async () => pair.far().program.launches().length,
        (seen) => seen > 0,
      );
      const token = tendyToken(
        pair.far(),
        pair.far().program.launches().length - 1,
      );
      const call = (name: string, input: Json): Promise<Answer> =>
        rpcAnswer(pair.far(), "tools.call", token, { call: name, input });
      const machines = await call("garden.machines", {});
      const garden = startedBy(
        await call("garden.start", oneOffStart(home, on)),
      )!;
      const listed = await listedOn(pair.home, garden);
      const chose = await call("garden.chooseRepository", {
        garden: ONE_OFF,
        repository: WORK,
      });
      const asks = (await firstData(pair.home)).data.asks;
      await pair.stop();
      expect(machines).toEqual(
        done("machines", [
          {
            kind: "answers",
            name: "devbox",
            machine: "devbox",
            yours: true,
            held: mine ? [WORK] : [],
          },
          {
            kind: "answers",
            name: SAT_AT,
            machine: "local",
            yours: false,
            held: mine ? [] : [WORK],
          },
        ]),
      );
      expect([
        listed.find((one) => one.id === garden)?.machine,
        chose,
        asks,
      ]).toEqual([on, done("chosen", WORK), []]);
    });
  }

  test("a role that does not hold the machines read is refused it", async () => {
    const pair = await linkedPair("yolo");
    const { token } = await farBuilder(pair, "yolo");
    const answer = await rpcAnswer(pair.far(), "tools.call", token, {
      call: "garden.machines",
      input: {},
    });
    await pair.stop();
    expect(answer.kind).toBe("refused");
  });
});

describe("a role whose Tendies work in a worktree, on real git through the daemon's socket", () => {
  test("not chosen, a start is refused naming the garden's board; a value that is not a remote is refused before it is kept, and empty text clears, so Home has none chosen", async () => {
    const daemon = await keeperDaemon(null);
    const home = await homeOf(daemon);
    const start = await rpc(daemon, "tendies.start", daemon.app, {
      name: null,
      role: "keeper",
      parent: home,
      brief: "",
      machine: "local",
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    });
    const typo = await rpc(daemon, "settings.write", daemon.app, {
      tendy: home,
      id: "repository",
      path: [],
      value: "the shelf",
    });
    const cleared = await rpc(daemon, "settings.write", daemon.app, {
      tendy: home,
      id: "repository",
      path: [],
      value: "",
    });
    const listed = await rpc(daemon, "settings.list", daemon.app, {});
    await daemon.stop();
    expect(start.body).toEqual({
      kind: "refused",
      refusal: {
        kind: { kind: "invalid" },
        why: "Home has no repository chosen, and a keeper works in a worktree of one: choose the repository on Home's board, then start it again",
      },
    });
    expect(typo.body).toEqual({
      kind: "refused",
      refusal: {
        kind: { kind: "invalid" },
        why: '"the shelf" is not a repository git can fetch: name a folder from the root, like /Users/you/code, or the address git fetches it from',
      },
    });
    expect([
      kindOfBody(cleared.body),
      listedOf(listed.body).find(([id]) => id === "repository"),
    ]).toEqual(["done", ["repository", "", false]]);
    expect(daemon.program.launches()).toEqual([]);
  });

  test("the data stream carries each garden's repository and where it was chosen: none at first, then Home's, read in the garden below, then that garden's own, and once that is written empty, Home's again", async () => {
    const daemon = await keeperDaemon(null);
    const home = await homeOf(daemon);
    const before = (await firstData(daemon)).data.repositories;
    await rpc(daemon, "settings.write", daemon.app, {
      tendy: home,
      id: "repository",
      path: [],
      value: daemon.remote,
    });
    const keeper = await startUnder(daemon, "keeper", home);
    const inherited = (await firstData(daemon)).data.repositories;
    const written = await rpc(daemon, "settings.write", daemon.app, {
      tendy: keeper,
      id: "repository",
      path: [],
      value: "/work/own",
    });
    const own = (await firstData(daemon)).data.repositories;
    const emptied = await rpc(daemon, "settings.write", daemon.app, {
      tendy: keeper,
      id: "repository",
      path: [],
      value: "",
    });
    const again = (await firstData(daemon)).data.repositories;
    await daemon.stop();
    const of = (seen: Data["repositories"], garden: TendyId) =>
      seen.find((one) => one.garden === garden) ?? null;
    expect([of(before, home), kindOfBody(written.body)]).toEqual([
      {
        garden: home,
        repository: "",
        from: { kind: "default" },
        above: { kind: "default" },
      },
      "done",
    ]);
    expect([of(inherited, home), of(inherited, keeper)]).toEqual([
      {
        garden: home,
        repository: daemon.remote,
        from: { kind: "chosen", at: home },
        above: { kind: "default" },
      },
      {
        garden: keeper,
        repository: daemon.remote,
        from: { kind: "chosen", at: home },
        above: { kind: "chosen", at: home },
      },
    ]);
    expect(of(own, keeper)).toEqual({
      garden: keeper,
      repository: "/work/own",
      from: { kind: "chosen", at: keeper },
      above: { kind: "chosen", at: home },
    });
    expect([kindOfBody(emptied.body), of(again, keeper)]).toEqual([
      "done",
      {
        garden: keeper,
        repository: daemon.remote,
        from: { kind: "chosen", at: home },
        above: { kind: "chosen", at: home },
      },
    ]);
  });

  test("chosen, a Tendy is launched in a worktree on a branch named for it, pushes its own branch to the remote, and ended with a commit unpushed its folder is gone and the remote holds no more than it pushed", async () => {
    const daemon = await keeperDaemon(null);
    const home = await homeOf(daemon);
    const chosen = await rpc(daemon, "settings.write", daemon.app, {
      tendy: home,
      id: "repository",
      path: [],
      value: daemon.remote,
    });
    const tendy = await startUnder(daemon, "keeper", home);
    const cwd = daemon.program.launches()[0]!.cwd;
    const branch = await git(["rev-parse", "--abbrev-ref", "HEAD"], cwd);
    await writeFile(join(cwd, "shelf.txt"), "jam\n");
    await git(["add", "shelf.txt"], cwd);
    await git(["commit", "--quiet", "-m", "jam on the shelf"], cwd);
    const pushedCommit = await git(["rev-parse", "HEAD"], cwd);
    const pushed = await rpc(daemon, "tools.call", tendyToken(daemon, 0), {
      call: "branch.push",
      input: { branch: tendy, lease: { kind: "fastForward" } },
    });
    const hosting = await rpc(daemon, "tendies.hosting", daemon.app, { tendy });
    await git(
      ["commit", "--quiet", "--allow-empty", "-m", "not pushed yet"],
      cwd,
    );
    const ended = await rpc(daemon, "tendies.end", daemon.app, {
      tendy,
      why: "done",
    });
    const gone = await missing(cwd);
    await daemon.stop();
    expect([
      kindOfBody(chosen.body),
      cwd,
      branch,
      pushed.body,
      (hosting.body as { worktree: boolean }).worktree,
    ]).toEqual([
      "done",
      `${daemon.root}/${tendy}`,
      tendy,
      { kind: "done", done: { pushed: `refs/heads/${tendy}` } },
      true,
    ]);
    expect(
      await git(
        ["--git-dir", daemon.bare, "rev-parse", `refs/heads/${tendy}`],
        daemon.under,
      ),
    ).toBe(pushedCommit);
    expect([
      kindOfBody(ended.body),
      await git(
        ["--git-dir", daemon.bare, "for-each-ref", "refs/tend"],
        daemon.under,
      ),
      gone,
    ]).toEqual(["done", "", true]);
  });

  test("a worktrees root the module refuses stops the daemon at start in the module's own words", async () => {
    const under = await scratch();
    const runtime = createDaemonRuntime();
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      NONE,
      realWorld(),
    );
    const composed = await compose({
      world: realWorld(),
      mcpSecretCarrier: NO_SECRET_CARRIED,
      runtime,
      adapters: fakeAdapters(() => program),
      helper: HELPER,
      isolate: ISOLATE,
      build: imported,
      report: () => {},
      repo: fakeRepo(),
      worktrees: `${under}/.hidden/worktrees`,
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
      diagnostics: diagnosed(realWorld()).diagnostics,
    });
    await runtime.dispose();
    expect(composed).toEqual({
      kind: "refused",
      why: `the worktree root ${JSON.stringify(`${under}/.hidden/worktrees`)} has a dot-folder segment, so ignore rules a repository writes for its own tree (.local/, .cache/) would match its worktrees' paths`,
    });
    expect(await missing(`${under}/state`)).toBe(true);
  });

  test("a worktree left by a daemon that died before it kept its Tendy is kept by the sweep when the daemon opens, as no record says its Tendy ended", async () => {
    const orphan = TendyId.spelled("t-orphan");
    let looked = false;
    const daemon = await keeperDaemonOver(
      orphan,
      (repo) => ({
        ...repo,
        readings: async (dir) => {
          looked = true;
          return repo.readings(dir);
        },
      }),
      KEEPER,
      "remote.git",
    );
    await until(
      async () => looked,
      (seen) => seen,
    );
    const gone = await missing(`${daemon.root}/${orphan}`);
    await daemon.stop();
    expect([looked, gone]).toEqual([true, false]);
  });

  test("the list of known repositories holds the repository and not the Tendy's worktree, while browsing the worktrees folder still lists it", async () => {
    const daemon = await keeperDaemon(null);
    const home = await homeOf(daemon);
    await rpc(daemon, "settings.write", daemon.app, {
      tendy: home,
      id: "repository",
      path: [],
      value: daemon.bare,
    });
    const tendy = await startUnder(daemon, "keeper", home);
    const listed = await rpc(daemon, "folders.list", daemon.app, {
      on: { kind: "machine", machine: "local" },
      at: daemon.root,
    });
    await daemon.stop();
    expect([listed.status, listed.body]).toEqual([
      200,
      { at: daemon.root, folders: [tendy], known: [daemon.bare] },
    ]);
  });
});

describe("a toolkit's tool that calls tend.land(), on real git through the daemon's socket", () => {
  test("Fern's committed head lands and the bare o/shed's default branch holds it; Moss, whose branch is behind, is refused and o/shed is unchanged", async () => {
    const daemon = await keeperDaemonOver(
      null,
      (repo) => repo,
      LANDER,
      "o/shed.git",
    );
    const home = await homeOf(daemon);
    await rpc(daemon, "settings.write", daemon.app, {
      tendy: home,
      id: "repository",
      path: [],
      value: daemon.remote,
    });
    await startUnder(daemon, "keeper", home);
    await startUnder(daemon, "keeper", home);
    const [fern, moss] = daemon.program.launches().map((launch) => launch.cwd);
    const commitIn = async (cwd: string, file: string): Promise<string> => {
      await writeFile(join(cwd, file), "jam\n");
      await git(["add", file], cwd);
      await git(["commit", "--quiet", "-m", `${file} on the shelf`], cwd);
      return git(["rev-parse", "HEAD"], cwd);
    };
    const ferns = await commitIn(fern ?? "", "fern.txt");
    await writeFile(join(fern ?? "", "loose.txt"), "not committed\n");
    const landed = await rpcAnswer(
      daemon,
      "tools.call",
      tendyToken(daemon, 0),
      { call: "landing.land", input: {} },
    );
    const held = await git(
      ["--git-dir", daemon.bare, "rev-parse", "refs/heads/main"],
      daemon.under,
    );
    await commitIn(moss ?? "", "moss.txt");
    const behind = await rpcAnswer(
      daemon,
      "tools.call",
      tendyToken(daemon, 1),
      { call: "landing.land", input: {} },
    );
    const after = await git(
      ["--git-dir", daemon.bare, "rev-parse", "refs/heads/main"],
      daemon.under,
    );
    const landedFiles = await git(
      ["--git-dir", daemon.bare, "ls-tree", "--name-only", "refs/heads/main"],
      daemon.under,
    );
    await daemon.stop();
    expect(daemon.bare.endsWith("/o/shed.git")).toBe(true);
    const main = parseBranch("main");
    const landedCommit = parseCommitId(ferns);
    if (typeof main !== "string" || typeof landedCommit !== "string")
      throw new Error(`${ferns} on main is no commit on a branch`);
    expect([landed, held]).toEqual([landedAnswer(main, landedCommit), ferns]);
    expect([behind, after, landedFiles.split("\n")]).toEqual([
      refused(
        "invalid",
        "main moved on since this worktree's branch left it, so its head is not a fast-forward of main and nothing landed: rebase on main, run your checks again and land again",
      ),
      ferns,
      ["README", "fern.txt"],
    ]);
  });
});

describe("a role whose Tendies work in a worktree, started on devbox through Home", () => {
  test("not chosen at Home, the start is refused on devbox, which reads Home's settings, naming Home, and devbox launches nothing; chosen at Home, devbox launches it in a worktree on its own disk, on a branch named for it, and only devbox clones", async () => {
    const pair = await keeperPair();
    const home = await homeOf(pair.home);
    const unchosen = await startKeeper(pair, home);
    const launchedBefore = pair.far().program.launches().length;
    const remote = `file://${await bareRemote(await scratch(), "remote.git")}`;
    await rpc(pair.home, "settings.write", pair.home.app, {
      tendy: home,
      id: "repository",
      path: [],
      value: remote,
    });
    const tendy = startedBy(await startedOnceRead(pair, home));
    const cwds = pair
      .far()
      .program.launches()
      .map((plan) => plan.cwd);
    const branch =
      cwds.length === 1
        ? await git(["rev-parse", "--abbrev-ref", "HEAD"], cwds[0]!)
        : null;
    const clones = [
      await clonesIn(pair.home.under),
      await clonesIn(pair.far().under),
    ];
    const homeLaunches = pair.home.program.launches().length;
    await pair.stop();
    expect(unchosen).toEqual({
      kind: "refused",
      refusal: {
        kind: { kind: "invalid" },
        why: "Home has no repository chosen, and a keeper works in a worktree of one: choose the repository on Home's board, then start it again",
      },
    });
    expect([launchedBefore, homeLaunches, clones]).toEqual([0, 0, [0, 1]]);
    expect([cwds, branch]).toEqual([
      [`${pair.far().under}/worktrees/${tendy}`],
      tendy,
    ]);
  });

  test("a start sent to devbox right after the repository is written at Home, as the Spawn dialog sends it, is started at once: devbox reads Home's change before it runs the start", async () => {
    const pair = await keeperPair();
    const home = await homeOf(pair.home);
    expect((await startKeeper(pair, home)).kind).toBe("refused");
    const remote = `file://${await bareRemote(await scratch(), "remote.git")}`;
    const written = await rpc(pair.home, "settings.write", pair.home.app, {
      tendy: home,
      id: "repository",
      path: [],
      value: remote,
    });
    const started = await startKeeper(pair, home);
    await pair.stop();
    expect([kindOfBody(written.body), started.kind]).toEqual(["done", "done"]);
  });

  test("Home's data stream carries the repository of a garden hosted on devbox: Home's, read through it, then the one written for that garden, chosen there", async () => {
    const pair = await keeperPair();
    const home = await homeOf(pair.home);
    const remote = `file://${await bareRemote(await scratch(), "remote.git")}`;
    await rpc(pair.home, "settings.write", pair.home.app, {
      tendy: home,
      id: "repository",
      path: [],
      value: remote,
    });
    const far = await startOn(pair.home, home, "devbox", "yolo");
    const of = (seen: Data["repositories"]) =>
      seen.find((one) => one.garden === far) ?? null;
    const inherited = of(
      await until(
        async () => (await firstData(pair.home)).data.repositories,
        (seen) => of(seen)?.repository === remote,
      ),
    );
    const written = await rpc(pair.home, "settings.write", pair.home.app, {
      tendy: far,
      id: "repository",
      path: [],
      value: "/work/own",
    });
    const own = of(
      await until(
        async () => (await firstData(pair.home)).data.repositories,
        (seen) => of(seen)?.repository === "/work/own",
      ),
    );
    await pair.stop();
    expect([inherited, kindOfBody(written.body), own]).toEqual([
      {
        garden: far,
        repository: remote,
        from: { kind: "chosen", at: home },
        above: { kind: "chosen", at: home },
      },
      "done",
      {
        garden: far,
        repository: "/work/own",
        from: { kind: "chosen", at: far },
        above: { kind: "chosen", at: home },
      },
    ]);
  });

  test("chosen at a garden under Home and not at Home, a keeper started under that garden on devbox works in that garden's repository", async () => {
    const pair = await keeperPair();
    const home = await homeOf(pair.home);
    const lead = await startOn(pair.home, home, "local", "yolo");
    const bare = await bareRemote(await scratch(), "remote.git");
    await rpc(pair.home, "settings.write", pair.home.app, {
      tendy: lead,
      id: "repository",
      path: [],
      value: `file://${bare}`,
    });
    const atHome = await startKeeper(pair, home);
    const tendy = startedBy(await startedOnceRead(pair, lead));
    const cwd =
      pair
        .far()
        .program.launches()
        .map((plan) => plan.cwd)
        .find((one) => one.endsWith(`/${tendy}`)) ?? null;
    const head = cwd === null ? null : await git(["rev-parse", "HEAD"], cwd);
    await pair.stop();
    expect([atHome.kind, tendy !== null, cwd]).toEqual([
      "refused",
      true,
      `${pair.far().under}/worktrees/${tendy}`,
    ]);
    expect(head).toBe(
      await git(
        ["--git-dir", bare, "rev-parse", "refs/heads/main"],
        pair.home.under,
      ),
    );
  });

  test("a keeper on devbox pushes through its program with Home's daemon gone: devbox runs the call and its git pushes its branch to the remote, another branch is refused by devbox, a squash answers its one commit, and Home never clones", async () => {
    const pair = await keeperPair();
    const home = await homeOf(pair.home);
    const bare = await bareRemote(await scratch(), "remote.git");
    await rpc(pair.home, "settings.write", pair.home.app, {
      tendy: home,
      id: "repository",
      path: [],
      value: `file://${bare}`,
    });
    await letThroughOn(pair.home, "devbox");
    const tendy = startedBy(await startedOnceRead(pair, home))!;
    await listedOn(pair.home, tendy);
    const cwd = pair.far().program.launches()[0]!.cwd;
    const token = tendyToken(pair.far(), 0);
    await writeFile(join(cwd, "shelf.txt"), "jam\n");
    await git(["add", "shelf.txt"], cwd);
    await git(["commit", "--quiet", "-m", "jam on the shelf"], cwd);
    await git(["commit", "--quiet", "--allow-empty", "-m", "and a label"], cwd);
    const first = await git(["rev-parse", "HEAD"], cwd);
    const homeClones = await clonesIn(pair.home.under);
    await pair.home.stop();
    const pushed = await rpc(pair.far(), "tools.call", token, {
      call: "branch.push",
      input: { branch: tendy, lease: { kind: "fastForward" } },
    });
    const landed = await git(
      ["--git-dir", bare, "rev-parse", `refs/heads/${tendy}`],
      pair.home.under,
    );
    const other = await rpc(pair.far(), "tools.call", token, {
      call: "branch.push",
      input: { branch: "main", lease: { kind: "fastForward" } },
    });
    const squashed = await rpc(pair.far(), "tools.call", token, {
      call: "branch.squash",
      input: {
        base: "main",
        message: "the shelf, stocked",
        branch: tendy,
        head: first,
      },
    });
    const after = await git(["rev-parse", "HEAD"], cwd);
    const commits = await git(
      [
        "rev-list",
        "--count",
        `${await git(["--git-dir", bare, "rev-parse", "refs/heads/main"], pair.home.under)}..HEAD`,
      ],
      cwd,
    );
    const clones = [homeClones, await clonesIn(pair.far().under)];
    await pair.stopFar();
    expect([pushed.body, landed]).toEqual([
      { kind: "done", done: { pushed: `refs/heads/${tendy}` } },
      first,
    ]);
    expect(other.body).toEqual({
      kind: "refused",
      refusal: {
        kind: { kind: "denied" },
        why: `this worktree may push only refs/heads/${tendy}, the branch it holds, not refs/heads/main: put the worktree on that branch with branch.stand first, then push again`,
      },
    });
    expect([squashed.body, after !== first, commits, clones]).toEqual([
      { kind: "done", done: { squashed: after } },
      true,
      "1",
      [0, 1],
    ]);
  });
});

describe("the archive across machines: a keeper that worked in a worktree on devbox, ended, restored and forgotten through Home", () => {
  const PAGED = "# Plan\n\nShip on Friday.";
  const PLAN = PageId.spelled("plan");
  const PAGE_READ = {
    revision: 1,
    body: { kind: "markdown", markdown: PAGED },
  };

  const archiveCode = async (): Promise<string> => {
    const code = await keeperCode();
    await boardBeside(code);
    await writeFile(`${code}/toolkits/reach.ts`, REACH_TOOL);
    await writeFile(
      `${code}/roles/keeper.ts`,
      KEEPER.replace(
        `tools: ["branch.push", "branch.squash"]`,
        `tools: ["branch.push", "branch.squash", "board.page", "reach.propose"]`,
      ),
    );
    return code;
  };

  type Kept = {
    readonly pair: Severable;
    readonly code: string;
    readonly home: TendyId;
    readonly keeper: TendyId;
    readonly name: string;
  };

  const archivedOn = async (daemon: Daemon): Promise<readonly ArchivedLine[]> =>
    await rpcAnswer(daemon, "tendies.archived", daemon.app, {});

  const keptOn = async (
    parentOf: (pair: Pair, home: TendyId) => Promise<TendyId>,
  ): Promise<Kept> => {
    const code = await archiveCode();
    const pair = await linkedPairOn(
      code,
      (under) => realBuild(`${under}/builds`, SDK),
      GIT_REPOS,
      "yolo",
      "dialing",
    );
    const home = await homeOf(pair.home);
    const bare = await bareRemote(await scratch(), "remote.git");
    await rpc(pair.home, "settings.write", pair.home.app, {
      tendy: home,
      id: "repository",
      path: [],
      value: `file://${bare}`,
    });
    await letThroughOn(pair.home, "devbox");
    const keeper = startedBy(
      await startedOnceRead(pair, await parentOf(pair, home)),
    )!;
    await listedOn(pair.home, keeper);
    const paged = await rpcAnswer(
      pair.far(),
      "tools.call",
      tendyToken(pair.far(), 0),
      {
        call: "board.page",
        input: {
          region: "canvas",
          page: PLAN,
          body: { kind: "markdown", markdown: PAGED },
        },
      },
    );
    const proposed = await rpcAnswer(
      pair.far(),
      "tools.call",
      tendyToken(pair.far(), 0),
      { call: "reach.propose", input: {} },
    );
    const locked = await rpc(pair.home, "boards.lock", pair.home.app, {
      board: { kind: "tendy", tendy: keeper },
    });
    expect([paged.kind, proposed.kind, locked.body]).toEqual([
      "done",
      "done",
      { kind: "changed" },
    ]);
    return { pair, code, home, keeper, name: await nameOn(pair.home, keeper) };
  };

  const endedThroughHome = async (
    kept: Kept,
  ): Promise<readonly ArchivedLine[]> => {
    const ended = await rpc(kept.pair.home, "tendies.end", kept.pair.home.app, {
      tendy: kept.keeper,
      why: "the shelf is stocked",
    });
    expect(kindOfBody(ended.body)).toBe("done");
    return until(
      () => archivedOn(kept.pair.home),
      (lines) => lines.some((one) => one.id === kept.keeper),
    );
  };

  const lineOf = (lines: readonly ArchivedLine[], tendy: TendyId) => {
    const line = lines.find((one) => one.id === tendy);
    return line === undefined
      ? null
      : [
          line.name,
          String(line.role),
          line.parent,
          line.why,
          line.endedBy.kind,
          line.kept,
        ];
  };

  const reopenedHome = async (kept: Kept): Promise<Daemon> => {
    await kept.pair.home.stop();
    const nowhere: ThisMachine = {
      kind: "dialing",
      far: {
        kind: "told",
        far: FAR_COMMAND,
        reach: () =>
          socketPipe(
            `${kept.pair.home.under}/nowhere.sock`,
            realWorld().sockets,
          ),
      },
    };
    return daemonOf(
      await composedWith(
        kept.code,
        (under) => realBuild(`${under}/builds`, SDK),
        GIT_REPOS,
        nowhere,
        kept.pair.home.under,
        kept.pair.reports,
        kept.pair.clock,
      ),
      kept.pair.home.under,
    );
  };

  test("ended through Home, it is in Home's archive with its role and the garden it grew in, as devbox lists it, also with the link cut and after Home is reopened on the same folder, where it still reads as ended", async () => {
    const kept = await keptOn(async (_pair, home) => home);
    const { pair, keeper, home, name } = kept;
    const archived = lineOf(await endedThroughHome(kept), keeper);
    await pair.stopFar();
    await until(
      async () =>
        await rpcAnswer(pair.home, "machines.links", pair.home.app, {}),
      (seen) => seen[0]?.link.kind !== "connected",
    );
    const cut = lineOf(await archivedOn(pair.home), keeper);
    const reopened = await reopenedHome(kept);
    const again = lineOf(await archivedOn(reopened), keeper);
    const said = await rpc(reopened, "tendies.say", reopened.app, {
      tendy: keeper,
      words: "still there?",
      id: sayOf("still there?"),
      goes: "now",
      files: [],
      pointed: [],
    });
    const page = (
      await rpc(reopened, "boards.page", reopened.app, {
        tendy: keeper,
        page: PLAN,
      })
    ).body;
    await reopened.stop();
    const line = [name, "keeper", home, "the shelf is stocked", "person", true];
    expect([archived, cut, again]).toEqual([line, line, line]);
    expect([kindOfBody(said.body), whyOfBody(said.body), page]).toEqual([
      "refused gone",
      `${name} has ended on devbox`,
      { error: { kind: "gone", why: `${name} has ended on devbox` } },
    ]);
  });

  test("restored through Home it runs on devbox again in its worktree, in the garden it had, with its board and page on devbox as they were, shown through Home", async () => {
    const kept = await keptOn(async (_pair, home) => home);
    const { pair, keeper, home } = kept;
    const boardOf = (data: Data) =>
      data.tendies.find((one) => one.id === keeper)?.board;
    const locked = JSON.stringify(boardOf((await firstData(pair.far())).data));
    const boardBefore = boardOf(
      (
        await until(
          () => firstData(pair.home),
          (seen) => JSON.stringify(boardOf(seen.data)) === locked,
        )
      ).data,
    );
    await endedThroughHome(kept);
    const launches = pair.far().program.launches().length;
    const restored = await rpc(pair.home, "tendies.restore", pair.home.app, {
      tendy: keeper,
    });
    const lines = await until(
      () => linesOf(pair.home),
      (seen) => seen.some((one) => one.id === keeper),
    );
    pair.far().program.play([{ kind: "say", text: "back on the shelf" }]);
    const said = await rpc(pair.home, "tendies.say", pair.home.app, {
      tendy: keeper,
      words: "back?",
      id: sayOf("back?"),
      goes: "now",
      files: [],
      pointed: [],
    });
    const relaunched = pair.far().program.launches().slice(launches);
    const data = (
      await until(
        () => firstData(pair.home),
        (seen) =>
          seen.data.pages.length > 0 &&
          JSON.stringify(boardOf(seen.data)) === JSON.stringify(boardBefore),
      )
    ).data;
    const page = (
      await rpc(pair.home, "boards.page", pair.home.app, {
        tendy: keeper,
        page: PLAN,
      })
    ).body;
    const archives = [
      (await archivedOn(pair.home)).map((one) => one.id),
      (await archivedOn(pair.far())).map((one) => one.id),
    ];
    const homeLaunches = pair.home.program.launches().length;
    await pair.stop();
    const line = lines.find((one) => one.id === keeper)!;
    expect([
      restored.body,
      [line.parent, line.machine, String(line.role)],
      kindOfBody(said.body),
    ]).toEqual([
      { kind: "done", done: { restored: keeper } },
      [home, "devbox", "keeper"],
      "done",
    ]);
    expect([
      relaunched.map((plan) => plan.cwd),
      homeLaunches,
      archives,
    ]).toEqual([[`${pair.far().under}/worktrees/${keeper}`], 0, [[], []]]);
    expect(boardBefore?.template.regions.map((one) => one.id)).toEqual([
      "canvas",
      "looks",
      "conversation",
    ]);
    expect([
      data.tendies.find((one) => one.id === keeper)?.board,
      data.pages.map((one) => [one.tendy, one.page]),
      page,
    ]).toEqual([boardBefore, [[keeper, PLAN]], PAGE_READ]);
  });

  test("with the garden it grew in ended at Home, once devbox lists that end its restore through Home is refused on devbox in today's words and nothing changes there", async () => {
    const kept = await keptOn((pair, home) =>
      startOn(pair.home, home, "local", "yolo"),
    );
    const { pair, keeper, name } = kept;
    const lead = (await linesOf(pair.home)).find(
      (one) => one.id === keeper,
    )!.parent!;
    const leadName = await nameOn(pair.home, lead);
    await endedThroughHome(kept);
    await rpc(pair.home, "tendies.end", pair.home.app, {
      tendy: lead,
      why: "done",
    });
    await until(
      () => archivedOn(pair.far()),
      (lines) => lines.some((one) => one.id === lead),
    );
    const restored = await rpc(pair.home, "tendies.restore", pair.home.app, {
      tendy: keeper,
    });
    const farArchive = (await archivedOn(pair.far())).map((one) => one.id);
    await pair.stop();
    expect([
      kindOfBody(restored.body),
      whyOfBody(restored.body),
      farArchive,
    ]).toEqual([
      "refused invalid",
      `${name} grew in ${leadName}, which has ended: restore ${leadName} first`,
      [lead, keeper],
    ]);
  });

  test("forgotten through Home, it leaves both archives: devbox drops its board, draws and comments, and neither document holds a part of it", async () => {
    const kept = await keptOn(async (_pair, home) => home);
    const { pair, keeper } = kept;
    const comment: NewComment = {
      about: { kind: "page", page: PLAN, on: { kind: "page" } },
      body: "Which Friday?",
    };
    await rpc(pair.home, "comments.send", pair.home.app, {
      letter: { kind: "comments", to: keeper, comments: [comment] },
      key: "draft-1",
    });
    await endedThroughHome(kept);
    const KEYS = [
      partKey(["boards", keeper]),
      partKey(["draws", keeper]),
      partKey(["comments", keeper]),
    ];
    const before = [await partsOf(pair.home), await partsOf(pair.far())];
    const forgotten = await rpc(pair.home, "tendies.forget", pair.home.app, {
      tendy: keeper,
    });
    const homeArchive = await until(
      async () => (await archivedOn(pair.home)).map((one) => one.id),
      (ids) => !ids.includes(keeper),
    );
    const farArchive = await until(
      async () => (await archivedOn(pair.far())).map((one) => one.id),
      (ids) => !ids.includes(keeper),
    );
    const after = [await partsOf(pair.home), await partsOf(pair.far())];
    const restored = await rpc(pair.home, "tendies.restore", pair.home.app, {
      tendy: keeper,
    });
    await pair.stop();
    expect([forgotten.body, homeArchive, farArchive]).toEqual([
      { kind: "done", done: { forgotten: keeper } },
      [],
      [],
    ]);
    expect(before.map((held) => KEYS.map((key) => held.includes(key)))).toEqual(
      [
        [false, false, false],
        [true, true, true],
      ],
    );
    expect(
      after.map((held) => held.filter((key) => key.includes(keeper))),
    ).toEqual([[], []]);
    expect(kindOfBody(restored.body)).toBe("refused unknown");
  });

  test("a Tendy started and ended on devbox's own socket is in both archives with its role and its parent, newest first, and Home answers a page of it as ended on devbox, with no board of its own", async () => {
    const pair = await linkedPair("yolo");
    const { home, far } = await farBuilder(pair, "yolo");
    const stray = await startOn(pair.far(), far, "devbox", "reviewing");
    await listedOn(pair.home, stray);
    await rpc(pair.far(), "tendies.end", pair.far().app, {
      tendy: stray,
      why: "done",
    });
    await rpc(pair.home, "tendies.end", pair.home.app, {
      tendy: far,
      why: "done",
    });
    const linesIn = (lines: readonly ArchivedLine[]) =>
      lines.map((one) => [one.id, String(one.role), one.parent]);
    const homeArchive = linesIn(
      await until(
        () => archivedOn(pair.home),
        (lines) => lines.length === 2,
      ),
    );
    const farArchive = linesIn(await archivedOn(pair.far()));
    const page = (
      await rpc(pair.home, "boards.page", pair.home.app, {
        tendy: stray,
        page: PLAN,
      })
    ).body as { readonly error: { readonly kind: string } };
    const parts = await partsOf(pair.home);
    await pair.stop();
    expect([homeArchive, farArchive]).toEqual([
      [
        [far, "builder", home],
        [stray, "builder", far],
      ],
      [
        [far, "builder", home],
        [stray, "builder", far],
      ],
    ]);
    expect([
      page.error.kind,
      parts.filter((key) => key.includes(stray)),
    ]).toEqual(["gone", [`machines/kept/devbox/archived.${stray}`]]);
  });

  test("an ended Tendy's conversation on devbox is read through Home as devbox reads it, page by page, and each line of the archive names the machine that keeps it", async () => {
    const pair = await linkedPair("yolo");
    const { home, far } = await farBuilder(pair, "yolo");
    const local = await startOn(pair.home, home, "local", "yolo");
    pair.far().program.play([{ kind: "say", text: "the shelf is stocked" }]);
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
      (rows) => rows.some((one) => one.kind === "agent"),
    );
    await rpc(pair.home, "tendies.end", pair.home.app, {
      tendy: far,
      why: "done",
    });
    await rpc(pair.home, "tendies.end", pair.home.app, {
      tendy: local,
      why: "done",
    });
    const lines = await until(
      () => archivedOn(pair.home),
      (seen) => seen.some((one) => one.id === far),
    );
    const latest = await rpcAnswer(
      pair.home,
      "tendies.transcript",
      pair.home.app,
      { tendy: far, at: null },
    );
    const onFar = await rpcAnswer(
      pair.far(),
      "tendies.transcript",
      pair.far().app,
      { tendy: far, at: null },
    );
    const last = latest.rows.at(-1)!.n;
    const before = (
      await rpc(pair.home, "tendies.transcript", pair.home.app, {
        tendy: far,
        at: { kind: "before", row: last },
      })
    ).body;
    const beforeOnFar = await rpcAnswer(
      pair.far(),
      "tendies.transcript",
      pair.far().app,
      { tendy: far, at: { kind: "before", row: last } },
    );
    const said = await rpc(pair.home, "tendies.say", pair.home.app, {
      tendy: far,
      words: "still there?",
      id: sayOf("still there?"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await pair.stop();
    expect([latest, before]).toEqual([onFar, beforeOnFar]);
    expect(JSON.stringify(latest.rows)).toContain("the shelf is stocked");
    expect(lines.map((one) => [one.id, one.machine])).toEqual([
      [local, "local"],
      [far, "devbox"],
    ]);
    expect(whyOfBody(said.body)).toBe(
      `${lines.find((one) => one.id === far)!.name} has ended on devbox`,
    );
  });

  test("a Tendy at Home, beside a keeper on devbox, is archived, restored and forgotten at Home as before, and devbox is never asked", async () => {
    const kept = await keptOn(async (_pair, home) => home);
    const { pair, home } = kept;
    const local = await startOn(pair.home, home, "local", "yolo");
    await rpc(pair.home, "tendies.end", pair.home.app, {
      tendy: local,
      why: "done",
    });
    const listed = (await archivedOn(pair.home)).map((one) => [
      one.id,
      String(one.role),
      one.parent,
    ]);
    await pair.stopFar();
    const restored = await rpc(pair.home, "tendies.restore", pair.home.app, {
      tendy: local,
    });
    await rpc(pair.home, "tendies.end", pair.home.app, {
      tendy: local,
      why: "done again",
    });
    const forgotten = await rpc(pair.home, "tendies.forget", pair.home.app, {
      tendy: local,
    });
    const after = (await archivedOn(pair.home)).map((one) => one.id);
    await pair.home.stop();
    expect([listed, restored.body, forgotten.body, after]).toEqual([
      [[local, "builder", home]],
      { kind: "done", done: { restored: local } },
      { kind: "done", done: { forgotten: local } },
      [],
    ]);
  });
});

describe("the person starts, restores and forgets a Tendy on either machine, and the machine that runs it judges it", () => {
  const archivedOn = async (daemon: Daemon): Promise<readonly ArchivedLine[]> =>
    await rpcAnswer(daemon, "tendies.archived", daemon.app, {});

  const placedParts = async (pair: Pair): Promise<readonly string[]> =>
    [...(await partsOf(pair.home)), ...(await partsOf(pair.far()))].filter(
      (key) => key.startsWith(partKey(["machines", "placed"])),
    );

  test("a Tendy started at Home on the other machine under the root, under a Tendy here and under a Tendy there, and one started on this machine under a Tendy on the other, runs on the machine named; devbox starts one on itself under each of them and none on this machine; both sockets list each under the same parent", async () => {
    const pair = await linkedPair("yolo");
    const root = await homeOf(pair.home);
    const homeLead = await startOn(pair.home, root, "local", "yolo");
    const farLead = await startOn(pair.home, root, "devbox", "yolo");
    await listedOn(pair.far(), homeLead);
    const launchedBefore = [
      pair.home.program.launches().length,
      pair.far().program.launches().length,
    ];
    const asked: readonly (readonly [Daemon, TendyId, string])[] = [
      [pair.home, root, "devbox"],
      [pair.home, homeLead, "devbox"],
      [pair.home, farLead, "devbox"],
      [pair.home, farLead, "local"],
      [pair.far(), root, "devbox"],
      [pair.far(), homeLead, "devbox"],
      [pair.far(), farLead, "devbox"],
    ];
    const started: (readonly [TendyId, TendyId, string])[] = [];
    for (const [daemon, parent, machine] of asked)
      started.push([
        await startOn(daemon, parent, machine, "yolo"),
        parent,
        machine,
      ]);
    const ids = started.map(([id]) => id);
    const refused = await Promise.all(
      [root, farLead, homeLead].map(async (parent) =>
        startOn(pair.far(), parent, "local", "yolo").then(
          () => "started",
          (error: unknown) => String(error),
        ),
      ),
    );
    const view = async (daemon: Daemon): Promise<string> =>
      JSON.stringify(
        (await linesOf(daemon))
          .filter((one) => ids.includes(one.id))
          .map((one) => [one.id, one.parent, one.machine])
          .sort(),
      );
    const [atHome, onDevbox] = await until(
      async () => [await view(pair.home), await view(pair.far())],
      ([one, other]) => one === other && JSON.parse(one!).length === ids.length,
    );
    const launched = [
      pair.home.program.launches().length - launchedBefore[0]!,
      pair.far().program.launches().length - launchedBefore[1]!,
    ];
    const placed = await placedParts(pair);
    await pair.stop();
    expect(JSON.parse(atHome!)).toEqual(
      started.map(([id, parent, machine]) => [id, parent, machine]).sort(),
    );
    expect([onDevbox, launched, placed]).toEqual([atHome, [1, 6], []]);
    expect(refused).toEqual(
      refused.map(() =>
        expect.stringContaining(
          "this is done in Tend on the computer you sit at",
        ),
      ),
    );
    expect(pair.reports).toEqual([]);
  });

  test("a keeper started on devbox under a garden at Home, from devbox's socket or Home's, works in that garden's repository as devbox reads it; not chosen, devbox refuses naming that garden", async () => {
    const pair = await keeperPair();
    const root = await homeOf(pair.home);
    const lead = await startOn(pair.home, root, "local", "yolo");
    await listedOn(pair.far(), lead);
    const name = await nameOn(pair.home, lead);
    const fromDevbox = async (): Promise<Answer> =>
      await rpcAnswer(pair.far(), "tendies.start", pair.far().app, {
        name: null,
        role: "keeper",
        parent: lead,
        brief: "",
        machine: "devbox",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      });
    const unchosen = await fromDevbox();
    const bare = await bareRemote(await scratch(), "remote.git");
    await rpc(pair.home, "settings.write", pair.home.app, {
      tendy: lead,
      id: "repository",
      path: [],
      value: `file://${bare}`,
    });
    const onDevbox = startedBy(
      await until(fromDevbox, (answer) => answer.kind === "done"),
    );
    const throughHome = startedBy(await startedOnceRead(pair, lead));
    const cwds = pair
      .far()
      .program.launches()
      .map((plan) => plan.cwd);
    const clones = [
      await clonesIn(pair.home.under),
      await clonesIn(pair.far().under),
    ];
    await pair.stop();
    expect(unchosen).toEqual({
      kind: "refused",
      refusal: {
        kind: { kind: "invalid" },
        why: `${name} has no repository chosen, nor any garden above it, and a keeper works in a worktree of one: choose the repository on ${name}'s board, then start it again`,
      },
    });
    expect([cwds, clones]).toEqual([
      [
        `${pair.far().under}/worktrees/${onDevbox}`,
        `${pair.far().under}/worktrees/${throughHome}`,
      ],
      [0, 1],
    ]);
  });

  test("from devbox's socket a start naming a machine neither daemon links is refused with the closest names; with Home's daemon gone a start at Home is refused in the link's words, and nothing starts", async () => {
    const pair = await linkedPair("yolo");
    const root = await homeOf(pair.home);
    await listedOn(pair.far(), root);
    const start = {
      name: null,
      role: "builder",
      parent: root,
      brief: "",
      machine: "locl",
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    };
    const unlinked = (
      await rpc(pair.far(), "tendies.start", pair.far().app, start)
    ).body;
    await pair.home.stop();
    const down = await leaping(
      pair.clock,
      rpcAnswer(pair.far(), "tendies.start", pair.far().app, {
        ...start,
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      }),
    );
    const launches = [
      pair.home.program.launches().length,
      pair.far().program.launches().length,
    ];
    await pair.stopFar();
    expect(unlinked).toEqual({
      kind: "refused",
      refusal: {
        kind: { kind: "unknown", closest: ["local", "devbox"] },
        why: "Tend links no machine locl, so no Tendy is started there",
      },
    });
    expect([
      down.kind === "refused" ? down.refusal.kind.kind : down.kind,
      launches,
    ]).toEqual(["machine", [0, 0]]);
  });

  test("a Tendy ended at Home is in devbox's archive with its role and parent; restored at Home it runs there under the parent it had, and devbox lists it again; with that parent ended it is refused in today's words; it is not forgotten from devbox's socket, and forgotten at Home it leaves both archives", async () => {
    const pair = await linkedPair("yolo");
    const root = await homeOf(pair.home);
    const lead = await startOn(pair.home, root, "local", "yolo");
    const child = await startOn(pair.home, lead, "local", "yolo");
    await listedOn(pair.far(), child);
    const [leadName, childName] = [
      await nameOn(pair.home, lead),
      await nameOn(pair.home, child),
    ];
    await rpc(pair.home, "tendies.end", pair.home.app, {
      tendy: child,
      why: "done",
    });
    const archived = (
      await until(
        () => archivedOn(pair.far()),
        (lines) => lines.some((one) => one.id === child),
      )
    ).map((one) => [one.id, String(one.role), one.parent, one.why]);
    const restored = (
      await rpc(pair.home, "tendies.restore", pair.home.app, { tendy: child })
    ).body;
    const back = (
      await until(
        () => linesOf(pair.far()),
        (lines) => lines.some((one) => one.id === child),
      )
    ).find((one) => one.id === child)!;
    await rpc(pair.home, "tendies.end", pair.home.app, {
      tendy: child,
      why: "done again",
    });
    await rpc(pair.home, "tendies.end", pair.home.app, {
      tendy: lead,
      why: "done",
    });
    await until(
      () => archivedOn(pair.far()),
      (lines) =>
        lines.some((one) => one.id === lead) &&
        lines.some((one) => one.id === child),
    );
    const refusedRestore = (
      await rpc(pair.home, "tendies.restore", pair.home.app, { tendy: child })
    ).body;
    const unforgotten = (
      await rpc(pair.far(), "tendies.forget", pair.far().app, { tendy: child })
    ).body;
    const forgotten = (
      await rpc(pair.home, "tendies.forget", pair.home.app, { tendy: child })
    ).body;
    const archives = await until(
      async () => [
        (await archivedOn(pair.far())).map((one) => one.id),
        (await archivedOn(pair.home)).map((one) => one.id),
      ],
      ([far, home]) => !far!.includes(child) && !home!.includes(child),
    );
    const placed = await placedParts(pair);
    await pair.stop();
    expect(archived).toEqual([[child, "builder", lead, "done"]]);
    expect([restored, [back.parent, back.machine]]).toEqual([
      { kind: "done", done: { restored: child } },
      [lead, "local"],
    ]);
    expect([kindOfBody(refusedRestore), whyOfBody(refusedRestore)]).toEqual([
      "refused invalid",
      `${childName} grew in ${leadName}, which has ended: restore ${leadName} first`,
    ]);
    expect(whyOfBody(unforgotten)).toContain(
      "this is done in Tend on the computer you sit at",
    );
    expect([forgotten, archives, placed]).toEqual([
      { kind: "done", done: { forgotten: child } },
      [[lead], [lead]],
      [],
    ]);
  });

  test("a Tendy on devbox under a Tendy at Home, ended, is restored under that Tendy from either socket, on devbox", async () => {
    const pair = await linkedPair("yolo");
    const root = await homeOf(pair.home);
    const lead = await startOn(pair.home, root, "local", "yolo");
    const far = await startOn(pair.home, lead, "devbox", "yolo");
    await listedOn(pair.far(), lead);
    const rested = <T>(
      look: () => Promise<T>,
      holds: (seen: T) => boolean,
    ): Promise<T> => pair.clock.until(LEAP_BUDGET * LEAP_MS, look, holds);
    const endedAndRestoredFrom = async (
      daemon: Daemon,
    ): Promise<readonly (string | null)[]> => {
      const end = (
        await rpc(pair.home, "tendies.end", pair.home.app, {
          tendy: far,
          why: "done",
        })
      ).body as Json;
      const ended = kindOfBody(end) === "done" ? "done" : JSON.stringify(end);
      await rested(
        async () => [await archivedOn(daemon), await archivedOn(pair.home)],
        (seen) => seen.every((lines) => lines.some((one) => one.id === far)),
      );
      const answer = (
        await rpc(daemon, "tendies.restore", daemon.app, { tendy: far })
      ).body as Json;
      const restored =
        kindOfBody(answer) === "done" ? "done" : JSON.stringify(answer);
      const [, lines] = await rested(
        async () =>
          [await archivedOn(pair.home), await linesOf(pair.home)] as const,
        ([archived, lines]) =>
          !archived.some((one) => one.id === far) &&
          lines.some((one) => one.id === far),
      );
      const line = lines.find((one) => one.id === far)!;
      return [ended, restored, line.parent, line.machine];
    };
    const fromDevbox = await endedAndRestoredFrom(pair.far());
    const fromHome = await endedAndRestoredFrom(pair.home);
    const homeLaunches = pair.home.program.launches().length;
    await pair.stop();
    expect([fromDevbox, fromHome, homeLaunches]).toEqual([
      ["done", "done", lead, "devbox"],
      ["done", "done", lead, "devbox"],
      1,
    ]);
  });
});

describe("the composed daemon holds a Tendy's asks for the person", () => {
  test("messages.ask answers queued on an id Tend minted; asks.list and a data frame hold it with the caller as asker, who waits on the person; the person's answer leaves the list and reaches the asker once as mail from Tend, and a second answer is gone", async () => {
    const daemon = await asking();
    const asker = await startUnder(daemon, "asker", await homeOf(daemon));
    const token = tendyToken(daemon, 0);
    const raised = await raiseAsk(daemon, token);
    const listed = await listedAsks(daemon);
    const { data } = await firstData(daemon);
    const answer = await rpc(daemon, "asks.answer", daemon.app, {
      ask: raised.id,
      version: 1,
      replies: [{ kind: "picked", labels: ["No"], words: "" }],
    });
    const after = await listedAsks(daemon);
    const mails = await until(
      () => mailRows(daemon, asker),
      (rows) => rows.length > 0,
    );
    const again = await rpc(daemon, "asks.answer", daemon.app, {
      ask: raised.id,
      version: 1,
      replies: [{ kind: "picked", labels: ["Yes"], words: "" }],
    });
    await settleFor(50);
    const later = await mailRows(daemon, asker);
    await daemon.stop();
    expect(raised.body).toEqual({
      kind: "queued",
      condition: {
        waitsFor: "the person to answer",
        on: { kind: "asks", asks: [raised.id] },
      },
    });
    expect([
      raised.id.startsWith("ask-"),
      listed.map((one) => [one.id, one.from]),
      data.asks.map((one) => [one.id, one.from]),
      data.tendies.find((one) => one.id === asker)?.state,
    ]).toEqual([
      true,
      [[raised.id, asker]],
      [[raised.id, asker]],
      {
        kind: "waitingOnYou",
        ask: raised.id as never,
        since: new Date(FAKE_START).toISOString(),
      },
    ]);
    const at = new Date(FAKE_START).toISOString();
    expect([answer.status, answer.body, after]).toEqual([
      200,
      {
        ask: raised.id,
        by: "person",
        at,
        replies: [{ kind: "picked", labels: ["No"], words: "" }],
      },
      [],
    ]);
    expect([mails.length, later.length, mails[0]]).toEqual([
      1,
      1,
      {
        kind: "mail",
        from: { kind: "tend" },
        words: `[tend answer] ${raised.id} — asked ${at.slice(11, 16)} UTC, while: shipping the shelf\n1. Ship the shelf tonight? → No`,
        about: { kind: "answer" },
      },
    ]);
    expect([again.status, errorOf(again.body)]).toEqual([
      410,
      expect.objectContaining({
        kind: "gone",
        why: "this question was already answered",
      }),
    ]);
  });

  test("the person's answer to a Tendy they stopped lifts the stop: the answer reaches it at once and starts its turn", async () => {
    const daemon = await asking();
    const asker = await startUnder(daemon, "asker", await homeOf(daemon));
    const raised = await raiseAsk(daemon, tendyToken(daemon, 0));
    await rpc(daemon, "tendies.stop", daemon.app, { tendy: asker });
    daemon.program.play([{ kind: "say", text: "building with that" }]);
    await rpc(daemon, "asks.answer", daemon.app, {
      ask: raised.id,
      version: 1,
      replies: [{ kind: "picked", labels: ["No"], words: "" }],
    });
    const rows = await until(
      () => rowsOf(daemon, asker),
      (seen) =>
        seen.some(
          (row) => row.kind === "agent" && row.words === "building with that",
        ),
    );
    await daemon.stop();
    expect(rows.slice(-2).map((row) => row.kind)).toEqual(["mail", "agent"]);
  });

  test("the person's answer lifts a stop kept across a restart: the asker wakes, reads the answer and takes its turn", async () => {
    const daemon = await asking();
    const asker = await startUnder(daemon, "asker", await homeOf(daemon));
    const raised = await raiseAsk(daemon, tendyToken(daemon, 0));
    await rpc(daemon, "tendies.stop", daemon.app, { tendy: asker });
    const again = await daemon.restart();
    again.program.play([{ kind: "say", text: "building with that" }]);
    await rpc(again, "asks.answer", again.app, {
      ask: raised.id,
      version: 1,
      replies: [{ kind: "picked", labels: ["No"], words: "" }],
    });
    const rows = await until(
      () => rowsOf(again, asker),
      (seen) =>
        seen.some(
          (row) => row.kind === "agent" && row.words === "building with that",
        ),
    );
    await again.stop();
    expect(rows.slice(-2).map((row) => row.kind)).toEqual(["mail", "agent"]);
  });

  test("an ask the person answered leaves the open asks and is in the data as answered, with when and what he answered", async () => {
    const daemon = await asking();
    const asker = await startUnder(daemon, "asker", await homeOf(daemon));
    const raised = await raiseAsk(daemon, tendyToken(daemon, 0));
    await rpc(daemon, "asks.answer", daemon.app, {
      ask: raised.id,
      version: 1,
      replies: [{ kind: "picked", labels: ["No"], words: "" }],
    });
    const { data } = await firstData(daemon);
    await daemon.stop();
    expect([
      data.asks,
      data.answered.map((one) => [
        one.ask.id,
        one.ask.from,
        one.at,
        one.replies,
      ]),
    ]).toEqual([
      [],
      [
        [
          raised.id,
          asker,
          new Date(FAKE_START).toISOString(),
          [{ kind: "picked", labels: ["No"], words: "" }],
        ],
      ],
    ]);
  });

  test("a value that is not one of the labels is refused naming them and the ask stays listed; a Tendy's own credential is refused asks.answer and asks.list", async () => {
    const daemon = await asking();
    await startUnder(daemon, "asker", await homeOf(daemon));
    const token = tendyToken(daemon, 0);
    const raised = await raiseAsk(daemon, token);
    const wrong = await rpc(daemon, "asks.answer", daemon.app, {
      ask: raised.id,
      version: 1,
      replies: [{ kind: "picked", labels: ["Maybe"], words: "" }],
    });
    const byTendy = await rpc(daemon, "asks.answer", token, {
      ask: raised.id,
      version: 1,
      replies: [{ kind: "picked", labels: ["Yes"], words: "" }],
    });
    const listByTendy = await rpc(daemon, "asks.list", token, {});
    const listed = await listedAsks(daemon);
    await daemon.stop();
    expect([wrong.status, errorOf(wrong.body)]).toEqual([
      400,
      {
        kind: "invalid",
        why: `"Maybe" is not an answer to "Ship the shelf tonight?": answer Yes or No`,
      },
    ]);
    expect([
      byTendy.status,
      listByTendy.status,
      listed.map((one) => one.id),
    ]).toEqual([401, 401, [raised.id]]);
  });

  test("a withdraw mails nobody; a close by a second Tendy mails the asker in that Tendy's own hand, with what it said was answered elsewhere", async () => {
    const daemon = await asking();
    const home = await homeOf(daemon);
    const asker = await startUnder(daemon, "asker", home);
    const closer = await startUnder(daemon, "asker", home);
    const closerName = await nameOn(daemon, closer);
    const [askerToken, closerToken] = [
      tendyToken(daemon, 0),
      tendyToken(daemon, 1),
    ];
    const withdrawn = await raiseAsk(daemon, askerToken);
    const withdrew = await rpc(daemon, "tools.call", askerToken, {
      call: "messages.withdraw",
      input: {
        ask: withdrawn.id,
        why: "found it in the docs",
        answeredElsewhere: null,
      },
    });
    const closed = await raiseAsk(daemon, askerToken);
    const closing = await rpc(daemon, "tools.call", closerToken, {
      call: "messages.withdraw",
      input: {
        ask: closed.id,
        why: "answered in the thread",
        answeredElsewhere: "it ships tonight",
      },
    });
    const mails = await until(
      () => mailRows(daemon, asker),
      (rows) => rows.length > 0,
    );
    const listed = await listedAsks(daemon);
    await daemon.stop();
    expect([withdrew.body, closing.body, listed]).toEqual([
      { kind: "done", done: { withdrawn: withdrawn.id } },
      { kind: "done", done: { closed: closed.id } },
      [],
    ]);
    expect(mails).toEqual([
      {
        kind: "mail",
        from: { kind: "tendy", tendy: closer },
        words: `[closed ask] ${closed.id} — asked ${new Date(FAKE_START).toISOString().slice(11, 16)} UTC, while: shipping the shelf\nClosed by ${closerName}: answered in the thread\nAnswered elsewhere: it ships tonight`,
        about: {
          kind: "askClosed",
          questions: ["Ship the shelf tonight?"],
          told: [
            `Closed by ${closerName}: answered in the thread`,
            "Answered elsewhere: it ships tonight",
          ],
        },
      },
    ]);
  });

  test("a garden the person answered its parent's question from reads that question and its answer at the head of its next turn, and is not woken for it; a garden beside the asker never reads it", async () => {
    const daemon = await asking();
    const home = await homeOf(daemon);
    const asker = await startUnder(daemon, "asker", home);
    const beside = await startUnder(daemon, "builder", home);
    const child = await startUnder(daemon, "builder", asker);
    const askerName = await nameOn(daemon, asker);
    const raised = await raiseAsk(daemon, tendyToken(daemon, 0));
    await rpc(daemon, "asks.answer", daemon.app, {
      ask: raised.id,
      version: 1,
      replies: [{ kind: "picked", labels: ["No"], words: "" }],
    });
    const answeredIn = (garden: TendyId) =>
      rpc(daemon, "asks.answeredFrom", daemon.app, { ask: raised.id, garden });
    const untold = await answeredIn(beside);
    const told = await answeredIn(child);
    const heard = () =>
      daemon.program
        .deliveries()
        .filter((one) => one.text.includes("while in your garden"));
    await settleFor(50);
    const woken = heard().length;
    for (const [at, tendy] of [beside, child].entries())
      await rpc(daemon, "tendies.say", daemon.app, {
        tendy,
        words: "as I said",
        id: sayOf(`as-i-said-${at}`),
        goes: "now",
        files: [],
        pointed: [],
      });
    const [turn] = await until(
      async () => heard(),
      (seen) => seen.length > 0,
    );
    await settleFor(50);
    const reads = async (tendy: TendyId) =>
      JSON.stringify(await rowsOf(daemon, tendy)).includes(
        "while in your garden",
      );
    const read = [await reads(beside), await reads(child)];
    await daemon.stop();
    expect([untold.status, told.status, woken, read]).toEqual([
      404,
      200,
      0,
      [false, true],
    ]);
    expect(turn!.text).toContain(`answered a question from ${askerName}`);
    expect(turn!.text.indexOf("→ No")).toBeLessThan(
      turn!.text.indexOf("as I said"),
    );
  });

  test("ending the asker empties the list, and an answer to its ask is refused naming the Tendy that ended", async () => {
    const daemon = await asking();
    const asker = await startUnder(daemon, "asker", await homeOf(daemon));
    const askerName = await nameOn(daemon, asker);
    const raised = await raiseAsk(daemon, tendyToken(daemon, 0));
    await rpc(daemon, "tendies.end", daemon.app, { tendy: asker, why: "done" });
    const listed = await until(
      () => listedAsks(daemon),
      (seen) => seen.length === 0,
    );
    const answer = await rpc(daemon, "asks.answer", daemon.app, {
      ask: raised.id,
      version: 1,
      replies: [{ kind: "picked", labels: ["Yes"], words: "" }],
    });
    await daemon.stop();
    expect([listed, answer.status, errorOf(answer.body).why]).toEqual([
      [],
      410,
      `${askerName}, which asked this question, has ended`,
    ]);
  });

  test("stopped and opened again on the same state, an open ask is listed, and an answered ask whose letter had not gone to mail is delivered once", async () => {
    const first = await asking();
    const asker = await startUnder(first, "asker", await homeOf(first));
    const token = tendyToken(first, 0);
    const open = await raiseAsk(first, token);
    const answered = await raiseAsk(first, token);
    await first.stop();
    const writing = await openWriter(
      realWorld(),
      `${first.under}/state`,
      "the compose test",
    );
    if (writing.kind !== "opened") throw new Error(writing.kind);
    const key = partKey(["asks", answered.id]);
    const part = writing.writer.doc().part(key) as {
      readonly [field: string]: Json;
    };
    const at = new Date(FAKE_START).toISOString();
    const letter = {
      from: { kind: "tend" },
      key: `ask-answer-${answered.id}`,
      body: `[tend answer] ${answered.id} — the person said Yes`,
      about: { kind: "nothing" },
      handed: false,
    };
    await writing.writer.commit(
      () =>
        new Map([
          [
            key,
            {
              ...part,
              state: {
                kind: "answered",
                at,
                replies: [{ kind: "picked", labels: ["Yes"], words: "" }],
                order: 1,
                letter,
              },
            },
          ],
        ]),
    );
    await writing.writer.close();
    const second = await first.restart();
    const listed = await listedAsks(second);
    const mails = await until(
      () => mailRows(second, asker),
      (rows) => rows.length > 0,
    );
    await homeIdle(second, asker);
    const once = await mailRows(second, asker);
    const third = await second.restart();
    await settleFor(50);
    const still = await mailRows(third, asker);
    await third.stop();
    const letterRow = {
      kind: "mail",
      from: { kind: "tend" },
      words: `[tend answer] ${answered.id} — the person said Yes`,
      about: { kind: "nothing" },
    } as const;
    expect(listed.map((one) => one.id)).toEqual([open.id]);
    expect({ mails, once, still }).toEqual({
      mails: [letterRow],
      once: [letterRow],
      still: [letterRow],
    });
  });
});

describe("the person renames a Tendy and starts one over, through the daemon's socket", () => {
  const openedOn = async (
    under: string,
    beforeHeld?: () => Promise<void>,
  ): Promise<Daemon> => {
    const real = helperStandIn(realWorld());
    const world = {
      ...real,
      files: {
        ...real.files,
        read: async (path: string) => {
          if (beforeHeld && path.endsWith("/held.json")) await beforeHeld();
          return real.files.read(path);
        },
      },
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

  const namesOf = async (daemon: Daemon): Promise<readonly string[]> =>
    (await rpcAnswer(daemon, "tendies.list", daemon.app, {})).map(
      (one) => one.name,
    );

  const whyOf = (body: Json): readonly string[] => {
    const answer = decoded(answerCodec, body);
    return answer.kind === "refused"
      ? [answer.refusal.kind.kind, answer.refusal.why]
      : [answer.kind];
  };

  test("a start with no brief waits for its conversation to load, without admitting earlier tools", async () => {
    const reading = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    let hold = false;
    const daemon = await openedOn(await scratch(), async () => {
      if (!hold) return;
      hold = false;
      reading.resolve();
      await release.promise;
    });
    const before = await namesOf(daemon);
    hold = true;
    let answered = false;
    const starting = startBuilder(daemon).then((id) => {
      answered = true;
      return id;
    });
    try {
      await reading.promise;
      await until(
        () => namesOf(daemon),
        (names) => names.length > before.length,
      );
      const put = (item: string) =>
        rpcAnswer(daemon, "tools.call", tendyToken(daemon, 0), {
          call: "shelf.put",
          input: { item },
        });
      expect((await put("early")).kind).toBe("refused");
      expect(answered).toBe(false);
      release.resolve();
      await starting;
      expect(await put("ready")).toEqual(done("items", ["ready"]));
    } finally {
      release.resolve();
      await starting.catch(() => {});
      await daemon.stop();
    }
  });

  for (const paused of [true, false])
    test(`a local program still launching after restart cannot use tools or command approval, with ${paused ? "a saved pause" : "no prior turn"}`, async () => {
      const under = await scratch();
      const first = await openedOn(under);
      const tendy = await startBuilder(first);
      try {
        if (paused)
          expect(
            await rpcAnswer(first, "tendies.stop", first.app, { tendy }),
          ).toEqual({
            kind: "stopped",
            withdrawn: [],
          });
      } finally {
        await first.stop();
      }

      const again = await openedOn(under);
      const reached = Promise.withResolvers<void>();
      const go = Promise.withResolvers<void>();
      const launch = again.program.launch;
      // The program already has its ordinary SDK connection. Hold only the
      // adapter's return, before the daemon can attach its conversation.
      again.program.launch = async (plan, signal) => {
        const result = await launch(plan, signal);
        reached.resolve();
        await go.promise;
        return result;
      };
      const pending = rpcAnswer(again, "tendies.say", again.app, {
        tendy,
        words: "open",
        id: sayOf("open"),
        goes: "now",
        files: [],
        pointed: [],
      });
      try {
        await reached.promise;
        const token = tendyToken(again, 0);
        const put = (item: string) =>
          rpcAnswer(again, "tools.call", token, {
            call: "shelf.put",
            input: { item },
          });
        const verdict = () =>
          rpcAnswer(again, "gate.judge", token, {
            tool: "Bash",
            input: { command: "ls" },
            call: "command",
            subject: "ls",
            cwd: under,
          });
        const before = await put("before");
        const early = await verdict();
        if (!paused && early.kind === "refuse")
          expect(early.reason).toContain("is starting");
        expect(
          await rpcAnswer(again, "tendies.stop", again.app, { tendy }),
        ).toEqual({
          kind: "stopped",
          withdrawn: [],
        });
        const after = await put("after");
        const late = await verdict();
        go.resolve();
        expect((await pending).kind).toBe("refused");
        expect((await put("paused")).kind).toBe("refused");
        expect(
          (await rpcAnswer(again, "tendies.resume", again.app, { tendy })).kind,
        ).toBe("done");
        const fresh = await put("fresh");
        expect([
          before.kind,
          early.kind,
          after.kind,
          late.kind,
          (await verdict()).kind,
          fresh,
        ]).toEqual([
          "refused",
          "refuse",
          "refused",
          "refuse",
          "allow",
          done("items", ["fresh"]),
        ]);
      } finally {
        go.resolve();
        await pending.catch(() => {});
        await again.stop();
      }
    });

  test("a renamed Tendy goes by its new name in the list, the data stream, hosting and mail; the old name finds nobody; refusals come in their words; and the name stands after a restart, skipped by the next minted name", async () => {
    const under = await scratch();
    const first = await openedOn(under);
    const home = await homeOf(first);
    const sender = await startBuilder(first);
    const tendy = await startBuilder(first);
    const [homeName, senderName, was] = [
      await nameOn(first, home),
      await nameOn(first, sender),
      await nameOn(first, tendy),
    ];
    const renamed = await rpc(first, "tendies.rename", first.app, {
      tendy,
      name: "  shelf   keeper ",
    });
    const listed = await namesOf(first);
    const { data } = await firstData(first);
    const hosting = await rpc(first, "tendies.hosting", first.app, { tendy });
    const token = tendyToken(first, 0);
    const toNew = await rpc(first, "tools.call", token, {
      call: "crew.mail",
      input: { to: "Shelf-Keeper", body: "the shelf is ready" },
    });
    const toOld = await rpc(first, "tools.call", token, {
      call: "crew.mail",
      input: { to: was, body: "the shelf is ready" },
    });
    const delivered = await until(
      async () => first.program.deliveries().map((one) => one.text),
      (texts) => texts.length > 0,
    );
    const refusals = [
      await rpc(first, "tendies.rename", first.app, {
        tendy,
        name: senderName.toUpperCase(),
      }),
      await rpc(first, "tendies.rename", first.app, { tendy, name: "   " }),
      await rpc(first, "tendies.rename", first.app, {
        tendy: home,
        name: "shelf keeper",
      }),
    ].map((one) => whyOf(one.body));
    const asTendy = [
      await rpc(first, "tendies.rename", token, { tendy, name: "mine" }),
      await rpc(first, "tendies.startOver", token, { tendy }),
    ].map((one) => one.status);
    await rpc(first, "tendies.rename", first.app, {
      tendy,
      name: "Tayberry Moss",
    });
    const homeRenamed = await rpc(first, "tendies.rename", first.app, {
      tendy: home,
      name: "Gardener",
    });
    await first.stop();
    const again = await openedOn(under);
    const kept = await namesOf(again);
    await startBuilder(again);
    const minted = await namesOf(again);
    await again.stop();
    expect([
      renamed.body,
      listed,
      data.tendies.find((one) => one.id === tendy)?.name,
      (hosting.body as { displayName: string }).displayName,
    ]).toEqual([
      { kind: "done", done: { name: "shelf keeper" } },
      [homeName, senderName, "shelf keeper"],
      "shelf keeper",
      "shelf keeper",
    ]);
    expect([kindOfBody(toNew.body), kindOfBody(toOld.body), delivered]).toEqual(
      [
        "done",
        "refused unknown",
        [
          `Mail from ${senderName}, another Tendy in Home; if you will not do what it asks, tell ${senderName} so with \`messages.mail\`:\n\nthe shelf is ready`,
        ],
      ],
    );
    expect(refusals).toEqual([
      [
        "invalid",
        `${senderName.toUpperCase()} is taken by ${senderName}: type a name no other Tendy here goes by.`,
      ],
      [
        "invalid",
        "A name cannot be empty: type the name shelf keeper should go by.",
      ],
      [
        "invalid",
        "shelf keeper is taken by shelf keeper: type a name no other Tendy here goes by.",
      ],
    ]);
    expect(homeRenamed.body).toEqual({
      kind: "done",
      done: { name: "Gardener" },
    });
    expect([
      asTendy,
      kept,
      minted.slice(0, 3),
      new Set(minted).size,
      PLANT_WORDS.some((word) => word === minted[3]!.toLowerCase()),
    ]).toEqual([
      [401, 401],
      ["Gardener", senderName, "Tayberry Moss"],
      ["Gardener", senderName, "Tayberry Moss"],
      4,
      true,
    ]);
  });

  test("a start over leaves a note in the transcript; the next words launch with no conversation to continue and with the brief, and the launch after that continues the new conversation", async () => {
    const daemon = await openedOn(await scratch());
    const home = await homeOf(daemon);
    const tendy = startedBy(
      (
        await rpc(daemon, "tendies.start", daemon.app, {
          name: null,
          role: "builder",
          parent: home,
          brief: "build the shelf",
          machine: "local",
          route: null,
          works: { kind: "garden" },
          once: null,
          reads: { kind: "tip" },
          tells: "nobody",
          reach: "all",
        })
      ).body as Answer,
    )!;
    daemon.program.play([{ kind: "say", text: "on it" }]);
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy,
      words: "build it",
      id: sayOf("build it"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      () => rowsOf(daemon, tendy),
      (rows) => rows.some((row) => row.kind === "agent"),
    );
    const over = await rpc(daemon, "tendies.startOver", daemon.app, { tendy });
    const noted = await rowsOf(daemon, tendy);
    daemon.program.play([{ kind: "say", text: "fresh" }]);
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy,
      words: "hello again",
      id: sayOf("hello again"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      () => rowsOf(daemon, tendy),
      (rows) => rows.at(-1)?.kind === "agent" && rows.length > noted.length,
    );
    daemon.program.play([{ kind: "exit", code: 0 }]);
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy,
      words: "bye",
      id: sayOf("bye"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      async () =>
        (await rpc(daemon, "tendies.hosting", daemon.app, { tendy })).body as {
          alive: boolean;
        },
      (seen) => !seen.alive,
    );
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy,
      words: "back",
      id: sayOf("back"),
      goes: "now",
      files: [],
      pointed: [],
    });
    const plans = await until(
      async () => daemon.program.launches(),
      (launched) => launched.length >= 3,
    );
    const rows = await rowsOf(daemon, tendy);
    await daemon.stop();
    expect([over.body, noted.at(-1)]).toEqual([
      { kind: "done", done: { startedOver: tendy, setAside: true } },
      { kind: "startedOver" },
    ]);
    expect([
      plans.length,
      plans[0]!.resume,
      plans[1]!.resume,
      plans[1]!.guidance.items.at(-1),
      plans[2]!.resume?.kind,
    ]).toEqual([3, null, null, "Your brief: build the shelf", "continue"]);
    expect(rows.slice(0, noted.length)).toEqual([...noted]);
  });

  const overOn = async (): Promise<{
    readonly daemon: Daemon;
    readonly tendy: TendyId;
    readonly before: readonly TranscriptRow[];
  }> => {
    const daemon = await openedOn(await scratch());
    const home = await homeOf(daemon);
    const tendy = startedBy(
      (
        await rpc(daemon, "tendies.start", daemon.app, {
          name: null,
          role: "builder",
          parent: home,
          brief: "plant the hedge",
          machine: "local",
          route: null,
          works: { kind: "garden" },
          once: null,
          reads: { kind: "tip" },
          tells: "nobody",
          reach: "all",
        })
      ).body as Answer,
    )!;
    daemon.program.play([{ kind: "say", text: "planting" }]);
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy,
      words: "plant it",
      id: sayOf("plant it"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      () => rowsOf(daemon, tendy),
      (rows) => rows.some((row) => row.kind === "agent"),
    );
    await until(
      () => rpcAnswer(daemon, "tendies.state", daemon.app, { tendy }),
      (state) => state.kind === "idle",
    );
    const before = await rowsOf(daemon, tendy);
    await rpc(daemon, "tendies.startOver", daemon.app, { tendy });
    return { daemon, tendy, before };
  };

  test("a start over brought back stands as it was before it, and the next words continue the conversation it set aside, not a fresh one", async () => {
    const { daemon, tendy, before } = await overOn();
    const back = await rpc(daemon, "tendies.bringBack", daemon.app, { tendy });
    const rows = await rowsOf(daemon, tendy);
    daemon.program.play([{ kind: "say", text: "still planting" }]);
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy,
      words: "go on",
      id: sayOf("go on"),
      goes: "now",
      files: [],
      pointed: [],
    });
    const plans = await until(
      async () => daemon.program.launches(),
      (launched) => launched.length >= 2,
    );
    await daemon.stop();
    expect(back.body).toEqual({ kind: "done", done: { broughtBack: tendy } });
    expect([
      rows.slice(0, before.length),
      rows.slice(before.length).map((row) => row.kind),
    ]).toEqual([[...before], ["wentBack"]]);
    expect([plans.length, plans[1]!.resume?.kind]).toEqual([2, "continue"]);
  });

  test("a daemon made anew keeps nothing to bring back: its start over says nothing was set aside, and bringing back is refused in words true of a restart", async () => {
    const under = await scratch();
    const first = await openedOn(under);
    const home = await homeOf(first);
    const tendy = startedBy(
      (
        await rpc(first, "tendies.start", first.app, {
          name: null,
          role: "builder",
          parent: home,
          brief: "plant the hedge",
          machine: "local",
          route: null,
          works: { kind: "garden" },
          once: null,
          reads: { kind: "tip" },
          tells: "nobody",
          reach: "all",
        })
      ).body as Answer,
    )!;
    first.program.play([{ kind: "say", text: "planting" }]);
    await rpc(first, "tendies.say", first.app, {
      tendy,
      words: "plant it",
      id: sayOf("plant it"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      () => rowsOf(first, tendy),
      (rows) => rows.some((row) => row.kind === "agent"),
    );
    await until(
      () => rpcAnswer(first, "tendies.state", first.app, { tendy }),
      (state) => state.kind === "idle",
    );
    const over = (await rpc(first, "tendies.startOver", first.app, { tendy }))
      .body;
    await first.stop();
    const again = await openedOn(under);
    const restarted = (
      await rpc(again, "tendies.bringBack", again.app, { tendy })
    ).body;
    const overAgain = (
      await rpc(again, "tendies.startOver", again.app, { tendy })
    ).body;
    const name = (await rpcAnswer(again, "tendies.list", again.app, {})).find(
      (one) => one.id === tendy,
    )!.name;
    await again.stop();
    const nothingKept = {
      kind: "refused",
      refusal: {
        kind: { kind: "invalid" },
        why: `${name} has no earlier conversation to bring back: Tend keeps the one it started over from until something is said in the new one, and not across a restart of Tend`,
      },
    };
    expect([over, restarted, overAgain]).toEqual([
      { kind: "done", done: { startedOver: tendy, setAside: true } },
      nothingKept,
      { kind: "done", done: { startedOver: tendy, setAside: false } },
    ]);
  });

  const pickedOver = async (
    picked: Route,
    times: number,
  ): Promise<{
    readonly plans: ReturnType<FakeProgram["launches"]>;
    readonly back: Json;
    readonly overs: readonly Json[];
  }> => {
    const daemon = await openedOn(await scratch());
    const home = await homeOf(daemon);
    await rpc(daemon, "settings.write", daemon.app, {
      tendy: home,
      id: "programs",
      path: [],
      value: [
        ...(STAND_IN_PROGRAMS as readonly Json[]),
        {
          name: "stand-in-two",
          kind: "claude-code",
          machine: "local",
          executable: "/programs/stand-in",
          on: true,
        },
      ],
    });
    const tendy = startedBy(
      (
        await rpc(daemon, "tendies.start", daemon.app, {
          name: null,
          role: "builder",
          parent: home,
          brief: "plant the hedge",
          machine: "local",
          route: picked,
          works: { kind: "garden" },
          once: null,
          reads: { kind: "tip" },
          tells: "nobody",
          reach: "all",
        })
      ).body as Answer,
    )!;
    daemon.program.play([{ kind: "say", text: "planting" }]);
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy,
      words: "plant it",
      id: sayOf("plant it"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      () => rowsOf(daemon, tendy),
      (rows) => rows.some((row) => row.kind === "agent"),
    );
    daemon.program.play([{ kind: "exit", code: 0 }]);
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy,
      words: "rest",
      id: sayOf("rest"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      async () =>
        (await rpc(daemon, "tendies.hosting", daemon.app, { tendy })).body as {
          alive: boolean;
        },
      (seen) => !seen.alive,
    );
    daemon.program.play([{ kind: "say", text: "planting on" }]);
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy,
      words: "go on",
      id: sayOf("go on"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      () => rowsOf(daemon, tendy),
      (rows) =>
        rows.at(-1)?.kind === "agent" &&
        rows.filter((row) => row.kind === "agent").length >= 2,
    );
    await until(
      () => rpcAnswer(daemon, "tendies.state", daemon.app, { tendy }),
      (state) => state.kind === "idle",
    );
    const overs: Json[] = [];
    for (const _ of Array.from({ length: times }))
      overs.push(
        (await rpc(daemon, "tendies.startOver", daemon.app, { tendy })).body,
      );
    const back = (await rpc(daemon, "tendies.bringBack", daemon.app, { tendy }))
      .body;
    daemon.program.play([{ kind: "say", text: "still planting" }]);
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy,
      words: "and on",
      id: sayOf("and on"),
      goes: "now",
      files: [],
      pointed: [],
    });
    const plans = await until(
      async () => daemon.program.launches(),
      (launched) => launched.length >= 3,
    );
    await daemon.stop();
    return { plans, back, overs };
  };

  test("a Tendy picked onto another program than the default continues the very session it had after a start over is brought back, on that program", async () => {
    const picked: Route = {
      program: ProgramName.spelled("stand-in-two"),
      credential: { kind: "own" },
      model: null,
      effort: null,
    };
    const { plans, back } = await pickedOver(picked, 1);
    expect([
      kindOfBody(back),
      plans.length,
      plans[1]!.resume?.kind,
      plans[2]!.resume,
      plans.map((plan) => plan.route),
    ]).toEqual([
      "done",
      3,
      "continue",
      plans[1]!.resume,
      [picked, picked, picked],
    ]);
  });

  test("a Tendy picked onto another model of the default program continues the very session it had after a start over is brought back, on that model and effort", async () => {
    const picked: Route = {
      program: ProgramName.spelled("stand-in"),
      credential: { kind: "own" },
      model: ModelId.spelled("opus-x"),
      effort: Effort.spelled("high"),
    };
    const { plans, back } = await pickedOver(picked, 1);
    expect([
      kindOfBody(back),
      plans.length,
      plans[1]!.resume?.kind,
      plans[2]!.resume,
      plans.map((plan) => plan.route),
    ]).toEqual([
      "done",
      3,
      "continue",
      plans[1]!.resume,
      [picked, picked, picked],
    ]);
  });

  const noneKept = (name: string): Json => ({
    kind: "refused",
    refusal: {
      kind: { kind: "invalid" },
      why: `${name} has no earlier conversation to bring back: Tend keeps the one it started over from until something is said in the new one, and not across a restart of Tend`,
    },
  });

  const holdsSomething = (name: string): Json => ({
    kind: "refused",
    refusal: {
      kind: { kind: "invalid" },
      why: `${name}'s earlier conversation was not brought back: the new one already holds something, and bringing the earlier one back would lose it`,
    },
  });

  const nameIn = async (daemon: Daemon, tendy: TendyId): Promise<string> =>
    (await rpcAnswer(daemon, "tendies.list", daemon.app, {})).find(
      (one) => one.id === tendy,
    )!.name;

  test("nothing is kept to bring back where nothing was started over, once something is said in the new conversation, or once the Tendy is archived and restored, and a Tendy may not bring one back", async () => {
    const { daemon, tendy } = await overOn();
    const home = await homeOf(daemon);
    const never = (
      await rpc(daemon, "tendies.bringBack", daemon.app, { tendy: home })
    ).body;
    const byTendy = (
      await rpc(daemon, "tendies.bringBack", tendyToken(daemon, 0), { tendy })
    ).status;
    daemon.program.play([{ kind: "say", text: "fresh" }]);
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy,
      words: "hello again",
      id: sayOf("hello again"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      () => rowsOf(daemon, tendy),
      (rows) => rows.at(-1)?.kind === "agent",
    );
    const said = (await rpc(daemon, "tendies.bringBack", daemon.app, { tendy }))
      .body;
    const name = await nameIn(daemon, tendy);
    const homeName = await nameIn(daemon, home);
    await daemon.stop();
    expect([never, byTendy, said]).toEqual([
      noneKept(homeName),
      401,
      noneKept(name),
    ]);
  });

  test("a start over archived and restored keeps nothing to bring back", async () => {
    const { daemon, tendy } = await overOn();
    const ended = kindOfBody(
      (
        await rpc(daemon, "tendies.end", daemon.app, {
          tendy,
          why: "done with the hedge",
        })
      ).body,
    );
    const restored = kindOfBody(
      (await rpc(daemon, "tendies.restore", daemon.app, { tendy })).body,
    );
    const back = (await rpc(daemon, "tendies.bringBack", daemon.app, { tendy }))
      .body;
    const name = await nameIn(daemon, tendy);
    await daemon.stop();
    expect([ended, restored, back]).toEqual(["done", "done", noneKept(name)]);
  });

  test("words that wait to go into the new conversation keep a start over from being brought back, in words true of what waits", async () => {
    const daemon = await openedOn(await scratch());
    const home = await homeOf(daemon);
    const tendy = startedBy(
      (
        await rpc(daemon, "tendies.start", daemon.app, {
          name: null,
          role: "builder",
          parent: home,
          brief: "plant the hedge",
          machine: "local",
          route: null,
          works: { kind: "garden" },
          once: null,
          reads: { kind: "tip" },
          tells: "nobody",
          reach: "all",
        })
      ).body as Answer,
    )!;
    daemon.program.play([
      { kind: "say", text: "planting" },
      { kind: "pause" },
      { kind: "say", text: "planted" },
    ]);
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy,
      words: "plant it",
      id: sayOf("plant it"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      () => rpcAnswer(daemon, "tendies.state", daemon.app, { tendy }),
      (state) => state.kind === "working",
    );
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy,
      words: "then water it",
      id: sayOf("then water it"),
      goes: "after",
      files: [],
      pointed: [],
    });
    const over = (await rpc(daemon, "tendies.startOver", daemon.app, { tendy }))
      .body;
    const back = (await rpc(daemon, "tendies.bringBack", daemon.app, { tendy }))
      .body;
    const name = await nameIn(daemon, tendy);
    await daemon.stop();
    expect([over, back]).toEqual([
      { kind: "done", done: { startedOver: tendy, setAside: true } },
      holdsSomething(name),
    ]);
  });

  test("started over twice in a row with nothing said between, the conversation from before the first start over comes back, and the next words continue its very session", async () => {
    const picked: Route = {
      program: ProgramName.spelled("stand-in"),
      credential: { kind: "own" },
      model: null,
      effort: null,
    };
    const { plans, back, overs } = await pickedOver(picked, 2);
    expect([
      overs.map(
        (one) => (one as { done: { setAside: boolean } }).done.setAside,
      ),
      kindOfBody(back),
      plans.length,
      plans[2]!.resume,
    ]).toEqual([[true, true], "done", 3, plans[1]!.resume]);
  });
});

describe("the person goes back to an earlier message, through the daemon's socket", () => {
  const openedOn = async (under: string): Promise<Daemon> => {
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

  const talkedTwice = async (daemon: Daemon) => {
    const tendy = await startBuilder(daemon);
    for (const words of ["one", "two"]) {
      daemon.program.play([{ kind: "say", text: `heard ${words}` }]);
      await rpc(daemon, "tendies.say", daemon.app, {
        tendy,
        words,
        id: sayOf(words),
        goes: "now",
        files: [],
        pointed: [],
      });
      await until(
        () => rowsOf(daemon, tendy),
        (seen) =>
          seen.some(
            (row) => row.kind === "agent" && row.words === `heard ${words}`,
          ),
      );
    }
    const page = await rpcAnswer(daemon, "tendies.transcript", daemon.app, {
      tendy,
      at: null,
    });
    return {
      tendy,
      second: page.rows.find(
        (one) => one.row.kind === "person" && one.row.words === "two",
      )!.n,
    };
  };

  test("the call is the app's alone; the rows after the point leave every read, the message's words are the draft after a restart, and going back to a row that no longer stands is refused in words", async () => {
    const under = await scratch();
    const first = await openedOn(under);
    const { tendy, second } = await talkedTwice(first);
    const asTendy = await rpc(first, "tendies.goBack", tendyToken(first, 0), {
      tendy,
      row: second,
    });
    await until(
      () => rpcAnswer(first, "tendies.state", first.app, { tendy }),
      (state) => state.kind === "idle",
    );
    const back = (
      await rpc(first, "tendies.goBack", first.app, { tendy, row: second })
    ).body;
    const again = (
      await rpc(first, "tendies.goBack", first.app, { tendy, row: second })
    ).body;
    const sent = (await rpc(first, "tendies.sent", first.app, { tendy })).body;
    const cutRead = await rpc(first, "tendies.transcript", first.app, {
      tendy,
      at: { kind: "after", row: second - 1 },
    });
    await first.stop();
    const restarted = await openedOn(under);
    const draft = (
      await rpc(restarted, "tendies.draft", restarted.app, { tendy })
    ).body;
    const rows = await rowsOf(restarted, tendy);
    await restarted.stop();
    expect([asTendy.status, back, again, sent, draft]).toEqual([
      401,
      { kind: "done", done: { wentBack: "two", replaced: "" } },
      {
        kind: "refused",
        refusal: {
          kind: { kind: "invalid" },
          why: "That message no longer stands: the conversation already went back before it.",
        },
      },
      ["one"],
      "two",
    ]);
    expect([
      decoded(ANSWERS["tendies.transcript"].answer, cutRead.body).rows.map(
        (one) => one.row.kind,
      ),
      rows.map((row) => row.kind),
    ]).toEqual([["wentBack"], ["person", "agent", "wentBack"]]);
  });
});

describe("the person changes a Tendy's role and gives it a new parent, through the daemon's socket", () => {
  const NOTICE =
    "The person changed your role from builder to fixer. Your tools and skills are now the fixer's.";

  const movingCode = async (): Promise<string> => {
    const code = await postCode(POST_TOOL);
    await writeFile(`${code}/toolkits/keep.ts`, KEEP_TOOL);
    await writeFile(`${code}/roles/aide.ts`, plainRole("aide", []));
    await writeFile(
      `${code}/roles/noter.ts`,
      plainRole("noter", ["keep.note"]),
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

  const helperIn = async (daemon: Daemon, home: TendyId): Promise<TendyId> => {
    const lead = await startUnder(daemon, "noter", home);
    await rpc(daemon, "settings.write", daemon.app, {
      tendy: lead,
      id: "gate.safety",
      path: [],
      value: "reviewing",
    });
    const token = tendyToken(daemon, daemon.program.launches().length - 1);
    const body = await rpcAnswer(daemon, "tools.call", token, {
      call: "keep.note",
      input: { act: "start" },
    });
    return startedBy(
      JSON.parse(doneWith(body, "checked", list(text))[0]!) as Answer,
    )!;
  };

  const whyOf = (body: Json): readonly string[] => {
    const answer = decoded(answerCodec, body);
    return answer.kind === "refused"
      ? [answer.refusal.kind.kind, answer.refusal.why]
      : [answer.kind];
  };

  const agentSaid =
    (words: string) =>
    (rows: readonly TranscriptRow[]): boolean =>
      rows.some((row) => row.kind === "agent" && row.words === words);

  test("a Builder becomes a Fixer: the list and the data stream wear fixer, the Tendy it started still names it, its next words launch the Fixer's program continuing its conversation told once of the change, it calls what the Fixer picks and not what only the Builder picks; refusals come in their words; and the role stands after a restart", async () => {
    const code = await movingCode();
    const under = await scratch();
    const first = await openedAt(code, under);
    const home = await homeOf(first);
    const tendy = await startUnder(first, "builder", home);
    first.program.play([{ kind: "say", text: "built" }]);
    await rpc(first, "tendies.say", first.app, {
      tendy,
      words: "build it",
      id: sayOf("build it"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(() => rowsOf(first, tendy), agentSaid("built"));
    const builderToken = tendyToken(first, 0);
    const child = await startUnder(first, "reviewer", tendy);
    const taken = await rpc(first, "tendies.takeRole", first.app, {
      tendy,
      role: "fixer",
    });
    const listed = (await linesOf(first)).find((one) => one.id === tendy);
    const { data } = await firstData(first);
    const ended = await rpc(first, "tools.call", builderToken, {
      call: "shelf.peek",
      input: {},
    });
    first.program.play([{ kind: "say", text: "fixing" }]);
    await rpc(first, "tendies.say", first.app, {
      tendy,
      words: "fix it",
      id: sayOf("fix it"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(() => rowsOf(first, tendy), agentSaid("fixing"));
    first.program.play([{ kind: "say", text: "still fixing" }]);
    await rpc(first, "tendies.say", first.app, {
      tendy,
      words: "and more",
      id: sayOf("and more"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(() => rowsOf(first, tendy), agentSaid("still fixing"));
    const plans = first.program.launches();
    const fixerToken = tendyToken(first, 2);
    const put = await rpc(first, "tools.call", fixerToken, {
      call: "shelf.put",
      input: { item: "jam" },
    });
    const count = await rpc(first, "tools.call", fixerToken, {
      call: "shelf.count",
      input: {},
    });
    const helper = await helperIn(first, home);
    const refusals = [
      await rpc(first, "tendies.takeRole", first.app, {
        tendy: home,
        role: "fixer",
      }),
      await rpc(first, "tendies.takeRole", first.app, {
        tendy: helper,
        role: "fixer",
      }),
      await rpc(first, "tendies.takeRole", first.app, {
        tendy,
        role: "safety",
      }),
    ].map((one) => whyOf(one.body));
    const byTendy = await rpc(first, "tendies.takeRole", fixerToken, {
      tendy,
      role: "builder",
    });
    const [own, helperName] = [
      await nameOn(first, tendy),
      await nameOn(first, helper),
    ];
    const children = (await linesOf(first))
      .filter((one) => one.parent === tendy)
      .map((one) => one.id);
    const delivered = first.program.deliveries().map((one) => one.text);
    await first.stop();
    const again = await openedAt(code, under);
    const kept = (await linesOf(again)).find((one) => one.id === tendy)?.role;
    await again.stop();
    expect([
      taken.body,
      listed?.role,
      data.tendies.find((one) => one.id === tendy)?.role,
      ended.status,
      children,
    ]).toEqual([
      { kind: "done", done: { role: "fixer" } },
      "fixer",
      "fixer",
      401,
      [child],
    ]);
    expect([
      plans.length,
      plans[2]!.skills.map((skill) => String(skill.name)),
      plans[2]!.resume?.kind as string | undefined,
    ]).toEqual([3, ["fixing"], "continue"]);
    expect([
      delivered.filter((text) => text.includes("changed your role")),
      delivered.slice(-2),
    ]).toEqual([[`${NOTICE}\n\nfix it`], [`${NOTICE}\n\nfix it`, "and more"]]);
    expect([
      (put.body as { refusal: { kind: { kind: string } } }).refusal.kind.kind,
      count.body,
    ]).toEqual(["denied", { kind: "done", done: { count: 0 } }]);
    expect(refusals).toEqual([
      ["denied", "Home's Tendy is the Gardener and stays it"],
      [
        "denied",
        `${helperName} is a helper of keep and keeps the role keep started it in`,
      ],
      [
        "unknown",
        `no role is called safety: ${own} can take builder, fixer, gardener, noter, poster or reviewer`,
      ],
    ]);
    expect([byTendy.status, kept as string | undefined]).toEqual([
      401,
      "fixer",
    ]);
  });

  test("the data stream carries a move while it waits on its Gardeners: a held stream is sent it when it is asked, and sent it gone once both agree", async () => {
    const code = await movingCode();
    const under = await scratch();
    const daemon = await openedAt(code, under);
    const home = await homeOf(daemon);
    const left = await startUnder(daemon, "builder", home);
    const garden = await startUnder(daemon, "builder", home);
    const tendy = await startUnder(daemon, "poster", left);
    const stream = await dataLines(daemon);
    const next = async (): Promise<Json> =>
      JSON.parse(await stream.next()) as Json;
    type Changed = {
      readonly parts?: readonly {
        readonly part: string;
        readonly length: number;
        readonly items: readonly { readonly item: MoveWaiting }[];
      }[];
    };
    const movesSent = async (): Promise<{
      readonly length: number;
      readonly items: readonly { readonly item: MoveWaiting }[];
    }> =>
      ((await next()) as Changed).parts?.find((one) => one.part === "moves") ??
      movesSent();
    const whole = (await next()) as { readonly data: Data };
    await rpc(daemon, "tendies.move", daemon.app, {
      tendy,
      parent: garden,
      why: "the work moves",
    });
    const asked = await movesSent();
    await rpc(daemon, "tendies.answerMove", daemon.app, {
      tendy,
      head: left,
      answer: "agree",
      words: "",
    });
    await rpc(daemon, "tendies.answerMove", daemon.app, {
      tendy,
      head: garden,
      answer: "agree",
      words: "",
    });
    const gone = await until(movesSent, (sent) => sent.length === 0);
    await stream.close();
    await daemon.stop();
    expect(whole.data.moves).toEqual([]);
    expect(
      asked.items.map(({ item }) => [
        item.tendy,
        item.from,
        item.to,
        item.why,
        item.waiting,
      ]),
    ).toEqual([[tendy, left, garden, "the work moves", [left, garden]]]);
    expect(gone.length).toBe(0);
  });

  test("a Tendy given a new parent shows under it with the Tendies it started; it reads a setting and gate.safety chosen at its new garden, no longer the garden it left; refusals come in their words; and the parent stands after a restart", async () => {
    const code = await movingCode();
    const under = await scratch();
    const first = await openedAt(code, under);
    const home = await homeOf(first);
    const left = await startUnder(first, "builder", home);
    const garden = await startUnder(first, "builder", home);
    const tendy = await startUnder(first, "poster", left);
    const token = tendyToken(first, 2);
    const child = await startUnder(first, "builder", tendy);
    await rpc(first, "settings.write", first.app, {
      tendy: garden,
      id: "post.colour",
      path: [],
      value: "blue",
    });
    await rpc(first, "settings.write", first.app, {
      tendy: garden,
      id: "gate.safety",
      path: [],
      value: "reviewing",
    });
    const colour = async (): Promise<Json> =>
      (
        await rpc(first, "tools.call", token, {
          call: "post.colour",
          input: {},
        })
      ).body;
    const judged = async (): Promise<string> =>
      (
        (
          await rpc(first, "gate.judge", token, {
            tool: "Bash",
            input: { command: "ls" },
            call: "command",
            subject: "ls",
            cwd: first.under,
          })
        ).body as { kind: string }
      ).kind;
    const before = { colour: await colour(), judged: await judged() };
    const moved = await movedAgreed(first, tendy, left, garden);
    const lines = (await linesOf(first)).map((one) => [one.id, one.parent]);
    const after = { colour: await colour(), judged: await judged() };
    const helper = await helperIn(first, home);
    const refusals = [
      await rpc(first, "tendies.move", first.app, {
        tendy,
        parent: child,
        why: "the work moves",
      }),
      await rpc(first, "tendies.move", first.app, {
        tendy,
        parent: helper,
        why: "the work moves",
      }),
      await rpc(first, "tendies.move", first.app, {
        tendy: home,
        parent: garden,
        why: "the work moves",
      }),
    ].map((one) => whyOf(one.body));
    const byTendy = await rpc(first, "tendies.move", token, {
      tendy,
      parent: home,
      why: "the work moves",
    });
    const [own, childName, helperName] = [
      await nameOn(first, tendy),
      await nameOn(first, child),
      await nameOn(first, helper),
    ];
    await first.stop();
    const again = await openedAt(code, under);
    const kept = (await linesOf(again)).find((one) => one.id === tendy)?.parent;
    await again.stop();
    expect(moved).toEqual({ kind: "done", done: { move: "landed" } });
    expect(lines.filter(([id]) => id === tendy || id === child)).toEqual([
      [child, tendy],
      [tendy, garden],
    ]);
    expect([before, after]).toEqual([
      { colour: { kind: "done", done: { colour: "grey" } }, judged: "allow" },
      { colour: { kind: "done", done: { colour: "blue" } }, judged: "refuse" },
    ]);
    expect(refusals).toEqual([
      [
        "invalid",
        `${childName} grows inside ${own}'s garden: give ${own} Home or a Tendy outside its own garden`,
      ],
      [
        "invalid",
        `${helperName} is a helper of keep, and a helper has no Tendies under it: give ${own} Home or a Tendy outside its own garden`,
      ],
      ["denied", "Home's Tendy grows in no garden: Home is the root garden"],
    ]);
    expect([byTendy.status, kept]).toEqual([401, garden]);
  });
});

describe("the archive of ended Tendies, through the daemon's socket", () => {
  const openedOn = async (under: string): Promise<Daemon> => {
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

  const archivedOn = async (daemon: Daemon): Promise<readonly ArchivedLine[]> =>
    await rpcAnswer(daemon, "tendies.archived", daemon.app, {});

  test("the app ends a Tendy with a why and tendies.archived holds it with that why and the app's person as ender; a Tendy's credential is refused the list; its transcript still reads; and the list is the same after a restart", async () => {
    const under = await scratch();
    const first = await openedOn(under);
    const home = await homeOf(first);
    const tendy = await startBuilder(first);
    const other = await startBuilder(first);
    const name = await nameOn(first, tendy);
    await rpc(first, "tendies.say", first.app, {
      tendy,
      words: "put the jam on the shelf",
      id: sayOf("put the jam on the shelf"),
      goes: "now",
      files: [],
      pointed: [],
    });
    const said = await until(
      () => rowsOf(first, tendy),
      (rows) => rows.some((row) => row.kind === "person"),
    );
    const ended = await rpc(first, "tendies.end", first.app, {
      tendy,
      why: "Archived from its row's menu.",
    });
    const listed = await archivedOn(first);
    const asTendy = await rpc(
      first,
      "tendies.archived",
      tendyToken(first, 1),
      {},
    );
    const rows = await rowsOf(first, tendy);
    await first.stop();
    const again = await openedOn(under);
    const kept = await archivedOn(again);
    const rowsAgain = await rowsOf(again, tendy);
    await again.stop();
    expect([
      ended.body,
      listed.map((one) => [
        one.id,
        one.name,
        one.role,
        one.parent,
        one.endedBy,
        one.why,
        one.kept,
      ]),
    ]).toEqual([
      { kind: "done", done: { ended: tendy } },
      [
        [
          tendy,
          name,
          "builder",
          home,
          { kind: "person" },
          "Archived from its row's menu.",
          true,
        ],
      ],
    ]);
    expect([asTendy.status, rows, kept, rowsAgain]).toEqual([
      401,
      said,
      listed,
      said,
    ]);
    expect(other).not.toBe(tendy);
  });
});

describe("the palette's history, kept by the daemon the page talks to", () => {
  const openedOn = async (under: string): Promise<Daemon> => {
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

  test("a run the person records reads back as Recent, the same after a restart; a Tendy's credential is refused both calls; a row past its bound is refused", async () => {
    const under = await scratch();
    const first = await openedOn(under);
    await startBuilder(first);
    const empty = await rpc(first, "palette.history", first.app, {});
    const recorded = await rpc(first, "palette.record", first.app, {
      row: "tendy-t-fern",
      query: "fern",
    });
    const read = (await rpc(first, "palette.history", first.app, {}))
      .body as PaletteHistory;
    const asTendy = [
      await rpc(first, "palette.history", tendyToken(first, 0), {}),
      await rpc(first, "palette.record", tendyToken(first, 0), {
        row: "archive",
        query: "",
      }),
    ];
    const tooLong = await rpc(first, "palette.record", first.app, {
      row: "x".repeat(401),
      query: "",
    });
    await first.stop();
    const again = await openedOn(under);
    const kept = (await rpc(again, "palette.history", again.app, {})).body;
    await again.stop();
    expect([empty.body, recorded.body]).toEqual([
      { rows: [], picks: [] },
      { recorded: "tendy-t-fern" },
    ]);
    expect([
      read.rows.map((one) => one.row),
      read.picks.map((one) => [one.query, one.row]),
    ]).toEqual([["tendy-t-fern"], [["fern", "tendy-t-fern"]]]);
    expect([asTendy.map((one) => one.status), tooLong.status, kept]).toEqual([
      [401, 401],
      400,
      read,
    ]);
  });
});

describe("restoring and forgetting an ended Tendy, through the daemon's socket", () => {
  const openedOn = async (under: string): Promise<Daemon> => {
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
  const archivedOn = async (daemon: Daemon): Promise<readonly string[]> =>
    (await rpcAnswer(daemon, "tendies.archived", daemon.app, {})).map(
      (one) => one.id,
    );
  const parentOn = async (
    daemon: Daemon,
    tendy: TendyId,
  ): Promise<string | null | undefined> =>
    (await linesOf(daemon)).find((one) => one.id === tendy)?.parent;
  const answered = (body: Json): readonly string[] => {
    const answer = decoded(answerCodec, body);
    return answer.kind === "refused"
      ? [answer.refusal.kind.kind, answer.refusal.why]
      : [answer.kind];
  };

  test("a Tendy with a conversation is ended and restored: it is under its parent and not in the archive, the pulse moves, its next words launch resuming its conversation, a Tendy's credential is refused both verbs, and it stands after a restart", async () => {
    const under = await scratch();
    const first = await openedOn(under);
    const home = await homeOf(first);
    const tendy = await startBuilder(first);
    await startBuilder(first);
    const before = (await firstData(first)).sequence;
    await rpc(first, "tendies.say", first.app, {
      tendy,
      words: "put the jam on the shelf",
      id: sayOf("put the jam on the shelf"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      () => rowsOf(first, tendy),
      (rows) => rows.some((row) => row.kind === "person"),
    );
    await rpc(first, "tendies.end", first.app, {
      tendy,
      why: "Archived from its row's menu.",
    });
    const asTendy = [
      await rpc(first, "tendies.restore", tendyToken(first, 1), { tendy }),
      await rpc(first, "tendies.forget", tendyToken(first, 1), { tendy }),
    ].map((one) => one.status);
    const restored = await rpc(first, "tendies.restore", first.app, { tendy });
    const placed = [
      await parentOn(first, tendy),
      await archivedOn(first),
      (await firstData(first)).sequence > before,
    ];
    const launches = first.program.launches().length;
    await rpc(first, "tendies.say", first.app, {
      tendy,
      words: "is the jam still there?",
      id: sayOf("is the jam still there?"),
      goes: "now",
      files: [],
      pointed: [],
    });
    const resumed = first.program
      .launches()
      .slice(launches)
      .map((plan) => plan.resume?.kind ?? null);
    await first.stop();
    const again = await openedOn(under);
    const kept = [await parentOn(again, tendy), await archivedOn(again)];
    await again.stop();
    expect([restored.body, placed, resumed, asTendy, kept]).toEqual([
      { kind: "done", done: { restored: tendy } },
      [home, [], true],
      ["continue"],
      [401, 401],
      [home, []],
    ]);
  });

  test("a child whose parent ended is refused until the parent is restored, then comes back under it", async () => {
    const daemon = await openedOn(await scratch());
    const lead = await startBuilder(daemon);
    const child = await startOn(daemon, lead, "local", "yolo");
    await rpc(daemon, "tendies.end", daemon.app, { tendy: child, why: "done" });
    await rpc(daemon, "tendies.end", daemon.app, { tendy: lead, why: "done" });
    const leadName = (
      await rpcAnswer(daemon, "tendies.archived", daemon.app, {})
    ).find((one) => one.id === lead)!.name;
    const early = await rpc(daemon, "tendies.restore", daemon.app, {
      tendy: child,
    });
    const parent = await rpc(daemon, "tendies.restore", daemon.app, {
      tendy: lead,
    });
    const late = await rpc(daemon, "tendies.restore", daemon.app, {
      tendy: child,
    });
    const under = await parentOn(daemon, child);
    await daemon.stop();
    expect([
      answered(early.body)[0],
      answered(early.body)[1]?.endsWith(
        `grew in ${leadName}, which has ended: restore ${leadName} first`,
      ),
      answered(parent.body),
      answered(late.body),
      under,
    ]).toEqual(["invalid", true, ["done"], ["done"], lead]);
  });

  test("a Tendy's draft is kept by its daemon across a restart, refused over 16 KiB, read as what the person sent newest last, and gone when the Tendy is forgotten", async () => {
    const under = await scratch();
    const first = await openedOn(under);
    const tendy = await startBuilder(first);
    const kept = (
      await rpc(first, "tendies.keepDraft", first.app, {
        tendy,
        draft: "then the honey",
      })
    ).body;
    const tooLarge = await rpc(first, "tendies.keepDraft", first.app, {
      tendy,
      draft: "x".repeat(DRAFT_BYTES + 1),
    });
    const nobody = await rpc(first, "tendies.draft", first.app, {
      tendy: TendyId.spelled("t-nobody"),
    });
    await rpc(first, "tendies.say", first.app, {
      tendy,
      words: "put the jam on the shelf",
      id: sayOf("put the jam on the shelf"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      () => rowsOf(first, tendy),
      (rows) => rows.some((row) => row.kind === "person"),
    );
    await first.stop();
    const again = await openedOn(under);
    const draft = (await rpc(again, "tendies.draft", again.app, { tendy }))
      .body;
    const sent = (await rpc(again, "tendies.sent", again.app, { tendy })).body;
    await rpc(again, "tendies.end", again.app, { tendy, why: "done" });
    await rpc(again, "tendies.forget", again.app, { tendy });
    const forgotten = await rpc(again, "tendies.draft", again.app, { tendy });
    await again.stop();
    expect([
      kept,
      tooLarge.status,
      decoded(errorFrame, tooLarge.body).error.why.includes(DRAFT_TOO_LARGE),
      nobody.status,
    ]).toEqual([{ kept: tendy }, 400, true, 404]);
    expect([draft, sent, forgotten.status]).toEqual([
      "then the honey",
      ["put the jam on the shelf"],
      404,
    ]);
  });

  test("a forgotten Tendy leaves the archive, its transcript reads as unknown and its name can be taken by a rename, and so after a restart", async () => {
    const under = await scratch();
    const first = await openedOn(under);
    const tendy = await startBuilder(first);
    const other = await startBuilder(first);
    const name = await nameOn(first, tendy);
    await rpc(first, "tendies.say", first.app, {
      tendy,
      words: "put the jam on the shelf",
      id: sayOf("put the jam on the shelf"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      () => rowsOf(first, tendy),
      (rows) => rows.some((row) => row.kind === "person"),
    );
    await rpc(first, "tendies.end", first.app, { tendy, why: "done" });
    const forgotten = await rpc(first, "tendies.forget", first.app, { tendy });
    const transcript = await rpc(first, "tendies.transcript", first.app, {
      tendy,
      at: null,
    });
    const renamed = await rpc(first, "tendies.rename", first.app, {
      tendy: other,
      name,
    });
    const listed = await archivedOn(first);
    await first.stop();
    const again = await openedOn(under);
    const kept = [
      await archivedOn(again),
      (await rpc(again, "tendies.transcript", again.app, { tendy, at: null }))
        .status,
      await nameOn(again, other),
    ];
    await again.stop();
    expect([
      forgotten.body,
      transcript.status,
      renamed.body,
      listed,
      kept,
    ]).toEqual([
      { kind: "done", done: { forgotten: tendy } },
      404,
      { kind: "done", done: { name } },
      [],
      [[], 404, name],
    ]);
  });
});

describe("the composed daemon keeps a board per Tendy, changed by the person proposing and locking", () => {
  const openedOn = async (under: string): Promise<Daemon> => {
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
  const HOME_BOARD = { kind: "home" } as const;
  const alwaysRunning: Region = {
    id: "running",
    title: "Always running",
    component: "always-running",
    source: { name: "garden.running", params: {} },
  };
  const pantry: Region = {
    id: "pantry",
    title: "Pantry",
    component: "bound-list",
    source: { name: "pantry.stocked", params: {} },
  };
  const boardOn = (data: Data, tendy: TendyId): GardenBoard =>
    data.tendies.find((one) => one.id === tendy)!.board;
  const proposed = async (
    daemon: Daemon,
    board: Json,
    region: Region,
  ): Promise<string> => {
    const answer = await rpcAnswer(daemon, "boards.propose", daemon.app, {
      board,
      edit: { kind: "add", region: region },
    });
    if (answer.kind !== "proposed") throw new Error(answer.reasons.join(" "));
    return answer.proposal;
  };
  const stream = async (daemon: Daemon) => {
    const stream = await dataLines(daemon);
    const read = dataReader();
    const next = async (): Promise<{
      readonly sequence: number;
      readonly data: Data;
    }> => framed(read, await stream.next());
    return { next, close: stream.close };
  };

  test("the app proposes a region on Home's board and the data shows it waiting; lock writes it into the template and a data frame follows with no new request", async () => {
    const daemon = await openedOn(await scratch());
    const home = await homeOf(daemon);
    const frames = await stream(daemon);
    const first = await frames.next();
    const proposal = await proposed(daemon, HOME_BOARD, alwaysRunning);
    const waiting = await frames.next();
    const locked = await rpc(daemon, "boards.lock", daemon.app, {
      board: HOME_BOARD,
    });
    const after = await frames.next();
    await frames.close();
    await daemon.stop();
    expect(boardOn(first.data, home).proposals).toEqual([]);
    expect(boardOn(waiting.data, home).proposals.map((one) => one.id)).toEqual([
      proposal,
    ]);
    expect(
      boardOn(waiting.data, home).template.regions.map((one) => one.id),
    ).toEqual(["gardens", "asks", "looks"]);
    expect(locked.body).toEqual({ kind: "changed" });
    expect(after.sequence).toBeGreaterThan(waiting.sequence);
    expect(boardOn(after.data, home).template.regions).toContainEqual(
      alwaysRunning,
    );
    expect(boardOn(after.data, home).proposals).toEqual([]);
  });

  test("a region bound to what a tool some role picks publishes is proposed; a drop of a gone proposal is refused; discard leaves the template", async () => {
    const daemon = await openedOn(await scratch());
    const home = await homeOf(daemon);
    const first = await proposed(daemon, HOME_BOARD, pantry);
    await rpc(daemon, "boards.lock", daemon.app, { board: HOME_BOARD });
    const gone = await rpc(daemon, "boards.drop", daemon.app, {
      board: HOME_BOARD,
      proposal: first,
    });
    await proposed(daemon, HOME_BOARD, alwaysRunning);
    const discarded = await rpc(daemon, "boards.discard", daemon.app, {
      board: HOME_BOARD,
    });
    const board = boardOn((await firstData(daemon)).data, home);
    await daemon.stop();
    expect(gone.body).toEqual({
      kind: "refused",
      reasons: ["That proposal is no longer waiting on this board."],
    });
    expect(discarded.body).toEqual({ kind: "changed" });
    expect([
      board.template.regions.map((one) => one.id),
      board.proposals,
    ]).toEqual([["gardens", "asks", "looks", "pantry"], []]);
  });

  test("Again on a source a board shows is the person's: read a moment ago it answers when, a source the board does not show is refused in words, and a Tendy's credential is refused", async () => {
    const daemon = await openedOn(await scratch());
    await proposed(daemon, HOME_BOARD, pantry);
    await rpc(daemon, "boards.lock", daemon.app, { board: HOME_BOARD });
    const name = await nameOn(daemon, await homeOf(daemon));
    await startBuilder(daemon);
    const soon = await rpc(daemon, "boards.again", daemon.app, {
      board: HOME_BOARD,
      source: { name: "pantry.stocked", params: {} },
    });
    const unshown = await rpc(daemon, "boards.again", daemon.app, {
      board: HOME_BOARD,
      source: { name: "pantry.other", params: {} },
    });
    const byTendy = await rpc(daemon, "boards.again", tendyToken(daemon, 0), {
      board: HOME_BOARD,
      source: { name: "pantry.stocked", params: {} },
    });
    await daemon.stop();
    expect([
      soon.status,
      (soon.body as { readonly kind: string }).kind,
      unshown.body,
      byTendy.status,
    ]).toEqual([
      200,
      "soon",
      {
        kind: "refused",
        words: `pantry.other is on no region of ${name}'s board, so there is nothing to read again`,
      },
      401,
    ]);
  });

  test("words a garden's toolkits say more about are found in what the app shows: a jar the pantry knows is a chip, one it does not stays plain, a garden no longer listed finds none, and a Tendy's credential is refused", async () => {
    const daemon = await openedOn(await scratch());
    const home = await homeOf(daemon);
    await startBuilder(daemon);
    const texts = ["take jar-1 and jar-9", "jar-1 again"];
    const found = await rpc(daemon, "words.find", daemon.app, {
      garden: home,
      texts,
    });
    const gone = await rpc(daemon, "words.find", daemon.app, {
      garden: "t-gone",
      texts,
    });
    const byTendy = await rpc(daemon, "words.find", tendyToken(daemon, 0), {
      garden: home,
      texts,
    });
    await daemon.stop();
    expect([found.body, gone.body, byTendy.status]).toEqual([
      {
        found: [
          {
            said: "jar-1",
            chip: { words: "on the shelf", tone: "ok" },
            card: 'root = Stack("stack", [Title("jar-1")])',
            url: null,
          },
        ],
        plain: ["jar-9"],
      },
      { found: [], plain: [] },
      401,
    ]);
  });

  test("only the app can open a live card and run its exact current offer in that garden", async () => {
    const daemon = await openedOn(await scratch());
    try {
      const garden = await homeOf(daemon);
      await startBuilder(daemon);
      const asked = { garden, said: "jar-1" };
      const opened = await rpc(daemon, "words.open", daemon.app, asked);
      expect(opened.body).toMatchObject({
        kind: "card",
        detail: { title: "Jar of jam" },
      });
      const { actions } = (opened.body as { detail: WordCard }).detail;
      expect(actions).toEqual([
        {
          label: "Take jar",
          confirm: "Take a jar?",
          prompt: null,
          id: expect.stringMatching(/^[0-9a-f]{64}$/),
        },
      ]);
      const press = { ...asked, id: actions[0]!.id, body: null };
      expect(
        (await rpc(daemon, "words.open", tendyToken(daemon, 0), asked)).status,
      ).toBe(401);
      expect(
        (await rpc(daemon, "words.press", tendyToken(daemon, 0), press)).status,
      ).toBe(401);
      expect(
        (
          await rpc(daemon, "words.press", daemon.app, {
            ...press,
            tool: "pantry.take",
          })
        ).status,
      ).toBe(400);
      for (const change of [
        { id: "0".repeat(64) },
        { said: "jar-2" },
        { garden: "t-gone" },
        { body: "unexpected" },
      ]) {
        expect(
          (
            await rpc(daemon, "words.press", daemon.app, {
              ...press,
              ...change,
            })
          ).body,
        ).toMatchObject({ kind: "refused" });
      }
      expect(
        (
          await rpc(daemon, "words.open", daemon.app, {
            garden,
            said: "not jar-1",
          })
        ).body,
      ).toEqual({ kind: "plain" });
      expect(
        (await rpc(daemon, "words.press", daemon.app, press)).body,
      ).toMatchObject({ kind: "done" });
    } finally {
      await daemon.stop();
    }
  });

  test("a toolkit carried by one child offers words in its garden and above until it is dropped", async () => {
    const code = await scratch();
    await cp(ACCEPTANCE, code, { recursive: true });
    const role = `${code}/roles/gardener.ts`;
    await writeFile(
      role,
      (await readFile(role, "utf8")).replace('"pantry.take",', ""),
    );
    const daemon = await startedOn(
      helperStandIn(realWorld()),
      code,
      (under) => realBuild(`${under}/builds`, SDK),
      NONE,
      "yolo",
    );
    try {
      const garden = await homeOf(daemon);
      const child = await startBuilder(daemon);
      const sibling = await startBuilder(daemon);
      const carry = (value: Json) =>
        rpcAnswer(daemon, "settings.write", daemon.app, {
          tendy: child,
          id: "roles.carry",
          path: [],
          value,
        });
      const find = (garden: TendyId) =>
        rpcAnswer(daemon, "words.find", daemon.app, {
          garden,
          texts: ["jar-1"],
        });
      const asked = { garden, said: "jar-1" };
      const open = () => rpcAnswer(daemon, "words.open", daemon.app, asked);
      const none = { found: [], plain: [] };
      expect(await find(garden)).toEqual(none);
      expect((await carry([{ role: "builder", toolkit: "pantry" }])).kind).toBe(
        "done",
      );
      for (const here of [child, garden])
        expect((await find(here)).found.map((one) => one.said)).toEqual([
          "jar-1",
        ]);
      expect(await find(sibling)).toEqual(none);
      const opened = await open();
      if (opened.kind !== "card") throw new Error("no jar card");
      const id = opened.detail.actions[0]!.id;
      expect((await carry([])).kind).toBe("done");
      expect(await find(garden)).toEqual(none);
      expect(await open()).toEqual({ kind: "plain" });
      expect(
        await rpcAnswer(daemon, "words.press", daemon.app, {
          ...asked,
          id,
          body: null,
        }),
      ).toMatchObject({ kind: "refused", refusal: { kind: { kind: "gone" } } });
    } finally {
      await daemon.stop();
    }
  });

  test("a long transcript also resolves references after its first forty distinct matches", async () => {
    const daemon = await openedOn(await scratch());
    try {
      const garden = await homeOf(daemon);
      await startBuilder(daemon);
      const texts = [
        ...Array.from({ length: 42 }, (_, i) => `jar-${10 + i}`),
        "jar-1",
      ];
      const read = await rpc(daemon, "words.find", daemon.app, {
        garden,
        texts,
      });
      expect(read.body).toMatchObject({ found: [{ said: "jar-1" }] });
    } finally {
      await daemon.stop();
    }
  });

  test("a Tendy's credential is refused each of the four, and the board is left as it was", async () => {
    const daemon = await openedOn(await scratch());
    const home = await homeOf(daemon);
    await startBuilder(daemon);
    const token = tendyToken(daemon, 0);
    const statuses = [
      (
        await rpc(daemon, "boards.propose", token, {
          board: HOME_BOARD,
          edit: { kind: "add", region: alwaysRunning },
        })
      ).status,
      (
        await rpc(daemon, "boards.drop", token, {
          board: HOME_BOARD,
          proposal: "proposal-1",
        })
      ).status,
      (await rpc(daemon, "boards.discard", token, { board: HOME_BOARD }))
        .status,
      (await rpc(daemon, "boards.lock", token, { board: HOME_BOARD })).status,
    ];
    const board = boardOn((await firstData(daemon)).data, home);
    await daemon.stop();
    expect(statuses).toEqual([401, 401, 401, 401]);
    expect(board.proposals).toEqual([]);
  });

  test("a Tendy's own board changes the same way, Home's subject naming Home's Tendy is Home's board, and the settings page has none", async () => {
    const daemon = await openedOn(await scratch());
    const home = await homeOf(daemon);
    const builder = await startBuilder(daemon);
    await proposed(daemon, { kind: "tendy", tendy: builder }, alwaysRunning);
    await rpc(daemon, "boards.lock", daemon.app, {
      board: { kind: "tendy", tendy: builder },
    });
    await proposed(daemon, { kind: "tendy", tendy: home }, alwaysRunning);
    await rpc(daemon, "boards.lock", daemon.app, { board: HOME_BOARD });
    const settings = await rpc(daemon, "boards.lock", daemon.app, {
      board: { kind: "settings" },
    });
    const { data } = await firstData(daemon);
    await daemon.stop();
    expect(
      boardOn(data, builder).template.regions.map((one) => one.id),
    ).toEqual(["canvas", "asks", "looks", "conversation", "running"]);
    expect(boardOn(data, home).template.regions.map((one) => one.id)).toEqual([
      "gardens",
      "asks",
      "looks",
      "running",
    ]);
    expect(settings.body).toEqual({
      kind: "refused",
      reasons: [
        "The settings page has no board to change: a board is Home's or a Tendy's.",
      ],
    });
  });

  test("the board stands after the daemon is stopped and opened again", async () => {
    const under = await scratch();
    const first = await openedOn(under);
    const home = await homeOf(first);
    await proposed(first, HOME_BOARD, alwaysRunning);
    await rpc(first, "boards.lock", first.app, { board: HOME_BOARD });
    const waiting = await proposed(first, HOME_BOARD, pantry);
    await first.stop();
    const again = await openedOn(under);
    const board = boardOn((await firstData(again)).data, home);
    await again.stop();
    expect(board.template.regions).toContainEqual(alwaysRunning);
    expect(board.proposals.map((one) => one.id)).toEqual([waiting]);
  });

  test("an ended Tendy's board is refused by name, comes back with its restore, and is gone once it is forgotten", async () => {
    const daemon = await openedOn(await scratch());
    const builder = await startBuilder(daemon);
    await proposed(daemon, { kind: "tendy", tendy: builder }, alwaysRunning);
    await rpc(daemon, "boards.lock", daemon.app, {
      board: { kind: "tendy", tendy: builder },
    });
    const name = (await firstData(daemon)).data.tendies.find(
      (one) => one.id === builder,
    )!.name;
    await rpc(daemon, "tendies.end", daemon.app, {
      tendy: builder,
      why: "done",
    });
    const ended = await rpc(daemon, "boards.lock", daemon.app, {
      board: { kind: "tendy", tendy: builder },
    });
    await rpc(daemon, "tendies.restore", daemon.app, { tendy: builder });
    const restored = boardOn(
      (await firstData(daemon)).data,
      builder,
    ).template.regions.map((one) => one.id);
    await rpc(daemon, "tendies.end", daemon.app, {
      tendy: builder,
      why: "done again",
    });
    const forgotten = await rpc(daemon, "tendies.forget", daemon.app, {
      tendy: builder,
    });
    const unknown = await rpc(daemon, "boards.lock", daemon.app, {
      board: { kind: "tendy", tendy: builder },
    });
    await daemon.stop();
    const opened = await openWriter(
      realWorld(),
      `${daemon.under}/state`,
      "the compose test, reading",
    );
    if (opened.kind !== "opened") throw new Error(opened.kind);
    const part = opened.writer.doc().part(partKey(["boards", builder]));
    await opened.writer.close();
    expect(ended.body).toEqual({
      kind: "refused",
      reasons: [
        `${name} has ended, so its board is not changed: restore ${name} first.`,
      ],
    });
    expect(restored).toEqual([
      "canvas",
      "asks",
      "looks",
      "conversation",
      "running",
    ]);
    expect(kindOfBody(forgotten.body)).toBe("done");
    expect(unknown.body).toEqual({
      kind: "refused",
      reasons: [
        `No Tendy ${builder} is kept here, so it has no board to change.`,
      ],
    });
    expect(part).toBeNull();
  });
});

describe("the composed daemon runs the schedules of the tools its roles pick", () => {
  type Stocked = {
    readonly from: string;
    readonly groups: readonly Json[];
    readonly items: readonly Json[];
  };
  const stocked = struct<Stocked>({
    from: text,
    groups: list(json),
    items: list(json),
  });
  const NO_JARS = {
    from: "pantry",
    groups: [{ name: "pantry", waits: false }],
    items: [],
  };

  const STOCKED = "pantry.stocked";
  const HOUR_MS = 3_600_000;
  const MINUTE_MS = 60_000;

  const onManualClock = async (): Promise<
    Daemon & { readonly clock: ManualClock }
  > => {
    const under = await scratch();
    const clock = manualClock(FAKE_START);
    const world = { ...helperStandIn(realWorld()), clock };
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
    const app = new TextDecoder().decode(
      await world.files.read(composed.credential),
    );
    return automationsOn(
      await yolo({
        under,
        socket: composed.socket,
        app,
        program,
        clock,
        stop: () => runtime.dispose(),
      }),
    );
  };

  const PANTRY: Region = {
    id: "pantry",
    title: "Pantry",
    component: "bound-list",
    source: { name: STOCKED, params: {} },
  };

  const shownOnHome = async (daemon: Daemon): Promise<void> => {
    const board = { kind: "home" };
    await rpc(daemon, "boards.propose", daemon.app, {
      board,
      edit: { kind: "add", region: PANTRY },
    });
    await rpc(daemon, "boards.lock", daemon.app, { board });
  };

  const readOnHome = (data: Data): Json | null => {
    const read = data.tendies
      .find((one) => one.parent === null)
      ?.readings?.find((one) => one.source.name === STOCKED)?.read;
    return read?.kind === "read" ? read.value : null;
  };

  const jarsOn = async (daemon: Daemon): Promise<number | null> => {
    const line = (
      await rpcAnswer(daemon, "tools.published", daemon.app, {})
    ).find((one) => one.name === STOCKED);
    return line === undefined
      ? null
      : decoded(stocked, line.value).items.length;
  };

  test("what a picked tool publishes is read when the daemon starts: tools.published answers it to the app, and the data carries it as Home's reading once Home's board shows it", async () => {
    const daemon = await onManualClock();
    const jars = await until(
      () => jarsOn(daemon),
      (seen) => seen !== null,
    );
    const unshown = readOnHome((await firstData(daemon)).data);
    await shownOnHome(daemon);
    const shown = readOnHome(
      (
        await until(
          () => firstData(daemon),
          (seen) => readOnHome(seen.data) !== null,
        )
      ).data,
    );
    await daemon.stop();
    expect([jars, unshown, shown]).toEqual([0, null, NO_JARS]);
  });

  test("after an hour the pantry's listener has stocked a jar with no Tendy started, and a data frame carries the new list with no new request", async () => {
    const daemon = await onManualClock();
    await until(
      () => jarsOn(daemon),
      (seen) => seen !== null,
    );
    const stream = await dataLines(daemon);
    const read = dataReader();
    const next = async (): Promise<Data> =>
      framed(read, await stream.next()).data;
    await shownOnHome(daemon);
    daemon.clock.advance(HOUR_MS);
    const jars = await until(
      async () => {
        daemon.clock.advance(MINUTE_MS);
        return jarsOn(daemon);
      },
      (seen) => seen !== null && seen > 0,
    );
    const stockedIn = (data: Data): number => {
      const value = readOnHome(data);
      return value === null ? 0 : decoded(stocked, value).items.length;
    };
    const after = await until(next, (data) => stockedIn(data) > 0);
    await stream.close();
    const launches = daemon.program.launches().length;
    await daemon.stop();
    expect(jars).toBeGreaterThan(0);
    expect(stockedIn(after)).toBeGreaterThan(0);
    expect(launches).toBe(0);
  });

  test("a daemon on a linked machine reads no published value before it hears from Home which Tendy is the root, and once it has, publishes what its own tools read as its own", async () => {
    const under = await scratch();
    const alone = await daemonOf(
      await composedAs(
        linkedAs(mintLinkCredential(realWorld()), () => {}),
        under,
        [],
      ),
      under,
    );
    const unheard = await rpcAnswer(alone, "tools.published", alone.app, {});
    await alone.stop();
    const pair = await linkedPair("yolo");
    const jars = await until(
      () => jarsOn(pair.far()),
      (seen) => seen !== null,
    );
    const lines = await rpcAnswer(
      pair.far(),
      "tools.published",
      pair.far().app,
      {},
    );
    await pair.stop();
    expect([unheard, jars]).toEqual([[], 0]);
    expect(lines.map((one) => [one.name, one.value])).toEqual([
      [STOCKED, NO_JARS],
    ]);
  });
});

describe("the composed daemon keeps what a Tendy puts on its board", () => {
  const drawingCode = async (): Promise<string> => {
    const code = await scratch();
    await cp(ACCEPTANCE, code, { recursive: true });
    await boardBeside(code);
    const builder = await readFile(`${code}/roles/builder.ts`, "utf8");
    await writeFile(
      `${code}/roles/builder.ts`,
      builder.replace(`"shelf.put"`, `"shelf.put", "board.page", "board.add"`),
    );
    const gardener = await readFile(`${code}/roles/gardener.ts`, "utf8");
    await writeFile(
      `${code}/roles/gardener.ts`,
      gardener.replace(`"pantry.take"`, `"pantry.take", "board.page"`),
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

  test("a phone is sent the board two Tendies started with once, and reads what the window reads", async () => {
    const daemon = await openedAt(await drawingCode(), await scratch());
    const home = await homeOf(daemon);
    const builders = [
      await startUnder(daemon, "builder", home),
      await startUnder(daemon, "builder", home),
    ];
    const response = await fetch(`http://tend${PACKED_DATA_STREAM}`, {
      unix: daemon.socket,
      headers: { authorization: `Bearer ${daemon.app}` },
    });
    let sent = new Uint8Array();
    for await (const piece of response.body!) {
      sent = Buffer.concat([sent, piece]);
      if (packedReader()(sent) !== null) break;
    }
    const read = JSON.parse(plainOf(sent)) as { readonly data: Data };
    const plain = await firstData(daemon);
    await daemon.stop();
    const programs = plain.data.descriptions.filter((one) =>
      builders.includes(one.tendy),
    );
    const program = JSON.stringify(programs[0]!.text).slice(1, -1);
    expect(programs.map((one) => one.text)).toEqual([
      programs[0]!.text,
      programs[0]!.text,
    ]);
    const layout = JSON.stringify(
      plain.data.tendies.find((one) => one.id === builders[0])!.board.template,
    );
    const timesSent = (text: string): number =>
      new TextDecoder().decode(sent).split(text).length - 1;
    expect([timesSent(program), timesSent(layout)]).toEqual([1, 1]);
    expect(read.data.descriptions).toEqual(plain.data.descriptions);
    expect(read.data.tendies.map((one) => one.board)).toEqual(
      plain.data.tendies.map((one) => one.board),
    );
  });

  const frames = async (daemon: Daemon) => {
    const stream = await dataLines(daemon);
    const read = dataReader();
    const next = async (): Promise<{
      readonly sequence: number;
      readonly data: Data;
      readonly line: string;
    }> => {
      const line = await stream.next();
      return { ...framed(read, line), line };
    };
    const nextPaged = async (
      revision: number,
    ): Promise<{
      readonly sequence: number;
      readonly data: Data;
      readonly line: string;
    }> => {
      let frame = await next();
      for (
        let more = 0;
        more < 20 && !frame.data.pages.some((one) => one.revision === revision);
        more += 1
      )
        frame = await next();
      return frame;
    };
    return { next, nextPaged, close: stream.close };
  };

  const paged = async (
    daemon: Daemon,
    token: string,
    region: string,
    markdown: string,
  ): Promise<Answer> =>
    await rpcAnswer(daemon, "tools.call", token, {
      call: "board.page",
      input: { region, page: "plan", body: { kind: "markdown", markdown } },
    });

  const drewPage = async (
    daemon: Daemon,
    token: string,
    region: string,
    markdown: string,
  ): Promise<void> => {
    const answer = await paged(daemon, token, region, markdown);
    expect(answer.kind === "refused" ? answer.refusal.why : "drawn").toBe(
      "drawn",
    );
  };

  const whyOf = (answer: Answer): string =>
    answer.kind === "refused" ? answer.refusal.why : answer.kind;

  const drawnOf = async (daemon: Daemon) => {
    const { data } = await firstData(daemon);
    return { drawn: data.drawn, pages: data.pages };
  };

  const PLAN = (tendy: TendyId, revision: number) => ({
    drawn: [
      {
        by: tendy,
        made: { kind: "tendy", tendy },
        region: "canvas",
        view: { kind: "page", tendy, page: "plan" },
        at: expect.any(String),
      },
    ],
    pages: [{ tendy, page: "plan", format: "markdown", revision }],
  });

  const pageOf = (daemon: Daemon, tendy: string, page: string) =>
    rpc(daemon, "boards.page", daemon.app, { tendy, page });

  test("a Builder pages into its canvas: a frame that follows with no new request names the page by its format and revision, boards.page answers its words, and a new body raises the revision in the next frame", async () => {
    const daemon = await openedAt(await drawingCode(), await scratch());
    const tendy = await startBuilder(daemon);
    const token = tendyToken(daemon, 0);
    const stream = await frames(daemon);
    const first = await stream.next();
    const answer = await paged(daemon, token, "canvas", "# Plan");
    const after = await stream.nextPaged(1);
    const read = await pageOf(daemon, tendy, "plan");
    await paged(daemon, token, "canvas", "# Plan, again");
    const replaced = await stream.nextPaged(2);
    const reread = await pageOf(daemon, tendy, "plan");
    await stream.close();
    await daemon.stop();
    expect([first.data.drawn, first.data.pages]).toEqual([[], []]);
    expect(answer).toEqual(pagedAnswer("plan", "canvas"));
    expect(after.sequence).toBeGreaterThan(first.sequence);
    expect({ drawn: after.data.drawn, pages: after.data.pages }).toEqual(
      PLAN(tendy, 1) as never,
    );
    expect(read).toEqual({
      status: 200,
      body: { revision: 1, body: { kind: "markdown", markdown: "# Plan" } },
    });
    expect({ drawn: replaced.data.drawn, pages: replaced.data.pages }).toEqual(
      PLAN(tendy, 2) as never,
    );
    expect(reread).toEqual({
      status: 200,
      body: {
        revision: 2,
        body: { kind: "markdown", markdown: "# Plan, again" },
      },
    });
  });

  test("a frame naming a page of 100,000 characters carries none of its words, and is that much smaller than one that carried them", async () => {
    const daemon = await openedAt(await drawingCode(), await scratch());
    const tendy = await startBuilder(daemon);
    const stream = await frames(daemon);
    await stream.next();
    const words = "lantern-".repeat(12_500);
    await drewPage(daemon, tendyToken(daemon, 0), "canvas", words);
    const after = await stream.nextPaged(1);
    const read = await pageOf(daemon, tendy, "plan");
    await stream.close();
    await daemon.stop();
    const sent = new TextEncoder().encode(after.line).length;
    const carried = new TextEncoder().encode(
      JSON.stringify({
        ...JSON.parse(after.line),
        data: {
          ...after.data,
          pages: [
            {
              tendy,
              page: "plan",
              body: { kind: "markdown", markdown: words },
            },
          ],
        },
      }),
    ).length;
    expect(words.length).toBe(100_000);
    expect(after.line).not.toContain("lantern");
    expect(after.data.pages).toEqual(PLAN(tendy, 1).pages as never);
    expect(carried - sent).toBeGreaterThan(100_000);
    expect(
      (read.body as { readonly body: { readonly markdown: string } }).body
        .markdown,
    ).toBe(words);
  });

  test("a Builder draws a page from an html file in its folder: the draw names the outside address it asks for, boards.page answers its name, hash and window, boards.pageFile answers the file, and a file outside the folder is refused", async () => {
    const under = await scratch();
    const daemon = await openedAt(await drawingCode(), under);
    const tendy = await startBuilder(daemon);
    const token = tendyToken(daemon, 0);
    const mock =
      "<!doctype html><title>Juniper</title><link rel='stylesheet' href='https://fonts.example/juniper.css'><style>nav{background:#1d3b2a;font-family:Juniper Sans}</style><nav>Juniper</nav>";
    await writeFile(join(under, "work", tendy, "sidebar.html"), mock);
    await writeFile(join(under, "outside.html"), "<p>not yours</p>");
    const filed = (file: string) =>
      rpcAnswer(daemon, "tools.call", token, {
        call: "board.page",
        input: {
          region: "canvas",
          page: "mock",
          body: { kind: "file", file, width: 1280, height: 800 },
        },
      });
    const answer = await filed("sidebar.html");
    const read = (await pageOf(daemon, tendy, "mock")).body as {
      readonly body: Readonly<Record<string, unknown>> & {
        readonly hash: string;
      };
    };
    const piece = await rpc(daemon, "boards.pageFile", daemon.app, {
      tendy,
      page: "mock",
      hash: read.body.hash,
      at: 0,
    });
    const stale = await rpc(daemon, "boards.pageFile", daemon.app, {
      tendy,
      page: "mock",
      hash: "0".repeat(64),
      at: 0,
    });
    const outside = await filed("../../outside.html");
    await daemon.stop();
    expect(answer).toEqual(
      pagedFromFile("mock", "canvas", ["https://fonts.example/juniper.css"]),
    );
    expect(read.body).toEqual({
      kind: "file",
      name: "sidebar.html",
      hash: expect.stringMatching(/^[0-9a-f]{64}$/),
      bytes: mock.length,
      width: 1280,
      height: 800,
    });
    const data = (piece.body as { readonly data: string }).data;
    expect(Buffer.from(data, "base64").toString()).toBe(mock);
    expect(stale.status).toBe(400);
    expect(whyOf(outside)).toContain("is not a file inside your folder");
  });

  test("boards.page refuses in words a Tendy the daemon does not list, a page its Tendy does not show now, and one it drew over", async () => {
    const daemon = await openedAt(await drawingCode(), await scratch());
    const tendy = await startBuilder(daemon);
    const name = await nameOn(daemon, tendy);
    const never = await pageOf(daemon, tendy, "plan");
    const unknown = await pageOf(daemon, "t-none", "plan");
    await paged(daemon, tendyToken(daemon, 0), "canvas", "# Plan");
    const other = await pageOf(daemon, tendy, "later");
    const person = await rpc(daemon, "boards.page", tendyToken(daemon, 0), {
      tendy,
      page: "plan",
    });
    await daemon.stop();
    expect(never).toEqual({
      status: 404,
      body: {
        error: {
          kind: "unknown",
          why: `${name} does not show a page "plan" now`,
        },
      },
    });
    expect(unknown).toEqual({
      status: 404,
      body: {
        error: { kind: "unknown", why: "no Tendy t-none is listed here" },
      },
    });
    expect(other).toEqual({
      status: 404,
      body: {
        error: {
          kind: "unknown",
          why: `${name} does not show a page "later" now`,
        },
      },
    });
    expect(person.status).toBe(401);
  });

  test("a region not on its board is refused naming canvas; the Gardener, whose board has none of its own, is refused saying so", async () => {
    const daemon = await openedAt(await drawingCode(), await scratch());
    const tendy = await startBuilder(daemon);
    const name = await nameOn(daemon, tendy);
    const missing = await paged(daemon, tendyToken(daemon, 0), "plan", "x");
    const home = await homeOf(daemon);
    daemon.program.play([{ kind: "say", text: "hello" }]);
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy: home,
      words: "hello",
      id: sayOf("hello"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      () => rowsOf(daemon, home),
      (rows) => rows.some((row) => row.kind === "agent"),
    );
    const homeName = await nameOn(daemon, home);
    const gardener = await paged(
      daemon,
      tendyToken(daemon, daemon.program.launches().length - 1),
      "canvas",
      "x",
    );
    const kept = await drawnOf(daemon);
    await daemon.stop();
    expect(whyOf(missing)).toBe(
      `${name}'s board has no region "plan" left to ${name} to fill: ${name} can fill canvas`,
    );
    expect(whyOf(gardener)).toBe(
      `${homeName}'s board has no region for ${homeName} to fill, so "canvas" cannot be filled: a list, a table or a note for the work at hand is shown with board.note; a place for pages that should last beyond this piece of work is proposed with board.add (component canvas, source garden.canvas)`,
    );
    expect(kept).toEqual({ drawn: [], pages: [] });
  });

  const RUNNING_INPUT = {
    region: "running",
    title: "Always running",
    component: "always-running",
    source: "garden.running",
    params: null,
  };

  test("a Builder's board.add proposes a region on its own board: a data frame follows with the proposal by the Builder, and the person's lock puts it on the template", async () => {
    const daemon = await openedAt(await drawingCode(), await scratch());
    const tendy = await startBuilder(daemon);
    const stream = await frames(daemon);
    const first = await stream.next();
    const answer = (
      await rpc(daemon, "tools.call", tendyToken(daemon, 0), {
        call: "board.add",
        input: RUNNING_INPUT,
      })
    ).body;
    const boardIn = (data: Data) =>
      data.tendies.find((one) => one.id === tendy)!.board;
    let waiting = await stream.next();
    while (boardIn(waiting.data).proposals.length === 0)
      waiting = await stream.next();
    const locked = await rpc(daemon, "boards.lock", daemon.app, {
      board: { kind: "tendy", tendy },
    });
    let after = await stream.next();
    while (boardIn(after.data).proposals.length > 0)
      after = await stream.next();
    await stream.close();
    await daemon.stop();
    const proposals = boardIn(waiting.data).proposals;
    expect(boardIn(first.data).proposals).toEqual([]);
    expect(answer).toEqual(done("proposed", proposals[0]!.id));
    expect(waiting.sequence).toBeGreaterThan(first.sequence);
    expect(proposals.map((one) => [one.by, one.edit.kind])).toEqual([
      [{ kind: "tendy", tendy }, "add"],
    ]);
    expect(locked.body).toEqual({ kind: "changed" });
    expect(boardIn(after.data).template.regions.map((one) => one.id)).toContain(
      "running",
    );
    expect(boardIn(after.data).proposals).toEqual([]);
  });

  test("the person's Keep makes one of a Builder's two proposals real at once: the Builder fills that region with no Lock layout, the other still waits, and a Tendy's credential is refused boards.keep", async () => {
    const daemon = await openedAt(await drawingCode(), await scratch());
    const tendy = await startBuilder(daemon);
    const token = tendyToken(daemon, 0);
    const sketch = await rpcAnswer(daemon, "tools.call", token, {
      call: "board.add",
      input: {
        region: "sketch",
        title: "Sketch",
        component: "canvas",
        source: "garden.canvas",
        params: null,
      },
    });
    const running = await rpcAnswer(daemon, "tools.call", token, {
      call: "board.add",
      input: RUNNING_INPUT,
    });
    const proposalOf = (answer: Answer): string =>
      answer.kind === "done"
        ? String(answer.done.proposed)
        : JSON.stringify(answer);
    const byTendy = await rpc(daemon, "boards.keep", token, {
      board: { kind: "tendy", tendy },
      proposal: proposalOf(sketch),
    });
    const kept = await rpc(daemon, "boards.keep", daemon.app, {
      board: { kind: "tendy", tendy },
      proposal: proposalOf(sketch),
    });
    const again = await rpc(daemon, "boards.keep", daemon.app, {
      board: { kind: "tendy", tendy },
      proposal: proposalOf(sketch),
    });
    const filled = await paged(daemon, token, "sketch", "# Sketch");
    const { data } = await firstData(daemon);
    await daemon.stop();
    const board = data.tendies.find((one) => one.id === tendy)!.board;
    expect([byTendy.status, kept.body, again.body]).toEqual([
      401,
      { kind: "changed" },
      {
        kind: "refused",
        reasons: ["That proposal is no longer waiting on this board."],
      },
    ]);
    expect([
      kindOfBody(filled),
      board.template.regions.map((one) => one.id),
      board.proposals.map((one) => one.id),
    ]).toEqual([
      "done",
      ["canvas", "asks", "looks", "conversation", "sketch"],
      [proposalOf(running)],
    ]);
  });

  test("a Builder's two region proposals wait as two questions on its proposals card, each naming its region, while the board draws them as they would stand; one answer drops one and keeps the other", async () => {
    const daemon = await openedAt(await drawingCode(), await scratch());
    const tendy = await startBuilder(daemon);
    const token = tendyToken(daemon, 0);
    await rpcAnswer(daemon, "tools.call", token, {
      call: "board.add",
      input: {
        region: "sketch",
        title: "Sketch",
        component: "canvas",
        source: "garden.canvas",
        params: null,
      },
    });
    await rpcAnswer(daemon, "tools.call", token, {
      call: "board.add",
      input: RUNNING_INPUT,
    });
    const ask = (await until(
      () => proposalsOf(daemon, tendy),
      (one) => one !== null && questionsOf(one).length === 2,
    ))!;
    const seen = (await firstData(daemon)).data.tendies.find(
      (one) => one.id === tendy,
    )!;
    const waiting = seen.board;
    const answered = await answerCard(daemon, tendy, ["Drop", "Add"]);
    const board = (await firstData(daemon)).data.tendies.find(
      (one) => one.id === tendy,
    )!.board;
    const left = await until(
      () => proposalsOf(daemon, tendy),
      (one) => one === null,
    );
    await daemon.stop();
    expect(
      questionsOf(ask).map((one) => [
        one.question.split("\n")[0],
        one.options.map((option) => option.label),
      ]),
    ).toEqual([
      [`Add “Sketch” to ${seen.name}'s board?`, ["Add", "Drop"]],
      [`Add “Always running” to ${seen.name}'s board?`, ["Add", "Drop"]],
    ]);
    expect(shownRegions(waiting).map((one) => one.id)).toEqual(
      expect.arrayContaining(["sketch", "running"]),
    );
    expect([
      answered.kind,
      board.template.regions.map((one) => one.id).includes("running"),
      board.template.regions.map((one) => one.id).includes("sketch"),
      board.proposals,
      left,
    ]).toEqual(["done", true, false, [], null]);
  });

  test("a Builder cannot name Home's board, or any board, in its proposal, and the person's credential on tools.call is refused; nothing waits on Home's board", async () => {
    const daemon = await openedAt(await drawingCode(), await scratch());
    await startBuilder(daemon);
    const home = await homeOf(daemon);
    const forHome = await rpcAnswer(
      daemon,
      "tools.call",
      tendyToken(daemon, 0),
      { call: "board.add", input: { ...RUNNING_INPUT, board: "home" } },
    );
    const person = await rpc(daemon, "tools.call", daemon.app, {
      call: "board.add",
      input: RUNNING_INPUT,
    });
    const { data } = await firstData(daemon);
    await daemon.stop();
    expect(kindOfBody(forHome)).toBe("refused invalid");
    expect(whyOf(forHome)).toStartWith(
      'board.add: The input carries an unknown key "board".',
    );
    expect(person.status).toBe(401);
    expect(
      data.tendies.find((one) => one.id === home)!.board.proposals,
    ).toEqual([]);
  });

  test("the page stands after the daemon is stopped and opened again, and after the Builder becomes a Fixer", async () => {
    const code = await drawingCode();
    const under = await scratch();
    const first = await openedAt(code, under);
    const tendy = await startBuilder(first);
    await paged(first, tendyToken(first, 0), "canvas", "# Plan");
    await first.stop();
    const again = await openedAt(code, under);
    const restarted = await drawnOf(again);
    const taken = await rpc(again, "tendies.takeRole", again.app, {
      tendy,
      role: "fixer",
    });
    const retaken = await drawnOf(again);
    await again.stop();
    expect(restarted).toEqual(PLAN(tendy, 1) as never);
    expect(kindOfBody(taken.body)).toBe("done");
    expect(retaken).toEqual(PLAN(tendy, 1) as never);
  });

  test("an ended Tendy's page is not in the data, is back after a restore, and its part is gone after a forget", async () => {
    const daemon = await openedAt(await drawingCode(), await scratch());
    const tendy = await startBuilder(daemon);
    await paged(daemon, tendyToken(daemon, 0), "canvas", "# Plan");
    await rpc(daemon, "tendies.end", daemon.app, { tendy, why: "done" });
    const ended = await drawnOf(daemon);
    await rpc(daemon, "tendies.restore", daemon.app, { tendy });
    const restored = await drawnOf(daemon);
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
    const part = opened.writer.doc().part(partKey(["draws", tendy]));
    await opened.writer.close();
    expect(ended).toEqual({ drawn: [], pages: [] });
    expect(restored).toEqual(PLAN(tendy, 1) as never);
    expect(kindOfBody(forgotten.body)).toBe("done");
    expect(part).toBeNull();
  });
});
