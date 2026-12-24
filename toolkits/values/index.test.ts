import { describe, expect, test } from "bun:test";

import {
  actsFor,
  defineRole,
  FAR_READ_MS,
  defineTool,
  defineToolkit,
  done,
  doneAll,
  getTendy,
  refused,
  ToolkitId,
  type Answer,
  type Json,
  type Ruling,
  type Tend,
  type TendyId,
  type View,
} from "tend";
import {
  contract,
  garden,
  type Garden,
  type MakeValuesBench,
} from "tend/testing";

import { RegionId, startedBy } from "../../packages/protocol/src/index";

import values, {
  LABEL_AT_MOST,
  NAME_AT_MOST,
  OPTION_AT_MOST,
  OPTIONS_AT_MOST,
  VALUES_AT_MOST,
  WORDS_AT_MOST,
} from "./index";

const drawing = (id: string) => ({
  id,
  title: null,
  component: "drawn",
  source: { name: "garden.drawing", params: { drawing: id } },
});

const deck = defineToolkit({
  id: "deck",
  name: "Deck",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {},
  listens: [],
  words: {},
  publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {
    values: [
      {
        id: "canvas",
        title: null,
        component: "canvas",
        source: { name: "garden.canvas", params: {} },
      },
      drawing("holds"),
      drawing("notes"),
    ],
  },
  results: [],
  ended: async () => {},
});

const role = (id: string) =>
  defineRole({
    id,
    tools: [],
    listens: [],
    skills: [],
    settings: [],
    secrets: [],
    board: "deck.values",
    helpers: [],
    carries: [],
    worksIn: { kind: "folder" },
    programTools: "all",
    palette: "role-1",
    offeredFirst: false,
  });

const planted = () =>
  garden({ toolkits: [values, deck], roles: [role("lead"), role("fixer")] });

const whyOf = (answer: Answer): string =>
  answer.kind === "refused" ? answer.refusal.why : answer.kind;

const kindOf = (answer: Answer): string =>
  answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind;

const tendyOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("worn by a Tendy");
  return tend.caller.who.tendy;
};

const HOLD = {
  name: "merge-hold",
  label: "Hold merges",
  control: "toggle",
  options: [],
  setting: "on",
  setBy: "person",
  region: "holds",
};

const listedOf = (answer: Answer): readonly Json[] =>
  answer.kind === "done" && Array.isArray(answer.done["values"])
    ? answer.done["values"]
    : [];

const fieldOf = (value: Json, field: string): Json =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? ((value as { readonly [key: string]: Json })[field] ?? null)
    : null;

const settingsOf = (answer: Answer): Json =>
  answer.kind === "done"
    ? listedOf(answer).map((one) => fieldOf(one, "setting"))
    : whyOf(answer);

const nearestOf = (answer: Answer, field: string): Json =>
  fieldOf(listedOf(answer)[0] ?? null, field);

const drawnOn = (g: Garden, tendy: TendyId, region: string): View | null =>
  g
    .record()
    .draws.filter((one) => one.on === tendy && one.region === region)
    .at(-1)?.view ?? null;

const below = async (g: Garden, parent: Tend): Promise<Tend> => {
  const started = await parent.start({
    role: "fixer",
    parent: actsFor(parent.caller),
    name: null,
    brief: "fix what the lead asks",
    machine: null,
    route: null,
    works: { kind: "garden" },
    once: null,
    reads: { kind: "tip" },
    tells: "nobody",
    reach: "all",
  });
  const id = startedBy(started);
  if (id === null) throw new Error(whyOf(started));
  return g.tendOf(id);
};

describe("values, a toolkit every role holds", () => {
  test("a role that picks none of its tools is still listed the three a Tendy calls, since every role holds it", () => {
    const g = planted();
    const lead = g.wear("lead");
    const listed = g
      .holds(getTendy(g.roster.roster(), tendyOf(lead))!)
      .tools.map((one) => String(one.call));
    expect(listed).toEqual(["values.make", "values.set", "values.read"]);
  });
});

