import { describe, expect, test } from "bun:test";

import { AUTOMATIONS_DEFAULT } from "../../packages/protocol/src/index";
import type { FakeRepo } from "../../packages/repo/src/fake";
import { composedHarness } from "./daemon";
import {
  CODE_FILES,
  CODE_FOLDER,
  Daemons,
  type Daemon,
  type Fakes,
  type Harness,
} from "./harness";
import { everyModule, type ModuleId } from "./modules";
import { arm, titleOf, type Scenario } from "./scenario";
import { SCENARIOS } from "./scenarios/index";
import { aBuilderOnTheDevbox } from "./scenarios/on-a-second-machine";
import { PERSON, eventually } from "./steps";
import { harness, WIRED } from "./wired";

describe("the acceptance run", () => {
  for (const scenario of SCENARIOS) {
    const arming = arm(scenario, harness(), WIRED);
    if (arming.kind === "armed") test(titleOf(scenario, arming), arming.run);
    else test(titleOf(scenario, arming), () => expect(arming.on).not.toBe(""));
  }
});

type Seen = { readonly composed: Fakes[]; readonly stopped: string[] };

const tinyDaemon = (fakes: Fakes, seen: Seen): Daemon => ({
  call: async () => {
    throw new Error("the tiny daemon answers no procedure");
  },
  data: async () => {
    throw new Error("the tiny daemon holds no data");
  },
  parts: async () => [],
  stop: async () => {
    seen.stopped.push(fakes.machine);
  },
});

const tinyHarness = (seen: Seen): Harness => ({
  compose: async (_world, _install, fakes) => {
    seen.composed.push(fakes);
    return tinyDaemon(fakes, seen);
  },
});

const seen = (): Seen => ({ composed: [], stopped: [] });

const tiny = (
  needs: readonly ModuleId[],
  daemons: "one" | "two",
  run: Scenario["run"],
): Scenario => ({
  name: "tiny",
  proves: "The arming rule holds.",
  needs,
  waitsFor: [],
  daemons,
  automations: AUTOMATIONS_DEFAULT,
  run,
});

describe("the arming rule", () => {
  test("an armed scenario runs once on fresh daemons, and they are stopped after", async () => {
    const watched = seen();
    let runs = 0;
    const arming = arm(
      tiny(["gardens/boards"], "one", async () => {
        runs += 1;
      }),
      tinyHarness(watched),
      ["gardens/boards", "state/state"],
    );
    expect(arming.kind).toBe("armed");
    if (arming.kind === "armed") await arming.run();
    expect(runs).toBe(1);
    expect(watched.composed.map((fakes) => String(fakes.machine))).toEqual([
      "local",
    ]);
    expect(watched.stopped).toEqual(["local"]);
  });

  test("an armed scenario that fails fails its test, and its daemons are still stopped", async () => {
    const watched = seen();
    const arming = arm(
      tiny([], "one", async () => {
        throw new Error("the tiny scenario failed");
      }),
      tinyHarness(watched),
      [],
    );
    expect(arming.kind).toBe("armed");
    if (arming.kind === "armed")
      await expect(arming.run()).rejects.toThrow("the tiny scenario failed");
    expect(watched.stopped).toEqual(["local"]);
  });

  test("a scenario that leaves a turn it played unprompted fails at the end, and its daemons are still stopped", async () => {
    const watched = seen();
    const arming = arm(
      tiny([], "one", async (daemons) => {
        daemons.program(0).play([{ kind: "say", text: "Nobody asked." }]);
      }),
      tinyHarness(watched),
      [],
    );
    expect(arming.kind).toBe("armed");
    if (arming.kind === "armed")
      await expect(arming.run()).rejects.toThrow(
        "tiny ended with its script unplayed: local's program was given 1 turn(s) to play that no prompt ever took",
      );
    expect(watched.stopped).toEqual(["local"]);
  });

  test("a scenario with every module wired still waits on what it names beyond the module map, after the modules", () => {
    const scenario: Scenario = {
      ...tiny(["runtime/gate"], "one", async () => {}),
      waitsFor: ["a far Tendy's call through Home"],
    };
    expect(arm(scenario, tinyHarness(seen()), ["runtime/gate"])).toEqual({
      kind: "waits",
      on: "a far Tendy's call through Home",
    });
    expect(arm(scenario, tinyHarness(seen()), [])).toEqual({
      kind: "waits",
      on: "runtime/gate, a far Tendy's call through Home",
    });
    expect(arm(scenario, null, [])).toEqual({
      kind: "waits",
      on: "runtime/gate, a far Tendy's call through Home, the harness",
    });
  });

  test("an unarmed scenario is not run, and says every module it waits on in the order it names them", () => {
    const watched = seen();
    let runs = 0;
    const scenario = tiny(
      ["runtime/gate", "state/state", "gardens/boards"],
      "one",
      async () => {
        runs += 1;
      },
    );
    const arming = arm(scenario, tinyHarness(watched), ["state/state"]);
    expect(arming).toEqual({
      kind: "waits",
      on: "runtime/gate, gardens/boards",
    });
    expect(titleOf(scenario, arming)).toBe(
      "tiny waits on runtime/gate, gardens/boards",
    );
    expect(runs).toBe(0);
    expect(watched.composed).toEqual([]);
  });

  test("with every module wired but no harness, a scenario waits on the harness", () => {
    expect(
      arm(
        tiny(["state/state"], "one", async () => {}),
        null,
        ["state/state"],
      ),
    ).toEqual({ kind: "waits", on: "the harness" });
    expect(
      arm(
        tiny(["state/state"], "one", async () => {}),
        null,
        [],
      ),
    ).toEqual({ kind: "waits", on: "state/state, the harness" });
  });

  test("two daemons are composed devbox first, Home reaches the devbox, and they share the pipe and the clock, each with a repository of its own", async () => {
    const watched = seen();
    const shared: boolean[] = [];
    const repos: FakeRepo[] = [];
    const arming = arm(
      tiny([], "two", async (daemons) => {
        repos.push(daemons.repo(1), daemons.repo(0));
        shared.push(
          daemons.world(0).world.clock === daemons.world(1).world.clock,
          daemons.clock() === daemons.world(0).clock,
        );
        shared.push(
          daemons.program(0) !== daemons.program(1),
          daemons.machine(0) === "local",
          daemons.machine(1) === "devbox",
          daemons.repo(0) !== daemons.repo(1),
        );
      }),
      tinyHarness(watched),
      [],
    );
    if (arming.kind === "armed") await arming.run();
    expect(shared).toEqual([true, true, true, true, true, true]);
    expect(watched.composed.map((fakes) => String(fakes.machine))).toEqual([
      "devbox",
      "local",
    ]);
    expect(watched.composed.map((fakes) => fakes.reaches.map(String))).toEqual([
      [],
      ["devbox"],
    ]);
    expect(watched.composed[0]?.pipe).toBe(watched.composed[1]!.pipe);
    expect(watched.composed[0]?.repo).not.toBe(watched.composed[1]!.repo);
    expect([
      watched.composed[0]?.repo === repos[0],
      watched.composed[1]?.repo === repos[1],
    ]).toEqual([true, true]);
    expect(watched.stopped).toEqual(["local", "devbox"]);
  });

  test("each daemon's files hold the scenarios' role and tool code as it is on disk", async () => {
    const texts: string[] = [];
    const arming = arm(
      tiny([], "one", async (daemons) => {
        for (const path of CODE_FILES)
          texts.push(
            new TextDecoder().decode(
              await daemons.world(0).files.read(`${CODE_FOLDER}/${path}`),
            ),
          );
      }),
      tinyHarness(seen()),
      [],
    );
    if (arming.kind === "armed") await arming.run();
    const onDisk = await Promise.all(
      CODE_FILES.map((path) =>
        Bun.file(new URL(`./code/${path}`, import.meta.url)).text(),
      ),
    );
    expect(texts).toEqual(onDisk);
  });
});

