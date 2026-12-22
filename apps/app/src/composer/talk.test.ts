import { describe, expect, test } from "bun:test";

import {
  answered,
  failed,
  fakeClient,
} from "../../../../packages/client/src/fake";
import { overlayHome, overlaySetting } from "../../test-support/overlay";
import { fakeVisibility } from "../../test-support/visibility";
import { driven } from "../../../../tests/acceptance/steps";
import {
  NONE_READ,
  NOT_LISTENING,
  TEND_BUNDLE,
  type Glance,
  type Hearing,
  type HeardLine,
} from "../../../../packages/protocol/src/overlay";
import { manualClock, seqIds } from "../../../../packages/world/src/fake";
import { stampOf } from "../../../../packages/world/src/index";
import { companionOf, companionPortsOf } from "../overlay/companion";
import { stayHere } from "../overlay/here";
import { keptOverlay, overlayKept } from "../overlay/switch";
import { OVERLAY_LISTEN, OVERLAY_ON, WAKE_HOLD_MS } from "../overlay/watch";
import {
  earPortsOf,
  NO_EXCLUDED,
  sightingOf,
  TALK_WAIT_MS,
  talkingOf,
  type EarPorts,
} from "./talk";

const START = Date.parse("2026-12-18T10:00:00.400Z");

const line = (n: number, said: string, ms: number): HeardLine => ({
  kind: "said",
  n,
  said,
  at: stampOf(ms),
});

const turned = async (): Promise<void> => {
  for (let at = 0; at < 10; at += 1) await Promise.resolve();
};

const bench = (
  listen: boolean,
  refusal: string | null,
  allow: () => Promise<string | null> = async () => null,
) => {
  const wakeWords = ["hey Tendy", "Tendy"];
  let homeListens = listen;
  const clock = manualClock(START);
  const asked: string[] = [];
  const polls: {
    readonly after: number;
    readonly answer: (hearing: Hearing) => void;
  }[] = [];
  const ports: EarPorts = {
    allow: () => {
      asked.push("ask macOS");
      return allow();
    },
    listen: async (on) => {
      asked.push(on ? "listen" : "deafen");
      return on ? refusal : null;
    },
    heard: (after) =>
      new Promise((resolve) => polls.push({ after, answer: resolve })),
    wake: async () => ({ listen: homeListens, wakeWords }),
  };
  const talking = talkingOf(ports, clock);
  const heard = async (hearing: Hearing): Promise<void> => {
    polls.at(-1)?.answer(hearing);
    await turned();
  };
  const homesEar = (listens: boolean): void => {
    homeListens = listens;
  };
  return { clock, asked, polls, talking, heard, homesEar };
};

