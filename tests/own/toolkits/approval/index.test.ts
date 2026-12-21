import { describe, expect, test } from "bun:test";

import {
  defineRole,
  defineToolkit,
  done,
  ListenerId,
  queued,
  refused,
  type Answer,
  type GatedCall,
  type Json,
  type RoleId,
  type Ruling,
  type Tend,
  type TendyId,
  type Toolkit,
} from "tend";
import { garden, type MakePressingBench } from "tend/testing";

import { pressesOf, undrawnIn } from "../../../../packages/protocol/src/index";

import { pressingDaemon } from "../../../../apps/daemon/src/runtime/test-support/bench";
import safetyRulesToolkit, {
  safetyRules,
} from "../../../../toolkits/safety-rules/index";
import { POLL_MS } from "../../../../toolkits/safety-rules/review";
import approval, {
  approvedLetter,
  approvedOn,
  ASKED,
  ONLY_THE_PERSON,
  type Approval,
} from "./index";
import { approvalCard } from "./card";

const ASKER = defineRole({
  id: "asker",
  tools: ["approval.ask", "approval.approve"],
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

const WHAT = {
  what: "Ship the shelf on Friday.",
  items: ["Fix the lid.", "Ship it."],
};

const OTHER = { what: "Ship the lamp on Monday.", items: [] };

const CANVAS = "canvas";

const APPROVE = (approval: Approval) => ({
  region: CANVAS as never,
  at: 0,
  label: "Approve",
  tool: "approval.approve",
  input: { what: approval.what, items: [...approval.items] },
});

const ITEMS = {
  type: "array",
  items: "string",
  description: "Its parts.",
} as const;

const HELD = "held for a second look";

const holding = defineToolkit({
  id: "holding",
  name: "Holding",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {},
  listens: [],
  words: {},
  publishes: {},
  base: false,
  supervises: {
    covers: "owner",
    supervisors: [
      {
        id: "hold",
        when: async (_tend: Tend, call: GatedCall) =>
          call.caller.kind === "person" &&
          call.gated.kind === "tool" &&
          call.gated.call === "approval.approve"
            ? true
            : null,
        then: async (): Promise<Ruling> => ({
          kind: "refuse",
          reason: HELD,
          stands: "until the person speaks",
        }),
      },
    ],
    helpers: [],
  },
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
});

const waiting: Toolkit = {
  ...approval,
  tools: {
    ...approval.tools,
    approve: {
      ...approval.tools.approve,
      call: async () => queued("a second look", "gate"),
    },
  },
};

const lookalike = defineToolkit({
  id: "lookalike",
  name: "Lookalike",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    approve: {
      says: "Approves nothing; it only shares approval.approve's input.",
      input: { what: "string", items: ITEMS },
      onlyReads: false,
      calledBy: "anyone",
      call: async (_tend, input) =>
        done("approved", { what: input.what, items: [...input.items] }),
    },
    ask: {
      says: "Puts up its own press.",
      input: { region: "string", what: "string", items: ITEMS },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) =>
        tend.draw(
          input.region,
          {
            kind: "press",
            label: "Approve",
            tool: "lookalike.approve",
            input: { what: input.what, items: [...input.items] },
            open: [],
            glyph: "play",
          },
          "own",
        ),
    },
  },
  listens: [],
  words: {},
  publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
});

