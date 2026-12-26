import { describe, expect, test } from "bun:test";

import { decodeWith } from "./decode";
import { PROCEDURES } from "./procedures";

const kindOf = (read: { readonly kind: string }): string => read.kind;

const PICKED = {
  program: "pi",
  credential: { kind: "own" },
  model: "sonnet",
  effort: "high",
};

describe("a pin holds a ladder the garden names, or one route picked for the Tendy", () => {
  const pin = PROCEDURES["tendies.pin"].input;

  test("a pin on a ladder names it, and a pin on a route names its program, the machine's own sign-in or an account home or key tag, its model or null for the program's own, and its effort or null for the model's own", () => {
    const pins = [
      { tendy: "t-1", on: { kind: "ladder", ladder: "agents" } },
      { tendy: "t-1", on: { kind: "route", route: PICKED } },
      {
        tendy: "t-1",
        on: {
          kind: "route",
          route: {
            program: "pi",
            credential: { kind: "tag", name: "team" },
            model: null,
            effort: null,
          },
        },
      },
      {
        tendy: "t-1",
        on: {
          kind: "route",
          route: {
            program: "claude-code",
            credential: { kind: "home", name: "work" },
            model: null,
            effort: null,
          },
        },
      },
    ];
    expect(pins.map((one) => decodeWith(pin, one))).toEqual(
      pins.map((one) => ({ kind: "decoded", value: one as never })),
    );
  });

  test("the old pin that named a ladder alone, a route with no credential, a route missing its effort and a pin of no kind the table gives are refused", () => {
    const { credential: _credential, ...uncredentialed } = PICKED;
    const refused = [
      { tendy: "t-1", ladder: "agents" },
      { tendy: "t-1", on: { kind: "route", route: uncredentialed } },
      {
        tendy: "t-1",
        on: { kind: "route", route: { program: "pi", model: null } },
      },
      { tendy: "t-1", on: { kind: "account", account: "work" } },
    ];
    expect(refused.map((one) => kindOf(decodeWith(pin, one)))).toEqual([
      "refused",
      "refused",
      "refused",
      "refused",
    ]);
  });
});

describe("a start may name its route", () => {
  const start = PROCEDURES["tendies.start"].input;
  const named = {
    role: "builder",
    parent: "t-home",
    name: null,
    brief: "",
    machine: "mac",
    works: { kind: "garden" },
    once: null,
    reads: { kind: "tip" },
    tells: "nobody",
    reach: "all",
  };

  test("a start names a picked route or null for the garden's ladder, and one that leaves the route out is refused", () => {
    const { route: _route, ...without } = { ...named, route: null };
    expect(
      [
        decodeWith(start, { ...named, route: PICKED }),
        decodeWith(start, { ...named, route: null }),
      ].map(kindOf),
    ).toEqual(["decoded", "decoded"]);
    expect(kindOf(decodeWith(start, without))).toBe("refused");
  });
});

describe("what the app is told about a Tendy's route", () => {
  const hosting = PROCEDURES["tendies.hosting"].answer;
  const facts = {
    displayName: "builder 1",
    alive: true,
    role: "builder",
    ladders: ["agents"],
    steps: [],
    worktree: false,
    programs: [{ name: "pi", kind: "pi", shown: "Pi" }],
    facts: [],
    limit: null,
    usage: [],
    can: { steer: true, compact: true },
    commands: [],
    widgets: [],
    continues: false,
  };

  test("its route names the program it runs on, and its pin is a ladder, a picked route or none", () => {
    const runsOn = { program: "pi", model: "sonnet", effort: null };
    const pins = [
      null,
      { kind: "ladder", ladder: "agents" },
      { kind: "route", route: PICKED },
    ];
    expect(
      pins.map((pinned) =>
        kindOf(decodeWith(hosting, { ...facts, pinned, runsOn })),
      ),
    ).toEqual(["decoded", "decoded", "decoded"]);
  });

  test("the ladders it may take are ladder names, and a name no ladder may have is refused", () => {
    const runsOn = { program: "pi", model: null, effort: null };
    expect([
      kindOf(decodeWith(hosting, { ...facts, pinned: null, runsOn })),
      kindOf(
        decodeWith(hosting, { ...facts, ladders: [""], pinned: null, runsOn }),
      ),
    ]).toEqual(["decoded", "refused"]);
  });

  test("a route that does not name its program, and a pin that is a bare ladder name, are refused", () => {
    const refused = [
      { ...facts, pinned: null, runsOn: { model: "sonnet", effort: null } },
      { ...facts, pinned: "agents", runsOn: null },
    ];
    expect(refused.map((one) => kindOf(decodeWith(hosting, one)))).toEqual([
      "refused",
      "refused",
    ]);
  });
});

