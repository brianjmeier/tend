import { describe, expect, test } from "bun:test";
import { tendJobListed } from "../../../../packages/protocol/src/index";

import { connectedApp } from "../../test-support/connected-app";
import {
  answered,
  failed,
  fakeClient,
  type Frame,
} from "../../../../packages/client/src/fake";
import type { Data } from "../../../../packages/view/src/index";
import { fixture } from "../../../../packages/view/src/fake";
import {
  DAEMON_HOLDS_NOTHING,
  fakeAppearanceEdge,
  type FakeAppearanceEdge,
} from "../../test-support/appearance";
import {
  appearanceKept,
  keptAppearance,
  lookKeptIn,
  type Appearance,
} from "./appearance";

const saying = (appearances: Data["appearances"]): Data => ({
  ...fixture(),
  appearances,
});

const holding = (holds: Appearance): FakeAppearanceEdge =>
  fakeAppearanceEdge({ kind: "daemon", holds, refuses: null }, false);

describe("the appearance the daemon keeps for this machine", () => {
  test("with nothing chosen it is System, painted as the machine is", async () => {
    const edge = fakeAppearanceEdge(DAEMON_HOLDS_NOTHING, true);
    const appearance = await keptAppearance(edge);
    expect(appearance.chosen()).toBe("system");
    expect(edge.painted()).toEqual(["dark"]);
  });

  test("nothing is painted until the daemon has said what is chosen; then its choice is painted first, and outranks the machine", async () => {
    const edge = fakeAppearanceEdge(
      { kind: "daemon", holds: "light", refuses: null },
      true,
    );
    const answer = Promise.withResolvers<void>();
    const kept = keptAppearance({
      ...edge,
      read: () => answer.promise.then(edge.read),
    });
    await Promise.resolve();
    const before = [...edge.painted()];
    answer.resolve();
    await kept;
    edge.machineTurns(false);
    edge.machineTurns(true);
    expect([before, edge.painted()]).toEqual([[], ["light"]]);
  });

  test("choosing Dark paints it at once and writes it to the daemon, so the next load and every other window find it", async () => {
    const edge = fakeAppearanceEdge(DAEMON_HOLDS_NOTHING, false);
    const appearance = await keptAppearance(edge);
    const chosen = appearance.choose("dark");
    expect(edge.painted()).toEqual(["light", "dark"]);
    expect(await chosen).toBeNull();
    expect(edge.stored()).toBe("dark");
    const reloaded = await keptAppearance(edge);
    expect(reloaded.chosen()).toBe("dark");
    expect(edge.painted().at(-1)).toBe("dark");
  });

  test("System is kept as System, so the page follows the machine again", async () => {
    const edge = holding("dark");
    await (await keptAppearance(edge)).choose("system");
    expect(edge.stored()).toBe("system");
    expect(edge.painted().at(-1)).toBe("light");
    edge.machineTurns(true);
    expect(edge.painted().at(-1)).toBe("dark");
  });

  test("a choice made in another window is taken from the data as it comes, only the appearance of the machine the window talks to, and those watching hear it", async () => {
    const edge = holding("light");
    const appearance = await keptAppearance(edge);
    const heard: string[] = [];
    const stop = appearance.watch(() => heard.push(appearance.chosen()));
    appearance.heard(saying([{ machine: "local", appearance: "dark" }]));
    appearance.heard(saying([{ machine: "local", appearance: "dark" }]));
    appearance.heard(saying([{ machine: "devbox", appearance: "light" }]));
    appearance.heard(saying([]));
    stop();
    appearance.heard(
      saying([
        { machine: "devbox", appearance: "dark" },
        { machine: "local", appearance: "system" },
      ]),
    );
    expect([heard, edge.painted()]).toEqual([
      ["dark"],
      ["light", "dark", "light"],
    ]);
  });

  test("while this window's own choice is being written, the data sent before it is not taken back", async () => {
    const edge = holding("light");
    const written = Promise.withResolvers<void>();
    const appearance = await keptAppearance({
      ...edge,
      write: (chosen) => written.promise.then(() => edge.write(chosen)),
    });
    const chosen = appearance.choose("dark");
    appearance.heard(saying([{ machine: "local", appearance: "light" }]));
    written.resolve();
    await chosen;
    appearance.heard(saying([{ machine: "local", appearance: "dark" }]));
    expect([appearance.chosen(), edge.painted()]).toEqual([
      "dark",
      ["light", "dark"],
    ]);
  });

  test("Dark then Light pressed quickly, with the daemon answering the later write first, ends with the window showing what the daemon keeps", async () => {
    const edge = holding("system");
    const held: (() => void)[] = [];
    const waiting: ((answer: () => void) => void)[] = [];
    const asked = (): Promise<() => void> => {
      const newest = held.pop();
      if (newest !== undefined) return Promise.resolve(newest);
      return new Promise((answer) => void waiting.push(answer));
    };
    const lands = (chosen: Appearance): Promise<string | null> =>
      new Promise<void>((answer) => {
        const waiter = waiting.shift();
        if (waiter === undefined) held.push(answer);
        else waiter(answer);
      }).then(async () => {
        const refusal = await edge.write(chosen);
        appearance.heard(
          saying([{ machine: "local", appearance: edge.stored() ?? "system" }]),
        );
        return refusal;
      });
    const appearance = await keptAppearance({ ...edge, write: lands });
    const pressed = Promise.all([
      appearance.choose("dark"),
      appearance.choose("light"),
    ]).then(() => null);
    const answerNewestFirst = async (): Promise<void> => {
      const next = await Promise.race([asked(), pressed]);
      if (next === null) return;
      next();
      await answerNewestFirst();
    };
    await answerNewestFirst();
    expect([appearance.chosen(), edge.stored()]).toEqual(["light", "light"]);
  });

  test("the face shown is the one painted, and those watching hear the machine turn while System is chosen, but not while a face is chosen", async () => {
    const edge = holding("system");
    const appearance = await keptAppearance(edge);
    const heard: string[] = [];
    const stop = appearance.watch(() => heard.push(appearance.face()));
    edge.machineTurns(true);
    await appearance.choose("light");
    edge.machineTurns(false);
    stop();
    expect([heard, appearance.face()]).toEqual([["dark", "light"], "light"]);
  });

  test("a choice the daemon refuses is painted back to what was chosen, and its words are given", async () => {
    const edge = fakeAppearanceEdge(
      {
        kind: "daemon",
        holds: "light",
        refuses: "appearance cannot take that value",
      },
      false,
    );
    const appearance = await keptAppearance(edge);
    expect(await appearance.choose("dark")).toBe(
      "appearance cannot take that value",
    );
    expect([appearance.chosen(), edge.painted()]).toEqual([
      "light",
      ["light", "dark", "light"],
    ]);
  });

  test("the first paint is at once, and every later change of face is painted inside one turn: a choice, the machine turning, another window's choice", async () => {
    const edge = fakeAppearanceEdge(
      { kind: "daemon", holds: "system", refuses: null },
      false,
    );
    const appearance = await keptAppearance(edge);
    await appearance.choose("dark");
    await appearance.choose("system");
    edge.machineTurns(true);
    appearance.heard(saying([{ machine: "local", appearance: "light" }]));
    expect([edge.painted(), edge.turned()]).toEqual([
      ["light", "dark", "light", "dark", "light"],
      ["dark", "light", "dark", "light"],
    ]);
  });

  test("those watching hear a change inside its turn, so what they draw changes with the paint", async () => {
    const edge = holding("light");
    const turning = { now: false };
    const appearance = await keptAppearance({
      ...edge,
      turn: (change) => {
        turning.now = true;
        change();
        turning.now = false;
      },
    });
    const heard: boolean[] = [];
    appearance.watch(() => heard.push(turning.now));
    await appearance.choose("dark");
    expect(heard).toEqual([true]);
  });

  test("storage that is full or refused stops neither the start nor a change of look, which still reaches the daemon", async () => {
    const said: unknown[] = [];
    const refuses = (): never => {
      throw new DOMException("The quota has been exceeded.");
    };
    const edge = holding("light");
    const appearance = await keptAppearance({
      ...edge,
      ...lookKeptIn({ read: refuses, write: refuses }, (why) => said.push(why)),
    });
    expect(await appearance.choose("dark")).toBeNull();
    const unread = fakeAppearanceEdge({ kind: "unreachable" }, true);
    const alone = await keptAppearance({
      ...unread,
      ...lookKeptIn({ read: refuses, write: refuses }, (why) => said.push(why)),
    });
    expect({
      painted: edge.painted(),
      stored: edge.stored(),
      alone: [alone.chosen(), alone.face()],
      said: said.length,
    }).toEqual({
      painted: ["light", "dark"],
      stored: "dark",
      alone: ["system", "dark"],
      said: 3,
    });
  });

  test("with the daemon unreachable it keeps the look last kept on this device", async () => {
    const edge = fakeAppearanceEdge({ kind: "unreachable" }, false);
    edge.remember("dark");
    const appearance = await keptAppearance(edge);
    expect([appearance.chosen(), edge.painted()]).toEqual(["dark", ["dark"]]);
  });

  test("with the daemon unreachable it is System and the page works; a choice says it was not kept", async () => {
    const edge = fakeAppearanceEdge({ kind: "unreachable" }, false);
    const appearance = await keptAppearance(edge);
    expect(appearance.chosen()).toBe("system");
    expect(await appearance.choose("dark")).toBe(
      "The daemon is not reachable.",
    );
    expect(appearance.chosen()).toBe("system");
  });
});