describe("values.make", () => {
  test("a Tendy makes a toggle in its own garden: it is drawn where the maker says, by the Values toolkit, as its label, its setting and a press on values.set, and it reads back", async () => {
    const g = planted();
    const lead = g.wear("lead");
    expect(await lead.call("values.make", HOLD)).toEqual(
      doneAll({ made: "merge-hold", setting: "on", board: "drawn" }),
    );
    expect([
      ...new Set(g.record().draws.map((one) => JSON.stringify(one.made))),
    ]).toEqual([
      JSON.stringify({ kind: "toolkit", toolkit: ToolkitId.spelled("values") }),
    ]);
    expect(drawnOn(g, tendyOf(lead), "holds")).toEqual({
      kind: "stack",
      items: [
        {
          kind: "card",
          items: [
            { kind: "heading", text: "Hold merges", level: 3 },
            {
              kind: "row",
              items: [
                { kind: "word", words: "On", tone: "calm" },
                {
                  kind: "press",
                  label: "Turn off",
                  tool: "values.set",
                  input: { name: "merge-hold", to: "off" },
                  open: [],
                  glyph: "off",
                },
              ],
            },
          ],
        },
      ],
    });
    expect(await lead.call("values.read", { name: "merge-hold" })).toEqual(
      doneAll({
        values: [
          {
            garden: tendyOf(lead),
            maker: tendyOf(lead),
            label: "Hold merges",
            control: "toggle",
            options: [],
            setting: "on",
            setBy: "person",
          },
        ],
        unread: [],
        closest: [],
      }),
    );
  });

  test("a choice is drawn with a press for each option it is not set to, and words with a press that leaves what to set open", async () => {
    const g = planted();
    const lead = g.wear("lead");
    await lead.call("values.make", {
      name: "method",
      label: "How to merge",
      control: "choice",
      options: ["squash", "rebase", "merge"],
      setting: "squash",
      setBy: "person",
      region: "holds",
    });
    await lead.call("values.make", {
      name: "note",
      label: "A note for the Fixer",
      control: "words",
      options: [],
      setting: "",
      setBy: "person and maker",
      region: "notes",
    });
    expect(drawnOn(g, tendyOf(lead), "holds")).toEqual({
      kind: "stack",
      items: [
        {
          kind: "card",
          items: [
            { kind: "heading", text: "How to merge", level: 3 },
            {
              kind: "row",
              items: [
                { kind: "word", words: "squash", tone: "calm" },
                {
                  kind: "press",
                  label: "Set to rebase",
                  tool: "values.set",
                  input: { name: "method", to: "rebase" },
                  open: [],
                  glyph: "on",
                },
                {
                  kind: "press",
                  label: "Set to merge",
                  tool: "values.set",
                  input: { name: "method", to: "merge" },
                  open: [],
                  glyph: "on",
                },
              ],
            },
          ],
        },
      ],
    });
    expect(drawnOn(g, tendyOf(lead), "notes")).toEqual({
      kind: "stack",
      items: [
        {
          kind: "card",
          items: [
            { kind: "heading", text: "A note for the Fixer", level: 3 },
            {
              kind: "word",
              words: `${getTendy(g.roster.roster(), tendyOf(lead))!.name} may set this too`,
              tone: "calm",
            },
            {
              kind: "row",
              items: [
                { kind: "word", words: "Nothing written", tone: "calm" },
                {
                  kind: "press",
                  label: "Write it",
                  tool: "values.set",
                  input: { name: "note" },
                  open: ["to"],
                  glyph: "play",
                },
              ],
            },
          ],
        },
      ],
    });
  });

  test("two values drawn into one region are both drawn there, in the order of their names", async () => {
    const g = planted();
    const lead = g.wear("lead");
    await lead.call("values.make", {
      ...HOLD,
      name: "release-hold",
      label: "Hold releases",
    });
    await lead.call("values.make", HOLD);
    const drawn = drawnOn(g, tendyOf(lead), "holds");
    const labels =
      drawn !== null && drawn.kind === "stack"
        ? drawn.items.map((card) =>
            card.kind === "card" && card.items[0]?.kind === "heading"
              ? card.items[0].text
              : card.kind,
          )
        : drawn;
    expect(labels).toEqual(["Hold merges", "Hold releases"]);
  });

  test("what a value is made with is checked, in words, and nothing is made or drawn", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const making = (change: Record<string, Json>) =>
      lead.call("values.make", { ...HOLD, ...change });
    const long = "x".repeat(LABEL_AT_MOST + 1);
    const answers = [
      await making({ name: "Merge Hold" }),
      await making({ name: "m".repeat(NAME_AT_MOST + 1) }),
      await making({ label: long }),
      await making({ label: " " }),
      await making({ label: "Hold\nmerges" }),
      await making({ options: ["on", "off"] }),
      await making({ control: "words", options: ["a", "b"] }),
      await making({
        control: "choice",
        options: ["squash"],
        setting: "squash",
      }),
      await making({
        control: "choice",
        options: Array.from(
          { length: OPTIONS_AT_MOST + 1 },
          (_, at) => `way ${at}`,
        ),
        setting: "way 0",
      }),
      await making({
        control: "choice",
        options: ["squash", "squash"],
        setting: "squash",
      }),
      await making({
        control: "choice",
        options: ["squash", "o".repeat(OPTION_AT_MOST + 1)],
        setting: "squash",
      }),
      await making({
        control: "choice",
        options: ["squash", "rebase"],
        setting: "merge",
      }),
      await making({ setting: "maybe" }),
      await making({
        control: "words",
        setting: "w".repeat(WORDS_AT_MOST + 1),
      }),
    ];
    expect(answers.map(whyOf)).toEqual([
      'a value\'s name is 1 to 40 lowercase letters, digits and dashes, starting with a letter, as merge-hold, and "Merge Hold" is not one: nothing was made',
      `a value's name is 1 to 40 lowercase letters, digits and dashes, starting with a letter, as merge-hold, and "${"m".repeat(41)}" is not one: nothing was made`,
      "a value's label is what the person reads on the board, 1 to 60 characters on one line, and this one has 61: nothing was made",
      "a value's label is what the person reads on the board, 1 to 60 characters on one line, and this one is empty: nothing was made",
      "a value's label is what the person reads on the board, 1 to 60 characters on one line, and this one runs over more than one line: nothing was made",
      "a toggle states no options, since it is on or off: give options as []: nothing was made",
      "words state no options, since they are typed: give options as []: nothing was made",
      "a choice states 2 to 12 options, and this one states 1: nothing was made",
      "a choice states 2 to 12 options, and this one states 13: nothing was made",
      'a choice states each option once, and "squash" is stated twice: nothing was made',
      `each option of a choice is 1 to 40 characters on one line, and "${"o".repeat(41)}" is not: nothing was made`,
      'Hold merges is set to one of its options, "squash" or "rebase", and not to "merge": nothing was made',
      'Hold merges is a toggle, set to on or off, and not to "maybe": nothing was made',
      "Hold merges takes at most 280 characters of words, and these have 281: nothing was made",
    ]);
    expect([g.record().draws, await g.keys("values")]).toEqual([[], []]);
  });

  test("only a Tendy makes a value, in its own garden: the person is refused in words", async () => {
    const g = planted();
    const answer = await g.press(g.home).call("values.make", HOLD);
    expect([kindOf(answer), whyOf(answer)]).toEqual([
      "denied",
      "a value is made by a Tendy, in its own garden: the person sets one from the board, and a supervisor and a toolkit's own hand make none",
    ]);
  });

  test(`a garden holds at most ${VALUES_AT_MOST} values, and one more is refused in words`, async () => {
    const g = planted();
    const lead = g.wear("lead");
    for (const at of Array.from({ length: VALUES_AT_MOST }, (_, at) => at))
      await lead.call("values.make", { ...HOLD, name: `hold-${at}` });
    expect(
      whyOf(await lead.call("values.make", { ...HOLD, name: "one-more" })),
    ).toBe(
      `your garden holds ${VALUES_AT_MOST} values, as many as a garden holds: nothing was made`,
    );
  });

  test("the same Tendy making a name again with the same control and the same who sets it changes its label and leaves its setting; with another control it is refused in words", async () => {
    const g = planted();
    const lead = g.wear("lead");
    await lead.call("values.make", HOLD);
    await g.pressOn(tendyOf(lead), {
      region: RegionId.spelled("holds"),
      at: 0,
      label: "Turn off",
      tool: "values.set",
      input: { name: "merge-hold", to: "off" },
    });
    expect(
      await lead.call("values.make", { ...HOLD, label: "Hold every merge" }),
    ).toEqual(
      doneAll({ remade: "merge-hold", setting: "off", board: "drawn" }),
    );
    const read = await lead.call("values.read", { name: "merge-hold" });
    expect([nearestOf(read, "label"), nearestOf(read, "setting")]).toEqual([
      "Hold every merge",
      "off",
    ]);
    expect(
      whyOf(await lead.call("values.make", { ...HOLD, control: "words" })),
    ).toBe(
      "your garden already holds merge-hold, a toggle set by the person alone: make it again with the same control and the same who sets it to change its label, or name another value",
    );
    expect(
      whyOf(
        await lead.call("values.make", { ...HOLD, setBy: "person and maker" }),
      ),
    ).toBe(
      "your garden already holds merge-hold, a toggle set by the person alone: make it again with the same control and the same who sets it to change its label, or name another value",
    );
  });
});

