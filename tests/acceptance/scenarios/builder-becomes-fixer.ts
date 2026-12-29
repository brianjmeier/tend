import { expect } from "bun:test";

import {
  SayId,
  type TranscriptRow,
} from "../../../packages/protocol/src/index";

import { FIXER_NOTE, REVIEW_LOOK_MS } from "../code/roles/fixer";
import type { Scenario } from "../scenario";
import {
  PERSON,
  agentSaid,
  callAs,
  doneWith,
  eventually,
  homeTendy,
  mailFrom,
  role,
  start,
  tendyOf,
  transcript,
  yoloAtHome,
} from "../steps";

export const builderBecomesFixer: Scenario = {
  name: "builder-becomes-fixer",
  proves:
    "A Builder becomes a Fixer by its own call. It keeps its conversation, its garden and the Tendies it started, and takes the Fixer's tools and listeners.",
  needs: [
    "state/state",
    "state/boot",
    "link/serve",
    "runtime/runtime",
    "runtime/registry",
    "runtime/loader",
    "runtime/admission",
    "runtime/gate",
    "runtime/listeners",
    "tendies/tendies",
    "tendies/runs",
    "tendies/worktrees",
    "conversations/turns",
    "conversations/mail",
    "gardens/gardens",
  ],
  waitsFor: [],
  daemons: "one",
  listenerSwitch: "on",
  run: async (daemons) => {
    const home = daemons.daemon(0);
    const program = daemons.program(0);
    program.play([{ kind: "say", text: "Built the faster checkout." }]);
    program.play([{ kind: "say", text: "Reviewing the change." }]);
    program.play([{ kind: "say", text: "Fixing what the review found." }]);

    const parent = await homeTendy(home);
    await yoloAtHome(home);
    const builder = await start(
      home,
      parent,
      "builder",
      "Make the checkout page load faster.",
      daemons.machine(0),
      PERSON,
    );
    await eventually(
      daemons,
      () => transcript(home, builder),
      (rows) => agentSaid(rows, "Built the faster checkout."),
    );
    expect(
      await callAs(home, builder, "crew.start", {
        role: "reviewer",
        brief: "Review the faster checkout.",
        place: "inside",
      }),
    ).toMatchObject({ kind: "done" });
    const started = await eventually(
      daemons,
      () => home.data(),
      (data) => data.tendies.some((tendy) => tendy.parent === builder),
    );
    const reviewer =
      started.tendies.find((tendy) => tendy.parent === builder)?.id ?? null;
    expect(reviewer).not.toBeNull();

    expect(
      doneWith(
        await callAs(home, builder, "crew.takeRole", { role: "fixer" }),
        "role",
      ),
    ).toBe("fixer");
    const fixer = await eventually(
      daemons,
      () => tendyOf(home, builder),
      (tendy) => tendy?.role === "fixer",
    );
    expect(fixer?.role).toBe(role("fixer"));
    expect(fixer?.parent).toBe(parent);
    expect(
      (await home.data()).tendies
        .filter((tendy) => tendy.parent === builder)
        .map((tendy) => tendy.id),
    ).toEqual(reviewer === null ? [] : [reviewer]);

    const fixerWords = await home.call(
      "roles.words",
      { role: role("fixer") },
      PERSON,
    );
    expect(fixerWords.tools).toContain("shelf.count");

    expect(
      await home.call(
        "tendies.say",
        {
          tendy: builder,
          words: "Fix what the review found.",
          id: SayId.spelled("say-57"),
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
      (now) => agentSaid(now, "Fixing what the review found."),
    );
    expect(
      doneWith(await callAs(home, builder, "shelf.count", {}), "count"),
    ).toBe(0);
    expect(
      (await callAs(home, builder, "shelf.put", { item: "jam" })).kind,
    ).toBe("refused");
    expect(
      rows
        .filter(
          (row) =>
            row.kind === "mail" && row.words.includes("changed your role"),
        )
        .map((row) => (row.kind === "mail" ? row.words : "")),
    ).toEqual([
      "You changed your role from builder to fixer. Your tools and skills are now the fixer's.",
    ]);
    expect(agentSaid(rows, "Built the faster checkout.")).toBe(true);
    expect(agentSaid(rows, "Fixing what the review found.")).toBe(true);
    const relaunched = program.launches().slice(2);
    expect(relaunched.every((plan) => plan.resume?.kind === "continue")).toBe(
      true,
    );

    program.play([{ kind: "say", text: "Noted the Fixer has it." }]);
    daemons.clock().advance(REVIEW_LOOK_MS);
    const notes = (rows: readonly TranscriptRow[]) =>
      rows.filter(
        (row) => row.kind === "mail" && row.words.includes(FIXER_NOTE),
      );
    const heard = await eventually(
      daemons,
      () => transcript(home, reviewer!),
      (now) => agentSaid(now, "Noted the Fixer has it."),
    );
    expect(notes(heard)).toHaveLength(1);
    expect(mailFrom(heard, builder, FIXER_NOTE)).toBe(true);
    daemons.clock().advance(3 * REVIEW_LOOK_MS);
    expect(notes(await transcript(home, reviewer!))).toHaveLength(1);
    expect(
      (await transcript(home, builder)).filter(
        (row) => row.kind === "mail" && row.words.includes("listener"),
      ),
    ).toEqual([]);
  },
};
