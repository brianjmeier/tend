import { describe, expect, test } from "bun:test";

import {
  defineRole,
  isRecord,
  type Answer,
  type Json,
  type Tend,
  type TendyId,
} from "tend";
import { garden } from "tend/testing";

import board from "../../../../toolkits/board/index";
import shed, { ANYONE, MOST_ROWS, tooMany } from "./index";

const MINUTE = 60_000;

const keeper = defineRole({
  id: "keeper",
  tools: ["board.sources", "board.add", "board.component"],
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
  if (tend.caller.who.kind !== "tendy")
    throw new Error("the keeper is worn by a Tendy");
  return tend.caller.who.tendy;
};

type Filed = {
  readonly key: string;
  readonly title: string;
  readonly team: string;
  readonly who: string;
  readonly status: string;
  readonly tags: readonly string[];
};

const filed = (tickets: readonly Filed[]): string =>
  JSON.stringify(
    tickets.map((one) => ({ ...one, link: `https://shed.example/${one.key}` })),
  );

const FIRST: readonly Filed[] = [
  {
    key: "SHD-1",
    title: "Oil the shelf hinges",
    team: "Shed",
    who: "Fern",
    status: "Todo",
    tags: ["small"],
  },
  {
    key: "SHD-2",
    title: "Sort the seed tins",
    team: "Shed",
    who: "Moss",
    status: "In progress",
    tags: [],
  },
  {
    key: "POT-1",
    title: "Count the pots",
    team: "Potting",
    who: "Fern",
    status: "Todo",
    tags: [],
  },
];

const LATER: readonly Filed[] = [
  {
    key: "SHD-1",
    title: "Oil the shelf hinges",
    team: "Shed",
    who: "Fern",
    status: "Done",
    tags: ["small"],
  },
  {
    key: "SHD-2",
    title: "Sort the seed tins",
    team: "Shed",
    who: "Moss",
    status: "In progress",
    tags: [],
  },
  {
    key: "SHD-3",
    title: "Mend the rake",
    team: "Shed",
    who: "Moss",
    status: "In review",
    tags: ["tools"],
  },
];

const PARAMS = { team: "Shed", who: ANYONE };

const keysByGroup = (read: unknown): readonly (readonly [string, string])[] => {
  const value = (
    read as {
      readonly kind: string;
      readonly value: {
        readonly items: readonly {
          readonly id: string;
          readonly group: string;
        }[];
      };
    }
  ).value;
  return value.items.map((item) => [item.id, item.group] as const);
};

const sourcesIn = (answer: Answer): Json =>
  answer.kind === "done" ? (answer.done.sources ?? null) : answer.kind;

describe("shed.tickets, a made-up tracker a Tendy binds to columns on its board", () => {
  test("a Tendy reads board.sources, adds a columns region bound to shed.tickets, the person keeps it, and the board's rows follow the Shed with no turn and no call from the Tendy", async () => {
    const g = garden({ toolkits: [board, shed], roles: [keeper] });
    const tendy = g.wear("keeper");
    const person = g.press(tendyOf(tendy));
    await person.call("shed.file", { tickets: filed(FIRST) });
    const listed = sourcesIn(
      await tendy.call("board.sources", {}),
    ) as readonly { readonly source: string }[];
    const added = await tendy.call("board.add", {
      region: "standup",
      title: "Shed tickets",
      component: "bound-columns",
      source: "shed.tickets",
      params: "team=Shed&who=anyone",
    });
    const kept = g.lock(tendyOf(tendy));
    await g.advance(MINUTE);
    const before = keysByGroup(
      g.reading(tendyOf(tendy), "shed.tickets", PARAMS),
    );
    const turnsBefore = g.roster
      .roster()
      .entries.find((entry) => entry.id === tendyOf(tendy))!.turns;
    await person.call("shed.file", { tickets: filed(LATER) });
    await g.advance(MINUTE);
    const after = keysByGroup(
      g.reading(tendyOf(tendy), "shed.tickets", PARAMS),
    );
    const turnsAfter = g.roster
      .roster()
      .entries.find((entry) => entry.id === tendyOf(tendy))!.turns;
    expect([
      listed.map((one) => one.source).includes("shed.tickets"),
      added.kind,
      kept.kind,
      before,
      after,
      turnsAfter - turnsBefore,
      g.record().draws,
      g.record().pages,
      g.record().notes,
    ]).toEqual([
      true,
      "done",
      "done",
      [
        ["SHD-1", "Todo"],
        ["SHD-2", "In progress"],
      ],
      [
        ["SHD-1", "Done"],
        ["SHD-2", "In progress"],
        ["SHD-3", "In review"],
      ],
      0,
      [],
      [],
      [],
    ]);
  });

  test("board.sources names shed.tickets with its toolkit, the parameters it takes, the fields its rows carry and the components that draw it", async () => {
    const g = garden({ toolkits: [board, shed], roles: [keeper] });
    const listed = sourcesIn(
      await g.wear("keeper").call("board.sources", {}),
    ) as readonly Json[];
    expect(
      listed.find(
        (one) => (one as { readonly source: string }).source === "shed.tickets",
      ),
    ).toEqual({
      source: "shed.tickets",
      toolkit: "Shed",
      params:
        "needs every one of team and who, written team=<a value>&who=<a value>",
      rows: "a list of rows, each with an id, a title, a line of facts, a status word and its tone, a group it stands in, tags, a link, a progress, a garden it opens and presses",
      drawnBy: ["bound-list", "bound-columns", "bound-gardens"],
    });
  });

  test("its rows say where they come from in words a person reads: the source's name, then each parameter by its label and value", async () => {
    const g = garden({ toolkits: [board, shed], roles: [keeper] });
    const tendy = g.wear("keeper");
    await g.press(tendyOf(tendy)).call("shed.file", { tickets: filed(FIRST) });
    await tendy.call("board.add", {
      region: "everyone",
      title: null,
      component: "bound-columns",
      source: "shed.tickets",
      params: "team=Shed&who=anyone",
    });
    await tendy.call("board.add", {
      region: "fern",
      title: null,
      component: "bound-columns",
      source: "shed.tickets",
      params: "team=Shed&who=Fern",
    });
    g.lock(tendyOf(tendy));
    await g.advance(MINUTE);
    const fromOf = (who: string): Json => {
      const read = g.reading(tendyOf(tendy), "shed.tickets", {
        team: "Shed",
        who,
      });
      return read?.kind === "read" && isRecord(read.value)
        ? (read.value["from"] ?? null)
        : null;
    };
    expect([fromOf(ANYONE), fromOf("Fern")]).toEqual([
      "Shed tickets · Team Shed · Anyone",
      "Shed tickets · Team Shed · For Fern",
    ]);
  });

  test("past its cap on rows the read is refused with its count, in words that say how to narrow it", async () => {
    const g = garden({ toolkits: [board, shed], roles: [keeper] });
    const tendy = g.wear("keeper");
    const many = Array.from({ length: MOST_ROWS + 1 }, (_, at): Filed => ({
      key: `SHD-${at + 1}`,
      title: `Ticket ${at + 1}`,
      team: "Shed",
      who: "Fern",
      status: "Todo",
      tags: [],
    }));
    await g.press(tendyOf(tendy)).call("shed.file", { tickets: filed(many) });
    await tendy.call("board.add", {
      region: "standup",
      title: null,
      component: "bound-columns",
      source: "shed.tickets",
      params: "team=Shed&who=anyone",
    });
    g.lock(tendyOf(tendy));
    await g.advance(MINUTE);
    const read = g.reading(tendyOf(tendy), "shed.tickets", PARAMS);
    expect(
      read?.kind === "failed" &&
        read.why.includes(tooMany(MOST_ROWS + 1, "Shed")),
    ).toBe(true);
  });
});
