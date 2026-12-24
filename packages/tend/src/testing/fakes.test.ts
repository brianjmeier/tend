import { describe, expect, test } from "bun:test";

import { done, type CheckId, type Checked, type TendyId } from "tend";
import {
  fakeAdmit,
  fakeChecker,
  fakeIsolate,
  fakeLookup,
  fakeMcpTools,
  fakeRoster,
  fakeWords,
  garden,
} from "tend/testing";
import { RoleId, ToolkitId } from "../../../protocol/src/index";
import type { MachineId } from "../../../world/src/index";
import { CallName, ListenerId } from "../ids";
import type { Caller, GatedCall, RosterEntry } from "../ports";

const entry = (id: string, name: string): RosterEntry => ({
  id: id as TendyId,
  name,
  role: RoleId.spelled("builder"),
  parent: null,
  machine: "mac" as MachineId,
  worktree: null,
  state: { kind: "idle" },
  helping: null,
  reach: "all",
  kept: { kind: "none" },
  turns: 0,
  result: null,
  runsOn: null,
  snooze: { kind: "awake" },
  owing: "nothing",
  generation: 0,
  stall: null,
  restsOn: "nothing",
});

const tendy = (id: string): TendyId => id as TendyId;
const caller: Caller = {
  kind: "tendy",
  who: { kind: "tendy", tendy: tendy("t-1") },
  role: RoleId.spelled("builder"),
  garden: tendy("t-home"),
};
const call = CallName.spelled("hours.now");
const gated = (check: string): GatedCall => ({
  check: check as CheckId,
  caller,
  gated: { kind: "tool", call, input: {}, onlyReads: true },
  at: "2026-01-05T09:00:00Z",
  madeBy: { kind: "caller" },
});
const allow: Checked = {
  kind: "allowed",
  allowed: [
    {
      reason: "reads only",
      by: ToolkitId.spelled("safety-rules"),
      words: null,
    },
  ],
};

describe("FakeRoster and FakeLookup", () => {
  test("a removed Tendy is ended for its id and name, and the roster lists it no more", () => {
    const roster = fakeRoster([entry("t-1", "quiet fern")]);
    const lookup = fakeLookup(roster);
    roster.remove(tendy("t-1"));
    expect(lookup.ended("t-1")).toBe(true);
    expect(lookup.ended("quiet-fern")).toBe(true);
    expect(lookup.find("t-1")).toBeNull();
    expect(lookup.ended("t-2")).toBe(false);
    expect(lookup.asked()).toEqual(["t-1", "quiet-fern", "t-1", "t-2"]);
  });

  test("a watcher sees the roster now and every change until its signal fires", () => {
    const roster = fakeRoster([]);
    const seen: number[] = [];
    const stop = new AbortController();
    roster.watch((now) => seen.push(now.entries.length), stop.signal);
    roster.put(entry("t-1", "quiet fern"));
    stop.abort();
    roster.put(entry("t-2", "busy moss"));
    expect(seen).toEqual([0, 1]);
  });
});

describe("FakeWords", () => {
  test("each listed Tendy is told what the person typed; an ended one is gone and any other unknown", async () => {
    const roster = fakeRoster([
      entry("t-1", "quiet fern"),
      entry("t-2", "busy moss"),
    ]);
    const words = fakeWords(roster);
    words.say(tendy("t-1"), {
      line: "count the cups",
      answered: null,
      at: "2026-01-05T09:00:00Z",
      how: { kind: "typed", from: "here" },
    });
    expect(await words.told(tendy("t-1"))).toEqual({
      kind: "told",
      told: {
        brief: null,
        said: [
          {
            line: "count the cups",
            answered: null,
            at: "2026-01-05T09:00:00Z",
            how: { kind: "typed", from: "here" },
          },
        ],
        pressed: [],
      },
    });
    roster.remove(tendy("t-2"));
    const gone = await words.told(tendy("t-2"));
    expect(gone.kind === "refused" && gone.refusal.kind.kind).toBe("gone");
    const unknown = await words.told(tendy("t-9"));
    expect(unknown.kind === "refused" && unknown.refusal.kind).toEqual({
      kind: "unknown",
      closest: ["t-1"],
    });
  });
});