describe("talking once through the Mac's ear", () => {
  test("the first sentence finished after the press is the person's words; lines kept from before are passed over", async () => {
    const { asked, polls, talking, heard } = bench(false, null);
    const spoken = talking.press();
    await turned();
    expect(talking.listening()).toBe(true);
    await heard({
      kind: "heard",
      lines: [line(4, "An old sentence.", START - 60_000)],
      started: true,
      ready: true,
      level: 0,
    });
    await heard({
      kind: "heard",
      lines: [
        line(5, "Why does the build fail?", START + 3_000),
        line(6, "And this too.", START + 4_000),
      ],
      started: true,
      ready: true,
      level: 0,
    });
    expect([
      await spoken,
      polls.map((poll) => poll.after),
      asked,
      talking.listening(),
    ]).toEqual([
      { kind: "said", words: "Why does the build fail?" },
      [0, 4],
      ["ask macOS", "listen", "deafen"],
      false,
    ]);
  });

  test("while wake-word listening is on, a talk press leaves the ear open when it ends", async () => {
    const { asked, talking, heard } = bench(true, null);
    const spoken = talking.press();
    await turned();
    await heard({
      kind: "heard",
      lines: [line(1, "Hello.", START + 1_000)],
      started: true,
      ready: true,
      level: 0,
    });
    expect([await spoken, asked]).toEqual([
      { kind: "said", words: "Hello." },
      ["ask macOS", "listen"],
    ]);
  });

  test("a second press stops listening and sends nothing, even when a sentence arrives after", async () => {
    const { asked, talking, heard } = bench(false, null);
    const spoken = talking.press();
    await turned();
    expect(await talking.press()).toEqual({ kind: "stopped" });
    await heard({
      kind: "heard",
      lines: [line(1, "Too late.", START + 1_000)],
      started: true,
      ready: true,
      level: 0,
    });
    expect([await spoken, asked, talking.listening()]).toEqual([
      { kind: "stopped" },
      ["ask macOS", "listen", "deafen"],
      false,
    ]);
  });

  test("a refused ear says why and is not left listening", async () => {
    const { asked, talking } = bench(
      false,
      "Glancing at the screen and listening need the Mac app.",
    );
    expect([await talking.press(), asked, talking.listening()]).toEqual([
      {
        kind: "refused",
        why: "Glancing at the screen and listening need the Mac app.",
      },
      ["ask macOS", "listen"],
      false,
    ]);
  });

  test("macOS is asked before the first press listens, and what it refused is said without listening; the next press asks again until it is allowed, then no more", async () => {
    const answers: (string | null)[] = [
      "macOS did not allow Microphone.",
      null,
    ];
    const { asked, talking, heard } = bench(
      false,
      null,
      async () => answers.shift() ?? null,
    );
    expect([await talking.press(), talking.listening(), asked]).toEqual([
      { kind: "refused", why: "macOS did not allow Microphone." },
      false,
      ["ask macOS"],
    ]);
    const says = async (words: string) => {
      const spoken = talking.press();
      await turned();
      await heard({
        kind: "heard",
        lines: [line(1, words, START + 1_000)],
        started: true,
        ready: true,
        level: 0,
      });
      return spoken;
    };
    expect([await says("One."), await says("Two."), asked]).toEqual([
      { kind: "said", words: "One." },
      { kind: "said", words: "Two." },
      ["ask macOS", "ask macOS", "listen", "deafen", "listen", "deafen"],
    ]);
  });

  test("the wait for a sentence starts once macOS has been answered, however long the person takes", async () => {
    const answer = Promise.withResolvers<null>();
    const { clock, talking, heard } = bench(false, null, () => answer.promise);
    const spoken = talking.press();
    await turned();
    clock.advance(TALK_WAIT_MS);
    answer.resolve(null);
    await turned();
    await heard({
      kind: "heard",
      lines: [line(1, "Hello.", START + TALK_WAIT_MS + 1_000)],
      started: true,
      ready: true,
      level: 0,
    });
    expect(await spoken).toEqual({ kind: "said", words: "Hello." });
  });

  test("a second press while macOS is still asking listens to nothing", async () => {
    const answer = Promise.withResolvers<null>();
    const { asked, talking } = bench(false, null, () => answer.promise);
    const spoken = talking.press();
    await turned();
    await talking.press();
    answer.resolve(null);
    expect([await spoken, asked]).toEqual([
      { kind: "stopped" },
      ["ask macOS", "deafen"],
    ]);
  });

  test("an ear that goes deaf says the helper's reason", async () => {
    const { talking, heard } = bench(false, null);
    const spoken = talking.press();
    await turned();
    await heard({ kind: "deaf", why: "Tend has no microphone access." });
    expect(await spoken).toEqual({
      kind: "refused",
      why: "Tend has no microphone access.",
    });
  });

  test("silence past the wait ends it with nothing sent", async () => {
    const { clock, asked, talking, heard } = bench(false, null);
    const spoken = talking.press();
    await turned();
    clock.advance(TALK_WAIT_MS);
    await heard({
      kind: "heard",
      lines: [],
      started: true,
      ready: true,
      level: 0,
    });
    expect([await spoken, asked]).toEqual([
      { kind: "silent" },
      ["ask macOS", "listen", "deafen"],
    ]);
  });

  test("while wake-word listening is on, a sentence the wake word catches is left to Home's ear, so it reaches Home once", async () => {
    const { talking, heard } = bench(true, null);
    const spoken = talking.press();
    await turned();
    await heard({
      kind: "heard",
      lines: [line(1, "Hey Tendy, what's on my screen?", START + 1_000)],
      started: true,
      ready: true,
      level: 0,
    });
    expect(await spoken).toEqual({ kind: "home" });
  });

  test("while wake-word listening is on, a split sentence after the wake word is left to Home's ear too; without the wake word the press sends it", async () => {
    const split = bench(true, null);
    const spokenSplit = split.talking.press();
    await turned();
    await split.heard({
      kind: "heard",
      lines: [line(1, "Hey Tendy.", START + 1_000)],
      started: true,
      ready: true,
      level: 0,
    });
    await split.heard({
      kind: "heard",
      lines: [line(2, "What's on my screen?", START + 3_000)],
      started: true,
      ready: true,
      level: 0,
    });
    const plain = bench(true, null);
    const spokenPlain = plain.talking.press();
    await turned();
    await plain.heard({
      kind: "heard",
      lines: [line(1, "What's on my screen?", START + 1_000)],
      started: true,
      ready: true,
      level: 0,
    });
    expect([await spokenSplit, await spokenPlain]).toEqual([
      { kind: "home" },
      { kind: "said", words: "What's on my screen?" },
    ]);
  });

  test("a lone wake word joins the next sentence heard in time; heard too late, the wake word goes alone", async () => {
    const joined = bench(false, null);
    const spokenJoined = joined.talking.press();
    await turned();
    await joined.heard({
      kind: "heard",
      lines: [line(1, "Hey Tendy.", START + 1_000)],
      started: true,
      ready: true,
      level: 0,
    });
    joined.clock.advance(3_000);
    await joined.heard({
      kind: "heard",
      lines: [line(2, "What's on my screen?", START + 3_000)],
      started: true,
      ready: true,
      level: 0,
    });
    const alone = bench(false, null);
    const spokenAlone = alone.talking.press();
    await turned();
    await alone.heard({
      kind: "heard",
      lines: [line(1, "Hey Tendy.", START + 1_000)],
      started: true,
      ready: true,
      level: 0,
    });
    alone.clock.advance(WAKE_HOLD_MS + 2_000);
    await alone.heard({
      kind: "heard",
      lines: [line(2, "Something else.", START + WAKE_HOLD_MS + 2_000)],
      started: true,
      ready: true,
      level: 0,
    });
    expect([await spokenJoined, await spokenAlone]).toEqual([
      { kind: "said", words: "Hey Tendy. What's on my screen?" },
      { kind: "said", words: "Hey Tendy." },
    ]);
  });

  test("while wake-word listening is on, a lone wake word is never sent alone: it is Home's ear's to wait on", async () => {
    const { clock, talking, heard } = bench(true, null);
    const spoken = talking.press();
    await turned();
    await heard({
      kind: "heard",
      lines: [line(1, "Hey Tendy.", START + 1_000)],
      started: true,
      ready: true,
      level: 0,
    });
    clock.advance(WAKE_HOLD_MS + 2_000);
    await heard({
      kind: "heard",
      lines: [],
      started: true,
      ready: true,
      level: 0,
    });
    clock.advance(TALK_WAIT_MS);
    await heard({
      kind: "heard",
      lines: [],
      started: true,
      ready: true,
      level: 0,
    });
    expect(await spoken).toEqual({ kind: "silent" });
  });

  test.each([
    {
      then: "comes",
      listened: false,
      said: ["Hey Tendy, stop the deploy."],
      ends: { kind: "home" },
    },
    {
      then: "goes",
      listened: true,
      said: ["Hey Tendy, stop the deploy."],
      ends: { kind: "said", words: "Hey Tendy, stop the deploy." },
    },
    {
      then: "comes",
      listened: false,
      said: ["Hey Tendy.", "Stop the deploy."],
      ends: { kind: "said", words: "Hey Tendy. Stop the deploy." },
    },
    {
      then: "comes",
      listened: false,
      said: ["Hey Tendy.", "Hey Tendy, stop the deploy."],
      ends: { kind: "home" },
    },
    {
      then: "goes",
      listened: true,
      said: ["Hey Tendy.", "Stop the deploy."],
      ends: { kind: "said", words: "Stop the deploy." },
    },
  ] as const)(
    "when Home's ear $then before the last of $said, the sentence is Home's only if that ear heard all of it",
    async ({ listened, said, ends }) => {
      const { talking, heard, homesEar } = bench(listened, null);
      const spoken = talking.press();
      await turned();
      for (const [at, words] of said.entries()) {
        if (at === said.length - 1) homesEar(!listened);
        await heard({
          kind: "heard",
          lines: [line(at + 1, words, START + (at + 1) * 1_000)],
          started: true,
          ready: true,
          level: 0,
        });
      }
      expect(await spoken).toEqual(ends);
    },
  );

  test("Home's Tendy that a proposal turned on, and that opens once macOS has asked for the microphone, gets a wake-word sentence once: the press sends none", async () => {
    const home = await overlayHome(OVERLAY_LISTEN);
    const {
      clock,
      client: { call },
    } = home;
    const companion = companionOf(
      companionPortsOf(
        call,
        seqIds(),
        () => home.id,
        earPortsOf(call),
        sightingOf(call, null),
        () => {},
      ),
      clock,
    );
    const leaves: (() => void)[] = [companion.stop];
    let focused = (): void => {};
    try {
      home.listen();
      await home.write(OVERLAY_ON, "off");
      await keptOverlay({
        ...overlayKept(call),
        set: async ({ on }) => {
          if (on)
            leaves.push(
              stayHere(
                call,
                clock,
                fakeVisibility(),
                () => void companion.reread(),
              ),
            );
          return null;
        },
        onShown: (shown) => {
          focused = shown;
        },
      });
      await home.write(OVERLAY_ON, "on");
      const talking = talkingOf(
        {
          ...earPortsOf(call),
          allow: async () => {
            focused();
            await driven(
              clock,
              async () => companion.shown().ear,
              (ear) => ear !== "off",
            );
            return null;
          },
        },
        clock,
      );
      const spoken = talking.press();
      const mic = await home.microphone();
      home.show("Terminal");
      await mic.speak("Tendy, stop the deploy.");
      const words = await driven(
        clock,
        async () =>
          (await home.rows()).flatMap((row) =>
            row.kind === "person" ? [row.words] : [],
          ),
        (said) => said.length > 0,
      );
      expect([await spoken, words]).toEqual([
        { kind: "home" },
        ["stop the deploy."],
      ]);
    } finally {
      leaves.forEach((leave) => leave());
      await home.stop();
    }
  });

  test("an ear another press stopped is asked for again once, and the sentence still arrives", async () => {
    const { asked, talking, heard } = bench(false, null);
    const spoken = talking.press();
    await turned();
    await heard({ kind: "deaf", why: NOT_LISTENING });
    await heard({
      kind: "heard",
      lines: [line(1, "Why does the build fail?", START + 2_000)],
      started: true,
      ready: true,
      level: 0,
    });
    expect([await spoken, asked]).toEqual([
      { kind: "said", words: "Why does the build fail?" },
      ["ask macOS", "listen", "listen", "deafen"],
    ]);
  });

  test("a sentence stamped in the same second as the press counts, one from the second before does not", async () => {
    const { talking, heard } = bench(false, null);
    const spoken = talking.press();
    await turned();
    await heard({
      kind: "heard",
      lines: [
        line(1, "before", START - 500),
        line(2, "same second", START - 300),
      ],
      started: true,
      ready: true,
      level: 0,
    });
    expect(await spoken).toEqual({ kind: "said", words: "same second" });
  });
});

