import { expect } from "bun:test";

import {
  questionsOf,
  SayId,
  startedBy,
  type Answer,
  type Json,
  type TendyId,
} from "../../../packages/protocol/src/index";
import type { Daemon, Daemons } from "../harness";
import type { Scenario } from "../scenario";
import {
  PERSON,
  agentSaid,
  callAs,
  eventually,
  homeTendy,
  start,
  transcript,
  yoloAt,
} from "../steps";

const SET_IDS = ["roles.carry", "roles.board", "automations"];

const SET: readonly Json[] = [
  {
    id: "roles.carry",
    value: [{ role: "gardener", toolkit: "shelf" }],
    was: null,
  },
  {
    id: "roles.board",
    value: [{ role: "gardener", component: "board.garden" }],
    was: null,
  },
  { id: "automations", value: "on", was: null },
];

const chosenIn = async (
  daemon: Daemon,
  garden: TendyId,
): Promise<readonly (readonly [string, boolean])[]> =>
  (await daemon.call("tendies.settings", { tendy: garden }, PERSON))
    .filter((one) => SET_IDS.includes(one.setting.id))
    .map((one) => [String(one.setting.id), one.chosen] as const);

const doneOf = (answer: Answer): Readonly<Record<string, Json>> =>
  answer.kind === "done" ? (answer.done as Readonly<Record<string, Json>>) : {};

const homeTurn = async (
  daemons: Daemons,
  home: TendyId,
  words: string,
  said: string,
): Promise<void> => {
  daemons.program(0).play([{ kind: "say", text: said }]);
  await daemons.daemon(0).call(
    "tendies.say",
    {
      tendy: home,
      words,
      id: SayId.spelled("say-reviews"),
      goes: "now",
      files: [],
      pointed: [],
    },
    PERSON,
  );
  await eventually(
    daemons,
    () => transcript(daemons.daemon(0), home),
    (rows) => agentSaid(rows, said),
  );
};

export const reviewersGardenByAskingHome: Scenario = {
  name: "reviewers-garden-by-asking-home",
  proves:
    "Home's Tendy, through its own tools, starts a reviews garden with crew.start, searches its settings for the toolkit it needs with settings.read, and proposes the whole set with one settings.change; nothing is written until the person's one Change, which writes all of it, and the next Tendy there holds the toolkit.",
  needs: [
    "state/state",
    "state/boot",
    "link/serve",
    "runtime/registry",
    "runtime/loader",
    "tendies/tendies",
    "tendies/runs",
    "conversations/turns",
    "conversations/mail",
    "conversations/asks",
    "gardens/gardens",
    "gardens/settings",
  ],
  waitsFor: [],
  daemons: "one",
  automations: "off",
  run: async (daemons) => {
    const daemon = daemons.daemon(0);
    const program = daemons.program(0);
    const home = await homeTendy(daemon);
    await yoloAt(daemon, home);
    await homeTurn(
      daemons,
      home,
      "Set up a garden that reviews pull requests.",
      "I will set up the reviews garden.",
    );

    const listed = doneOf(
      await callAs(daemon, home, "settings.read", {
        garden: "home",
        find: null,
      }),
    );
    expect(
      (listed.sections as readonly { readonly section: string }[]).map(
        (one) => one.section,
      ),
    ).toContain("Toolkits");
    expect(JSON.stringify(listed)).not.toContain('"now"');

    program.play([{ kind: "say", text: "Reviews is up." }]);
    const reviews = startedBy(
      await callAs(daemon, home, "crew.start", {
        role: "gardener",
        brief: '"Set up a garden that reviews pull requests."',
        place: "inside",
      }),
    );
    expect(reviews).not.toBeNull();
    if (reviews === null) return;
    const named =
      (await daemon.call("tendies.list", {}, PERSON)).find(
        (one) => one.id === reviews,
      )?.name ?? "";

    const found = doneOf(
      await callAs(daemon, home, "settings.read", {
        garden: named,
        find: "shelf",
      }),
    );
    expect(found.toolkits).toEqual([
      { id: "shelf", name: "Shelf", needs: "Needs nothing beside it." },
    ]);
    const missing = doneOf(
      await callAs(daemon, home, "settings.read", {
        garden: named,
        find: "invoice",
      }),
    );
    expect(missing.none).toBe(
      `no setting of ${named} matches "invoice": nothing here is about it`,
    );

    // The garden's own Tendy is told that the set waits, and then that it was saved.
    program.play([{ kind: "say", text: "I wait for the person's answer." }]);
    expect(
      await callAs(daemon, home, "settings.change", {
        garden: reviews,
        changes: SET,
      }),
    ).toMatchObject({ kind: "done", done: { proposed: expect.any(String) } });
    await eventually(
      daemons,
      () => transcript(daemon, reviews),
      (rows) => agentSaid(rows, "I wait for the person's answer."),
    );
    expect([...(await chosenIn(daemon, reviews))].sort()).toEqual([
      ["automations", false],
      ["roles.board", false],
      ["roles.carry", false],
    ]);
    const asked = await daemon.call("asks.list", {}, PERSON);
    expect(
      asked.flatMap((ask) =>
        questionsOf(ask).map((one) => one.question.split("\n")[0]),
      ),
    ).toEqual([`Change 3 settings in ${named}`]);

    const card = asked[0]!;
    program.play([{ kind: "say", text: "The reviews garden is set." }]);
    program.play([{ kind: "say", text: "My settings are saved." }]);
    expect(
      await daemon.call(
        "asks.answer",
        {
          ask: card.id,
          version: card.version,
          replies: [{ kind: "picked", labels: ["Save"], words: "" }],
        },
        PERSON,
      ),
    ).toMatchObject({ by: "person" });
    const written = await eventually(
      daemons,
      () => chosenIn(daemon, reviews),
      (now) => now.every(([, chosen]) => chosen),
    );
    expect([...written].sort()).toEqual([
      ["automations", true],
      ["roles.board", true],
      ["roles.carry", true],
    ]);
    await eventually(
      daemons,
      () => transcript(daemon, home),
      (rows) => agentSaid(rows, "The reviews garden is set."),
    );

    program.play([{ kind: "say", text: "Looking at the shelf." }]);
    const next = await start(
      daemon,
      reviews,
      "gardener",
      "Look at the shelf.",
      daemons.machine(0),
      PERSON,
    );
    await eventually(
      daemons,
      () => transcript(daemon, next),
      (rows) => agentSaid(rows, "Looking at the shelf."),
    );
    expect(await callAs(daemon, next, "shelf.peek", {})).toMatchObject({
      kind: "done",
    });
  },
};