describe("a make whose card cannot be drawn again once the value is kept", () => {
  const drawsOnce = (tend: Tend): Tend => {
    let draws = 0;
    return {
      ...tend,
      draw: async (region, view) => {
        draws += 1;
        return draws === 1
          ? tend.draw(region, view, "own")
          : refused("invalid", "the region left the board");
      },
    };
  };

  const made = values.tools["make"]!;

  const losingItsRegion = (g: Garden): void =>
    g.swap({
      kind: "toolkit",
      toolkit: {
        ...values,
        tools: {
          ...values.tools,
          make: {
            ...made,
            call: (tend, input) => made.call(drawsOnce(tend), input as never),
          },
        },
      },
    });

  test("says the board may not show the value as it is kept now, and never that it shows it as before", async () => {
    const g = planted();
    const lead = g.wear("lead");
    losingItsRegion(g);
    expect(await lead.call("values.make", HOLD)).toEqual(
      doneAll({
        made: "merge-hold",
        setting: "on",
        board:
          "the board may not show merge-hold as it is kept now: the region left the board",
      }),
    );
  });

  test("a make refused after its card was drawn says the board may still show a card for it", async () => {
    const g = planted();
    const lead = g.wear("lead");
    for (const at of Array.from({ length: VALUES_AT_MOST }, (_, at) => at))
      await lead.call("values.make", { ...HOLD, name: `hold-${at}` });
    losingItsRegion(g);
    expect(
      whyOf(await lead.call("values.make", { ...HOLD, name: "one-more" })),
    ).toBe(
      `your garden holds ${VALUES_AT_MOST} values, as many as a garden holds: nothing was made; the board may still show a card for one-more: the region left the board`,
    );
  });
});

