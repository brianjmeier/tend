import { expect, test } from "bun:test";

import { answered, fakeClient } from "../../../../packages/client/src/fake";
import { isRefused } from "../../../../packages/client/src/index";
import {
  ProgramName,
  type ProgramAccounts,
} from "../../../../packages/protocol/src/index";
import type { AskedChange, AsksFirst } from "../settings/readers";
import type { UpdateSnapshot, UpdatesPort } from "../updates/updates";
import { askingSections, askingUpdates, sectionCallsOf } from "./settings-port";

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
    said.push(await change());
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
    await mcp.begin("notes"),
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
    ],
    [],
    [SNAPSHOT, SNAPSHOT, SNAPSHOT, SNAPSHOT, SNAPSHOT, SNAPSHOT],
  ]);
});