describe("the appearance read and written through the daemon's machine settings", () => {
  const listedWith = (value: unknown): Frame =>
    answered([
      {
        setting: {
          id: "appearance",
          path: [],
          label: "Appearance",
          control: {
            kind: "select",
            options: [
              { value: "light", words: "Light" },
              { value: "dark", words: "Dark" },
              { value: "system", words: "System" },
            ],
          },
          value,
        },
        heading: "Tend",
        job: tendJobListed("look"),
        chosen: true,
        from: { kind: "machine" },
        above: { kind: "default" },
        critical: null,
        passes: null,
        aboveValue: "system",
        default: "system",
        items: null,
      },
    ]);

  test("it is read from this machine's settings, and a word that is not a choice, a refused read or no such setting reads as nothing", async () => {
    const reads = await Promise.all(
      [
        listedWith("dark"),
        listedWith("sepia"),
        failed(400, "invalid", "no"),
        answered([]),
      ].map((frame) =>
        appearanceKept(
          fakeClient({
            reachable: true,
            script: { "settings.listHere": () => frame },
            stream: [],
            live: [],
          }).call,
        ).read(),
      ),
    );
    expect(reads).toEqual(["dark", null, null, null]);
  });

  test("a new window reads the appearance saved on this machine", async () => {
    const { client, daemons } = await connectedApp();
    try {
      expect(await appearanceKept(client.call).read()).toBe("system");
      expect(await appearanceKept(client.call).write("dark")).toBeNull();
      expect(await appearanceKept(client.call).read()).toBe("dark");
    } finally {
      await daemons.stop();
    }
  });
});