describe("values.set", () => {
  test("the person sets a value from its press on the maker's board, the setting is read after it, and what is drawn shows it", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const own = tendyOf(lead);
    await lead.call("values.make", HOLD);
    const answer = await g.pressOn(own, {
      region: RegionId.spelled("holds"),
      at: 0,
      label: "Turn off",
      tool: "values.set",
      input: { name: "merge-hold", to: "off" },
    });
    expect(answer).toEqual(
      doneAll({ set: "merge-hold", setting: "off", board: "drawn again" }),
    );
    expect(
      settingsOf(await lead.call("values.read", { name: "merge-hold" })),
    ).toEqual(["off"]);
    const drawn = drawnOn(g, own, "holds");
    expect(
      drawn !== null &&
        drawn.kind === "stack" &&
        drawn.items[0]?.kind === "card"
        ? drawn.items[0].items[1]
        : drawn,
    ).toEqual({
      kind: "row",
      items: [
        { kind: "word", words: "Off", tone: "calm" },
        {
          kind: "press",
          label: "Turn on",
          tool: "values.set",
          input: { name: "merge-hold", to: "on" },
          open: [],
          glyph: "on",
        },
      ],
    });
  });

  test("the person writes words in the press's open field, and they are the setting", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const own = tendyOf(lead);
    await lead.call("values.make", {
      name: "note",
      label: "A note for the Fixer",
      control: "words",
      options: [],
      setting: "",
      setBy: "person",
      region: "notes",
    });
    const answer = await g.pressOn(own, {
      region: RegionId.spelled("notes"),
      at: 0,
      label: "Write it",
      tool: "values.set",
      input: { name: "note", to: "rebase before you merge" },
    });
    expect([
      kindOf(answer),
      settingsOf(await lead.call("values.read", { name: "note" })),
    ]).toEqual(["done", ["rebase before you merge"]]);
  });

  test("the Tendy that made a value sets it when its maker said so, and what is drawn on its board shows it", async () => {
    const g = planted();
    const lead = g.wear("lead");
    await lead.call("values.make", { ...HOLD, setBy: "person and maker" });
    expect(
      await lead.call("values.set", { name: "merge-hold", to: "off" }),
    ).toEqual(
      doneAll({ set: "merge-hold", setting: "off", board: "drawn again" }),
    );
    const drawn = drawnOn(g, tendyOf(lead), "holds");
    expect(JSON.stringify(drawn).includes('"words":"Off"')).toBe(true);
  });

  test("a value set by the person alone is refused to its maker in words that say who may, and a Tendy below finds no value of its garden above to set", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const fixer = await below(g, lead);
    await lead.call("values.make", HOLD);
    await lead.call("values.make", {
      ...HOLD,
      name: "release-hold",
      label: "Hold releases",
      setBy: "person and maker",
    });
    const answers = [
      await lead.call("values.set", { name: "merge-hold", to: "off" }),
      await fixer.call("values.set", { name: "release-hold", to: "off" }),
    ];
    expect(answers.map((one) => [kindOf(one), whyOf(one)])).toEqual([
      [
        "denied",
        "merge-hold is set by the person alone, from the board: its maker said so, so nothing was set",
      ],
      [
        "unknown",
        "no value is called release-hold in this garden, so nothing was set",
      ],
    ]);
    expect(
      settingsOf(await lead.call("values.read", { name: "release-hold" })),
    ).toEqual(["on"]);
  });

  test("a setting the control does not take is refused in words, and nothing is set", async () => {
    const g = planted();
    const lead = g.wear("lead");
    await lead.call("values.make", { ...HOLD, setBy: "person and maker" });
    expect(
      whyOf(
        await lead.call("values.set", { name: "merge-hold", to: "off please" }),
      ),
    ).toBe(
      'Hold merges is a toggle, set to on or off, and not to "off please": nothing was set',
    );
    expect(
      settingsOf(await lead.call("values.read", { name: "merge-hold" })),
    ).toEqual(["on"]);
  });

  test("a name the setter's own garden does not hold is refused in words, naming the closest there", async () => {
    const g = planted();
    const lead = g.wear("lead");
    await lead.call("values.make", HOLD);
    const answer = await g
      .press(tendyOf(lead))
      .call("values.set", { name: "merge-held", to: "off" });
    expect(answer).toEqual({
      kind: "refused",
      refusal: {
        kind: { kind: "unknown", closest: ["merge-hold"] },
        why: "no value is called merge-held in this garden, so nothing was set",
      },
    });
  });
});

describe("values.read", () => {
  test("a Tendy below reads the value of the garden it stands in, and one beside it does not", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const fixer = await below(g, lead);
    const beside = g.wear("fixer");
    await lead.call("values.make", HOLD);
    expect(
      settingsOf(await fixer.call("values.read", { name: "merge-hold" })),
    ).toEqual(["on"]);
    expect(await beside.call("values.read", { name: "merge-hold" })).toEqual(
      doneAll({ values: [], unread: [], closest: [] }),
    );
  });

  test("a garden sleeping in the Backyard reads the value of the garden it grew in, not the Backyard's", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const fixer = await below(g, lead);
    const yard = g.wear("fixer");
    const entry = getTendy(g.roster.roster(), tendyOf(fixer))!;
    g.roster.put({
      ...entry,
      parent: tendyOf(yard),
      snooze: {
        kind: "snoozed",
        until: "2026-12-14T09:00:00.000Z" as never,
        with: entry.id,
        grewIn: tendyOf(lead),
      },
    });
    await lead.call("values.make", HOLD);
    await yard.call("values.make", { ...HOLD, setting: "off" });
    expect(
      settingsOf(await fixer.call("values.read", { name: "merge-hold" })),
    ).toEqual(["on"]);
  });

  test("no value of the name in reach is an answer, with the closest names in reach, and not a refusal", async () => {
    const g = planted();
    const lead = g.wear("lead");
    await lead.call("values.make", HOLD);
    expect(await lead.call("values.read", { name: "merge-held" })).toEqual(
      doneAll({ values: [], unread: [], closest: ["merge-hold"] }),
    );
  });

  test("a read whose walk up finds a garden that is not on the roster is refused as gone, and never answers what it could reach", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const fixer = await below(g, lead);
    await fixer.call("values.make", { ...HOLD, setting: "off" });
    g.roster.remove(tendyOf(lead));
    const answer = await fixer.call("values.read", { name: "merge-hold" });
    expect([kindOf(answer), whyOf(answer)]).toEqual([
      "gone",
      `the garden above ${getTendy(g.roster.roster(), tendyOf(fixer))!.name}, ${tendyOf(lead)}, is not on the roster, so the values of merge-hold in reach cannot be read`,
    ]);
  });

  test("every value of the name in reach is read, nearest first, each with the garden that holds it, and none is picked", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const fixer = await below(g, lead);
    const deeper = await below(g, fixer);
    await fixer.call("values.make", { ...HOLD, setting: "off" });
    expect(await lead.call("values.make", HOLD)).toEqual(
      doneAll({ made: "merge-hold", setting: "on", board: "drawn" }),
    );
    const entry = (tendy: TendyId, setting: string): Json => ({
      garden: tendy,
      maker: tendy,
      label: "Hold merges",
      control: "toggle",
      options: [],
      setting,
      setBy: "person",
    });
    expect(await deeper.call("values.read", { name: "merge-hold" })).toEqual(
      doneAll({
        values: [entry(tendyOf(fixer), "off"), entry(tendyOf(lead), "on")],
        unread: [],
        closest: [],
      }),
    );
    expect(
      settingsOf(await lead.call("values.read", { name: "merge-hold" })),
    ).toEqual(["on"]);
  });
});

