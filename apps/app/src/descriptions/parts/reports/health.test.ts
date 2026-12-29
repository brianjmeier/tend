import { describe, expect, test } from "bun:test";

import {
  BuildId,
  type DaemonReport,
  type MachineEntry,
  type MachineLink,
  type ReportedGroup,
} from "../../../../../../packages/protocol/src/index";
import { healthView, NOTHING_WRONG, type Reading } from "./health";

const NOW = Date.parse("2026-11-19T15:00:00.000Z");
const BERLIN = { timeZone: "Europe/Berlin", locale: "en-GB" };
const named = (machine: string): string =>
  machine === "local" ? "the machine you sit at" : machine;

const group = (
  words: string,
  subject: string,
  count: number,
  firstSeen: string,
  lastSeen: string,
): ReportedGroup => ({
  kind: "error",
  reason: "failed",
  subject,
  words,
  count,
  firstSeen,
  lastSeen,
  giveUp: null,
});

const report = (groups: readonly ReportedGroup[]): DaemonReport => ({
  build: BuildId.spelled("tend-2026.11.19-a1"),
  startedAt: "2026-11-19T08:30:00.000Z",
  phases: [
    { name: "the folder", ms: 4 },
    { name: "the socket", ms: 12 },
  ],
  groups,
});

const STARTED: ReportedGroup = {
  kind: "start",
  reason: "started",
  subject: "the daemon",
  words: "started in 16 ms",
  count: 1,
  firstSeen: "2026-11-19T08:30:00.000Z",
  lastSeen: "2026-11-19T08:30:00.000Z",
  giveUp: null,
};

const HERE: MachineEntry = {
  kind: "here",
  machine: "local",
  newHome: { kind: "offered" },
  unreached: null,
};
const DEVBOX: MachineEntry = { kind: "connected", machine: "devbox" };
const linkOf = (
  machine: string,
  link: MachineLink["link"],
  start: MachineLink["start"],
): MachineLink => ({
  machine,
  host: `${machine}-host`,
  link,
  seen: null,
  build: null,
  start,
  ownHandOff: { kind: "clear" },
});
const read = (value: DaemonReport): Reading => ({
  kind: "read",
  report: value,
});

