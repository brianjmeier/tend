import { expect, test } from "bun:test";

import { answered, fakeClient } from "../../../../packages/client/src/fake";
import { isRefused } from "../../../../packages/client/src/index";
import {
  JobId,
  TEND_JOB_IDS,
  tendJobId,
  ProgramName,
  TendyId,
  type ProgramAccounts,
} from "../../../../packages/protocol/src/index";
import { fixture, fromDevboxFixture } from "../../../../packages/view/src/fake";
import type { Data } from "../../../../packages/view/src/index";
import {
  JOB_KEEPERS,
  keptGardensIn,
  keptGardensOn,
  keptJobsOn,
  SAFETY_KEEPER,
  SETTINGS_KEEPER,
} from "../../test-support/settings-page";
import type { AskedChange, AsksFirst } from "../settings/asked-change";
import type { UpdateSnapshot, UpdatesPort } from "../updates/updates";
import {
  askingSections,
  askingUpdates,
  keepersOf,
  sectionKeptBy,
  sectionCallsOf,
  SETTINGS_GARDEN,
} from "./settings-port";

const PI = ProgramName.spelled("work-pi");

const LISTED: ProgramAccounts = {
  program: PI,
  shown: "Pi",
  adapter: "pi",
  takes: "tag",
  signsIn: "none",
  underWay: [],
  accounts: [],
};

const daemon = () =>
  fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: { "accounts.list": () => answered([LISTED]) },
  });

const refusing = () => {
  const said: AskedChange[] = [];
  const asks: AsksFirst = async (change) => {
    said.push(typeof change === "function" ? await change() : change);
    return false;
  };
  return { said, asks };
};

const named = (machine: string): string =>
  machine === "mac" ? "this machine" : machine;

const writes = (client: ReturnType<typeof daemon>) =>
  client.calls
    .filter((one) => one.name !== "accounts.list")
    .map((one) => one.name);

const SNAPSHOT: UpdateSnapshot = {
  revision: 1,
  phase: "staged",
  currentVersion: "0.0.1-alpha.85",
  version: "0.0.1-alpha.86",
  token: "staged-86",
  downloaded: null,
  total: null,
  message: null,
  notes: null,
  staged: { buildId: "0.0.1-alpha.86+cccccccccccc", untested: false },
  waiting: null,
  kept: null,
  build: "",
  running: "released",
  offered: null,
  page: null,
  offers: "released",
};

const updatesWorld = () => {
  const done: string[] = [];
  const port: UpdatesPort = {
    state: async () => SNAPSHOT,
    prepare: async (_, step) => {
      done.push(step);
      return SNAPSHOT;
    },
    cancel: async () => {
      done.push("cancel");
      return SNAPSHOT;
    },
    install: async (token) => {
      done.push(`install ${token}`);
      return SNAPSHOT;
    },
    switchNow: async () => {
      done.push("switchNow");
      return SNAPSHOT;
    },
    retry: async () => {
      done.push("retry");
      return SNAPSHOT;
    },
    choose: async (offers) => {
      done.push(`choose ${offers}`);
      return SNAPSHOT;
    },
    subscribe: async () => () => {},
    builds: async () => ({
      kind: "same",
      build: "0.0.1-alpha.85+aaaaaaaaaaaa",
    }),
    restart: async () => {},
  };
  return { done, port };
};