describe("a garden above hosted on another machine", () => {
  const onDevbox = (g: Garden, tendy: TendyId): string => {
    const entry = getTendy(g.roster.roster(), tendy)!;
    g.roster.put({ ...entry, machine: "devbox" as never });
    return entry.name;
  };

  const leadOnDevbox = (
    g: Garden,
  ): { readonly lead: Tend; readonly name: string } => {
    const worn = g.wear("lead");
    const name = onDevbox(g, tendyOf(worn));
    return { lead: g.tendOf(tendyOf(worn)), name };
  };

  const entry = (tendy: TendyId, setting: string): Json => ({
    garden: tendy,
    maker: tendy,
    label: "Hold merges",
    control: "toggle",
    options: [],
    setting,
    setBy: "person",
  });

  test("is read on that machine by values.readHere, in Tend's hand, at the time of the read: its values come nearest first with the values here, and nothing is unread", async () => {
    const g = planted();
    const { lead, name } = leadOnDevbox(g);
    const fixer = await below(g, lead);
    await lead.call("values.make", HOLD);
    await fixer.call("values.make", { ...HOLD, setting: "off" });
    expect(name).toBe(getTendy(g.roster.roster(), tendyOf(lead))!.name);
    expect(await fixer.call("values.read", { name: "merge-hold" })).toEqual(
      doneAll({
        values: [entry(tendyOf(fixer), "off"), entry(tendyOf(lead), "on")],
        unread: [],
        closest: [],
      }),
    );
    await g.pressOn(tendyOf(lead), {
      region: RegionId.spelled("holds"),
      at: 0,
      label: "Turn off",
      tool: "values.set",
      input: { name: "merge-hold", to: "off" },
    });
    expect(
      settingsOf(await fixer.call("values.read", { name: "merge-hold" })),
    ).toEqual(["off", "off"]);
    expect(
      g.record().ranOn.map((one) => [one.machine, one.call, one.input]),
    ).toEqual(
      [0, 1].map(() => [
        "devbox",
        "values.readHere",
        { name: "merge-hold", gardens: [tendyOf(lead)] },
      ]),
    );
  });

  test("no value of the name there or here is an answer, with the closest names of both", async () => {
    const g = planted();
    const { lead } = leadOnDevbox(g);
    const fixer = await below(g, lead);
    await lead.call("values.make", HOLD);
    await fixer.call("values.make", {
      ...HOLD,
      name: "note",
      label: "A note",
      control: "words",
      setting: "",
    });
    expect(await fixer.call("values.read", { name: "merge-held" })).toEqual(
      doneAll({ values: [], unread: [], closest: ["merge-hold", "note"] }),
    );
  });

  test("a machine that does not answer leaves each of its gardens above unread, in its words, and never says no value is called so; the values here are still read", async () => {
    const g = planted();
    const { lead, name } = leadOnDevbox(g);
    const fixer = await below(g, lead);
    await lead.call("values.make", { ...HOLD, setting: "off" });
    await fixer.call("values.make", HOLD);
    g.breakOnce("onMachine", 0);
    expect(await fixer.call("values.read", { name: "merge-hold" })).toEqual(
      doneAll({
        values: [entry(tendyOf(fixer), "on")],
        unread: [
          {
            garden: tendyOf(lead),
            name,
            machine: "devbox",
            why: "devbox did not answer: the fake garden broke this once, as it was told to",
          },
        ],
        closest: [],
      }),
    );
  });

  test("an older Tend there, which has no values.readHere, leaves its gardens unread in words that say to update Tend there", async () => {
    const g = planted();
    const { lead, name } = leadOnDevbox(g);
    const fixer = await below(g, lead);
    await lead.call("values.make", { ...HOLD, setting: "off" });
    g.swap({
      kind: "toolkit",
      toolkit: {
        ...values,
        tools: {
          make: values.tools["make"]!,
          set: values.tools["set"]!,
          read: values.tools["read"]!,
        },
      },
    });
    expect(await fixer.call("values.read", { name: "merge-hold" })).toEqual(
      doneAll({
        values: [],
        unread: [
          {
            garden: tendyOf(lead),
            name,
            machine: "devbox",
            why: "devbox runs an older Tend, which reads no values for another machine: update Tend there",
          },
        ],
        closest: [],
      }),
    );
  });

  test("an answer there in a shape this Tend does not read leaves its gardens unread, and says so", async () => {
    const g = planted();
    const { lead, name } = leadOnDevbox(g);
    const fixer = await below(g, lead);
    const odd = {
      ...values.tools["readHere"]!,
      call: async () => doneAll({ gardens: "all of them" }),
    };
    g.swap({
      kind: "toolkit",
      toolkit: { ...values, tools: { ...values.tools, readHere: odd } },
    });
    const read = await fixer.call("values.read", { name: "merge-hold" });
    const unread =
      read.kind === "done" && Array.isArray(read.done["unread"])
        ? read.done["unread"]
        : [];
    expect([
      listedOf(read),
      unread.map((one) => [
        fieldOf(one, "garden"),
        fieldOf(one, "name"),
        String(fieldOf(one, "why")).startsWith(
          "devbox answered in a shape this Tend does not read",
        ),
      ]),
    ]).toEqual([[], [[tendyOf(lead), name, true]]]);
  });

  test("a refusal there that is not an older Tend's is never said to be one: no link from here, no Home known there, no values toolkit there", async () => {
    const answered = async (refusing: Answer): Promise<Json> => {
      const g = planted();
      const worn = g.wear("lead");
      g.roster.put({
        ...getTendy(g.roster.roster(), tendyOf(worn))!,
        machine: "devbox" as never,
      });
      const fixer = await below(g, g.tendOf(tendyOf(worn)));
      g.swap({
        kind: "toolkit",
        toolkit: {
          ...values,
          tools: {
            ...values.tools,
            readHere: {
              ...values.tools["readHere"]!,
              call: async () => refusing,
            },
          },
        },
      });
      const read = await fixer.call("values.read", { name: "merge-hold" });
      return read.kind === "done" && Array.isArray(read.done["unread"])
        ? read.done["unread"].map((one) => fieldOf(one, "why"))
        : whyOf(read);
    };
    expect([
      await answered(
        refused(
          { kind: "unknown", closest: ["local", "devbox"] },
          "Tend links no machine devbox, so tools.run is not asked there",
        ),
      ),
      await answered(
        refused(
          { kind: "unknown", closest: [] },
          "values.readHere is run over the root's garden, and no Home is known to this daemon yet",
        ),
      ),
      await answered(
        refused(
          { kind: "unknown", closest: [] },
          "no tool is called values.readHere",
        ),
      ),
    ]).toEqual([
      [
        "there is no link from here to devbox, so it is not read: Tend links no machine devbox, so tools.run is not asked there",
      ],
      [
        "devbox did not answer: values.readHere is run over the root's garden, and no Home is known to this daemon yet",
      ],
      ["devbox did not answer: no tool is called values.readHere"],
    ]);
  });

  test("a value answered there under another name than the one asked is not read as that name", async () => {
    const g = planted();
    const worn = g.wear("lead");
    g.roster.put({
      ...getTendy(g.roster.roster(), tendyOf(worn))!,
      machine: "devbox" as never,
    });
    const lead = g.tendOf(tendyOf(worn));
    const fixer = await below(g, lead);
    const other = {
      ...HOLD,
      name: "release-hold",
      setting: "off",
      maker: tendyOf(lead),
    };
    g.swap({
      kind: "toolkit",
      toolkit: {
        ...values,
        tools: {
          ...values.tools,
          readHere: {
            ...values.tools["readHere"]!,
            call: async () =>
              doneAll({
                gardens: [
                  {
                    garden: tendyOf(lead),
                    values: [other],
                    names: ["release-hold"],
                  },
                ],
                unhosted: [],
              }),
          },
        },
      },
    });
    expect(await fixer.call("values.read", { name: "merge-hold" })).toEqual(
      doneAll({ values: [], unread: [], closest: ["release-hold"] }),
    );
  });

  test("values.readHere judges what it hosts by the machine it runs on, and a caller that names a machine is refused", async () => {
    const probe = defineTool({
      says: "Runs values.readHere on devbox.",
      input: { says: "string" },
      onlyReads: true,
      calledBy: "anyone",
      call: async (tend, input) =>
        tend.onMachine("devbox", "values.readHere", {
          name: "merge-hold",
          gardens: [actsFor(tend.caller)],
          ...(input.says === "" ? {} : { machine: input.says }),
        }),
    });
    const g = garden({
      toolkits: [{ ...values, tools: { ...values.tools, probe } }, deck],
      roles: [role("lead"), role("fixer")],
    });
    const lead = g.wear("lead");
    await lead.call("values.make", HOLD);
    const name = getTendy(g.roster.roster(), tendyOf(lead))!.name;
    const saying = await lead.call("values.probe", { says: "mac" });
    expect(await lead.call("values.probe", { says: "" })).toEqual(
      doneAll({
        gardens: [],
        unhosted: [
          {
            garden: tendyOf(lead),
            why: `devbox does not host ${name}: it runs on mac`,
          },
        ],
      }),
    );
    expect([
      kindOf(saying),
      whyOf(saying).startsWith(
        'values.readHere: The input carries an unknown key "machine"',
      ),
    ]).toEqual(["invalid", true]);
  });

  test("values.readHere answers only the gardens the machine named hosts and says why of each other one; in a Tendy's hand it is refused", async () => {
    const probe = {
      says: "Runs values.readHere on devbox.",
      input: {},
      onlyReads: true,
      calledBy: "anyone" as const,
      call: async (tend: Tend) =>
        tend.onMachine("devbox", "values.readHere", {
          name: "merge-hold",
          gardens: [actsFor(tend.caller), "ghost"],
        }),
    };
    const g = garden({
      toolkits: [{ ...values, tools: { ...values.tools, probe } }, deck],
      roles: [role("lead"), role("fixer")],
    });
    const here = g.wear("lead");
    await here.call("values.make", HOLD);
    const name = getTendy(g.roster.roster(), tendyOf(here))!.name;
    expect(await here.call("values.probe", {})).toEqual(
      doneAll({
        gardens: [],
        unhosted: [
          {
            garden: tendyOf(here),
            why: `devbox does not host ${name}: it runs on mac`,
          },
          { garden: "ghost", why: "devbox knows no garden ghost" },
        ],
      }),
    );
    onDevbox(g, tendyOf(here));
    const lead = g.tendOf(tendyOf(here));
    await lead.call("values.make", HOLD);
    expect(await lead.call("values.probe", {})).toEqual(
      doneAll({
        gardens: [
          {
            garden: tendyOf(lead),
            values: [{ ...HOLD, maker: tendyOf(lead) }],
            names: ["merge-hold"],
          },
        ],
        unhosted: [{ garden: "ghost", why: "devbox knows no garden ghost" }],
      }),
    );
    const byTendy = await lead.call("values.readHere", {
      name: "merge-hold",
      gardens: [tendyOf(lead)],
    });
    expect([kindOf(byTendy), whyOf(byTendy)]).toEqual([
      "denied",
      "values.readHere is called only from toolkits' own code, never directly",
    ]);
  });
});

