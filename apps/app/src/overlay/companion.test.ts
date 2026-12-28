import { describe, expect, test } from "bun:test";

import {
  answered,
  failed,
  fakeClient,
} from "../../../../packages/client/src/fake";
import { TendyId } from "../../../../packages/protocol/src/index";
import { fakeStored } from "../stored/fake";
import { overlayHome } from "../../test-support/overlay";
import { driven } from "../../../../tests/acceptance/steps";
import { earPortsOf, sightingOf, type Beside } from "../composer/talk";

import {
  NOT_LISTENING,
  type Glance,
  type HeardLine,
  type Sight,
} from "../../../../packages/protocol/src/overlay";
import { manualClock, seqIds } from "../../../../packages/world/src/fake";
import { stampOf } from "../../../../packages/world/src/index";
import {
  companionOf,
  NO_APP_YET,
  companionPortsOf,
  DEAF_TO_MIC,
  HEARD_AGAIN_MS,
  SENT,
  type CompanionPorts,
  type Said,
  type Sent,
  type Glanced,
} from "./companion";
import {
  OVERLAY_LISTEN,
  OVERLAY_WATCH,
  EAR_READY_MS,
  QUIET_FOR_MS,
  THINK_FOR_MS,
  WAKE_HOLD_MS,
  type Watching,
} from "./watch";
import { notAllowedWords } from "./senses";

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
  listen: false,
  wakeWords: ["hey Tendy", "Tendy"],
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
  let n = 0;
  let looks = 0;
  let blindTold = false;
  let starts: Promise<void> = Promise.resolve();
  const waiting: ((lines: readonly HeardLine[]) => void)[] = [];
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
    say: async (words) => {
      sent.push(`person: ${words}`);
      return SENT;
    },
    listen: async (on) => {
      if (on) await starts;
      sent.push(on ? "listen" : "deafen");
      return null;
    },
    openChat: () => void sent.push("open the chat"),
    heard: () =>
      new Promise((resolve) =>
        waiting.push((lines) =>
          resolve({
            kind: "heard",
            lines,
            started: true,
            ready: true,
            level: 0,
          }),
        ),
      ),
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
    // The daemon hears of each start only once this ends.
    startsAfter: (held: Promise<void>) => {
      starts = held;
    },
    shows: (to: Glance) => {
      screen = to;
    },
    choose: async (to: Watching) => {
      read = to;
      await companion.reread();
      await turned();
    },
    says: async (...said: readonly string[]) => {
      const answer = waiting.shift();
      answer?.(
        said.map((words) => ({
          kind: "said",
          n: (n += 1),
          said: words,
          at: stampOf(clock.now()),
        })),
      );
      await turned();
    },
  };
};