test("every press the port hands out that reaches past a garden asks first in words naming it, and a refused ask calls nothing and answers that nothing changed", async () => {
  const client = daemon();
  const gate = refusing();
  const sections = askingSections(
    sectionCallsOf(client.call),
    gate.asks,
    named,
  );
  const accounts = sections.accounts("mac");
  const mcp = sections.mcpProxy("mac");
  const answers = [
    await accounts.add(PI, "team"),
    await accounts.remove(PI, "team"),
    await accounts.schedule(PI, "team", null),
    await accounts.schedule(PI, "team", { at: "06:00", zone: "UTC" }),
    await accounts.signIn(PI, { kind: "own" }),
    await sections.daemon.press("devbox", "start"),
    await sections.daemon.press("devbox", "restart"),
    await sections.homeMoves.stop("ask"),
    await sections.homeMoves.stop("leave"),
    await sections.phone("mac", async () => {}).pair(),
    await mcp.begin("notes", "join"),
    await mcp.signOut("notes"),
    await mcp.keep("chat", "made-up", {
      url: "https://chat.example/mcp",
      signIn: {
        kind: "brought",
        clientId: "sample-client",
        callback: "http://127.0.0.1:7253/callback",
      },
    }),
    await sections.machineSignIn("devbox").begin(),
  ];
  expect(gate.said.map((one) => one.title)).toEqual([
    "Add team to Pi on this machine?",
    "Remove team from Pi on this machine?",
    "Stop resetting team of Pi on this machine daily?",
    "Reset team of Pi on this machine daily at 06:00 UTC?",
    "Sign in to Pi on this machine?",
    "Start devbox's daemon?",
    "Restart devbox's daemon?",
    "Stop moving Home?",
    "Leave Home where it moved?",
    "Pair a phone with this machine?",
    "Sign in to notes on this machine?",
    "Sign out of notes on this machine?",
    "Keep the client secret of chat on this machine?",
    "Sign in to devbox?",
  ]);
  expect([
    gate.said.every((one) => one.why !== null),
    writes(client),
    answers.every(
      (one) =>
        isRefused(one) && one.why === "You pressed Cancel, so nothing changed.",
    ),
  ]).toEqual([true, [], true]);
});

test("a press that confirms in Tend's own words where it is drawn passes the port without a second ask", async () => {
  const client = daemon();
  const gate = refusing();
  const sections = askingSections(
    sectionCallsOf(client.call),
    gate.asks,
    named,
  );
  const phone = sections.phone("mac", async () => {});
  await sections.daemon.press("devbox", "stop");
  await sections.daemon.press("devbox", "forceStop");
  await sections.homeMoves.move("devbox");
  await sections.homeMoves.stop("keep");
  await phone.revoke("phone-1");
  await phone.rekey();
  expect([gate.said, writes(client)]).toEqual([
    [],
    [
      "machines.press",
      "machines.press",
      "tendies.moveHome",
      "tendies.stopMove",
      "phone.revoke",
      "phone.rekey",
    ],
  ]);
});

test("an update the gate refuses installs, switches and retries nothing, and answers the build as it stands", async () => {
  const world = updatesWorld();
  const gate = refusing();
  const port = askingUpdates(world.port, gate.asks);
  const answers = [
    await port.prepare("offer", "download"),
    await port.prepare("offer", "stage"),
    await port.cancel(),
    await port.install("staged-86"),
    await port.switchNow(),
    await port.retry(),
    await port.choose("candidates"),
    await port.choose("released"),
  ];
  expect([gate.said, world.done, answers]).toEqual([
    [
      {
        title: "Download the Tend update?",
        why: "Your current version stays open until you refresh",
      },
      {
        title: "Install the Tend update?",
        why: "Your current version stays open until you refresh",
      },
      {
        title: "Cancel the pending update?",
        why: "Tend keeps running the current version",
      },
      {
        title: "Refresh Tend to use the new version?",
        why: "Tend restarts for every garden on this machine",
      },
      {
        title: "Switch Tend to the new build now?",
        why: "Tend restarts for every garden on this machine",
      },
      {
        title: "Retry the update of Tend?",
        why: "Tend restarts for every garden on this machine",
      },
      {
        title: "Offer candidates on this computer too?",
        why: "Candidates are new builds still being tested",
      },
      {
        title: "Offer only released versions on this computer?",
        why: "A downloaded candidate is dropped, and Tend keeps the version it runs",
      },
    ],
    [],
    answers.map(() => SNAPSHOT),
  ]);
});

const JOBS = TEND_JOB_IDS.map(tendJobId);

const keepers = (data: Data, phone: boolean): readonly (TendyId | null)[] =>
  JOBS.map(keepersOf(data, phone).at);