const SEEN = {
  app: "Terminal",
  title: "tend — bun test",
  text: "error: expected 2, received 3",
};

const GLANCED: Glance = {
  kind: "seen",
  ...SEEN,
  bundle: "com.apple.Terminal",
  fingerprint: btoa("x".repeat(256)),
};

const NEEDS_SCREEN = "Allow Screen Recording for Tend.";

const screenCall = (
  glances: readonly (Glance | "refuses")[],
  settings: "read" | "refused" = "read",
) => {
  const left = [...glances];
  const { calls, call } = fakeClient({
    reachable: true,
    stream: [],
    live: [],
    script: {
      "settings.listHere": () =>
        settings === "refused"
          ? failed(503, "unreachable", "the daemon went away")
          : answered([
              overlaySetting(
                "overlay.excluded",
                "com.1password.1password, com.example.bank",
                { kind: "text", trims: true },
                "",
              ),
            ]),
      "overlay.glance": () => {
        const next = left.length > 1 ? left.shift() : left[0];
        return next === undefined || next === "refuses"
          ? failed(400, "invalid", NEEDS_SCREEN)
          : answered(next);
      },
    },
  });
  return { calls, call, names: () => calls.map((one) => one.name) };
};

describe("whether Home's ear takes wake-word sentences", () => {
  test("only while Home's Tendy is on the screen to hear them, not from its settings alone nor while Tend is hidden", async () => {
    const home = await overlayHome(OVERLAY_LISTEN);
    const { call } = home.client;
    const listens = async () => (await earPortsOf(call).wake()).listen;
    try {
      const unseen = await listens();
      await call("overlay.here", { changes: NONE_READ, shown: true });
      const there = await listens();
      await call("overlay.here", { changes: NONE_READ, shown: false });
      const hidden = await listens();
      await call("overlay.here", { changes: NONE_READ, shown: true });
      await home.write(OVERLAY_LISTEN, false);
      const deaf = await listens();
      await home.write(OVERLAY_LISTEN, true);
      await home.write(OVERLAY_ON, "off");
      expect([unseen, there, hidden, deaf, await listens()]).toEqual([
        false,
        true,
        false,
        false,
        false,
      ]);
    } finally {
      await home.stop();
    }
  });
});

