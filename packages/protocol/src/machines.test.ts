import { describe, expect, test } from "bun:test";

import { decodeWith } from "./decode";
import {
  machineEntry,
  machineLink,
  machinePress,
  machineStartWords,
  programFound,
  sshHosts,
  type MachineStart,
} from "./machines";

describe("a machine entry", () => {
  test("decodes the machine a daemon runs on, a connected link and a link that is not connected", () => {
    const entries = [
      {
        kind: "here",
        machine: "local",
        newHome: { kind: "offered" },
        unreached: null,
      },
      { kind: "connected", machine: "devbox" },
      {
        kind: "notConnected",
        machine: "devbox",
        lastConnected: "2026-11-11T11:25:00.000Z",
        reach: { kind: "trying" },
        redials: true,
      },
      {
        kind: "notConnected",
        machine: "devbox",
        lastConnected: null,
        reach: {
          kind: "down",
          since: "2026-11-11T11:30:00.000Z",
          cause: "no connection could be opened",
          alerting: false,
        },
        redials: true,
      },
      {
        kind: "notConnected",
        machine: "devbox",
        lastConnected: null,
        reach: {
          kind: "signedOut",
          since: "2026-11-11T11:30:00.000Z",
          cause: "its sign-in has run out",
          alerting: true,
        },
        redials: false,
      },
      {
        kind: "notConnected",
        machine: "devbox",
        lastConnected: "2026-11-11T11:25:00.000Z",
        reach: { kind: "stopped", at: "2026-11-11T21:40:00.000Z" },
        redials: false,
      },
    ];
    expect(entries.map((entry) => decodeWith(machineEntry, entry))).toEqual(
      entries.map((value) => ({ kind: "decoded", value }) as never),
    );
  });

  test("refuses a machine out of reach that does not say since when, why, whether it alerts, or whether it can be redialed", () => {
    const down = {
      kind: "down",
      since: "2026-11-11T11:30:00.000Z",
      cause: "no connection could be opened",
      alerting: false,
    };
    const refused = [
      {
        kind: "notConnected",
        machine: "devbox",
        lastConnected: null,
        reach: { kind: "trying" },
      },
      {
        kind: "notConnected",
        machine: "devbox",
        lastConnected: null,
        reach: { ...down, cause: undefined },
        redials: true,
      },
      {
        kind: "notConnected",
        machine: "devbox",
        lastConnected: null,
        reach: { kind: "down", since: down.since, cause: down.cause },
        redials: true,
      },
      {
        kind: "notConnected",
        machine: "devbox",
        lastConnected: null,
        reach: { kind: "trying", since: down.since },
        redials: true,
      },
    ];
    expect(
      refused.map((entry) => decodeWith(machineEntry, entry).kind),
    ).toEqual(["refused", "refused", "refused", "refused"]);
  });

  test("refuses a machine stopped by the person that does not say when", () => {
    expect(
      decodeWith(machineEntry, {
        kind: "notConnected",
        machine: "devbox",
        lastConnected: null,
        reach: { kind: "stopped" },
        redials: false,
      }).kind,
    ).toBe("refused");
  });

  test("refuses a link that is not connected and does not say when it last was", () => {
    expect(
      decodeWith(machineEntry, { kind: "notConnected", machine: "devbox" })
        .kind,
    ).toBe("refused");
  });

  test("refuses a field its kind does not have", () => {
    expect(
      decodeWith(machineEntry, {
        kind: "connected",
        machine: "devbox",
        lastConnected: null,
      }).kind,
    ).toBe("refused");
    expect(
      decodeWith(machineEntry, { kind: "away", machine: "devbox" }).kind,
    ).toBe("refused");
  });
});