const EVERY_JOB = TEND_JOB_IDS.map((job) => JOB_KEEPERS[job]);

test("each job is kept by its own job garden's Tendy, also while Home's machine is not heard", () => {
  expect([
    keepers(keptGardensIn(fixture()), false),
    keepers(keptGardensIn(fromDevboxFixture()), false),
  ]).toEqual([EVERY_JOB, EVERY_JOB]);
});

test("on the phone only the jobs a phone may read are kept, by their own Tendy, and never by the Settings garden's", () => {
  expect(keepers(keptGardensIn(fixture()), true)).toEqual(
    TEND_JOB_IDS.map((job) => (job === "safety" ? SAFETY_KEEPER : null)),
  );
});

test("a job with no garden of its own, as from an older daemon, is kept by the Settings garden's Tendy, which marks only its own Settings entry", () => {
  const kept = keptJobsOn(fixture(), fixture().tendies[0]!.machine, []);
  const { at, marked, shared } = keepersOf(kept, false);
  expect([
    JOBS.map(at),
    JOBS.map(marked),
    shared,
    marked(SETTINGS_GARDEN),
  ]).toEqual([
    JOBS.map(() => SETTINGS_KEEPER),
    JOBS.map(() => null),
    SETTINGS_KEEPER,
    SETTINGS_KEEPER,
  ]);
});

test("a toolkit's job is kept by its own garden's Tendy", () => {
  const pots = JobId.spelled("pots");
  const keeper = TendyId.spelled("t-pots-kept");
  const kept = keptJobsOn(fixture(), fixture().tendies[0]!.machine, [
    { id: keeper, job: pots, name: "Pots and beds" },
  ]);
  expect([
    keepersOf(kept, false).at(pots),
    keepersOf(kept, false).marked(pots),
  ]).toEqual([keeper, keeper]);
});

test("with no Home in the data, or no gardens kept on Home's machine, no Tendy keeps any job", () => {
  const kept = keptGardensIn(fixture());
  expect([
    keepers(
      {
        ...kept,
        tendies: kept.tendies.filter((one) => one.parent !== null),
      },
      false,
    ),
    keepers(keptGardensOn(fixture(), "devbox"), false),
  ]).toEqual([JOBS.map(() => null), JOBS.map(() => null)]);
});

test("while Home moves and two machines each hold a kept set, the set on Home's machine keeps the jobs", () => {
  const far = keptGardensOn(fixture(), "devbox").tendies.flatMap((one) =>
    one.kept.kind === "none"
      ? []
      : [{ ...one, id: TendyId.spelled(`${one.id}-far`) }],
  );
  const kept = keptGardensIn(fixture());
  expect(
    keepers({ ...kept, tendies: [...far, ...kept.tendies] }, false),
  ).toEqual(EVERY_JOB);
});

test("a notice from a job's Tendy, or from a helper of one, opens Settings at that job; from the Settings garden's own Tendy at the top, or on the computer when read on a phone", () => {
  const data = keptGardensIn(fixture());
  const helper = data.tendies.find((one) => one.helping !== null)!;
  const helped = {
    ...data,
    tendies: data.tendies.map((one) =>
      one.id === helper.id ? { ...one, parent: JOB_KEEPERS.machines } : one,
    ),
  };
  expect([
    sectionKeptBy(data, SETTINGS_KEEPER, false),
    sectionKeptBy(data, SAFETY_KEEPER, false),
    sectionKeptBy(helped, helper.id, false),
    sectionKeptBy(data, SETTINGS_KEEPER, true),
  ]).toEqual([
    { opensAt: { kind: "top" }, keeper: SETTINGS_KEEPER },
    {
      opensAt: { kind: "section", section: tendJobId("safety") },
      keeper: SAFETY_KEEPER,
    },
    {
      opensAt: { kind: "section", section: tendJobId("machines") },
      keeper: JOB_KEEPERS.machines,
    },
    "computer",
  ]);
});