describe("FakeAdmit", () => {
  test("it admits a hand as the role it wears now, and refuses a call it was told to", () => {
    const admit = fakeAdmit();
    const now: Caller = { ...caller, role: RoleId.spelled("reviewer") };
    admit.wears(now);
    expect(admit.admit({ caller, within: null, call, input: {} })).toEqual({
      kind: "admitted",
      admitted: { caller: now },
    });
    admit.refuse(call, { kind: { kind: "denied" }, why: "not today" });
    expect(admit.admit({ caller, within: null, call, input: {} }).kind).toBe(
      "refused",
    );
    expect(admit.asked()).toHaveLength(2);
  });
});

describe("FakeChecker", () => {
  test("answering answers at once, held once the test answers its check, and silent never", async () => {
    expect(await fakeChecker.answering(allow).check(gated("c-1"))).toEqual(
      allow,
    );
    const held = fakeChecker.held();
    const waiting = held.check(gated("c-2"));
    expect(held.answer("c-9" as CheckId, allow)).toBe(false);
    expect(held.answer("c-2" as CheckId, allow)).toBe(true);
    expect(await waiting).toEqual(allow);
    const silent = fakeChecker.silent();
    const never = await Promise.race([
      silent.check(gated("c-3")).then(() => "answered"),
      Promise.resolve("waiting"),
    ]);
    expect(never).toBe("waiting");
    expect(silent.asked().map((asked) => asked.check)).toEqual([
      "c-3",
    ] as CheckId[]);
  });
});

describe("FakeIsolate", () => {
  test("it runs only source it was taught, as the Tendy whose tend it is handed, and refuses one that outruns its limit on the world's clock", async () => {
    const g = garden({ toolkits: [], roles: [] });
    const isolate = fakeIsolate();
    const home = g.tendOf(g.home);
    expect(await isolate.run("async () => 1", home, [], 1_000)).toMatchObject({
      kind: "refused",
      refusal: { kind: { kind: "invalid" } },
    });
    isolate.teach(
      "async (tend, n) => n + 1",
      async (_tend, args) => (args[0] as number) + 1,
    );
    expect(
      await isolate.run("async (tend, n) => n + 1", home, [2], 1_000),
    ).toEqual({ kind: "answered", value: 3 });
    isolate.teach(
      "async () => new Promise(() => {})",
      () => new Promise(() => {}),
    );
    const slow = isolate.run(
      "async () => new Promise(() => {})",
      home,
      [],
      1_000,
    );
    g.clock.advance(1_000);
    expect(await slow).toMatchObject({
      kind: "refused",
      refusal: {
        kind: { kind: "unreachable" },
        why: "the source did not answer within 1 s",
      },
    });
    expect(isolate.ran().map((run) => run.by)).toEqual([
      { kind: "tendy", tendy: g.home },
      { kind: "tendy", tendy: g.home },
    ]);
  });
});

describe("FakeMcpTools", () => {
  test("it lists one listing, answers each call as told, and keeps every call and repeat", async () => {
    const tools = fakeMcpTools({
      tools: [
        {
          call,
          input: {
            type: "object",
            additionalProperties: false,
            required: [],
            properties: {},
          },
        },
      ],
    });
    expect((await tools.call(tendy("t-1"), call, {})).kind).toBe("refused");
    tools.answer(call, done("working", true));
    const repeat = {
      listener: ListenerId.spelled("l-1"),
      allowed: "abc" as never,
    };
    expect(await tools.check(tendy("t-1"), repeat, call, {})).toEqual(
      done("working", true),
    );
    const missing = await tools.call(
      tendy("t-1"),
      CallName.spelled("hours.then"),
      {},
    );
    expect(missing.kind === "refused" && missing.refusal.kind).toEqual({
      kind: "unknown",
      closest: ["hours.now"],
    });
    expect(tools.list(tendy("t-1")).tools).toHaveLength(1);
    expect([
      tools.listed().length,
      tools.called().length,
      tools.repeated().length,
    ]).toEqual([1, 3, 1]);
  });
});