describe("the health page's words", () => {
  test("this machine comes first, then every other, each by its name", () => {
    const shown = healthView([DEVBOX, HERE], [], new Map(), named, NOW, BERLIN);
    expect(shown.map((one) => [one.name, one.body.kind])).toEqual([
      ["the machine you sit at", "reading"],
      ["devbox", "reading"],
    ]);
  });

  test("each machine leads with its standing in words: healthy, needing attention with how many problems, not connected, or still reading", () => {
    const trying: MachineEntry = {
      kind: "notConnected",
      machine: "attic",
      lastConnected: null,
      reach: { kind: "trying" },
      redials: true,
    };
    const failing = [
      group(
        "reading the gauge failed",
        "the gauge",
        1,
        "2026-11-19T12:40:00.000Z",
        "2026-11-19T12:40:00.000Z",
      ),
      group(
        "carrying mail failed",
        "carrying mail",
        2,
        "2026-11-19T12:40:00.000Z",
        "2026-11-19T12:41:00.000Z",
      ),
    ];
    const standings = (reads: ReadonlyMap<string, Reading>) =>
      healthView([HERE, DEVBOX, trying], [], reads, named, NOW, BERLIN).map(
        (one) => one.standing,
      );
    expect(
      standings(
        new Map([
          ["local", read(report([STARTED]))],
          ["devbox", read(report(failing))],
        ]),
      ),
    ).toEqual([
      { tone: "fine", words: "Healthy" },
      { tone: "warn", words: "Needs attention: 2 problems" },
      { tone: "warn", words: "Not connected" },
    ]);
    expect(
      standings(
        new Map([
          ["local", read(report(failing.slice(0, 1)))],
          ["devbox", { kind: "refused", why: "no answer" }],
        ]),
      ),
    ).toEqual([
      { tone: "warn", words: "Needs attention: 1 problem" },
      { tone: "warn", words: "Needs attention: its report could not be read" },
      { tone: "warn", words: "Not connected" },
    ]);
    expect(standings(new Map())[0]).toEqual({
      tone: "off",
      words: "Reading its report",
    });
  });

  test("a report reads its build as it is, since when it runs and each phase of its start in the person's zone, and says so when nothing went wrong", () => {
    const [here] = healthView(
      [HERE],
      [],
      new Map([["local", read(report([STARTED]))]]),
      named,
      NOW,
      BERLIN,
    );
    expect(here!.body).toEqual({
      kind: "report",
      build: "tend-2026.11.19-a1",
      since: "9:30",
      started: "Started in 16 ms",
      phases: [
        { name: "the folder", took: "4 ms" },
        { name: "the socket", took: "12 ms" },
      ],
      trouble: [],
      history: [],
    });
    expect(NOTHING_WRONG).toBe("Nothing has gone wrong since it started.");
  });

  test("a linked machine on another build than this computer says so once beside its build, and one on the same build carries the build alone", () => {
    const on = (build: string): Reading =>
      read({ ...report([]), build: BuildId.spelled(build) });
    const builds = (local: string, devbox: string): readonly string[] =>
      healthView(
        [HERE, DEVBOX],
        [],
        new Map([
          ["local", on(local)],
          ["devbox", on(devbox)],
        ]),
        named,
        NOW,
        BERLIN,
      ).map((one) =>
        one.body.kind === "report" ? one.body.build : one.body.kind,
      );
    expect([
      builds("0.1.19+bbbbbbbbbbbb", "0.1.18+aaaaaaaaaaaa"),
      builds("0.1.19+bbbbbbbbbbbb", "0.1.19+aaaaaaaaaaaa"),
      builds("0.1.19+bbbbbbbbbbbb", "0.1.19+bbbbbbbbbbbb"),
    ]).toEqual([
      ["0.1.19", "0.1.18, another build than this computer (0.1.19)"],
      ["0.1.19", "0.1.19, the same version as this computer but another build"],
      ["0.1.19", "0.1.19"],
    ]);
  });

  test("what went wrong reads newest first, each with its words, what it is about, how many times, and when first and last", () => {
    const groups = [
      group(
        "carrying mail: the link is down",
        "carrying mail",
        3,
        "2026-11-18T22:00:00.000Z",
        "2026-11-19T10:05:00.000Z",
      ),
      group(
        "reading the gauge failed",
        "the gauge",
        1,
        "2026-11-19T12:40:00.000Z",
        "2026-11-19T12:40:00.000Z",
      ),
    ];
    const [here] = healthView(
      [HERE],
      [],
      new Map([["local", read(report(groups))]]),
      named,
      NOW,
      BERLIN,
    );
    expect(
      here!.body.kind === "report"
        ? here!.body.trouble.map(({ words, about, times, when }) => [
            words,
            about,
            times,
            when,
          ])
        : null,
    ).toEqual([
      ["reading the gauge failed", "About the gauge", "once", "at 13:40"],
      [
        "carrying mail: the link is down",
        "About carrying mail",
        "3 times",
        "first at 18 Nov 23:00, last at 11:05",
      ],
    ]);
  });

  test("a connected daemon being replaced keeps its report beside the update status", () => {
    const link = linkOf(
      "devbox",
      { kind: "connected" },
      {
        kind: "placing",
        build: BuildId.spelled("b1d2"),
        step: { kind: "fetching" },
      },
    );
    const reads = new Map([["devbox", read(report([]))]]);
    expect(
      healthView([DEVBOX], [link], reads, named, NOW, BERLIN)[0],
    ).toMatchObject({
      standing: { words: "Updating", tone: "off" },
      body: { kind: "report" },
    });
  });

  test("a report that could not be read says why, and the machines beside it stand", () => {
    const reads = new Map<string, Reading>([
      ["local", read(report([]))],
      [
        "devbox",
        {
          kind: "refused",
          why: "the link to devbox is down, so daemon.report got no answer",
        },
      ],
    ]);
    const shown = healthView([HERE, DEVBOX], [], reads, named, NOW, BERLIN);
    expect(shown.map((one) => one.body.kind)).toEqual(["report", "refused"]);
    expect(shown[1]!.body).toEqual({
      kind: "refused",
      words:
        "Its report could not be read: the link to devbox is down, so daemon.report got no answer",
    });
  });

  test("a machine that is not connected shows the daemon's standing for it in the place of a report", () => {
    const trying: MachineEntry = {
      kind: "notConnected",
      machine: "devbox",
      lastConnected: "2026-11-19T11:25:00.000Z",
      reach: { kind: "trying" },
      redials: true,
    };
    const down: MachineEntry = {
      ...trying,
      reach: {
        kind: "down",
        since: "2026-11-19T11:30:00.000Z",
        cause: "no connection could be opened",
        alerting: false,
      },
    };
    const signedOut: MachineEntry = {
      ...trying,
      reach: {
        kind: "signedOut",
        since: "2026-11-19T11:30:00.000Z",
        cause: "its sign-in has run out",
        alerting: false,
      },
    };
    const never: MachineEntry = {
      kind: "notConnected",
      machine: "attic",
      lastConnected: null,
      reach: { kind: "trying" },
      redials: true,
    };
    const out = (entry: MachineEntry, links: readonly MachineLink[]) =>
      healthView([entry], links, new Map(), named, NOW, BERLIN)[0]!.body;
    const linkDown = linkOf(
      "devbox",
      { kind: "down", since: "2026-11-19T11:30:00.000Z" },
      { kind: "steady" },
    );
    expect(out(down, [linkDown])).toEqual({
      kind: "out",
      words: "Out of reach since 12:30: no connection could be opened.",
    });
    expect(out(down, [])).toEqual({
      kind: "out",
      words: "Out of reach since 12:30: no connection could be opened.",
    });
    expect(
      out(signedOut, [
        linkOf("devbox", { kind: "signedOut" }, { kind: "steady" }),
      ]),
    ).toEqual({
      kind: "out",
      words: "Signed out of devbox: sign in to it again to read it.",
    });
    const updating = linkOf("devbox", { kind: "updating" }, { kind: "steady" });
    expect(out(trying, [updating])).toEqual({
      kind: "out",
      words: "Tend is being updated on devbox.",
    });
    const placing = linkOf(
      "devbox",
      { kind: "updating" },
      {
        kind: "placing",
        build: BuildId.spelled("b1d2"),
        step: { kind: "fetching" },
      },
    );
    expect(out(trying, [placing])).toEqual({
      kind: "out",
      words: "devbox is downloading Tend b1d2",
    });
    for (const link of [updating, placing]) {
      expect(out(down, [link])).toEqual(out(down, []));
      expect(out(signedOut, [link])).toEqual(out(signedOut, []));
    }
    expect(
      out(down, [
        linkOf(
          "devbox",
          { kind: "down", since: "2026-11-19T11:30:00.000Z" },
          { kind: "starting" },
        ),
      ]),
    ).toEqual({ kind: "out", words: "starting Tend on devbox" });
    expect(out(trying, [linkDown])).toEqual({
      kind: "out",
      words: "Not connected since 12:25.",
    });
    expect(out(never, [])).toEqual({
      kind: "out",
      words: "Not connected, and not heard from yet.",
    });
    const stopped: MachineEntry = {
      ...trying,
      reach: { kind: "stopped", at: "2026-11-19T20:40:00.000Z" },
    };
    expect(out(stopped, [updating])).toEqual(out(stopped, []));
    expect(out(stopped, [placing])).toEqual(out(stopped, []));
    expect(out(stopped, [linkDown])).toEqual({
      kind: "out",
      words: "Stopped by you at 21:40.",
    });
    expect(
      out(stopped, [
        linkOf(
          "devbox",
          { kind: "down", since: "2026-11-19T11:30:00.000Z" },
          { kind: "starting" },
        ),
      ]),
    ).toEqual({ kind: "out", words: "starting Tend on devbox" });
  });
});