describe("what a linked machine's row says Tend is doing there", () => {
  const STARTS: readonly MachineStart[] = [
    { kind: "steady" },
    { kind: "asking" },
    { kind: "placing", build: "abc1234" as never, step: { kind: "preparing" } },
    { kind: "placing", build: "abc1234" as never, step: { kind: "fetching" } },
    {
      kind: "placing",
      build: "abc1234" as never,
      step: { kind: "sending", arrived: 51_380_224, bytes: 170_515_338 },
    },
    {
      kind: "placing",
      build: "abc1234" as never,
      step: { kind: "resuming", arrived: 146_219_008, bytes: 170_515_338 },
    },
    {
      kind: "placing",
      build: "abc1234" as never,
      step: { kind: "waiting", downloading: true },
    },
    {
      kind: "placing",
      build: "abc1234" as never,
      step: { kind: "waiting", downloading: false },
    },
    { kind: "starting" },
    {
      kind: "failed",
      why: "devbox runs Linux aarch64, and the machine you sit at has Tend for linux-x64, macos-arm64 only",
    },
    { kind: "nothingToPlace" },
    { kind: "stopping" },
    { kind: "stillHeld", pid: 4242 },
  ];

  test("each state decodes in a row, and a row without one is refused", () => {
    const rows = STARTS.map((start) => ({
      machine: "devbox",
      host: "tend-devbox",
      link: { kind: "connected" },
      seen: null,
      build: null,
      start,
      ownHandOff: { kind: "clear" },
    }));
    expect(rows.map((row) => decodeWith(machineLink, row).kind)).toEqual(
      STARTS.map(() => "decoded"),
    );
    expect(
      decodeWith(machineLink, {
        machine: "devbox",
        link: { kind: "connected" },
        seen: null,
        build: null,
        ownHandOff: { kind: "clear" },
      }).kind,
    ).toBe("refused");
    expect(
      decodeWith(machineLink, {
        machine: "devbox",
        link: { kind: "connected" },
        seen: null,
        build: null,
        start: { kind: "steady" },
        ownHandOff: { kind: "clear" },
      }).kind,
    ).toBe("refused");
  });

  test("the row carries how the last hand-off of your folder went: clear, or failed in its own words, and a row without it is refused", () => {
    const row = (ownHandOff: unknown) =>
      decodeWith(machineLink, {
        machine: "devbox",
        host: "tend-devbox",
        link: { kind: "connected" },
        seen: null,
        build: null,
        start: { kind: "steady" },
        ownHandOff,
      });
    expect([
      row({ kind: "clear" }).kind,
      row({
        kind: "failed",
        why: "your folder /own could not be put on devbox: devbox is out of reach",
      }),
      row({ kind: "failed" }).kind,
    ]).toEqual([
      "decoded",
      {
        kind: "decoded",
        value: expect.objectContaining({
          ownHandOff: {
            kind: "failed",
            why: "your folder /own could not be put on devbox: devbox is out of reach",
          },
        }),
      },
      "refused",
    ]);
    expect(
      decodeWith(machineLink, {
        machine: "devbox",
        host: "tend-devbox",
        link: { kind: "connected" },
        seen: null,
        build: null,
        start: { kind: "steady" },
      }).kind,
    ).toBe("refused");
  });

  test("each state but steady is said in words naming the machine", () => {
    expect(STARTS.map((start) => machineStartWords("devbox", start))).toEqual([
      null,
      "asking devbox what it runs",
      "getting Tend abc1234 for devbox",
      "devbox is downloading Tend abc1234",
      "sending Tend abc1234 to devbox: 49 of 163 MB",
      "the link to devbox stopped, and Tend abc1234 goes on from 139 of 163 MB soon",
      "the link to devbox stopped while it was downloading Tend abc1234, trying again soon",
      "the link to devbox stopped, trying again soon to put Tend abc1234 there",
      "starting Tend on devbox",
      "Tend did not start on devbox: devbox runs Linux aarch64, and the machine you sit at has Tend for linux-x64, macos-arm64 only",
      "This machine has nothing to put on devbox: it was started with neither --ships nor --far",
      "stopping Tend on devbox",
      "Tend on devbox would not stop: the daemon with pid 4242 still holds its folder",
    ]);
  });
});

describe("a press on a linked machine", () => {
  test("stops, starts and force-stops beside the four verbs, and nothing else", () => {
    const verbs = [
      "reconnect",
      "restart",
      "reload",
      "sync",
      "stop",
      "start",
      "forceStop",
    ];
    expect(
      verbs.map(
        (verb) => decodeWith(machinePress, { machine: "devbox", verb }).kind,
      ),
    ).toEqual(verbs.map(() => "decoded"));
    expect(
      decodeWith(machinePress, { machine: "devbox", verb: "kill" }).kind,
    ).toBe("refused");
  });
});

describe("the ssh hosts the machine you sit at knows, and the programs a machine has", () => {
  test("hosts are a list of aliases with the sentences that say what was not read, and nothing else", () => {
    const read = {
      hosts: ["devbox", "studio"],
      notes: ["~/.ssh/config is not there, so no ssh hosts are offered"],
    };
    expect(decodeWith(sshHosts, read)).toEqual({
      kind: "decoded",
      value: read,
    });
    expect([
      decodeWith(sshHosts, { hosts: ["devbox"] }).kind,
      decodeWith(sshHosts, { ...read, config: "Host devbox" }).kind,
    ]).toEqual(["refused", "refused"]);
  });

  test("a program is found at a path or missing, by the adapter's kind", () => {
    const found = [
      {
        kind: "found",
        adapter: "claude-code",
        called: "Claude Code",
        path: "/usr/local/bin/claude",
      },
      { kind: "missing", adapter: "pi", called: "Pi" },
    ];
    expect(found.map((one) => decodeWith(programFound, one))).toEqual(
      found.map((value) => ({ kind: "decoded", value }) as never),
    );
    expect([
      decodeWith(programFound, { kind: "found", adapter: "pi", called: "Pi" })
        .kind,
      decodeWith(programFound, {
        kind: "missing",
        adapter: "pi",
        called: "Pi",
        path: "/x",
      }).kind,
    ]).toEqual(["refused", "refused"]);
  });
});
