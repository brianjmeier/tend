import { describe, expect, test } from "bun:test";

import { TendyId } from "../../protocol/src/index";
import { bridgeClient } from "./bridge";
import {
  answerOf,
  dataReader,
  isRefused,
  isWaits,
  refusal,
  waits,
} from "./index";
import { realClient } from "./real";

describe("what a call's status and body come back as", () => {
  test("a 202 with a waits frame is a marked wait with its id and machine, and no other value is one", () => {
    const answer = answerOf("tendies.say", 202, {
      waits: { id: "call-7", machine: "devbox" },
    });
    expect([isWaits(answer), isRefused(answer), answer]).toEqual([
      true,
      false,
      { id: "call-7", machine: "devbox" } as never,
    ]);
    expect([
      isWaits({ id: "call-7", machine: "devbox" }),
      isWaits(refusal("unknown", "no")),
      isWaits(null),
      isRefused(waits("call-7", "devbox")),
    ]).toEqual([false, false, false, false]);
  });

  test("a 202 that is not a waits frame is a refusal in words naming the procedure", () => {
    const bodies = [
      { waits: { id: "call-7" } },
      { kind: "done", done: { said: TendyId.spelled("t-moss") } },
      null,
    ];
    const answers = bodies.map((body) => answerOf("tendies.say", 202, body));
    expect(answers.map((one) => [isRefused(one), isWaits(one)])).toEqual([
      [true, false],
      [true, false],
      [true, false],
    ]);
    expect(answers.map((one) => (isRefused(one) ? one : null))).toEqual(
      bodies.map(
        () =>
          ({
            kind: "undecodable",
            why: "tendies.say answered 202 without a waits frame",
          }) as never,
      ),
    );
  });
});

describe("a line of the data stream", () => {
  const frame = (data: unknown): string =>
    JSON.stringify({ kind: "whole", sequence: 3, data });
  const lineOf = (line: string) => dataReader()(line);
  const empty = {
    roles: [],
    tendies: [],
    asks: [],
    answered: [],
    drawn: [],
    pages: [],
    threads: [],
    waiting: [],
    repositories: [],
    descriptions: [],
    views: [],
    appearances: [],
    homesAway: [],
    moves: [],
    machineRoles: [],
    snoozes: [],
    backyards: [],
  };
  const machines = [
    {
      kind: "here",
      machine: "devbox",
      newHome: { kind: "offered" },
      unreached: null,
    },
    {
      kind: "notConnected",
      machine: "local",
      lastConnected: "2026-11-11T11:25:00.000Z",
      reach: {
        kind: "down",
        since: "2026-11-11T11:25:00.000Z",
        cause: "it has not reached this machine again",
        alerting: true,
      },
      redials: false,
    },
  ];

  test("decodes the machines the daemon knows, each with its link's state", () => {
    const line = lineOf(frame({ ...empty, machines, listenerSwitches: [] }));
    expect(line.kind === "data" ? line.data.machines : line.why).toEqual(
      machines as never,
    );
  });

  test("decodes whether each garden's listeners are on or off", () => {
    const listenerSwitches = [
      { garden: "t-home", value: "off" },
      { garden: "t-fern", value: "on" },
    ];
    const line = lineOf(frame({ ...empty, machines, listenerSwitches }));
    expect(
      line.kind === "data" ? line.data.listenerSwitches : line.why,
    ).toEqual(listenerSwitches as never);
  });

  test("is broken when it does not say whether a garden's listeners are on", () => {
    expect([
      lineOf(frame({ ...empty, machines })).kind,
      lineOf(
        frame({
          ...empty,
          machines,
          listenerSwitches: [{ garden: "t-home", value: "sometimes" }],
        }),
      ).kind,
    ]).toEqual(["broken", "broken"]);
  });

  test("decodes the repository each garden's Tendies work in and where it was chosen, and is broken without the list or with one that does not say", () => {
    const repositories = [
      {
        garden: "t-home",
        repository: "/Users/you/code/tend",
        from: { kind: "chosen", at: "t-home" },
        above: { kind: "default" },
      },
      {
        garden: "t-fern",
        repository: "",
        from: { kind: "default" },
        above: { kind: "default" },
      },
    ];
    const line = lineOf(
      frame({ ...empty, machines, listenerSwitches: [], repositories }),
    );
    const { repositories: _left, ...without } = empty;
    expect([
      line.kind === "data" ? line.data.repositories : line.why,
      lineOf(frame({ ...without, machines, listenerSwitches: [] })).kind,
      lineOf(
        frame({
          ...empty,
          machines,
          listenerSwitches: [],
          repositories: [{ garden: "t-home", repository: "/x" }],
        }),
      ).kind,
    ]).toEqual([repositories as never, "broken", "broken"]);
  });

  test("decodes each garden's description in a list of its own, and is broken without the list", () => {
    const descriptions = [
      {
        tendy: "t-home",
        text: 'root = Stack("stack", [Press("Ship it", "play", @Do("Ship the kitchen now."))])',
        kit: 1,
      },
    ];
    const line = lineOf(
      frame({ ...empty, machines, listenerSwitches: [], descriptions }),
    );
    const { descriptions: _left, ...without } = empty;
    expect([
      line.kind === "data" ? line.data.descriptions : line.why,
      lineOf(frame({ ...without, machines, listenerSwitches: [] })).kind,
    ]).toEqual([descriptions as never, "broken"]);
  });

  test("reads a line from the last release, whose connected link says whether its listing was read and whose own machine says nothing of a new Home, as the same line this release sends, offering no new Home", () => {
    const away = [
      { home: "t-fern", to: { kind: "machine", machine: "the loft" } },
    ];
    const lastRelease = {
      ...empty,
      listenerSwitches: [],
      machines: [
        { kind: "here", machine: "the shed" },
        { kind: "connected", machine: "the loft", listed: true },
      ],
      homesAway: away,
    };
    const thisRelease = {
      ...lastRelease,
      machines: [
        {
          kind: "here",
          machine: "the shed",
          newHome: { kind: "waiting", machines: [] },
          unreached: null,
        },
        { kind: "connected", machine: "the loft" },
      ],
    };
    const [last, now] = [
      lineOf(frame(lastRelease)),
      lineOf(frame(thisRelease)),
    ];
    expect(last.kind === "data" ? last.data : last.why).toEqual(
      now.kind === "data" ? now.data : (now.why as never),
    );
    expect(now.kind).toBe("data");
  });

  test("is broken when it does not name the machines", () => {
    expect(lineOf(frame(empty)).kind).toBe("broken");
  });
});

test("the window and the browser put no limit on what is asked at once", () => {
  const window = bridgeClient({
    call: async () => ({ kind: "unreachable" }),
    stream: async () => ({ kind: "closed" }),
  });
  expect(window.asksAtOnce).toBe(Infinity);
  expect(realClient("http://127.0.0.1").asksAtOnce).toBe(Infinity);
});