test("a link starting and recovered file reads stay in history, while new or unrelated failures still count", () => {
  const event = (
    kind: string,
    reason: string,
    subject: string,
    offset: number,
  ) => {
    const at = new Date(NOW + offset).toISOString();
    return { ...group(reason, subject, 1, at, at), kind, reason };
  };
  const started = event("link", "start", "greenhouse", -5000);
  const looked = event("link", "look", "greenhouse", -4000);
  const down = event("downloads", "unreachable", "greenhouse", -3000);
  const up = event("downloads", "reached", "greenhouse", -1000);
  const again = event("downloads", "unreachable", "greenhouse", 0);
  const offline = event("downloads", "unreachable", "shelf", -2000);
  const blocked = event("blocked", "over a second", "the main thread", -2500);
  const shown = (...events: ReportedGroup[]) =>
    healthView(
      [HERE],
      [],
      new Map([["local", read(report(events))]]),
      named,
      NOW,
      BERLIN,
    )[0]!;
  const restored = shown(down, started, looked, up);
  expect(restored.standing).toEqual({ tone: "fine", words: "Healthy" });
  if (restored.body.kind !== "report") throw new Error("No report");
  expect(restored.body.history.map((line) => line.words)).toEqual([
    "reached",
    "unreachable",
    "look",
    "start",
  ]);
  expect(
    shown(offline, started, looked, up, down, blocked).standing.words,
  ).toBe("Needs attention: 2 problems");
  expect(shown(again, up, started, looked).standing.words).toBe(
    "Needs attention: 1 problem",
  );
});