describe("what may be picked is one read for a Tendy and for a start", () => {
  const picks = PROCEDURES["tendies.picks"];
  const offer = {
    id: "sonnet",
    name: "Sonnet",
    efforts: ["low", "high"],
    defaultEffort: "high",
    preferred: true,
    route: "lab",
    price: { input: 3, output: 15 },
    context: 200000,
    output: 64000,
    reasoning: true,
    images: false,
  };
  const AT = "2026-11-18T09:00:00.000Z";

  test("it is asked for a Tendy, which it addresses, or for a start, which addresses the machine the start names", () => {
    const asked = [
      { kind: "tendy", tendy: "t-1" },
      { kind: "start", parent: "t-home", role: "builder", machine: "devbox" },
    ];
    const read = asked.map((one) => decodeWith(picks.input, one));
    expect(
      read.map((one) => one.kind === "decoded" && picks.addresses(one.value)),
    ).toEqual([
      { kind: "tendy", tendy: "t-1" as never },
      { kind: "machine", machine: "devbox" },
    ]);
  });

  test("a settings page asks for a garden on a machine, which it addresses, with no role", () => {
    const read = decodeWith(picks.input, {
      kind: "garden",
      garden: "t-home",
      machine: "devbox",
    });
    expect(read).toEqual({
      kind: "decoded",
      value: { kind: "garden", garden: "t-home" as never, machine: "devbox" },
    });
    expect(read.kind === "decoded" && picks.addresses(read.value)).toEqual({
      kind: "machine",
      machine: "devbox",
    });
    expect(
      kindOf(decodeWith(picks.input, { kind: "garden", garden: "t-home" })),
    ).toBe("refused");
  });

  test("a start that leaves its role or machine out is refused", () => {
    expect(
      [
        { kind: "start", parent: "t-home", machine: "devbox" },
        { kind: "start", parent: "t-home", role: "builder" },
      ].map((one) => kindOf(decodeWith(picks.input, one))),
    ).toEqual(["refused", "refused"]);
  });

  test("it answers each entry with its name, kind, on or off, its kept models or null when never asked, and the accounts it has on the machine that answers, the ladders the role may take, and the models banned in the garden", () => {
    const answer = {
      entries: [
        {
          name: "pi",
          kind: "pi",
          shown: "Pi",
          on: true,
          models: { listed: { models: [offer], at: AT }, failed: null },
          accounts: [{ kind: "tag", name: "team" }],
        },
        {
          name: "claude-code",
          kind: "claude-code",
          shown: "Claude Code",
          on: false,
          models: { listed: null, failed: { why: "signed out", at: AT } },
          accounts: [{ kind: "home", name: "work" }],
        },
        {
          name: "spare",
          kind: "pi",
          shown: "Pi",
          on: true,
          models: null,
          accounts: [],
        },
      ],
      ladders: ["agents"],
      maps: [
        {
          name: "agents",
          cards: [{ program: "pi", credential: { kind: "tag", name: "team" } }],
        },
      ],
      banned: ["lamp-large"],
    };
    expect(decodeWith(picks.answer, answer)).toEqual({
      kind: "decoded",
      value: answer as never,
    });
    expect(
      kindOf(
        decodeWith(picks.answer, {
          ...answer,
          entries: [{ name: "pi", kind: "pi", shown: "Pi", on: true }],
        }),
      ),
    ).toBe("refused");
  });

  test("a model offered says its route, price, context, most it writes, reasoning and images, each null when its program does not say; one left out or a price below nothing is refused", () => {
    const unsaid = {
      ...offer,
      route: null,
      price: null,
      context: null,
      output: null,
      reasoning: null,
      images: null,
    };
    const withModel = (model: object) => ({
      entries: [
        {
          name: "pi",
          kind: "pi",
          shown: "Pi",
          on: true,
          models: { listed: { models: [model], at: AT }, failed: null },
          accounts: [],
        },
      ],
      ladders: [],
    });
    const { images: _images, ...without } = offer;
    expect(
      [
        offer,
        unsaid,
        without,
        { ...offer, price: { input: -1, output: 2 } },
      ].map((model) => kindOf(decodeWith(picks.answer, withModel(model)))),
    ).toEqual(["decoded", "decoded", "refused", "refused"]);
  });
});
