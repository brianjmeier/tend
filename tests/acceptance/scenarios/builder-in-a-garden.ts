import { expect } from "bun:test";

import { prompt } from "../../../packages/programs/src/index";
import { SayId } from "../../../packages/protocol/src/index";
import type { Scenario } from "../scenario";
import {
  PERSON,
  agentSaid,
  eventually,
  homeTendy,
  role,
  start,
  tendyOf,
  transcript,
} from "../steps";

const BRIEF = "Make the checkout page load faster.";
const WORDS = "Start with the slowest query.";

export const builderInAGarden: Scenario = {
  name: "builder-in-a-garden",
  proves:
    "From Home, the person starts a Builder Tendy, which grows a garden of its own. It runs a program and its rows come back to its board.",
  needs: [
    "state/state",
    "state/boot",
    "link/serve",
    "runtime/registry",
    "runtime/loader",
    "tendies/tendies",
    "tendies/runs",
    "tendies/worktrees",
    "conversations/turns",
    "gardens/gardens",
  ],
  waitsFor: [],
  daemons: "one",
  listenerSwitch: "off",
  run: async (daemons) => {
    const home = daemons.daemon(0);
    const program = daemons.program(0);
    program.play([
      { kind: "say", text: "Reading the checkout code." },
      { kind: "say", text: "The page waits on one query." },
    ]);
    program.play([
      { kind: "say", text: "The slowest query is the cart total." },
    ]);

    const parent = await homeTendy(home);
    const builder = await start(
      home,
      parent,
      "builder",
      BRIEF,
      daemons.machine(0),
      PERSON,
    );
    const first = await eventually(
      daemons,
      () => transcript(home, builder),
      (rows) => agentSaid(rows, "The page waits on one query."),
    );
    expect(agentSaid(first, "Reading the checkout code.")).toBe(true);
    expect(agentSaid(first, "The page waits on one query.")).toBe(true);
    expect(program.launches()).toHaveLength(1);
    expect(program.deliveries()[0]?.text).toContain(BRIEF);

    expect(
      await home.call(
        "tendies.say",
        {
          tendy: builder,
          words: WORDS,
          id: SayId.spelled("say-42"),
          goes: "now",
          files: [],
          pointed: [],
        },
        PERSON,
      ),
    ).toMatchObject({ kind: "done" });
    const rows = await eventually(
      daemons,
      () => transcript(home, builder),
      (now) => agentSaid(now, "The slowest query is the cart total."),
    );
    expect(
      rows.some((row) => row.kind === "person" && row.words === WORDS),
    ).toBe(true);
    expect(agentSaid(rows, "The slowest query is the cart total.")).toBe(true);
    expect(program.deliveries()).toContainEqual(prompt(WORDS));

    const tendy = await tendyOf(home, builder);
    expect(tendy?.parent).toBe(parent);
    expect(tendy?.role).toBe(role("builder"));
    expect(
      tendy?.board.template.regions.some(
        (region) => region.component === "conversation",
      ),
    ).toBe(true);
  },
};
