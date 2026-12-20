import { describe, expect, test } from "bun:test";

import { TendyId } from "../../packages/protocol/src/index";
import { composedHarness } from "./daemon";
import { CODE_FOLDER, Daemons } from "./harness";
import { arm, type Scenario } from "./scenario";
import { aBuilderOnTheDevbox } from "./scenarios/on-a-second-machine";
import {
  PERSON,
  asTendy,
  callAs,
  doneWith,
  eventually,
  homeTendy,
  role,
  start,
} from "./steps";
import { installUnder } from "../../packages/world/src/install";

const onOne = async (
  run: (daemons: Daemons) => Promise<void>,
): Promise<void> => {
  const daemons = await Daemons.one(composedHarness);
  try {
    await run(daemons);
  } finally {
    await daemons.stop();
  }
};

const PLANTER = `import { defineRole } from "tend"

export default defineRole({
  id: "planter",
  tools: ["shelf.peek"],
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
})
`;

const scenarioOf = (run: Scenario["run"]): Scenario => ({
  name: "harness",
  proves: "The harness holds.",
  needs: [],
  waitsFor: [],
  daemons: "one",
  automations: "off",
  run,
});

describe("the acceptance harness, composing the real daemon on the fake world", () => {
  test("answers tendies.list to the person, with Home's Tendy planted", () =>
    onOne(async (daemons) => {
      const listed = await daemons.daemon(0).call("tendies.list", {}, PERSON);
      expect(listed.filter((tendy) => tendy.parent === null)).toHaveLength(1);
      expect(daemons.world(0).sockets.listening()).toEqual([
        installUnder("/machines/local").socket,
      ]);
    }));

  test("refuses a Tendy's call in words when that Tendy has no run", () =>
    onOne(async (daemons) => {
      const nobody = TendyId.spelled("t-nobody");
      await expect(
        callAs(daemons.daemon(0), nobody, "shelf.peek", {}),
      ).rejects.toThrow(
        "the Tendy t-nobody has no run, so it holds no credential to call with",
      );
    }));

  test("refuses a Tendy's call in words once its run has ended", () =>
    onOne(async (daemons) => {
      const home = daemons.daemon(0);
      const builder = await start(
        home,
        await homeTendy(home),
        "builder",
        "",
        daemons.machine(0),
        PERSON,
      );
      expect(daemons.program(0).launches()).toHaveLength(1);
      expect(
        await home.call(
          "tendies.takeRole",
          { tendy: builder, role: role("fixer") },
          PERSON,
        ),
      ).toMatchObject({ kind: "done" });
      await expect(callAs(home, builder, "shelf.peek", {})).rejects.toThrow(
        `tools.call: the Tendy ${builder} has no live run`,
      );
    }));

  test("throws the daemon's words when it answers other than 200", () =>
    onOne(async (daemons) => {
      await expect(
        daemons
          .daemon(0)
          .call("boards.presence", { board: { kind: "home" } }, PERSON),
      ).rejects.toThrow(
        "boards.presence answered 404: boards.presence is not served by the daemon yet",
      );
    }));

  test("throws for the hands nothing serves", () =>
    onOne(async (daemons) => {
      await expect(
        daemons.daemon(0).call("tendies.list", {}, { kind: "tend" }),
      ).rejects.toThrow("nothing serves the tend hand");
    }));

  test("answers the daemon's data as it is after a change", () =>
    onOne(async (daemons) => {
      const home = daemons.daemon(0);
      expect((await home.data()).tendies).toHaveLength(1);
      const builder = await start(
        home,
        await homeTendy(home),
        "builder",
        "",
        daemons.machine(0),
        PERSON,
      );
      expect((await home.data()).tendies.map((tendy) => tendy.id)).toContain(
        builder,
      );
    }));

  test("serves a role written into the code folder after eventually lets the loader beat", () =>
    onOne(async (daemons) => {
      const home = daemons.daemon(0);
      expect(
        (await home.call("roles.list", {}, PERSON)).map((info) => info.id),
      ).not.toContain(role("planter"));
      await daemons
        .world(0)
        .files.writeAtomic(
          `${CODE_FOLDER}/roles/planter.ts`,
          new TextEncoder().encode(PLANTER),
        );
      const listed = await eventually(
        daemons,
        () => home.call("roles.list", {}, PERSON),
        (roles) => roles.some((info) => info.id === role("planter")),
      );
      expect(listed.map((info) => info.id)).toContain(role("planter"));
    }));

  test("fails a scenario that leaves a played turn no prompt took, and still stops its daemon", async () => {
    const seen: string[] = [];
    const arming = arm(
      scenarioOf(async (daemons) => {
        daemons.program(0).play([{ kind: "say", text: "Nobody asked." }]);
        seen.push(...daemons.world(0).sockets.listening());
      }),
      composedHarness,
      [],
    );
    expect(arming.kind).toBe("armed");
    if (arming.kind === "armed")
      await expect(arming.run()).rejects.toThrow(
        "local's program was given 1 turn(s) to play that no prompt ever took",
      );
    expect(seen).toEqual([installUnder("/machines/local").socket]);
  });

  test("runs two scenarios one after the other on daemons that share nothing", async () => {
    const counts: (readonly [boolean, boolean])[] = [];
    const scenario = scenarioOf(async (daemons) => {
      const home = daemons.daemon(0);
      const files = daemons.world(0).files;
      const planter = `${CODE_FOLDER}/roles/planter.ts`;
      counts.push([
        (await home.call("roles.list", {}, PERSON)).some(
          (info) => info.id === role("planter"),
        ),
        (await files.kind(planter)).kind !== "missing",
      ]);
      await files.writeAtomic(planter, new TextEncoder().encode(PLANTER));
      await eventually(
        daemons,
        () => home.call("roles.list", {}, PERSON),
        (roles) => roles.some((info) => info.id === role("planter")),
      );
    });
    for (const _ of [1, 2]) {
      const arming = arm(scenario, composedHarness, []);
      if (arming.kind === "armed") await arming.run();
    }
    expect(counts).toEqual([
      [false, false],
      [false, false],
    ]);
  });

  test("speaks for a Tendy with the credential of its latest run", () =>
    onOne(async (daemons) => {
      const home = daemons.daemon(0);
      const builder = await start(
        home,
        await homeTendy(home),
        "builder",
        "",
        daemons.machine(0),
        PERSON,
      );
      expect(
        doneWith(
          await home.call(
            "tools.call",
            { call: "shelf.peek", input: {} },
            asTendy(builder),
          ),
          "items",
        ),
      ).toEqual([]);
    }));
});

