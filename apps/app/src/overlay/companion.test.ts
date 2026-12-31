import { describe, expect, test } from "bun:test";

import {
  type Glance,
  type Sight,
} from "../../../../packages/protocol/src/overlay";
import { manualClock } from "../../../../packages/world/src/fake";
import {
  companionOf,
  NO_APP_YET,
  LOOK_AGAIN_MS,
  type CompanionPorts,
} from "./companion";
import { type Watching } from "./watch";

const START = 1_000_000;

const greys = (grey: number): string =>
  btoa(String.fromCharCode(...Array.from({ length: 256 }, () => grey)));

const sightOf = (grey: number, title: string): Sight => ({
  n: grey,
  fingerprint: greys(grey),
  app: "Terminal",
  title,
  text: `${title} output`,
});

const glanceOf = (grey: number, title: string): Glance => ({
  kind: "seen",
  ...sightOf(grey, title),
});

const CHOSEN: Watching = {
  watch: false,
  watchFor: 60_000,
};

const TOLD_NOTHING = {
  firstBlind: async () => true,
  blindAgain: async () => {},
};

const turned = async (): Promise<void> => {
  for (let at = 0; at < 10; at += 1) await Promise.resolve();
};

const bench = (chosen: Watching) => {
  const clock = manualClock(START);
  const sent: string[] = [];
  const written: string[] = [];
  let screen = glanceOf(100, "zsh");
  let read = chosen;
  let looks = 0;
  let blindTold = false;
  const ports: CompanionPorts = {
    read: async () => read,
    write: async (change) => {
      written.push(JSON.stringify(change));
      return null;
    },
    glance: async () => {
      looks += 1;
      return { kind: "seen", glance: screen };
    },
    firstBlind: async () => {
      const isFirst = !blindTold;
      blindTold = true;
      return isFirst;
    },
    blindAgain: async () => {
      blindTold = false;
    },
    screen: async (n) => {
      if (screen.kind !== "seen" || screen.n !== n) return "It is gone.";
      sent.push(`screen ${screen.title}: ${screen.text}`);
      return null;
    },
  };
  const companion = companionOf(ports, clock);
  const pass = async (ms: number): Promise<void> => {
    for (let at = 0; at < ms; at += 500) {
      clock.advance(500);
      await turned();
    }
  };
  return {
    companion,
    clock,
    sent,
    written,
    looks: () => looks,
    ports,
    pass,
    shows: (to: Glance) => {
      screen = to;
    },
    choose: async (to: Watching) => {
      read = to;
      await companion.reread();
      await turned();
    },
  };
};