describe("what the screen shows beside the person's spoken words", () => {
  const quiet = (...asked: Parameters<typeof screenCall>) => {
    const run = screenCall(...asked);
    return { ...run, sighting: sightingOf(run.call, null) };
  };

  test("is the front app, its window and the window's text, read without the excluded apps or Tend's own windows, and no screenshot", async () => {
    const { calls, sighting } = quiet([GLANCED]);
    expect([await sighting(), calls]).toEqual([
      { kind: "seen", seen: SEEN },
      [
        { name: "settings.listHere", input: {} },
        {
          name: "overlay.glance",
          input: {
            exclude: [
              "com.1password.1password",
              "com.example.bank",
              TEND_BUNDLE,
            ],
          },
        },
      ],
    ]);
  });

  test("is nothing at all while an excluded app or Tend itself is in front, or no app is", async () => {
    const glances: readonly Glance[] = [
      { kind: "hidden" },
      { ...GLANCED, app: " " },
    ];
    expect(
      await Promise.all(glances.map((glance) => quiet([glance]).sighting())),
    ).toEqual(glances.map(() => ({ kind: "hidden" })));
  });

  test("is not read when the excluded apps cannot be read, and a refused glance says why", async () => {
    const unread = quiet([GLANCED], "refused");
    const refused = quiet(["refuses"]);
    expect([
      await unread.sighting(),
      unread.names(),
      await refused.sighting(),
      refused.names(),
    ]).toEqual([
      { kind: "refused", why: NO_EXCLUDED },
      ["settings.listHere"],
      { kind: "refused", why: NEEDS_SCREEN },
      ["settings.listHere", "overlay.glance"],
    ]);
  });

  test("a talk press asks macOS for the screen the first time a glance is refused, reads it if allowed, and never asks again", async () => {
    const pressed = (
      why: string | null,
      ...glances: readonly (Glance | "refuses")[]
    ) => {
      const asked: string[] = [];
      const run = screenCall(glances);
      return {
        asked,
        sighting: sightingOf(run.call, async (sense) => {
          asked.push(sense);
          return why;
        }),
      };
    };
    const allowed = pressed(null, "refuses", GLANCED);
    const denied = pressed("macOS did not allow Screen Recording.", "refuses");
    const granted = pressed(null, GLANCED);
    expect([
      await allowed.sighting(),
      allowed.asked,
      await denied.sighting(),
      await denied.sighting(),
      denied.asked,
      await granted.sighting(),
      granted.asked,
    ]).toEqual([
      { kind: "seen", seen: SEEN },
      ["seeing"],
      { kind: "refused", why: "macOS did not allow Screen Recording." },
      { kind: "refused", why: NEEDS_SCREEN },
      ["seeing"],
      { kind: "seen", seen: SEEN },
      [],
    ]);
  });
});