const onTwo = async (
  run: (daemons: Daemons) => Promise<void>,
): Promise<void> => {
  const daemons = await Daemons.two(composedHarness);
  try {
    await run(daemons);
  } finally {
    await daemons.stop();
  }
};

const linkOf = async (daemons: Daemons): Promise<string> =>
  (await daemons.daemon(0).call("machines.links", {}, PERSON)).find(
    (one) => one.machine === daemons.machine(1),
  )?.link.kind ?? "unlinked";

const COMMAND = {
  tool: "Bash",
  input: { command: "ls" },
  call: "command",
  subject: "ls",
  cwd: "/work",
} as const;

describe("a far Tendy's calls while its link to Home is cut", () => {
  test("its tool call runs and is judged on its own machine with the link cut, and lands in that machine's shelf, which it reads once Home links again", () =>
    onTwo(async (daemons) => {
      const far = daemons.daemon(1);
      const builder = await aBuilderOnTheDevbox(daemons);
      daemons.cut(1);
      await eventually(
        daemons,
        () => linkOf(daemons),
        (kind) => kind !== "connected",
      );
      daemons.clock().advance(20_000);
      const put = await callAs(far, builder, "shelf.put", { item: "jam" });
      const judged = await far.call("gate.judge", COMMAND, asTendy(builder));
      expect([doneWith(put, "items"), judged.kind]).toEqual([["jam"], "allow"]);
      daemons.restore(1);
      await eventually(
        daemons,
        () => linkOf(daemons),
        (kind) => kind === "connected",
      );
      expect(
        doneWith(await callAs(far, builder, "shelf.peek", {}), "items"),
      ).toEqual(["jam"]);
    }));
});

const linkKinds = async (
  daemons: Daemons,
): Promise<readonly (readonly [string, string])[]> =>
  (await daemons.daemon(0).call("machines.links", {}, PERSON)).map(
    (one) => [one.machine, one.link.kind] as const,
  );

describe("three daemons, the first dialing the other two", () => {
  test("the dialing daemon links devbox and box2, each on its own folder, and a Builder started through it on each runs there alone", async () => {
    const daemons = await Daemons.three(composedHarness);
    try {
      const home = daemons.daemon(0);
      const links = await eventually(
        daemons,
        () => linkKinds(daemons),
        (now) =>
          now.length === 2 && now.every(([, kind]) => kind === "connected"),
      );
      const root = await homeTendy(home);
      const onDevbox = await start(
        home,
        root,
        "builder",
        "",
        daemons.machine(1),
        PERSON,
      );
      const onBox2 = await start(
        home,
        root,
        "builder",
        "",
        daemons.machine(2),
        PERSON,
      );
      const placed = (
        await eventually(
          daemons,
          () => home.data(),
          (data) => data.tendies.length === 3,
        )
      ).tendies
        .filter((one) => one.parent === root)
        .map((one) => [one.id, one.machine])
        .sort();
      expect([
        String(daemons.machine(1)),
        String(daemons.machine(2)),
        links,
      ]).toEqual([
        "devbox",
        "box2",
        [
          ["devbox", "connected"],
          ["box2", "connected"],
        ],
      ]);
      expect(placed).toEqual(
        [
          [onDevbox, "devbox"],
          [onBox2, "box2"],
        ].sort(),
      );
      expect(
        [0, 1, 2].map((at) => daemons.program(at).launches().length),
      ).toEqual([0, 1, 1]);
      expect([1, 2].map((at) => daemons.world(at).sockets.listening())).toEqual(
        [
          [installUnder("/machines/devbox").socket],
          [installUnder("/machines/box2").socket],
        ],
      );
    } finally {
      await daemons.stop();
    }
  });

  test("two stays a pair: the dialing daemon links devbox alone", () =>
    onTwo(async (daemons) => {
      const links = await eventually(
        daemons,
        () => linkKinds(daemons),
        (now) => now.every(([, kind]) => kind === "connected"),
      );
      expect(links).toEqual([["devbox", "connected"]]);
      expect(() => daemons.machine(2)).toThrow(
        "this scenario has 2 daemon(s), not 3",
      );
    }));
});
