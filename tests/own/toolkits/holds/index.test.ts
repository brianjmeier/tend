import { describe, expect, test } from "bun:test";

import {
  actsFor,
  defineRole,
  done,
  doneAll,
  isRecord,
  refused,
  type Answer,
  type Json,
  type Tend,
  type TendyId,
} from "tend";
import { garden, type Garden } from "tend/testing";

import { RegionId, startedBy } from "../../../../packages/protocol/src/index";
import values from "../../../../toolkits/values/index";
import holds, { HELD, HOLD } from "./index";

const MINUTE = 60_000;

const CANVAS = RegionId.spelled("canvas");

const role = (id: string, tools: readonly string[]) =>
  defineRole({
    id,
    tools,
    listens: [],
    skills: [],
    settings: [],
    secrets: [],
    board: "board.garden",
    helpers: [],
    carries: [],
    worksIn: { kind: "folder" },
    programTools: "all",
    palette: "role-1",
    offeredFirst: false,
  });

const tendyOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("worn by a Tendy");
  return tend.caller.who.tendy;
};

const whyOf = (answer: Answer): string =>
  answer.kind === "refused" ? answer.refusal.why : answer.kind;

type Planted = {
  readonly g: Garden;
  readonly lead: Tend;
  readonly fixer: Tend;
};

const planted = async (): Promise<Planted> => {
  const g = garden({
    toolkits: [values, holds],
    roles: [role("lead", []), role("fixer", ["holds.merge"])],
  });
  const lead = g.wear("lead");
  const started = startedBy(
    await lead.start({
      role: "fixer",
      parent: actsFor(lead.caller),
      name: null,
      brief: "merge what the lead says",
      machine: null,
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    }),
  );
  if (started === null) throw new Error("the lead started no fixer");
  expect(
    whyOf(
      await lead.call("values.make", {
        name: HOLD,
        label: "Hold merges",
        control: "toggle",
        options: [],
        setting: "on",
        setBy: "person",
        region: CANVAS,
      }),
    ),
  ).toBe("done");
  return { g, lead, fixer: g.tendOf(started) };
};

const turnOff = (g: Garden, lead: Tend): Promise<Answer> =>
  g.pressOn(tendyOf(lead), {
    region: CANVAS,
    at: 0,
    label: "Turn off",
    tool: "values.set",
    input: { name: HOLD, to: "off" },
  });

describe("holds, a toolkit of your own that reads a value its garden's Tendy made", () => {
  test("its supervisor refuses a merge while the value is on, and lets it through once the person sets it off", async () => {
    const { g, lead, fixer } = await planted();
    const held = await fixer.call("holds.merge", { pr: 7 });
    expect(whyOf(await turnOff(g, lead))).toBe("done");
    expect([held, await fixer.call("holds.merge", { pr: 7 })]).toEqual([
      refused("denied", `holds refused holds.merge: ${HELD}`),
      done("merged", 7),
    ]);
  });

  test("a Tendy below that makes its own value off does not lift the hold above it, and no value of the name at all is not held", async () => {
    const { g, lead, fixer } = await planted();
    await fixer.call("values.make", {
      name: HOLD,
      label: "Hold merges",
      control: "toggle",
      options: [],
      setting: "off",
      setBy: "person",
      region: CANVAS,
    });
    const ownOff = await fixer.call("holds.merge", { pr: 7 });
    const bare = garden({
      toolkits: [values, holds],
      roles: [role("fixer", ["holds.merge"])],
    });
    expect([
      ownOff,
      await bare.wear("fixer").call("holds.merge", { pr: 8 }),
    ]).toEqual([
      refused("denied", `holds refused holds.merge: ${HELD}`),
      done("merged", 8),
    ]);
    expect(whyOf(await turnOff(g, lead))).toBe("done");
    expect(await fixer.call("holds.merge", { pr: 9 })).toEqual(
      done("merged", 9),
    );
  });

  test("a garden above hosted on another machine is read there: its hold refuses a merge here until the person sets it off; when that machine does not answer, merges stay held even with every value off", async () => {
    const { g, lead: onMac, fixer } = await planted();
    g.roster.put({
      ...g.roster.roster().entries.find((one) => one.id === tendyOf(onMac))!,
      machine: "devbox" as never,
    });
    const lead = g.tendOf(tendyOf(onMac));
    expect(
      whyOf(
        await lead.call("values.make", {
          name: HOLD,
          label: "Hold merges",
          control: "toggle",
          options: [],
          setting: "on",
          setBy: "person",
          region: CANVAS,
        }),
      ),
    ).toBe("done");
    const held = await fixer.call("holds.merge", { pr: 7 });
    expect(whyOf(await turnOff(g, lead))).toBe("done");
    const merged = await fixer.call("holds.merge", { pr: 7 });
    g.breakOnce("onMachine", 0);
    expect([held, merged, await fixer.call("holds.merge", { pr: 8 })]).toEqual([
      refused("denied", `holds refused holds.merge: ${HELD}`),
      done("merged", 7),
      refused(
        "denied",
        `holds refused holds.merge: a garden above is hosted on another machine and was not read, so a ${HOLD} there may be on: merges stay held`,
      ),
    ]);
  });

  test("a read that is refused holds, whatever kind of refusal it is: with no values toolkit to read, the merge stays held", async () => {
    const g = garden({
      toolkits: [holds],
      roles: [role("fixer", ["holds.merge"])],
    });
    const answer = await g.wear("fixer").call("holds.merge", { pr: 7 });
    expect([
      answer.kind,
      whyOf(answer).startsWith(
        `holds refused holds.merge: ${HOLD} could not be read, so merges stay held: `,
      ),
    ]).toEqual(["refused", true]);
  });

  test("a listener the Fixer wrote reads the same value, by calling values.read", async () => {
    const { g, lead, fixer } = await planted();
    const source = `async (tend) => (await tend.call("values.read", { name: "${HOLD}" })).done.values[0].setting`;
    g.isolate.teach(source, async (tend) => {
      const read = await tend.call("values.read", { name: HOLD });
      const first =
        read.kind === "done" && Array.isArray(read.done["values"])
          ? read.done["values"][0]
          : null;
      return isRecord(first)
        ? ((first["setting"] as Json | undefined) ?? null)
        : null;
    });
    const kept = `async (tend, setting) => (await tend.store.put("hold", setting)).kind`;
    g.isolate.teach(
      kept,
      async (tend, args) =>
        (await tend.store.put("hold", args[0] as Json)).kind,
    );
    expect(
      await fixer.listen({
        id: "hold",
        every: MINUTE,
        when: source,
        then: kept,
      }),
    ).toEqual(doneAll({ listening: "hold", firstLook: expect.any(String) }));
    await g.advance(MINUTE);
    await g.acted();
    const before = await fixer.store.get("hold");
    await turnOff(g, lead);
    await g.advance(MINUTE);
    await g.acted();
    expect([before, await fixer.store.get("hold")]).toEqual(["on", "off"]);
  });
});
