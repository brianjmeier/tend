import { expect } from "bun:test";

import {
  SayId,
  SettingId,
  type TranscriptRow,
} from "../../../packages/protocol/src/index";
import { KIT_VERSION } from "../../../packages/kit/src/index";
import { done, doneAll } from "../../../packages/tend/src/answers";
import type { Scenario } from "../scenario";
import {
  PERSON,
  agentSaid,
  callAs,
  eventually,
  homeTendy,
  transcript,
  yoloAtHome,
} from "../steps";

const SHIP = "Ship the kitchen now.";

const GARDEN = [
  'root = Stack("stack", [title, ship])',
  'title = Title("The kitchen")',
  `ship = Press("Ship it", "play", @Do("${SHIP}"))`,
].join("\n");

const PRESSED = `The person pressed "Ship it" in your garden: ${SHIP}`;

const toldOfThePress = (rows: readonly TranscriptRow[]): boolean =>
  rows.some(
    (row) =>
      row.kind === "mail" &&
      row.from.kind === "tend" &&
      row.words.includes(PRESSED),
  );

export const gardenDescribed: Scenario = {
  name: "garden-described",
  proves:
    "Home's Tendy describes its own garden with no lock, the stream carries the description, a press the description holds reaches the Tendy in its conversation, and a press it does not hold is refused.",
  needs: [
    "state/state",
    "state/boot",
    "link/serve",
    "runtime/runtime",
    "runtime/registry",
    "runtime/loader",
    "tendies/tendies",
    "tendies/runs",
    "conversations/turns",
    "conversations/mail",
    "gardens/gardens",
    "gardens/settings",
    "gardens/boards",
  ],
  waitsFor: [],
  daemons: "one",
  listenerSwitch: "off",
  run: async (daemons) => {
    const home = daemons.daemon(0);
    const program = daemons.program(0);
    const garden = await homeTendy(home);
    await yoloAtHome(home);
    const carried = await eventually(
      daemons,
      () =>
        home.call(
          "settings.write",
          {
            tendy: garden,
            id: SettingId.spelled("roles.carry"),
            path: [],
            value: [{ role: "gardener", toolkit: "board" }],
          },
          PERSON,
        ),
      (answer) => answer.kind === "done",
    );
    expect(carried.kind).toBe("done");
    program.play([{ kind: "say", text: "Describing my garden." }]);
    expect(
      await home.call(
        "tendies.say",
        {
          tendy: garden,
          words: "Describe your garden.",
          id: SayId.spelled("say-describe"),
          goes: "now",
          files: [],
          pointed: [],
        },
        PERSON,
      ),
    ).toMatchObject({ kind: "done" });
    await eventually(
      daemons,
      () => transcript(home, garden),
      (rows) => agentSaid(rows, "Describing my garden."),
    );

    expect(
      await callAs(home, garden, "board.describe", { statements: GARDEN }),
    ).toMatchObject({ kind: "done" });
    const shown = await eventually(
      daemons,
      async () =>
        (await home.data()).descriptions.filter((one) => one.tendy === garden),
      (listed) => listed.length > 0,
    );
    expect(shown).toEqual([{ tendy: garden, text: GARDEN, kit: KIT_VERSION }]);
    expect(await callAs(home, garden, "board.description", {})).toEqual(
      doneAll({ description: GARDEN, kit: KIT_VERSION }),
    );

    program.play([{ kind: "say", text: "Shipping the kitchen." }]);
    expect(
      await home.call(
        "gardens.press",
        {
          tendy: garden,
          word: "Ship it",
          what: SHIP,
          done: { kind: "pressed" },
        },
        PERSON,
      ),
    ).toEqual(done("told", garden));
    const rows = await eventually(
      daemons,
      () => transcript(home, garden),
      (seen) =>
        toldOfThePress(seen) && agentSaid(seen, "Shipping the kitchen."),
    );
    expect([
      toldOfThePress(rows),
      agentSaid(rows, "Shipping the kitchen."),
    ]).toEqual([true, true]);

    const invented = await home.call(
      "gardens.press",
      {
        tendy: garden,
        word: "Ship it",
        what: "Launch the kitchen.",
        done: { kind: "pressed" },
      },
      PERSON,
    );
    expect(invented).toMatchObject({
      kind: "refused",
      refusal: { kind: { kind: "denied" } },
    });
  },
};