describe("code that runs on one machine for a garden hosted on another", () => {
  const keeper = defineToolkit({
    id: "keeper",
    name: "Keeper",
    needs: "Needs nothing beside it.",
    jobs: [],
    settings: [],
    secrets: [],
    tools: {
      merge: {
        says: "Merges a pull request, made up for the test.",
        input: { pr: "number" },
        onlyReads: false,
        calledBy: "anyone",
        call: async (_tend, input) => done("merged", input.pr),
      },
    },
    listens: [],
    words: {},
    publishes: {},
    base: false,
    supervises: {
      covers: "garden",
      supervisors: [
        {
          id: "above",
          when: async (tend, call) =>
            call.gated.kind === "tool" &&
            call.gated.call === "keeper.merge" &&
            tend.caller.kind === "supervisor" &&
            tend.caller.owner !== actsFor(call.caller)
              ? true
              : null,
          then: async (tend): Promise<Ruling> => {
            const read = await tend.call("values.read", { name: "merge-hold" });
            const values = read.kind === "done" ? read.done["values"] : null;
            const unread = read.kind === "done" ? read.done["unread"] : null;
            const free =
              Array.isArray(values) &&
              Array.isArray(unread) &&
              unread.length === 0 &&
              values.every((one) => fieldOf(one, "setting") === "off");
            return free
              ? {
                  kind: "allow",
                  reason: "no merge-hold is on above",
                  words: null,
                }
              : {
                  kind: "refuse",
                  reason: "a merge-hold above is on or unread",
                  stands: "while what it read is so",
                };
          },
        },
      ],
      helpers: [],
    },
    skills: [],
    components: {},
    results: [],
    ended: async () => {},
  });

  const kept = () =>
    garden({
      toolkits: [values, deck, keeper],
      roles: [
        role("lead"),
        defineRole({
          id: "fixer",
          tools: ["keeper.merge"],
          listens: [],
          skills: [],
          settings: [],
          secrets: [],
          board: "deck.values",
          helpers: [],
          carries: [],
          worksIn: { kind: "folder" },
          programTools: "all",
          palette: "role-1",
          offeredFirst: false,
        }),
      ],
    });

  const moved = (g: Garden, tendy: TendyId): Tend => {
    g.roster.put({
      ...getTendy(g.roster.roster(), tendy)!,
      machine: "devbox" as never,
    });
    return g.tendOf(tendy);
  };

  const heldThenRun = async (
    g: Garden,
    lead: Tend,
    fixer: Tend,
  ): Promise<readonly Answer[]> => {
    await lead.call("values.make", HOLD);
    const held = await fixer.call("keeper.merge", { pr: 7 });
    await g.pressOn(tendyOf(lead), {
      region: RegionId.spelled("holds"),
      at: 0,
      label: "Turn off",
      tool: "values.set",
      input: { name: "merge-hold", to: "off" },
    });
    return [held, await fixer.call("keeper.merge", { pr: 7 })];
  };

  const HELD = refused(
    "denied",
    "keeper refused keeper.merge: a merge-hold above is on or unread",
  );

  test("a supervisor over a Tendy on devbox, opened for the lead's garden on the Mac, reads the lead's hold on the Mac and never as absent", async () => {
    const g = kept();
    const lead = g.wear("lead");
    const fixer = moved(
      g,
      startedBy(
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
      )!,
    );
    expect(await heldThenRun(g, lead, fixer)).toEqual([
      HELD,
      done("merged", 7),
    ]);
  });

  test("the same in a chain from the Mac to devbox and back: the supervisor on the Mac, opened for the lead's garden on devbox, reads the lead's hold on devbox", async () => {
    const g = kept();
    const lead = moved(g, tendyOf(g.wear("lead")));
    const fixer = g.tendOf(
      startedBy(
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
      )!,
    );
    expect(await heldThenRun(g, lead, fixer)).toEqual([
      HELD,
      done("merged", 7),
    ]);
  });
});

