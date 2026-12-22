import { describe, expect, test } from "bun:test";

import {
  answered,
  failed,
  fakeClient,
} from "../../../../packages/client/src/fake";
import { overlaySetting } from "../../test-support/overlay";
import { FileId, TendyId } from "../../../../packages/protocol/src/index";
import {
  NOT_LISTENING,
  TEND_BUNDLE,
  type Hearing,
  type HeardLine,
} from "../../../../packages/protocol/src/overlay";
import { manualClock } from "../../../../packages/world/src/fake";
import { stampOf } from "../../../../packages/world/src/index";
import { WAKE_HOLD_MS } from "../overlay/watch";
import {
  earPortsOf,
  NO_EXCLUDED,
  shootingOf,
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
    wake: async () => ({ listen, wakeWords }),
  };
  const talking = talkingOf(ports, clock);
  const heard = async (hearing: Hearing): Promise<void> => {
    polls.at(-1)?.answer(hearing);
    await turned();
  };
  return { clock, asked, polls, talking, heard };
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

const screenCall = (
  shot: "shows" | "refuses",
  settings: "read" | "refused",
) => {
  const { calls: asked, call } = fakeClient({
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
      "overlay.shot": () =>
        shot === "refuses"
          ? failed(400, "invalid", "The Mac needs Screen Recording.")
          : answered({
              name: "screen.jpg",
              mimeType: "image/jpeg",
              image: btoa("\xff\xd8\xff\xe0shot"),
            }),
      "files.begin": () => answered({ kind: "begun", upload: "u-1" }),
      "files.append": () => answered({ kind: "appended", received: 8 }),
      "files.complete": () =>
        answered({
          kind: "kept",
          file: {
            id: "f-screen.jpg",
            name: "screen.jpg",
            mimeType: "image/jpeg",
            sizeBytes: 8,
          },
        }),
    },
  });
  return { asked, call };
};

describe("whether Home's ear takes wake-word sentences", () => {
  const wakeWith = (on: "on" | "off", listen: boolean) => {
    const settings = [
      overlaySetting(
        "overlay.on",
        on,
        {
          kind: "select",
          options: [
            { value: "off", words: "Off" },
            { value: "on", words: "On" },
          ],
        },
        "off",
      ),
      overlaySetting("overlay.listen", listen, { kind: "toggle" }, false),
    ];
    return earPortsOf(
      fakeClient({
        reachable: true,
        stream: [],
        live: [],
        script: { "settings.listHere": () => answered(settings) },
      }).call,
    ).wake();
  };

  test("only while Home's Tendy is over the other windows to hear them, not from the listening setting alone", async () => {
    expect([
      (await wakeWith("on", true)).listen,
      (await wakeWith("off", true)).listen,
      (await wakeWith("on", false)).listen,
    ]).toEqual([true, false, false]);
  });
});

describe("a screenshot for the person's spoken words", () => {
  const HOME = TendyId.spelled("t-home");

  test("is taken without the excluded apps or Tend's own windows and kept as a file of the Tendy it goes to", async () => {
    const { asked, call } = screenCall("shows", "read");
    expect(await shootingOf(call)(HOME)).toEqual({
      kind: "kept",
      file: {
        id: FileId.spelled("f-screen.jpg"),
        name: "screen.jpg",
        mimeType: "image/jpeg",
        sizeBytes: 8,
      },
    });
    expect(asked.map((one) => one.name)).toEqual([
      "settings.listHere",
      "overlay.shot",
      "files.begin",
      "files.append",
      "files.complete",
    ]);
    expect([asked[1]?.input, asked[2]?.input]).toEqual([
      { exclude: ["com.1password.1password", "com.example.bank", TEND_BUNDLE] },
      { tendy: HOME, name: "screen.jpg", mimeType: "image/jpeg", sizeBytes: 8 },
    ]);
  });

  test("is not taken when the excluded apps cannot be read, and a refused shot says why", async () => {
    const unread = screenCall("shows", "refused");
    const unshot = screenCall("refuses", "read");
    expect([
      await shootingOf(unread.call)(HOME),
      unread.asked.map((one) => one.name),
      await shootingOf(unshot.call)(HOME),
    ]).toEqual([
      { kind: "refused", why: NO_EXCLUDED },
      ["settings.listHere"],
      { kind: "refused", why: "The Mac needs Screen Recording." },
    ]);
  });
});