describe("the overlay's companion", () => {
  test("while Tend is hidden nothing is watched or heard, whatever the settings say then, and both go on when it is back", async () => {
    const b = bench({ ...CHOSEN, watch: true, listen: true });
    await b.companion.reread();
    await b.pass(5_000);
    b.companion.hidden(true);
    await turned();
    const looks = b.looks();
    const heard = b.sent.length;
    await b.choose({ ...CHOSEN, watch: true, listen: true });
    await b.pass(20_000);
    const during = b.companion.shown();
    expect([
      b.looks() - looks,
      b.sent.slice(heard),
      b.sent.at(heard - 1),
      during.watching,
      during.ear,
      b.written,
    ]).toEqual([0, [], "deafen", false, "off", []]);
    b.companion.hidden(false);
    await b.pass(5_000);
    expect(b.looks()).toBeGreaterThan(looks);
    expect([b.sent.includes("listen"), b.sent.at(heard)]).toEqual([
      true,
      "listen",
    ]);
    expect(b.companion.shown().watching).toBe(true);
  });

  test("what was turned off while Tend was hidden stays off when it is back", async () => {
    const b = bench({ ...CHOSEN, watch: true, listen: true });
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

  test("a stop that reaches the daemon before the start it follows is said again, so the microphone does not stay open", async () => {
    const b = bench(CHOSEN);
    const start = Promise.withResolvers<void>();
    b.startsAfter(start.promise);
    await b.choose({ ...CHOSEN, listen: true });
    await b.choose(CHOSEN);
    start.resolve();
    await turned();
    expect(b.sent).toEqual(["deafen", "listen", "deafen"]);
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
        ear: "off",
        heard: null,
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
        read: async () => ({ ...CHOSEN, watch: true, listen: true }),
        write: async () => null,
        listen: async () => null,
        heard: () => new Promise<never>(() => {}),
        say: async () => SENT,
        openChat: () => {},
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

  const audio = (lines: HeardLine[], level = 0) =>
    ({ kind: "heard", lines, started: true, ready: true, level }) as const;
  const sentence = (n: number, said: string, at: number) =>
    audio([{ kind: "said", n, said, at: stampOf(at) }]);

  test("a wake pause, thinking and a busy Home all hold a settled sight until Home is free", async () => {
    const clock = manualClock(START);
    const question = Promise.withResolvers<ReturnType<typeof audio>>();
    const { companion, advance } = await watching(clock, {
      heard: (after) =>
        after === 0
          ? Promise.resolve(sentence(1, "Hey Tandy", START))
          : after === 1
            ? question.promise
            : new Promise<never>(() => {}),
    });
    await advance(1000);
    await advance(2000);
    expect(companion.shown().said).toBeNull();
    question.resolve(sentence(2, "why?", clock.now()));
    await advance(1000);
    expect(companion.shown().heard?.committed).toBe("why?");
    await advance(2000);
    expect(companion.shown().said).toBeNull();
    companion.holdScreen(true);
    companion.replied();
    await advance(2000);
    expect(companion.shown().said).toBeNull();
    companion.holdScreen(false);
    await advance(2000);
    expect(companion.shown().said?.words).toBe("Permission needed");
  });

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

  test("the same refusal does not replace a newer notice on retry", async () => {
    const clock = manualClock(START);
    const command = Promise.withResolvers<ReturnType<typeof audio>>();
    const { companion, advance } = await watching(clock, {
      heard: (after) =>
        after === 0 ? command.promise : new Promise<never>(() => {}),
    });
    await advance(1000);
    await advance(2000);
    expect(companion.shown().said?.words).toBe("Permission needed");
    command.resolve(sentence(1, "Hey Tendy, start watching", clock.now()));
    await advance(1000);
    expect(companion.shown().said?.words).toBe(
      "Watching the apps you allowed me.",
    );
  });

  test("start watching claims nothing until the switch is written: while macOS asks nobody watches, and what it refused is said instead", async () => {
    const clock = manualClock(START);
    const asking = Promise.withResolvers<string | null>();
    const glances: number[] = [];
    const written: string[] = [];
    const { companion, advance } = await watching(clock, {
      read: async () => ({ ...CHOSEN, listen: true }),
      write: (change) => {
        written.push(JSON.stringify(change));
        return asking.promise;
      },
      glance: async () => {
        glances.push(clock.now());
        return { kind: "seen", glance: glanceOf(100, "zsh") };
      },
      heard: (after) =>
        after === 0
          ? Promise.resolve(sentence(1, "Hey Tendy, start watching", START))
          : new Promise<never>(() => {}),
    });
    await advance(1000);
    expect([
      written,
      companion.shown().watching,
      companion.shown().said,
    ]).toEqual([['{"watch":true}'], false, null]);
    asking.resolve("macOS did not allow Screen Recording.");
    await turned();
    await advance(1000);
    expect([
      companion.shown().watching,
      companion.shown().said,
      glances,
      written,
    ]).toEqual([
      false,
      { words: "macOS did not allow Screen Recording.", beside: true },
      [],
      ['{"watch":true}'],
    ]);
  });

  test("a refusal of what the person said stands until they say the next thing, and is said again if it is refused again", async () => {
    const clock = manualClock(START);
    const lines = [
      "Hey Tendy, start watching",
      "So it goes.",
      "Hey Tendy, why is it red?",
      "Hey Tendy, start watching",
    ];
    const heard: (() => void)[] = [];
    const { companion } = await watching(clock, {
      read: async () => ({ ...CHOSEN, listen: true }),
      write: async () => "macOS did not allow Screen Recording.",
      heard: (after) =>
        new Promise((resolve) => {
          const said = lines[after];
          if (said !== undefined)
            heard.push(() => resolve(sentence(after + 1, said, START)));
        }),
    });
    const seen: (string | null)[] = [];
    for (let at = 0; at < lines.length; at += 1) {
      heard.shift()?.();
      await turned();
      seen.push(companion.shown().said?.words ?? null);
    }
    const refused = "macOS did not allow Screen Recording.";
    expect(seen).toEqual([refused, refused, null, refused]);
  });

  test("each sentence that goes to Home without what the screen shows says so anew, after another message took its place or while it still stands", async () => {
    const clock = manualClock(START);
    const lines = [
      "Hey Tendy, why is it red?",
      "Hey Tendy, stop watching.",
      "Hey Tendy, and this one?",
      "Hey Tendy, and that one?",
    ];
    const unseen =
      "Sent without what your screen shows: The Mac needs Screen Recording.";
    const heard: (() => void)[] = [];
    const { companion } = await watching(clock, {
      read: async () => ({ ...CHOSEN, listen: true }),
      say: async () => ({ kind: "sent", unseen }),
      heard: (after) =>
        new Promise((resolve) => {
          const said = lines[after];
          if (said !== undefined)
            heard.push(() => resolve(sentence(after + 1, said, START)));
        }),
    });
    const seen: (Said | null)[] = [];
    for (let at = 0; at < lines.length; at += 1) {
      heard.shift()?.();
      await turned();
      seen.push(companion.shown().said);
    }
    expect(seen.map((said) => said?.words)).toEqual([
      unseen,
      "Stopped watching.",
      unseen,
      unseen,
    ]);
    expect(seen[3]).not.toBe(seen[2]);
  });

  test("a start watching answered after listening ended starts nothing by itself", async () => {
    const clock = manualClock(START);
    const asking = Promise.withResolvers<string | null>();
    const { companion } = await watching(clock, {
      read: async () => ({ ...CHOSEN, listen: true }),
      write: () => asking.promise,
      heard: (after) =>
        after === 0
          ? Promise.resolve(sentence(1, "Hey Tendy, start watching", START))
          : new Promise<never>(() => {}),
    });
    companion.stop();
    asking.resolve(null);
    await turned();
    expect([companion.shown().watching, companion.shown().said]).toEqual([
      false,
      null,
    ]);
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

  test("heard words reach Home as the person's only after the wake word, and the commands act in code without Home", async () => {
    const run = bench(CHOSEN);
    await run.choose({ ...CHOSEN, listen: true });
    await run.says("So the build failed.", "Hey Tendy, what's on my screen?");
    await run.says("Tendy, start watching.");
    expect(run.companion.shown().watching).toBe(true);
    await run.says("Tendy, stop watching.");
    await run.says("hey tendy stop listening");
    expect(run.sent).toEqual([
      "listen",
      "person: what's on my screen?",
      "deafen",
    ]);
    expect(run.written).toEqual([
      '{"watch":true}',
      '{"watch":false}',
      '{"listen":false}',
    ]);
    expect(run.companion.shown()).toEqual({
      watching: false,
      ear: "off",
      heard: null,
      said: { words: "Stopped listening.", beside: false },
    });
  });

  test("open the chat, said after the wake word, opens it in code: Home hears nothing and nothing is written or said back", async () => {
    const run = bench(CHOSEN);
    await run.choose({ ...CHOSEN, listen: true });
    await run.says("Hey Tendy, open the chat.");
    expect([run.sent, run.written, run.companion.shown()]).toEqual([
      ["listen", "open the chat"],
      [],
      { watching: false, ear: "listening", heard: null, said: null },
    ]);
  });

  test("a wake word heard alone joins the next sentence heard in time, so the request still reaches Home once", async () => {
    const run = bench(CHOSEN);
    await run.choose({ ...CHOSEN, listen: true });
    await run.says("Hey Tendy.");
    run.clock.advance(3_000);
    await run.says("What's on my screen?");
    await run.says("Tendy.");
    run.clock.advance(WAKE_HOLD_MS + 1);
    await run.says("Never mind.");
    expect(run.sent).toEqual(["listen", "person: What's on my screen?"]);
  });

  const earBench = (heard: CompanionPorts["heard"], outcome: Sent = SENT) => {
    const clock = manualClock(START);
    const sent: string[] = [];
    const companion = companionOf(
      {
        ...TOLD_NOTHING,
        read: async () => ({ ...CHOSEN, listen: true }),
        write: async () => null,
        glance: async () => ({ kind: "refused", why: "unused" }),
        screen: async () => null,
        say: async (words) => {
          sent.push(words);
          return outcome;
        },
        openChat: () => {},
        listen: async () => null,
        heard,
      },
      clock,
    );
    return { clock, sent, companion };
  };

  test("only words after the wake word show while the person speaks, split into what is settled and what may still change; the sentence goes to Home and Tendy thinks until Home replies", async () => {
    const waiting: ((answer: {
      readonly lines: readonly HeardLine[];
      readonly started: boolean;
      readonly ready: boolean;
      readonly level: number;
    }) => void)[] = [];
    const { companion, sent } = earBench(
      () =>
        new Promise((resolve) =>
          waiting.push((answer) => resolve({ kind: "heard", ...answer })),
        ),
    );
    await companion.reread();
    await turned();
    expect(companion.shown().ear).toBe("arming");
    waiting.shift()?.({ lines: [], started: true, ready: true, level: 0 });
    await turned();
    expect(companion.shown().ear).toBe("listening");
    const at = stampOf(START + 1_000);
    waiting.shift()?.({
      lines: [{ kind: "hearing", n: 1, said: "So the", at }],
      started: true,
      ready: true,
      level: 0,
    });
    await turned();
    expect([companion.shown().ear, companion.shown().heard]).toEqual([
      "hearing",
      null,
    ]);
    waiting.shift()?.({
      lines: [{ kind: "said", n: 2, said: "So the build failed.", at }],
      started: true,
      ready: true,
      level: 0,
    });
    await turned();
    expect([companion.shown().heard, sent]).toEqual([null, []]);
    waiting.shift()?.({
      lines: [{ kind: "hearing", n: 3, said: "Hey Tendy, what is", at }],
      started: true,
      ready: true,
      level: 0,
    });
    await turned();
    expect(companion.shown().heard).toEqual({
      committed: "",
      tentative: "what is",
      ended: false,
    });
    waiting.shift()?.({
      lines: [{ kind: "hearing", n: 4, said: "Hey Tendy, what is on my", at }],
      started: true,
      ready: true,
      level: 0,
    });
    await turned();
    expect(companion.shown().heard).toEqual({
      committed: "what is",
      tentative: "on my",
      ended: false,
    });
    waiting.shift()?.({
      lines: [
        { kind: "said", n: 5, said: "Hey Tendy, what is on my screen?", at },
      ],
      started: true,
      ready: true,
      level: 0,
    });
    await turned();
    expect([companion.shown().ear, companion.shown().heard, sent]).toEqual([
      "thinking",
      { committed: "what is on my screen?", tentative: "", ended: true },
      ["what is on my screen?"],
    ]);
    companion.replied();
    expect([companion.shown().ear, companion.shown().heard]).toEqual([
      "listening",
      null,
    ]);
  });

  test("words that went to Home without what the screen shows still leave Tendy thinking on the person's line and say why", async () => {
    const waiting: ((answer: {
      readonly lines: readonly HeardLine[];
      readonly started: boolean;
      readonly ready: boolean;
      readonly level: number;
    }) => void)[] = [];
    const { companion } = earBench(
      () =>
        new Promise((resolve) =>
          waiting.push((answer) => resolve({ kind: "heard", ...answer })),
        ),
      {
        kind: "sent",
        unseen:
          "Sent without what your screen shows: The Mac needs Screen Recording.",
      },
    );
    await companion.reread();
    await turned();
    waiting.shift()?.({
      lines: [
        {
          kind: "said",
          n: 1,
          said: "Hey Tendy, say hi.",
          at: stampOf(START + 1_000),
        },
      ],
      started: true,
      ready: true,
      level: 0,
    });
    await turned();
    expect([
      companion.shown().ear,
      companion.shown().heard,
      companion.shown().said,
    ]).toEqual([
      "thinking",
      { committed: "say hi.", tentative: "", ended: true },
      {
        words:
          "Sent without what your screen shows: The Mac needs Screen Recording.",
        beside: true,
      },
    ]);
  });

  test("a microphone that sends nothing once started turns the ear deaf and says why, never while the helper is still starting; thinking gives up after a while; the level is smoothed in a store outside the shown state", async () => {
    const clock = manualClock(START);
    const starting =
      Promise.withResolvers<Awaited<ReturnType<CompanionPorts["heard"]>>>();
    const ready = Promise.withResolvers<ReturnType<typeof audio>>();
    const words = Promise.withResolvers<ReturnType<typeof audio>>();
    const { companion, advance } = await watching(clock, {
      read: async () => ({ ...CHOSEN, listen: true }),
      heard: (after, seen) => {
        if (!seen?.started) return starting.promise;
        if (!seen.ready) return ready.promise;
        return after === 0 ? words.promise : new Promise<never>(() => {});
      },
    });
    clock.advance(EAR_READY_MS * 10);
    expect(companion.shown().ear).toBe("arming");
    starting.resolve({ ...audio([]), ready: false });
    await starting.promise;
    clock.advance(EAR_READY_MS);
    expect([companion.shown().ear, companion.shown().said]).toEqual([
      "deaf",
      { words: DEAF_TO_MIC, beside: false },
    ]);
    const level = Promise.withResolvers<number>();
    const unsubscribe = companion.level.subscribe(() =>
      level.resolve(companion.level.read()),
    );
    ready.resolve(audio([], 1));
    expect(await level.promise).toBeCloseTo(0.3);
    unsubscribe();
    expect(companion.shown().said).toBeNull();
    expect(companion.shown().ear).toBe("listening");
    clock.advance(QUIET_FOR_MS);
    words.resolve(sentence(1, "Hey Tendy, hi", clock.now()));
    await advance(0);
    expect(companion.shown().ear).toBe("thinking");
    clock.advance(THINK_FOR_MS);
    expect(companion.shown().ear).toBe("listening");
  });

  test("a screen waits for both the person's words and Home's answer", async () => {
    const clock = manualClock(START);
    const delivery = Promise.withResolvers<Sent>();
    const { companion, advance } = await watching(clock, {
      heard: (after) =>
        after === 0
          ? Promise.resolve(sentence(1, "Hey Tendy, why is this red?", START))
          : new Promise<never>(() => {}),
      say: () => delivery.promise,
    });
    await advance(1000);
    await advance(2000);
    expect(companion.shown().heard?.committed).toBe("why is this red?");
    expect(companion.shown().said).toBeNull();
    delivery.resolve(SENT);
    await delivery.promise;
    await advance(2000);
    expect(companion.shown().ear).toBe("thinking");
    expect(companion.shown().said).toBeNull();
    companion.replied();
    await advance(2000);
    expect(companion.shown().said?.words).toBe("Permission needed");
  });

  test("a daemon that drops the long poll is asked again after a pause; a deaf helper ends listening with its reason", async () => {
    const clock = manualClock(START);
    const asked: string[] = [];
    let answers: (() => Promise<
      Awaited<ReturnType<CompanionPorts["heard"]>>
    >)[] = [
      async () => ({ kind: "lost", why: "Tend's daemon is not answering" }),
      async () => ({ kind: "deaf", why: "Tend needs the Microphone." }),
    ];
    const companion = companionOf(
      {
        ...TOLD_NOTHING,
        read: async () => ({ ...CHOSEN, listen: true }),
        write: async () => null,
        glance: async () => ({ kind: "refused", why: "unused" }),
        screen: async () => null,
        say: async () => SENT,
        openChat: () => {},
        listen: async () => null,
        heard: (after) => {
          asked.push(`heard after ${after}`);
          const next = answers[0];
          answers = answers.slice(1);
          return next === undefined ? new Promise(() => {}) : next();
        },
      },
      clock,
    );
    await companion.reread();
    await turned();
    expect(asked).toEqual(["heard after 0"]);
    clock.advance(HEARD_AGAIN_MS);
    await turned();
    expect([asked, companion.shown()]).toEqual([
      ["heard after 0", "heard after 0"],
      {
        watching: false,
        ear: "deaf",
        heard: null,
        said: { words: "Tend needs the Microphone.", beside: false },
      },
    ]);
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
        say: async () => SENT,
        openChat: () => {},
        listen: async () => null,
        heard: () => new Promise(() => {}),
      },
      clock,
    );
    await companion.reread();
    clock.advance(0);
    await turned();
    expect([companion.shown(), written]).toEqual([
      {
        watching: false,
        ear: "off",
        heard: null,
        said: { words: "The Mac needs Screen Recording.", beside: true },
      },
      ['{"watch":false}'],
    ]);
  });

  test.each(["microphone", "daemon"] as const)(
    "after the %s restarts, each sentence reaches Home exactly once",
    async (restart) => {
      const home = await overlayHome(OVERLAY_LISTEN);
      const {
        clock,
        client: { call },
      } = home;
      let listener = home;
      const ear = earPortsOf((name, input) =>
        listener.client.call(name, input),
      );
      const companion = companionOf(
        companionPortsOf(
          call,
          fakeStored(),
          seqIds(),
          () => home.id,
          ear,
          sightingOf(call, null),
          () => {},
        ),
        clock,
      );
      const words = async () =>
        (await home.rows()).flatMap((row) =>
          row.kind === "person" ? [row.words] : [],
        );
      try {
        home.listen();
        await companion.reread();
        const mic = await home.microphone();
        home.program.play([]);
        await mic.speak("Hey Tendy, one");
        expect(await driven(clock, words, (said) => said.length > 0)).toEqual([
          "one",
        ]);
        mic.end();
        expect(
          await driven(
            clock,
            async () => companion.shown().ear,
            (ear) => ear === "deaf",
          ),
        ).toBe("deaf");
        if (restart === "daemon") listener = await overlayHome(OVERLAY_LISTEN);
        listener.listen();
        clock.advance(HEARD_AGAIN_MS);
        const restarted = await listener.microphone();
        home.program.play([]);
        await restarted.speak("Hey Tendy, fix it");
        expect(await driven(clock, words, (said) => said.length >= 2)).toEqual([
          "one",
          "fix it",
        ]);
        expect(companion.shown().heard?.committed).toBe("fix it");
        home.program.play([]);
        home.program.play([]);
        await restarted.speak("Hey Tendy, two", "Hey Tendy, three");
        expect(await driven(clock, words, (said) => said.length >= 4)).toEqual([
          "one",
          "fix it",
          "two",
          "three",
        ]);
        expect(companion.shown().heard?.committed).toBe("three");
        clock.advance(HEARD_AGAIN_MS);
        expect(await words()).toEqual(["one", "fix it", "two", "three"]);
      } finally {
        companion.stop();
        if (listener !== home) await listener.stop();
        await home.stop();
      }
    },
  );

  const scripted = (
    answers: (() => Promise<Awaited<ReturnType<CompanionPorts["heard"]>>>)[],
    glances: Glanced[],
  ) => {
    const clock = manualClock(START);
    const sent: string[] = [];
    const written: string[] = [];
    let left = answers;
    let looks = glances;
    const companion = companionOf(
      {
        ...TOLD_NOTHING,
        read: async () => ({
          ...CHOSEN,
          listen: answers.length > 0,
          watch: glances.length > 0,
        }),
        write: async (change) => {
          written.push(JSON.stringify(change));
          return null;
        },
        glance: async () => {
          const next = looks[0] ?? {
            kind: "seen",
            glance: glanceOf(100, "zsh"),
          };
          looks = looks.slice(1);
          return next;
        },
        screen: async () => null,
        say: async (words) => {
          sent.push(`person: ${words}`);
          return SENT;
        },
        openChat: () => {},
        listen: async (on) => {
          sent.push(on ? "listen" : "deafen");
          return null;
        },
        heard: () => {
          const next = left[0];
          left = left.slice(1);
          return next === undefined ? new Promise(() => {}) : next();
        },
      },
      clock,
    );
    return { clock, sent, written, companion };
  };

  test("sentences kept from before the companion started listening, the talk press's among them, are not sent again", async () => {
    const run = scripted(
      [
        async () => ({
          kind: "heard",
          lines: [
            {
              kind: "said",
              n: 1,
              said: "hey Tendy, delete the stale branch",
              at: stampOf(START - 60_000),
            },
            {
              kind: "said",
              n: 2,
              said: "hey Tendy, what is this?",
              at: stampOf(START),
            },
          ],
          started: true,
          ready: true,
          level: 0,
        }),
      ],
      [],
    );
    await run.companion.reread();
    await turned();
    expect(run.sent).toEqual(["listen", "person: what is this?"]);
  });

  test("an ear the daemon no longer holds, as after a restart, is asked for again while listening is on, and nothing is written", async () => {
    const run = scripted(
      [
        async () => ({ kind: "deaf", why: NOT_LISTENING }),
        async () => ({
          kind: "heard",
          lines: [
            {
              kind: "said",
              n: 1,
              said: "hey Tendy, fix it",
              at: stampOf(START + HEARD_AGAIN_MS),
            },
          ],
          started: true,
          ready: true,
          level: 0,
        }),
      ],
      [],
    );
    await run.companion.reread();
    await turned();
    run.clock.advance(HEARD_AGAIN_MS);
    await turned();
    expect([run.sent, run.written, run.companion.shown().ear]).toEqual([
      ["listen", "listen", "person: fix it"],
      [],
      "thinking",
    ]);
  });

  test("quiet ends tentative speech without a final, even when the last level drops straight to silence", async () => {
    const clock = manualClock(START);
    const { companion } = await watching(clock, {
      heard: async (after, seen) => {
        if (after === 0)
          return audio(
            [
              {
                kind: "hearing",
                n: 1,
                at: stampOf(START),
                said: "Hey Tendy, maybe",
              },
            ],
            1,
          );
        if (seen?.level) return audio([]);
        return new Promise<never>(() => {});
      },
    });
    expect(companion.shown().heard?.tentative).toBe("maybe");
    clock.advance(QUIET_FOR_MS);
    expect([companion.shown().ear, companion.shown().heard]).toEqual([
      "listening",
      null,
    ]);
  });

  test("a repeated microphone failure leaves the newer screen notice visible", async () => {
    const clock = manualClock(START);
    const { companion, advance } = await watching(clock, {
      heard: async () => ({ kind: "deaf", why: "Microphone denied" }),
    });
    expect(companion.shown().said?.words).toBe("Microphone denied");
    await advance(1000);
    await advance(2000);
    expect(companion.shown().said?.words).toBe("Permission needed");
    await advance(HEARD_AGAIN_MS - 3000);
    expect(companion.shown().said?.words).toBe("Permission needed");
  });

  test("a failed helper stays visibly deaf and retries without a settings change; recovery clears its notice", async () => {
    const clock = manualClock(START);
    const { companion, advance } = await watching(clock, {
      read: async () => ({ ...CHOSEN, listen: true }),
      heard: async (_, seen) => {
        if (clock.now() < START + 2 * HEARD_AGAIN_MS)
          return { kind: "deaf", why: "Microphone denied" };
        return seen?.ready ? new Promise<never>(() => {}) : audio([]);
      },
    });
    expect(companion.shown().said?.words).toBe("Microphone denied");
    await advance(HEARD_AGAIN_MS);
    expect([companion.shown().ear, companion.shown().said?.words]).toEqual([
      "deaf",
      "Microphone denied",
    ]);
    await advance(HEARD_AGAIN_MS);
    expect([companion.shown().ear, companion.shown().said]).toEqual([
      "listening",
      null,
    ]);
  });

  test("a glance lost while the daemon restarts is tried again and watching stays on", async () => {
    const run = scripted([], [{ kind: "lost" }]);
    await run.companion.reread();
    run.clock.advance(0);
    await turned();
    run.clock.advance(HEARD_AGAIN_MS);
    await turned();
    expect([run.written, run.companion.shown().watching]).toEqual([[], true]);
  });

  test("the wake word's window is judged by when each sentence was said, not when it is read", async () => {
    const run = scripted(
      [
        async () => ({
          kind: "heard",
          lines: [
            {
              kind: "said",
              n: 1,
              said: "Hey Tendy.",
              at: stampOf(START + 1_000),
            },
            {
              kind: "said",
              n: 2,
              said: "and this",
              at: stampOf(START + 1_000 + WAKE_HOLD_MS + 1),
            },
          ],
          started: true,
          ready: true,
          level: 0,
        }),
      ],
      [],
    );
    await run.companion.reread();
    await turned();
    expect(run.sent).toEqual(["listen"]);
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

  test("a message is said once: watching or listening changing later leaves it the same message", async () => {
    const run = bench(CHOSEN);
    await run.choose({ ...CHOSEN, listen: true });
    await run.says("Tendy, stop watching.");
    const said = run.companion.shown().said;
    await run.choose({ ...CHOSEN, watch: true });
    expect([
      run.companion.shown().watching,
      run.companion.shown().said,
    ]).toEqual([true, said]);
    expect(run.companion.shown().said).toBe(said);
  });
});

describe("what the overlay sends to Home", () => {
  const HOME = TendyId.spelled("t-home");
  const NO_EAR = {
    allow: async () => null,
    listen: async () => null,
    heard: async () => ({ kind: "deaf", why: "off" }) as const,
    wake: async () => ({ listen: false, wakeWords: [] }),
  };

  const sending = (beside: Beside, say: "takes" | "refuses") => {
    let looked = 0;
    const send = () =>
      say === "refuses"
        ? failed(503, "unreachable", "Home is away.")
        : answered({ kind: "done", done: { said: HOME } });
    const { calls: asked, call } = fakeClient({
      reachable: true,
      stream: [],
      live: [],
      script: {
        "tendies.say": send,
        "overlay.speak": send,
        "overlay.tell": send,
      },
    });
    let minted = 0;
    const ports = companionPortsOf(
      call,
      fakeStored(),
      { mint: () => `m-${(minted += 1)}` },
      () => HOME,
      NO_EAR,
      async () => {
        looked += 1;
        return beside;
      },
      () => {},
    );
    return { asked, looked: () => looked, ports };
  };

  test("the person's spoken words go to Home verbatim with the number of what the screen showed, and nothing of it", async () => {
    const run = sending({ kind: "seen", n: 7 }, "takes");
    expect(await run.ports.say("what is this error?")).toEqual(SENT);
    expect(run.asked).toEqual([
      {
        name: "overlay.speak",
        input: {
          words: "what is this error?",
          id: "m-1",
          pointed: [],
          sight: 7,
        },
      },
    ]);
  });

  test("words go alone, with nothing said about it, while an excluded app is in front", async () => {
    const run = sending({ kind: "hidden" }, "takes");
    expect(await run.ports.say("remind me at three")).toEqual(SENT);
    expect(run.asked).toEqual([
      {
        name: "tendies.say",
        input: {
          tendy: HOME,
          words: "remind me at three",
          id: "m-1",
          goes: "now",
          files: [],
          pointed: [],
        },
      },
    ]);
  });

  test("a screen that could not be read leaves the words to go alone and says so; a refused send says its own reason", async () => {
    const why = "The Mac needs Screen Recording.";
    const unseen = sending({ kind: "refused", why }, "takes");
    const away = sending({ kind: "refused", why }, "refuses");
    expect([
      await unseen.ports.say("what is this?"),
      unseen.asked.map((one) => one.name),
      await away.ports.say("what is this?"),
    ]).toEqual([
      { kind: "sent", unseen: `Sent without what your screen shows: ${why}` },
      ["tendies.say"],
      { kind: "refused", why: "Home is away." },
    ]);
  });

  test("start watching asks macOS for the screen before the switch is written, and stopping asks nothing", async () => {
    const run = (screen: boolean) => {
      const { calls: asked, call } = fakeClient({
        reachable: true,
        stream: [],
        live: [],
        script: {
          "overlay.allow": () =>
            answered({
              screen,
              accessibility: true,
              microphone: true,
              speech: true,
            }),
          "settings.writeHere": () =>
            answered({ kind: "done", done: { written: true } }),
        },
      });
      const ports = companionPortsOf(
        call,
        fakeStored(),
        seqIds(),
        () => HOME,
        NO_EAR,
        async () => ({ kind: "refused", why: "unused" }),
        () => {},
      );
      return { ports, asked };
    };
    const allowed = run(true);
    const denied = run(false);
    const written = (value: boolean) =>
      ({
        name: "settings.writeHere",
        input: { id: OVERLAY_WATCH, path: [], value },
      }) as const;
    const asks = {
      name: "overlay.allow",
      input: { senses: ["seeing"] },
    } as const;
    expect([
      await allowed.ports.write({ watch: true }),
      await allowed.ports.write({ watch: false }),
      allowed.asked,
    ]).toEqual([null, null, [asks, written(true), written(false)]]);
    expect([await denied.ports.write({ watch: true }), denied.asked]).toEqual([
      notAllowedWords(["Screen Recording"]),
      [asks],
    ]);
  });

  test("the watch loop sends a reading by its number, never as words the person said", async () => {
    const run = sending({ kind: "seen", n: 7 }, "takes");
    expect(await run.ports.screen(40)).toBeNull();
    expect([run.looked(), run.asked]).toEqual([
      0,
      [
        {
          name: "overlay.tell",
          input: { id: "m-1", sight: 40 },
        },
      ],
    ]);
  });
});
