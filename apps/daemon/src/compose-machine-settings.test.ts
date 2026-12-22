import { afterEach, expect, test } from "bun:test";

import type { Json, ListedSetting } from "../../../packages/protocol/src/index";
import {
  cleanupScratch,
  NOTES_SERVER,
  proxyingDaemon,
  REGISTERED,
  rpcAnswer,
  serversWritten,
  signedIn,
} from "./test-support/compose-harness";
import { devboxPair } from "./test-support/compose-peer-harness";

afterEach(cleanupScratch);

const SERVERS = "mcpProxy.servers";

const MOVED = "MCP servers changed since it was read, so nothing was changed";

const server = (name: string): Json => ({
  name,
  url: `https://${name}.example/mcp`,
  signIn: { kind: "registers" },
  pinned: [],
});

const named = (listed: readonly ListedSetting[]): readonly string[] =>
  (
    listed.find((one) => String(one.setting.id) === SERVERS)!.setting
      .value as readonly { readonly name: string }[]
  ).map((one) => one.name);

test("two windows change one machine's MCP servers from the same reading: the first is written, the second is refused in words and undoes nothing, here and on a linked machine", async () => {
  const { home } = await devboxPair();
  for (const there of [
    {
      change: (value: Json, was: Json) =>
        rpcAnswer(home, "settings.changeHere", home.app, {
          id: SERVERS,
          value,
          was,
        }),
      read: () => rpcAnswer(home, "settings.listHere", home.app, {}),
    },
    {
      change: (value: Json, was: Json) =>
        rpcAnswer(home, "settings.changeOn", home.app, {
          machine: "devbox",
          id: SERVERS,
          value,
          was,
        }),
      read: () =>
        rpcAnswer(home, "settings.listOn", home.app, { machine: "devbox" }),
    },
  ]) {
    const both = [server("one"), server("two")];
    const first = await there.change(both, null);
    const removed = await there.change([server("one")], both);
    const stale = await there.change([...both, server("five")], both);
    const cleared = await there.change(null, both);
    expect([
      first.kind,
      removed.kind,
      stale.kind === "refused" ? stale.refusal.why : stale,
      cleared.kind,
      named(await there.read()),
    ]).toEqual(["done", "done", MOVED, "refused", ["one"]]);
  }
});

test("a change of the linked machines that is refused by what it holds, or by what it was read as, links and unlinks nothing", async () => {
  const { home } = await devboxPair();
  const change = (value: Json, was: Json) =>
    rpcAnswer(home, "settings.changeHere", home.app, {
      id: "machines.linked",
      value,
      was,
    });
  const now = { devbox: "devbox" };
  const answers = [
    await change({ ...now, "bad name!": "x" }, now),
    await change({}, { other: "other" }),
  ];
  const links = await rpcAnswer(home, "machines.links", home.app, {});
  expect([
    answers.map((one) => one.kind),
    links.map((one) => one.machine),
  ]).toEqual([["refused", "refused"], ["devbox"]]);
});

test("an MCP server changed to another address is signed out, as a write of it does", async () => {
  const daemon = await proxyingDaemon("yolo", REGISTERED);
  try {
    const notes = NOTES_SERVER([]);
    await serversWritten(daemon, [notes]);
    await signedIn(daemon);
    const signed = async () =>
      (
        await rpcAnswer(daemon, "mcpProxy.list", daemon.app, {
          machine: "local",
        })
      ).map((one) => one.signedIn);
    const before = await signed();
    const changed = await rpcAnswer(daemon, "settings.changeHere", daemon.app, {
      id: SERVERS,
      value: [{ ...(notes as object), url: "https://moved.example/mcp" }],
      was: [notes],
    });
    expect([before, changed.kind, await signed()]).toEqual([
      [true],
      "done",
      [false],
    ]);
  } finally {
    await daemon.stop();
  }
});