describe("a read whose gardens change while it reads", () => {
  test("a Tendy moved under a new parent while its read is in flight is refused, and never answered from the chain it left", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const other = g.wear("lead");
    await other.call("values.make", HOLD);
    g.roster.put({
      ...getTendy(g.roster.roster(), tendyOf(lead))!,
      machine: "devbox" as never,
    });
    await g
      .tendOf(tendyOf(lead))
      .call("values.make", { ...HOLD, setting: "off" });
    const fixer = await below(g, g.tendOf(tendyOf(lead)));
    const readHere = values.tools["readHere"]!;
    const moving = {
      ...readHere,
      call: async (tend: Tend, input: never) => {
        const answer = await readHere.call(tend, input);
        g.roster.put({
          ...getTendy(g.roster.roster(), tendyOf(fixer))!,
          parent: tendyOf(other),
        });
        return answer;
      },
    };
    g.swap({
      kind: "toolkit",
      toolkit: { ...values, tools: { ...values.tools, readHere: moving } },
    });
    const read = await fixer.call("values.read", { name: "merge-hold" });
    const name = getTendy(g.roster.roster(), tendyOf(fixer))!.name;
    expect([kindOf(read), whyOf(read)]).toEqual([
      "gone",
      `the gardens above ${name} changed while they were read, so the values of merge-hold in reach cannot be read: read again`,
    ]);
    expect(
      settingsOf(await fixer.call("values.read", { name: "merge-hold" })),
    ).toEqual(["on"]);
  });

  test("values.readHere never answers a garden that ended while it was read as holding nothing", async () => {
    const probe = defineTool({
      says: "Runs values.readHere on mac.",
      input: { garden: "string" },
      onlyReads: true,
      calledBy: "anyone",
      call: async (tend, input) =>
        tend.onMachine("mac", "values.readHere", {
          name: "merge-hold",
          gardens: [input.garden],
        }),
    });
    const rows = await Promise.all(
      Array.from({ length: 12 }, async (_, turns) => {
        const g = garden({
          toolkits: [{ ...values, tools: { ...values.tools, probe } }, deck],
          roles: [role("lead"), role("fixer")],
        });
        const lead = g.wear("lead");
        const asker = g.wear("lead");
        await lead.call("values.make", HOLD);
        const asked = asker.call("values.probe", { garden: tendyOf(lead) });
        for (const _turn of Array.from({ length: turns }))
          await Promise.resolve();
        await g.leave(tendyOf(lead), { kind: "person" });
        const answer = await asked;
        const gardens =
          answer.kind === "done" && Array.isArray(answer.done["gardens"])
            ? answer.done["gardens"]
            : [];
        return gardens.some(
          (one) =>
            fieldOf(one, "garden") === tendyOf(lead) &&
            JSON.stringify(fieldOf(one, "values")) === "[]",
        )
          ? `after ${turns} turns: answered as holding nothing`
          : "held or unhosted";
      }),
    );
    expect(rows.filter((row) => row !== "held or unhosted")).toEqual([]);
  });
});