const linkOf = async (daemons: Daemons): Promise<string> =>
  (await daemons.daemon(0).call("machines.links", {}, PERSON)).find(
    (one) => one.machine === daemons.machine(1),
  )?.link.kind ?? "unlinked";

describe("the harness's second daemon", () => {
  test("Home links the devbox's daemon the way a person does: a Builder started from Home runs there, its words come back through Home, and each daemon is reached as itself", async () => {
    const daemons = await Daemons.two(composedHarness);
    try {
      expect(await linkOf(daemons)).toBe("connected");
      const builder = await aBuilderOnTheDevbox(daemons);
      const there = await daemons.daemon(1).call("tendies.list", {}, PERSON);
      expect(there.find((tendy) => tendy.id === builder)?.machine).toBe(
        daemons.machine(1),
      );
      expect(await daemons.daemon(0).parts()).not.toEqual(
        await daemons.daemon(1).parts(),
      );
    } finally {
      await daemons.stop();
    }
  });

  test("the link to the devbox is cut and restored by the harness, on the manual clock", async () => {
    const daemons = await Daemons.two(composedHarness);
    try {
      daemons.cut(1);
      expect(
        await eventually(
          daemons,
          () => linkOf(daemons),
          (kind) => kind !== "connected",
        ),
      ).not.toBe("connected");
      daemons.restore(1);
      expect(
        await eventually(
          daemons,
          () => linkOf(daemons),
          (kind) => kind === "connected",
        ),
      ).toBe("connected");
    } finally {
      await daemons.stop();
    }
  });
});

describe("the scenarios", () => {
  test("are the eight the rebuild is done by, in its order, then a garden described, then a garden set up by asking Home", () => {
    expect(SCENARIOS.map((scenario) => scenario.name)).toEqual([
      "builder-in-a-garden",
      "reviewer-beside-it",
      "on-a-second-machine",
      "admit-gate-call",
      "role-code-reloads",
      "builder-becomes-fixer",
      "home-toolkit-on-a-schedule",
      "board-changed-by-proposal",
      "garden-described",
      "reviewers-garden-by-asking-home",
    ]);
  });

  test("need only modules on the module map, each named once", () => {
    const known = everyModule();
    for (const scenario of SCENARIOS) {
      expect([
        scenario.name,
        scenario.needs.filter((module) => !known.includes(module)),
      ]).toEqual([scenario.name, []]);
      expect([scenario.name, new Set(scenario.needs).size]).toEqual([
        scenario.name,
        scenario.needs.length,
      ]);
    }
  });

  test("run on two daemons only when they cross machines", () => {
    expect(
      SCENARIOS.filter((scenario) => scenario.daemons === "two").map(
        (scenario) => scenario.name,
      ),
    ).toEqual(["on-a-second-machine"]);
  });

  test("the role and tool code they run declares, as an author writes it", async () => {
    const declared = await Promise.all(
      CODE_FILES.map(
        async (path) =>
          (
            (await import(`./code/${path}`)) as {
              readonly default: { readonly id: string };
            }
          ).default.id,
      ),
    );
    expect(declared).toEqual([
      "board",
      "crew",
      "shelf",
      "pantry",
      "safety-review",
      "files",
      "gardener",
      "builder",
      "reviewer",
      "fixer",
      "safety-reviewer",
    ]);
  });
});
