import { expect } from "bun:test";

import {
  SayId,
  SettingId,
  type TendyId,
} from "../../../packages/protocol/src/index";
import { prompt } from "../../../packages/programs/src/index";
import type { Data } from "../../../packages/view/src/index";
import { OWN_FOLDER, type Daemons } from "../harness";
import type { Scenario } from "../scenario";
import {
  PERSON,
  agentSaid,
  callAs,
  doneWith,
  eventually,
  homeTendy,
  safetyAt,
  start,
  transcript,
  yoloAt,
} from "../steps";

const WORDS = "Run the checkout tests on the devbox.";

export const aBuilderOnTheDevbox = async (
  daemons: Daemons,
): Promise<TendyId> => {
  const home = daemons.daemon(0);
  const devbox = daemons.machine(1);
  const there = daemons.program(1);
  there.play([{ kind: "say", text: "Building on the devbox." }]);
  there.play([{ kind: "say", text: "The checkout tests pass." }]);

  const builder = await start(
    home,
    await homeTendy(home),
    "builder",
    "Make the checkout page load faster.",
    devbox,
    PERSON,
  );
  await yoloAt(home, builder);
  await eventually(
    daemons,
    () => safetyAt(home, builder),
    (value) => value === "yolo",
  );
  await eventually(
    daemons,
    () => transcript(home, builder),
    (rows) => agentSaid(rows, "Building on the devbox."),
  );
  expect(daemons.program(0).launches()).toHaveLength(0);
  expect(there.launches()).toHaveLength(1);

  expect(
    await home.call(
      "tendies.say",
      {
        tendy: builder,
        words: WORDS,
        id: SayId.spelled("say-26"),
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
    (now) => agentSaid(now, "The checkout tests pass."),
  );
  expect(agentSaid(rows, "The checkout tests pass.")).toBe(true);
  expect(there.deliveries()).toContainEqual(prompt(WORDS));
  expect(daemons.program(0).deliveries()).toHaveLength(0);

  expect(
    await callAs(daemons.daemon(1), builder, "shelf.peek", {}),
  ).toMatchObject({ kind: "done" });
  expect(
    (await home.data()).tendies.find((tendy) => tendy.id === builder)?.machine,
  ).toBe(devbox);
  return builder;
};

const yoursOnTheDevbox = async (daemons: Daemons): Promise<void> => {
  const home = daemons.daemon(0);
  const devbox = daemons.daemon(1);
  const greeter = await start(
    home,
    await homeTendy(home),
    "greeter",
    "",
    daemons.machine(1),
    PERSON,
  );
  const greeted = async (): Promise<unknown> =>
    doneWith(
      await callAs(devbox, greeter, "greeting.greet", { name: "Ada" }),
      "greeting",
    );
  expect(
    await eventually(daemons, greeted, (said) => said === "Hello, Ada."),
  ).toBe("Hello, Ada.");
  const archives = (): readonly string[] =>
    [...daemons.pipe().landed(daemons.machine(1)).keys()].filter((path) =>
      path.includes("/own-"),
    );
  expect(archives()).toHaveLength(1);
  await daemons
    .world(0)
    .files.writeAtomic(
      `${OWN_FOLDER}/toolkits/greeting/words.ts`,
      new TextEncoder().encode(
        "export const greetingFor = (name: string): string => `Good day, ${name}.`\n",
      ),
    );
  expect(
    await eventually(daemons, greeted, (said) => said === "Good day, Ada."),
  ).toBe("Good day, Ada.");
  expect([archives().length, daemons.program(1).launches().length]).toEqual([
    2, 2,
  ]);
  const named = async (folder: string): Promise<void> => {
    expect(
      await home.call(
        "settings.writeHere",
        { id: SettingId.spelled("code.own"), path: [], value: folder },
        PERSON,
      ),
    ).toMatchObject({ kind: "done" });
  };
  const stoppedOr = <T>(answer: Promise<T>): Promise<T | "stopped"> =>
    answer.catch((error: unknown) =>
      String(error).includes("has no live run")
        ? "stopped"
        : Promise.reject(error),
    );
  const answered = (): Promise<string> =>
    stoppedOr(
      callAs(devbox, greeter, "greeting.greet", { name: "Ada" }).then(
        (answer) => answer.kind,
      ),
    );
  await named("");
  expect(
    await eventually(daemons, answered, (kind) => kind === "stopped"),
  ).toBe("stopped");
  await named(OWN_FOLDER);
  const listed = async (): Promise<boolean> =>
    (await devbox.call("roles.list", {}, PERSON)).some(
      (role) => role.id === "greeter",
    );
  expect(await eventually(daemons, listed, (there) => there)).toBe(true);
  daemons.program(1).play([{ kind: "say", text: "Here again." }]);
  expect(
    await home.call(
      "tendies.say",
      {
        tendy: greeter,
        words: "Greet Ada again.",
        id: SayId.spelled("say-greet-again"),
        goes: "now",
        files: [],
        pointed: [],
      },
      PERSON,
    ),
  ).toMatchObject({ kind: "done" });
  expect(
    await eventually(
      daemons,
      () => stoppedOr(greeted()),
      (said) => said === "Good day, Ada.",
    ),
  ).toBe("Good day, Ada.");
  expect(daemons.program(1).launches()).toHaveLength(3);
};

export const onASecondMachine: Scenario = {
  name: "on-a-second-machine",
  proves:
    "The same on a second machine. The Tendy runs there; calls reach it by Tendy, with no other address. A tool from your folder is called there, and a change to the folder, taking it away and naming it again each reach it with no start of the daemon there: taken away, the run of the Tendy whose role it held is stopped, and named again its next words start it.",
  needs: [
    "state/state",
    "state/boot",
    "link/serve",
    "link/link",
    "link/machines",
    "runtime/runtime",
    "runtime/registry",
    "runtime/loader",
    "runtime/admission",
    "runtime/gate",
    "tendies/tendies",
    "tendies/runs",
    "tendies/worktrees",
    "conversations/turns",
    "gardens/gardens",
  ],
  waitsFor: [],
  daemons: "two",
  automations: "off",
  run: async (daemons) => {
    const home = daemons.daemon(0);
    const builder = await aBuilderOnTheDevbox(daemons);
    daemons.program(0).play([{ kind: "say", text: "Building at Home." }]);
    const atHome = await start(
      home,
      await homeTendy(home),
      "builder",
      "Look at the shelf.",
      daemons.machine(0),
      PERSON,
    );
    await eventually(
      daemons,
      () => transcript(home, atHome),
      (rows) => agentSaid(rows, "Building at Home."),
    );

    expect(
      doneWith(
        await callAs(daemons.daemon(1), builder, "shelf.put", { item: "jam" }),
        "items",
      ),
    ).toEqual(["jam"]);
    expect(
      doneWith(await callAs(home, atHome, "shelf.peek", {}), "items"),
    ).toEqual([]);
    expect(
      (await daemons.daemon(0).parts()).filter((part) =>
        part.startsWith("tools/shelf"),
      ),
    ).toEqual([]);
    expect(
      (await daemons.daemon(1).parts()).filter((part) =>
        part.startsWith("tools/shelf"),
      ),
    ).toEqual(["tools/shelf/items"]);

    const treeOf = (data: Data): readonly string[] =>
      data.tendies
        .map((one) =>
          JSON.stringify([one.id, one.parent, one.machine, one.name, one.role]),
        )
        .sort();
    const trees = await eventually(
      daemons,
      async () => [
        treeOf(await home.data()),
        treeOf(await daemons.daemon(1).data()),
      ],
      ([atHome, onDevbox]) =>
        JSON.stringify(atHome) === JSON.stringify(onDevbox),
    );
    expect(trees[1]).toEqual(trees[0]);
    expect(trees[0]).toHaveLength(3);

    const devbox = daemons.daemon(1);
    const root = await homeTendy(home);
    const fromDevbox = await start(
      devbox,
      root,
      "builder",
      "",
      daemons.machine(0),
      PERSON,
    );
    await eventually(
      daemons,
      async () =>
        (await devbox.data()).tendies.some((one) => one.id === fromDevbox),
      (listed) => listed,
    );
    expect(
      await devbox.call(
        "tendies.end",
        { tendy: fromDevbox, why: "done from the devbox" },
        PERSON,
      ),
    ).toMatchObject({ kind: "done" });
    const archivedIn = async (
      daemon: typeof home,
    ): Promise<readonly string[]> =>
      (await daemon.call("tendies.archived", {}, PERSON)).map(
        (one) => `${one.id} ${one.role} ${one.parent}`,
      );
    const archives = await eventually(
      daemons,
      async () => [await archivedIn(home), await archivedIn(devbox)],
      (both) => both.every((one) => one.length === 1),
    );
    expect(archives).toEqual([
      [`${fromDevbox} builder ${root}`],
      [`${fromDevbox} builder ${root}`],
    ]);
    expect(
      await devbox.call("tendies.restore", { tendy: fromDevbox }, PERSON),
    ).toMatchObject({ kind: "done" });
    const restored = await eventually(
      daemons,
      async () =>
        (await devbox.data()).tendies.find((one) => one.id === fromDevbox),
      (one) => one !== undefined,
    );
    expect([restored?.parent, restored?.machine]).toEqual([
      root,
      daemons.machine(0),
    ]);
    await yoursOnTheDevbox(daemons);
  },
};