describe("a far read is bounded well inside the gate's wait for a ruling", () => {
  const turns = async (count: number): Promise<void> => {
    for (const _turn of Array.from({ length: count })) await Promise.resolve();
  };

  test(`a machine that has not answered within ${FAR_READ_MS / 1000} s leaves its gardens unread, answered by then and not a moment before, and an answer after that is not used`, async () => {
    const g = planted();
    const worn = g.wear("lead");
    g.roster.put({
      ...getTendy(g.roster.roster(), tendyOf(worn))!,
      machine: "devbox" as never,
    });
    const lead = g.tendOf(tendyOf(worn));
    await lead.call("values.make", { ...HOLD, setting: "off" });
    const fixer = await below(g, lead);
    const answering = Promise.withResolvers<Answer>();
    const late = {
      ...values.tools["readHere"]!,
      call: () => answering.promise,
    };
    g.swap({
      kind: "toolkit",
      toolkit: { ...values, tools: { ...values.tools, readHere: late } },
    });
    const seen: Answer[] = [];
    const reading = fixer
      .call("values.read", { name: "merge-hold" })
      .then((answer) => {
        seen.push(answer);
        return answer;
      });
    await turns(50);
    g.clock.advance(FAR_READ_MS - 1);
    await turns(50);
    const before = seen.length;
    g.clock.advance(1);
    const answer = await reading;
    answering.resolve(
      doneAll({
        gardens: [{ garden: tendyOf(lead), values: [], names: [] }],
        unhosted: [],
      }),
    );
    const name = getTendy(g.roster.roster(), tendyOf(lead))!.name;
    expect([before, answer]).toEqual([
      0,
      doneAll({
        values: [],
        unread: [
          {
            garden: tendyOf(lead),
            name,
            machine: "devbox",
            why: `devbox did not answer within ${FAR_READ_MS / 1000} s, so it is not read`,
          },
        ],
        closest: [],
      }),
    ]);
  });
});

describe("a value ends with its garden", () => {
  test("when the Tendy whose garden holds a value ends, the value is removed, and the values of another garden stay", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const other = g.wear("lead");
    await lead.call("values.make", HOLD);
    await other.call("values.make", HOLD);
    await g.leave(tendyOf(lead), { kind: "person" });
    expect(await g.keys("values")).toEqual([tendyOf(other)]);
  });
});

const fakeValues: MakeValuesBench = async (toolkits, roles) => {
  const g = garden({ toolkits, roles });
  return {
    home: g.home,
    wear: g.wear,
    tendOf: g.tendOf,
    pressOn: g.pressOn,
    drawnOn: async (tendy) =>
      g
        .record()
        .draws.filter((one) => one.on === tendy)
        .map((one) => ({ region: one.region, view: one.view, made: one.made })),
  };
};

contract.values(fakeValues, values);