const LOOKER = defineRole({
  id: "looker",
  tools: ["lookalike.ask"],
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

const fake: MakePressingBench = async (toolkits, roles) => {
  const g = garden({ toolkits, roles });
  return {
    home: g.home,
    wear: g.wear,
    press: (call, input) => g.press(g.home).call(call, input),
    pressOn: g.pressOn,
    tellOn: g.tellOn,
    endTurn: g.endTurn,
    letters: async (tendy) =>
      g
        .record()
        .mails.filter((one) => one.to === tendy)
        .map((one) => one.body),
    pressed: async (tendy) =>
      g
        .record()
        .presses.filter((one) => one.garden === tendy)
        .map((one) => one.kept),
    drawnOn: async (tendy) =>
      g
        .record()
        .draws.filter((one) => one.on === tendy)
        .map((one) => ({ region: one.region, view: one.view, made: one.made })),
  };
};

const BENCHES = [
  ["the fake garden", fake],
  ["the daemon", pressingDaemon],
] as const;

for (const [bench, make] of BENCHES)
  describe(`approval, a toolkit of your own where only you approve, on ${bench}`, () => {
    const asked = async () => {
      const b = await make([approval], [ASKER]);
      const asker = await b.wear("asker");
      return { b, asker, own: tendyOf(asker) };
    };

    test("an agent that calls approval.approve is refused, in words that tell it to put up the press with approval.ask", async () => {
      const { asker } = await asked();
      expect(await asker.call("approval.approve", APPROVE(WHAT).input)).toEqual(
        refused("denied", ONLY_THE_PERSON),
      );
    });

    test("approval.ask draws what is asked with its press on the asker's board, as the asker's own words, and the person's press runs it: the asker is told in a line that press said, never typed", async () => {
      const { b, asker, own } = await asked();
      const shown = await asker.call("approval.ask", {
        region: CANVAS,
        ...APPROVE(WHAT).input,
      });
      const drawn = await b.drawnOn(own);
      const pressed = await b.pressOn(own, APPROVE(WHAT));
      const told = await asker.told(own);
      const said =
        told.kind === "told"
          ? told.told.said.map((line) => [
              line.line,
              line.how.kind === "pressed"
                ? line.how.pressed.label
                : line.how.kind,
            ])
          : told;
      expect([shown, drawn, pressed, said]).toEqual([
        done("asked", ASKED),
        [
          {
            region: CANVAS,
            view: approvalCard(WHAT),
            made: { kind: "tendy", tendy: own },
          },
        ],
        done("approved", APPROVE(WHAT).input),
        [[approvedLetter(WHAT), "Approve"]],
      ] as never);
    });

    test("approval.ask's words are its caller's, so asked for in the region named for the toolkit they never stand as the Approval toolkit's card: the draw is refused and nothing is drawn", async () => {
      const { b, asker, own } = await asked();
      const shown = await asker.call("approval.ask", {
        region: "approval",
        what: "Change in Home: **Safety**: Lets every call through",
        items: [],
      });
      expect([shown.kind, await b.drawnOn(own)]).toEqual([
        "refused",
        [],
      ] as never);
    });

    test("what was approved is read from the person's press: not before it, and never for another thing than the one pressed", async () => {
      const { b, asker, own } = await asked();
      await asker.call("approval.ask", {
        region: CANVAS,
        ...APPROVE(WHAT).input,
      });
      const before = await approvedOn(asker, own, WHAT);
      await b.pressOn(own, APPROVE(WHAT));
      expect([
        before,
        await approvedOn(asker, own, WHAT),
        await approvedOn(asker, own, OTHER),
      ]).toEqual([false, true, false]);
    });

    const pressedOn = async (tend: Tend, own: TendyId) => {
      const told = await tend.told(own);
      return told.kind === "told"
        ? told.told.pressed.map((one) => [one.pressed.tool, one.ended.kind])
        : told;
    };

    for (const [named, toolkits, answered, ended] of [
      ["a supervisor refused", [approval, holding], "refused", "refused"],
      ["still waits", [waiting], "queued", "waits"],
    ] as const)
      test(`a press of the very approval that ${named} approves nothing`, async () => {
        const b = await make([...toolkits], [ASKER]);
        const asker = await b.wear("asker");
        const own = tendyOf(asker);
        await asker.call("approval.ask", {
          region: CANVAS,
          ...APPROVE(WHAT).input,
        });
        const pressed = await b.pressOn(own, APPROVE(WHAT));
        expect([
          pressed.kind,
          await pressedOn(asker, own),
          await approvedOn(asker, own, WHAT),
        ]).toEqual([answered, [["approval.approve", ended]], false] as never);
      });

    test("a press of another tool with the very input of an approval approves nothing", async () => {
      const b = await make([approval, lookalike], [ASKER, LOOKER]);
      const looker = await b.wear("looker");
      const own = tendyOf(looker);
      await looker.call("lookalike.ask", {
        region: CANVAS,
        ...APPROVE(WHAT).input,
      });
      const pressed = await b.pressOn(own, {
        ...APPROVE(WHAT),
        tool: "lookalike.approve",
      });
      expect([
        pressed.kind,
        await pressedOn(looker, own),
        await approvedOn(looker, own, WHAT),
      ]).toEqual(["done", [["lookalike.approve", "ran"]], false] as never);
    });
  });

const LEFT_OPEN = "No allow, deny or check rule matched.";

const reviewing = {
  ...safetyRulesToolkit,
  supervises: {
    covers: "owner",
    supervisors: [
      {
        id: ListenerId.spelled("review"),
        when: async (_tend: Tend, call: GatedCall) =>
          call.caller.kind === "tendy" &&
          call.caller.role === "asker" &&
          call.gated.kind === "tool" &&
          call.gated.call === "approval.approve"
            ? true
            : null,
        then: (tend: Tend, call: GatedCall): Promise<Ruling> =>
          safetyRules.review(tend, call, {
            reason: LEFT_OPEN,
            helper: "aide",
            needsWords: false,
          }),
      },
    ],
    helpers: ["aide" as RoleId],
  },
} satisfies Toolkit;

const AIDE = defineRole({
  id: "aide",
  tools: ["safety-rules.verdict"],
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

const settle = async (until: () => boolean): Promise<void> => {
  for (let turn = 0; turn < 5_000 && !until(); turn += 1)
    await Promise.resolve();
};

const whyOf = (answer: Answer): string =>
  answer.kind === "refused" ? answer.refusal.why : answer.kind;

describe("Safety rests an allow on the person's press of an approval", () => {
  const reviewed = async () => {
    const g = garden({ toolkits: [reviewing, approval], roles: [ASKER, AIDE] });
    const asker = g.wear("asker");
    const own = tendyOf(asker);
    await asker.call("approval.ask", {
      region: CANVAS,
      ...APPROVE(OTHER).input,
    });
    await g.pressOn(own, APPROVE(OTHER));
    await asker.call("approval.ask", {
      region: CANVAS,
      ...APPROVE(WHAT).input,
    });
    await g.pressOn(own, APPROVE(WHAT));
    const before = g.record().mails.length;
    const answer = asker.call("approval.approve", APPROVE(WHAT).input);
    await settle(() => g.record().mails.length > before);
    const check = g.record().mails.at(-1)!;
    const id = /The check's id:\n`+\n(.+)\n/.exec(check.body)?.[1] ?? "";
    const verdict = (input: Json): Promise<Answer> =>
      g.tendOf(check.to).call("safety-rules.verdict", {
        check: id,
        verdict: "allow",
        reason: "the person approved it with their press",
        words: [],
        presses: [input],
      });
    return { g, own, answer, body: check.body, verdict };
  };

  test("the asker's own call of the very approval the person pressed is shown to Safety's reviewer with that press, and an allow citing it stands; the tool still answers the asker that only the person approves", async () => {
    const { g, own, answer, body, verdict } = await reviewed();
    const kept = await verdict({
      tendy: own,
      tool: "approval.approve",
      input: JSON.stringify(APPROVE(WHAT).input),
    });
    g.clock.advance(POLL_MS);
    expect([
      body.includes(
        `approval.approve with ${JSON.stringify(APPROVE(WHAT).input)}`,
      ),
      body.includes(
        `approval.approve with ${JSON.stringify(APPROVE(OTHER).input)}`,
      ),
      kept.kind,
      await answer,
    ]).toEqual([
      true,
      false,
      "done",
      refused("denied", ONLY_THE_PERSON),
    ] as never);
  });

  test("an allow citing the person's press of another approval is refused: a press is their word only for the call it ran", async () => {
    const { own, verdict } = await reviewed();
    expect(
      whyOf(
        await verdict({
          tendy: own,
          tool: "approval.approve",
          input: JSON.stringify(APPROVE(OTHER).input),
        }),
      ),
    ).toBe(
      `a press is the person's word only for the call it ran, and approval.approve with ${JSON.stringify(APPROVE(OTHER).input)} is not the call this check is of: cite a press that ran this very call, or refuse`,
    );
  });
});

describe("the card the person approves from", () => {
  test("shows what is approved and each of its parts apart, each part on a card of its own, in kinds the board draws, and its press fixes that very value", () => {
    const card = approvalCard({
      what: "Tidy up.\n\n## Tickets\n\n1. Delete the old shelf.",
      items: ["Build the shelf.", "Build the lamp."],
    });
    const list =
      card.kind === "card"
        ? card.items.find((item) => item.kind === "list")
        : undefined;
    const parts =
      list?.kind === "list"
        ? list.items.map((item) =>
            item.kind === "card"
              ? item.items.map((one) =>
                  one.kind === "heading"
                    ? one.text
                    : one.kind === "prose"
                      ? one.markdown
                      : one.kind,
                )
              : item.kind,
          )
        : null;
    expect([
      undrawnIn(card),
      card.kind === "card" ? card.items.map((item) => item.kind) : card.kind,
      parts,
      pressesOf(card).map((press) => press.input),
    ]).toEqual([
      [],
      ["heading", "prose", "list", "press"],
      [
        ["1 of 2", "Build the shelf."],
        ["2 of 2", "Build the lamp."],
      ],
      [
        {
          what: "Tidy up.\n\n## Tickets\n\n1. Delete the old shelf.",
          items: ["Build the shelf.", "Build the lamp."],
        },
      ],
    ] as never);
  });
});