describe("the overlay's companion", () => {
  test("while Tend is hidden nothing is watched, whatever the settings say then, and watching goes on when it is back", async () => {
    const b = bench({ ...CHOSEN, watch: true });
    await b.companion.reread();
    await b.pass(5_000);
    b.companion.hidden(true);
    await turned();
    const looks = b.looks();
    const heard = b.sent.length;
    await b.choose({ ...CHOSEN, watch: true });
    await b.pass(20_000);
    const during = b.companion.shown();
    expect([
      b.looks() - looks,
      b.sent.slice(heard),
      during.watching,
      b.written,
    ]).toEqual([0, [], false, []]);
    b.companion.hidden(false);
    await b.pass(5_000);
    expect(b.looks()).toBeGreaterThan(looks);
    expect(b.companion.shown().watching).toBe(true);
  });

  test("what was turned off while Tend was hidden stays off when it is back", async () => {
    const b = bench({ ...CHOSEN, watch: true });
    await b.companion.reread();
    b.companion.hidden(true);
    await b.choose(CHOSEN);
    const before = [b.looks(), b.sent.length];
    b.companion.hidden(false);
    await b.pass(5_000);
    expect([b.looks(), b.sent.length]).toEqual(before);
    expect(b.companion.shown().watching).toBe(false);
  });

  test("watching whose time runs out while Tend is hidden is over then, not once Tend is back", async () => {
    const b = bench({ ...CHOSEN, watch: true });
    await b.companion.reread();
    await b.pass(5_000);
    b.companion.hidden(true);
    const looks = b.looks();
    await b.pass(60_000);
    expect(b.written).toEqual(['{"watch":false}']);
    b.companion.hidden(false);
    await b.pass(5_000);
    expect([b.looks() - looks, b.companion.shown().watching]).toEqual([
      0,
      false,
    ]);
  });

  test("watching sends the screen's own message once a change settles, and stops at its time limit", async () => {
    const run = bench(CHOSEN);
    await run.choose({ ...CHOSEN, watch: true });
    await run.pass(3_000);
    run.shows(glanceOf(20, "bun test"));
    await run.pass(4_000);
    expect(run.sent).toEqual(["screen bun test: bun test output"]);
    expect(run.companion.shown().watching).toBe(true);
    await run.pass(60_000);
    expect([run.companion.shown(), run.written]).toEqual([
      {
        watching: false,
        said: {
          words: "Home's Tendy stopped watching: its time ran out.",
          beside: false,
        },
      },
      ['{"watch":false}'],
    ]);
    const looked = run.looks();
    await run.pass(10_000);
    expect(run.looks()).toBe(looked);
  });

  const watching = async (
    clock: ReturnType<typeof manualClock>,
    inputs: Partial<CompanionPorts>,
  ) => {
    const companion = companionOf(
      {
        ...TOLD_NOTHING,
        read: async () => ({ ...CHOSEN, watch: true }),
        write: async () => null,
        glance: async () => ({
          kind: "seen",
          glance:
            clock.now() === START
              ? glanceOf(100, "zsh")
              : glanceOf(20, "first"),
        }),
        screen: async () => "Permission needed",
        ...inputs,
      },
      clock,
    );
    const advance = async (ms: number) => {
      clock.advance(ms);
      await Promise.resolve();
    };
    await companion.reread();
    await advance(0);
    return { companion, advance };
  };

  const underWay = async () => {
    const clock = manualClock(START);
    const answers: ((why: string | null) => void)[] = [];
    const sent: string[] = [];
    let screen = glanceOf(100, "zsh");
    const { companion, advance } = await watching(clock, {
      glance: async () => ({ kind: "seen", glance: screen }),
      screen: (sight) => {
        sent.push(
          screen.kind === "seen" && screen.n === sight ? screen.title : "gone",
        );
        return new Promise((resolve) => answers.push(resolve));
      },
    });
    const pass = async (ms: number): Promise<void> => {
      for (let at = 0; at < ms; at += 500) {
        clock.advance(500);
        await turned();
      }
    };
    screen = glanceOf(20, "first");
    await pass(4_000);
    expect(sent).toEqual(["first"]);
    companion.holdScreen(true);
    return {
      companion,
      advance,
      pass,
      sent,
      shows: (title: string) => {
        screen = glanceOf(40, title);
      },
      answers: async (why: string | null) => {
        answers.shift()?.(why);
        await turned();
      },
    };
  };

  test("a sight on its way when Home becomes busy is sent once, and what changes meanwhile waits for Home to be free", async () => {
    const run = await underWay();
    await run.answers(null);
    run.shows("second");
    await run.pass(25_000);
    expect([run.sent, run.companion.shown().said]).toEqual([["first"], null]);
    run.companion.holdScreen(false);
    await run.pass(3_000);
    expect(run.sent).toEqual(["first", "second"]);
  });

  test("a sight refused because Home became busy says so, waits, and goes again once Home is free", async () => {
    const run = await underWay();
    await run.answers("Home is busy.");
    await run.pass(10_000);
    expect([run.sent, run.companion.shown().said?.words]).toEqual([
      ["first"],
      "Home is busy.",
    ]);
    run.companion.holdScreen(false);
    await run.pass(3_000);
    await run.answers(null);
    expect([run.sent, run.companion.shown().said]).toEqual([
      ["first", "first"],
      null,
    ]);
  });

  test("a refusal that no longer matters, because the screen went back to what Home has seen, stops being said", async () => {
    const run = await underWay();
    await run.answers("Home is busy.");
    run.shows("zsh");
    run.companion.holdScreen(false);
    await run.pass(4_000);
    expect([run.sent, run.companion.shown().said]).toEqual([["first"], null]);
  });

  test("a refused sight retries without cooldown, clears on recovery and can report the same problem again", async () => {
    const clock = manualClock(START);
    const { companion, advance } = await watching(clock, {
      glance: async () => ({
        kind: "seen",
        glance:
          clock.now() === START
            ? glanceOf(100, "zsh")
            : clock.now() < START + 5000
              ? glanceOf(20, "first")
              : glanceOf(40, "next"),
      }),
      screen: async () =>
        clock.now() === START + 4000 ? null : "Permission needed",
    });
    await advance(1000);
    await advance(2000);
    expect(companion.shown().said?.words).toBe("Permission needed");
    await advance(1000);
    expect(companion.shown().said).toBeNull();
    await advance(1000);
    await advance(2000);
    expect(companion.shown().said).toBeNull();
    await advance(20000);
    expect(companion.shown().said?.words).toBe("Permission needed");
  });

  test("a late refusal from a stopped watch does not speak in a new watch", async () => {
    const clock = manualClock(START);
    const pending = Promise.withResolvers<string>();
    const { companion, advance } = await watching(clock, {
      screen: () => pending.promise,
    });
    await advance(1000);
    await advance(2000);
    companion.stop();
    await companion.reread();
    pending.resolve("old refusal");
    await pending.promise;
    expect(companion.shown().watching).toBe(true);
    expect(companion.shown().said).toBeNull();
  });

  test("an excluded app that takes the front while Home is busy cancels a pending sight", async () => {
    const clock = manualClock(START);
    const { companion, advance } = await watching(clock, {
      glance: async () => ({
        kind: "seen",
        glance:
          clock.now() === START
            ? glanceOf(100, "zsh")
            : clock.now() < START + 4000
              ? glanceOf(20, "first")
              : { kind: "hidden", any: true },
      }),
    });
    companion.holdScreen(true);
    await advance(1000);
    await advance(2000);
    companion.holdScreen(false);
    await advance(1000);
    await advance(2000);
    expect(companion.shown().said).toBeNull();
  });

  test("with no app allowed yet Tendy says so once, beside itself, and sends nothing", async () => {
    const run = bench(CHOSEN);
    run.shows({ kind: "named", app: "Safari", n: 1, any: false });
    await run.choose({ ...CHOSEN, watch: true });
    await run.pass(3_000);
    const said = run.companion.shown().said;
    expect(said).toEqual({ words: NO_APP_YET, beside: true });
    run.companion.hidden(true);
    run.companion.hidden(false);
    await run.choose({ ...CHOSEN, watch: true, watchFor: 120_000 });
    run.shows({ kind: "hidden", any: false });
    await run.pass(3_000);
    expect(run.companion.shown().said).toBe(said);
    expect(run.sent.filter((one) => one.startsWith("screen"))).toEqual([]);
  });

  test("it goes once an app is allowed, and is said again only when the last one was taken back or watching was turned on again", async () => {
    const run = bench(CHOSEN);
    const none: Glance = { kind: "named", app: "Safari", n: 1, any: false };
    run.shows(none);
    await run.choose({ ...CHOSEN, watch: true });
    await run.pass(1_000);
    run.shows({ kind: "named", app: "Mail", n: 2, any: true });
    await run.pass(3_000);
    expect(run.companion.shown().said).toBeNull();
    run.shows(none);
    await run.pass(3_000);
    const again = run.companion.shown().said;
    expect(again?.words).toBe(NO_APP_YET);
    await run.choose(CHOSEN);
    expect(run.companion.shown().said).toBeNull();
    await run.choose({ ...CHOSEN, watch: true, watchFor: 120_000 });
    await run.pass(1_000);
    expect(run.companion.shown().said?.words).toBe(NO_APP_YET);
    expect(run.companion.shown().said).not.toBe(again);
  });

  test("a Tend that starts again while nothing is allowed does not say it again", async () => {
    const run = bench({ ...CHOSEN, watch: true });
    run.shows({ kind: "hidden", any: false });
    await run.companion.reread();
    await run.pass(1_000);
    expect(run.companion.shown().said?.words).toBe(NO_APP_YET);
    run.companion.stop();
    const again = companionOf(run.ports, run.clock);
    await again.reread();
    await run.pass(3_000);
    expect(again.shown()).toMatchObject({ watching: true, said: null });
    again.stop();
  });

  test("a Tend that starts again with an app allowed says it once that one is taken back", async () => {
    const run = bench({ ...CHOSEN, watch: true });
    run.shows({ kind: "hidden", any: false });
    await run.companion.reread();
    await run.pass(1_000);
    run.companion.stop();
    run.shows({ kind: "hidden", any: true });
    const again = companionOf(run.ports, run.clock);
    await again.reread();
    await run.pass(3_000);
    expect(again.shown().said).toBeNull();
    run.shows({ kind: "hidden", any: false });
    await run.pass(3_000);
    expect(again.shown().said?.words).toBe(NO_APP_YET);
    again.stop();
  });

  test("going to an app that is not allowed sends nothing, and says nothing once any app is", async () => {
    const run = bench(CHOSEN);
    await run.choose({ ...CHOSEN, watch: true });
    await run.pass(1_000);
    run.shows({ kind: "named", app: "Safari", n: 9, any: true });
    await run.pass(10_000);
    expect(run.companion.shown().said).toBeNull();
    expect(run.sent.filter((one) => one.startsWith("screen"))).toEqual([]);
  });

  test("a time limit changed while watching counts from when watching started, longer or shorter", async () => {
    const run = bench(CHOSEN);
    await run.choose({ ...CHOSEN, watch: true });
    await run.pass(30_000);
    await run.choose({ ...CHOSEN, watch: true, watchFor: 120_000 });
    await run.pass(80_000);
    const longer = run.companion.shown().watching;
    await run.choose({ ...CHOSEN, watch: true, watchFor: 111_000 });
    await run.pass(6_000);
    expect([longer, run.companion.shown().watching]).toEqual([true, false]);
  });

  test("nothing is sent while watching is off", async () => {
    const run = bench(CHOSEN);
    await run.choose(CHOSEN);
    run.shows(glanceOf(20, "bun test"));
    await run.pass(10_000);
    expect([run.sent, run.looks()]).toEqual([[], 0]);
  });

  test("a refused glance stops watching and says why", async () => {
    const clock = manualClock(START);
    const written: string[] = [];
    const companion = companionOf(
      {
        ...TOLD_NOTHING,
        read: async () => ({ ...CHOSEN, watch: true }),
        write: async (change) => {
          written.push(JSON.stringify(change));
          return null;
        },
        glance: async () => ({
          kind: "refused",
          why: "The Mac needs Screen Recording.",
        }),
        screen: async () => null,
      },
      clock,
    );
    await companion.reread();
    clock.advance(0);
    await turned();
    expect([companion.shown(), written]).toEqual([
      {
        watching: false,
        said: { words: "The Mac needs Screen Recording.", beside: true },
      },
      ['{"watch":false}'],
    ]);
  });

  test("a glance lost while the daemon restarts is tried again and watching stays on", async () => {
    const run = bench({ ...CHOSEN, watch: true });
    let attempts = 0;
    Object.assign(run.ports, {
      glance: async () => {
        attempts++;
        return { kind: "lost" };
      },
    });
    await run.companion.reread();
    run.clock.advance(0);
    await turned();
    run.clock.advance(LOOK_AGAIN_MS);
    expect(attempts).toBe(2);
    await turned();
    expect([run.written, run.companion.shown().watching]).toEqual([[], true]);
  });

  test("a companion stopped and started again, as StrictMode does, still watches", async () => {
    const run = bench({ ...CHOSEN, watch: true });
    await run.companion.reread();
    run.companion.stop();
    await run.companion.reread();
    await run.pass(500);
    expect([run.companion.shown().watching, run.looks() > 0]).toEqual([
      true,
      true,
    ]);
  });
});
