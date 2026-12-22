import { describe, expect, test } from "bun:test";

import type { Glance } from "../../../../packages/protocol/src/overlay";
import {
  AWAKE_NOT,
  changedEnough,
  COOL_MS,
  EAR_OFF,
  EAR_READY_MS,
  earOf,
  earWakesIn,
  heard,
  hiddenIn,
  LOUD,
  LOUD_FOR_MS,
  QUIET,
  QUIET_FOR_MS,
  smoothed,
  splitHeard,
  THINK_FOR_MS,
  type EarClock,
  type EarEvent,
  type EarState,
  looked,
  pressFrom,
  pressHeard,
  SETTLE_MS,
  WAKE_HOLD_MS,
  watchFrom,
  delivered,
  changeReason,
  type Looked,
  type Watch,
} from "./watch";

const greys = (grey: number, changed = 0, to = grey): string =>
  btoa(
    String.fromCharCode(
      ...Array.from({ length: 256 }, (_, at) => (at < changed ? to : grey)),
    ),
  );

const glanceOf = (
  fingerprint: string,
  title = "Terminal — zsh",
  text = "zsh: command not found: tend",
): Glance & { readonly kind: "seen" } => ({
  kind: "seen",
  fingerprint,
  app: "Terminal",
  bundle: "com.apple.Terminal",
  title,
  text,
});

describe("changedEnough", () => {
  test("a few grey steps over the whole screen are still; a block turned over, a new title or a new front app are a change", () => {
    const still = glanceOf(greys(100));
    expect(changedEnough(still, glanceOf(greys(104)))).toBe(false);
    expect(changedEnough(still, glanceOf(greys(100, 20, 200)))).toBe(true);
    expect(changedEnough(still, glanceOf(greys(100), "Terminal — bun"))).toBe(
      true,
    );
    expect(changedEnough(still, { ...still, app: "Safari" })).toBe(true);
  });

  test("an unreadable fingerprint counts as changed only when it differs", () => {
    const broken = glanceOf("not base64!");
    expect(changedEnough(broken, broken)).toBe(false);
    expect(changedEnough(broken, glanceOf(greys(1)))).toBe(true);
  });
});

describe("hiddenIn", () => {
  const messages = {
    ...glanceOf(greys(100)),
    app: "Messages",
    bundle: "com.apple.MobileSMS",
  };

  test("an app is left out by its name or bundle id in any case, with or without .app, and by nothing less", () => {
    const hides = (typed: string): boolean => hiddenIn(messages, [typed]);
    expect(
      [
        "Messages",
        "messages",
        "Messages.app",
        "MESSAGES.APP",
        "com.apple.MobileSMS",
        "com.apple.mobilesms",
      ].filter((typed) => !hides(typed)),
    ).toEqual([]);
    expect(
      ["Message", "Messages Helper", "com.apple", ".app", "app"].filter(hides),
    ).toEqual([]);
    expect([
      hiddenIn(messages, []),
      hiddenIn({ ...messages, bundle: "com.example.App" }, ["COM.example.app"]),
      hiddenIn({ kind: "hidden" }, []),
    ]).toEqual([false, true, true]);
  });
});

describe("the watch loop", () => {
  const START = 1_000_000;
  const LIMIT = 30 * 60_000;
  const QUIET = glanceOf(greys(100));
  const ERROR = glanceOf(
    greys(100, 128, 30),
    "Terminal — zsh",
    "error: the build failed",
  );
  const HIDDEN: Glance = { kind: "hidden" };

  const walk = (
    steps: readonly [number, Glance][],
  ): { readonly sent: readonly number[]; readonly last: Looked } => {
    let watch: Watch = watchFrom(START, LIMIT);
    let last: Looked = { kind: "over" };
    const sent: number[] = [];
    for (const [at, glance] of steps) {
      last = looked(watch, glance, START + at);
      if (last.kind === "over") break;
      watch = last.watch;
      if (last.send !== null) {
        sent.push(at);
        watch = delivered(watch, last.send, START + at);
      }
    }
    return { sent, last };
  };

  test("the first glance is what it compares against and sends nothing; a still screen sends nothing and looks less often", () => {
    const first = looked(watchFrom(START, LIMIT), QUIET, START);
    expect(
      first.kind === "looking" ? [first.send, first.nextIn] : null,
    ).toEqual([null, 1_000]);
    const still = walk(
      Array.from(
        { length: 40 },
        (_, at) => [at * 1_000, QUIET] as [number, Glance],
      ),
    );
    expect(still.sent).toEqual([]);
    expect(still.last.kind === "looking" ? still.last.nextIn : null).toBe(
      5_000,
    );
  });

  test("a change sends once it has stayed put for the settle time, and a change still moving waits", () => {
    const moving = walk([
      [0, QUIET],
      [1_000, ERROR],
      [2_000, glanceOf(greys(100, 200, 250), "Terminal — zsh", "error: the")],
      [3_000, glanceOf(greys(30), "Terminal — zsh", "error: the build failed")],
      [4_000, glanceOf(greys(30), "Terminal — zsh", "error: the build failed")],
      [5_000, glanceOf(greys(30), "Terminal — zsh", "error: the build failed")],
    ]);
    expect(moving.sent).toEqual([3_000 + SETTLE_MS]);
  });

  test("until delivery, only the freshest settled sight is offered, without a cooldown", () => {
    const latest = glanceOf(greys(40), "Latest", "latest output");
    const offer = (watch: Watch, at: number, glance: Glance) => {
      const next = looked(watch, glance, START + at);
      if (next.kind === "over") throw new Error("Watch expired");
      return next;
    };
    const initial = offer(watchFrom(START, LIMIT), 0, QUIET);
    const moving = offer(initial.watch, 1000, ERROR);
    const held = offer(moving.watch, 3000, ERROR);
    expect(held.send?.text).toBe(ERROR.text);
    const changed = offer(held.watch, 4000, latest);
    expect(changed.send).toBeNull();
    const settled = offer(changed.watch, 6000, latest);
    expect(settled.send?.text).toBe(latest.text);
    expect(offer(settled.watch, 7000, latest).send?.text).toBe(latest.text);
  });

  test("nothing more is sent inside the cool-down, however much the screen changes", () => {
    const busy = walk([
      [0, QUIET],
      [1_000, ERROR],
      [2_000, ERROR],
      [3_000, ERROR],
      [4_000, QUIET],
      [5_000, QUIET],
      [6_000, QUIET],
      [10_000, ERROR],
      [12_000, ERROR],
      [23_000, QUIET],
      [25_000, QUIET],
      [26_000, QUIET],
    ]);
    expect(busy.sent).toEqual([3_000, 3_000 + COOL_MS + SETTLE_MS]);
  });

  test("a settled screen that came back to what was last sent sends nothing", () => {
    expect(
      walk([
        [0, QUIET],
        [1_000, ERROR],
        [2_000, QUIET],
        [3_000, QUIET],
        [4_000, QUIET],
        [5_000, QUIET],
      ]).sent,
    ).toEqual([]);
  });

  test("Tend's own window in front is no sight at all: going Claude, Tend, Claude sends nothing and keeps nothing", () => {
    const claude = glanceOf(greys(100), "Claude", "");
    const there = walk([
      [0, { ...claude, app: "Claude" }],
      ...Array.from(
        { length: 10 },
        (_, at) => [1_000 + at * 1_000, HIDDEN] as [number, Glance],
      ),
      [11_000, { ...claude, app: "Claude" }],
      [14_000, { ...claude, app: "Claude" }],
    ]);
    expect(there.sent).toEqual([]);
    const hidden = looked(watchFrom(START, LIMIT), HIDDEN, START);
    expect(
      hidden.kind === "looking" ? [hidden.watch, hidden.send] : null,
    ).toEqual([watchFrom(START, LIMIT), null]);
  });

  test("a screen that moved but reads the same, or only changed its title while its text cannot be read, sends nothing", () => {
    expect(
      walk([
        [0, QUIET],
        [1_000, glanceOf(greys(100, 128, 30))],
        [4_000, glanceOf(greys(100, 128, 30))],
      ]).sent,
    ).toEqual([]);
    const unread = (title: string, grey: number) =>
      glanceOf(greys(grey), title, "");
    expect(
      walk([
        [0, unread("PR #1", 100)],
        [1_000, unread("PR #2", 30)],
        [4_000, unread("PR #2", 30)],
      ]).sent,
    ).toEqual([]);
    expect(
      walk([
        [0, QUIET],
        [1_000, { ...glanceOf(greys(30), "", ""), app: "" }],
        [4_000, { ...glanceOf(greys(30), "", ""), app: "" }],
      ]).sent,
    ).toEqual([]);
  });

  test("a new front app is worth a row even when its text cannot be read, and so is new text", () => {
    const chrome = {
      ...glanceOf(greys(30), "PR #122", ""),
      app: "Google Chrome",
    };
    expect(
      walk([
        [0, QUIET],
        [1_000, chrome],
        [4_000, chrome],
      ]).sent,
    ).toEqual([4_000]);
    expect(
      changeReason(
        { ...ERROR, text: "app.ts:10:20 error: foo" },
        { ...ERROR, text: "app.ts:11:20 error: foo" },
      ),
    ).toBe("text");
    expect(changeReason(QUIET, ERROR)).toBe("text");
    expect(changeReason(QUIET, { ...QUIET, title: "Terminal — bun" })).toBe(
      "window",
    );
  });

  test("new terminal errors settle even at the same grey levels; clocks, progress, spinners and scrolling stay quiet", () => {
    const before = glanceOf(
      greys(100),
      "Build 09:41",
      "one\ntwo\nthree\n⠋ Building 15%",
    );
    const noise = glanceOf(
      greys(30),
      "Build 09:42",
      "two\nthree\nfour\n⠹ Building 80%",
    );
    expect(
      walk([
        [0, before],
        [1000, noise],
        [3000, noise],
      ]).sent,
    ).toEqual([]);
    const failed = { ...before, text: "two\nthree\nerror: no such module" };
    expect(
      walk([
        [0, before],
        [1000, failed],
        [3000, failed],
      ]).sent,
    ).toEqual([3000]);
    const blank = { ...noise, app: "Other", title: " ", text: " " };
    expect(
      walk([
        [0, before],
        [1000, blank],
        [3000, blank],
      ]).sent,
    ).toEqual([]);
  });

  test("a changing window clock does not starve a settled error", () => {
    const error = { ...ERROR, title: "Terminal 10:12:01" };
    expect(
      walk([
        [0, QUIET],
        [1000, error],
        [2000, { ...error, title: "Terminal 10:12:02" }],
        [3000, { ...error, title: "Terminal 10:12:03" }],
      ]).sent,
    ).toEqual([3000]);
  });

  test("the time limit ends the watch and the last look waits no longer than what is left", () => {
    const near = looked(watchFrom(START, 3_000), QUIET, START + 2_500);
    expect(near.kind === "looking" ? near.nextIn : null).toBe(500);
    expect(looked(watchFrom(START, LIMIT), ERROR, START + LIMIT).kind).toBe(
      "over",
    );
  });
});

describe("the wake word", () => {
  const WAKE = ["hey Tendy", "Tendy"];
  const NOW = 50_000;

  test("the person's words after the wake word go on verbatim; the longest wake word is taken first, case and punctuation aside", () => {
    expect(
      heard(AWAKE_NOT, "Hey Tendy, what's on my screen?", WAKE, NOW).caught,
    ).toEqual({ kind: "words", words: "what's on my screen?" });
    expect(
      heard(AWAKE_NOT, "tendy... why did the build fail", WAKE, NOW).caught,
    ).toEqual({ kind: "words", words: "why did the build fail" });
  });

  test("without the wake word nothing is caught, and a name inside a longer word is not the wake word", () => {
    expect(
      heard(AWAKE_NOT, "Okay so the build failed again.", WAKE, NOW).caught,
    ).toEqual({ kind: "nothing" });
    expect(heard(AWAKE_NOT, "Tendyland is a place.", WAKE, NOW).caught).toEqual(
      { kind: "nothing" },
    );
    expect(
      heard(AWAKE_NOT, "I asked hey Tendy before.", WAKE, NOW).caught,
    ).toEqual({ kind: "nothing" });
  });

  test("the wake word alone holds the ear open for the next sentence, and only for a while", () => {
    const woke = heard(AWAKE_NOT, "Hey Tendy.", WAKE, NOW);
    expect(woke.caught).toEqual({ kind: "woke" });
    expect(heard(woke.ear, "What is this error?", WAKE, NOW + 3_000)).toEqual({
      ear: AWAKE_NOT,
      caught: { kind: "words", words: "What is this error?" },
    });
    expect(
      heard(woke.ear, "What is this error?", WAKE, NOW + WAKE_HOLD_MS + 1),
    ).toEqual({ ear: AWAKE_NOT, caught: { kind: "nothing" } });
  });

  test("stop watching, start watching, stop listening and open the chat are commands, not words for Home", () => {
    expect(
      heard(AWAKE_NOT, "Hey Tendy, stop watching.", WAKE, NOW).caught,
    ).toEqual({ kind: "command", command: "stopWatching" });
    expect(heard(AWAKE_NOT, "Tendy start watching", WAKE, NOW).caught).toEqual({
      kind: "command",
      command: "startWatching",
    });
    expect(
      heard(
        heard(AWAKE_NOT, "Tendy.", WAKE, NOW).ear,
        "Stop listening!",
        WAKE,
        NOW + 1_000,
      ).caught,
    ).toEqual({ kind: "command", command: "stopListening" });
    expect(
      heard(AWAKE_NOT, "Hey Tendy, open the chat.", WAKE, NOW).caught,
    ).toEqual({ kind: "command", command: "openChat" });
    expect(
      heard(AWAKE_NOT, "Hey Tendy, open the chat with Fern", WAKE, NOW).caught,
    ).toEqual({ kind: "words", words: "open the chat with Fern" });
    expect(
      heard(
        AWAKE_NOT,
        "Hey Tendy, stop watching the logs for errors",
        WAKE,
        NOW,
      ).caught,
    ).toEqual({ kind: "words", words: "stop watching the logs for errors" });
  });

  test("an approved hey Tendy alias still wakes, as does one led by a single word, and the rest goes on verbatim", () => {
    for (const said of [
      "Hey Tandy, what's on my screen?",
      "Hey, Tendi, what's on my screen?",
      "So hey Tendy, what's on my screen?",
      "Hi Tendy, what's on my screen?",
    ]) {
      expect([said, heard(AWAKE_NOT, said, WAKE, NOW).caught]).toEqual([
        said,
        { kind: "words", words: "what's on my screen?" },
      ]);
    }
    expect(
      heard(AWAKE_NOT, "Hey Tandy, --help please", WAKE, NOW).caught,
    ).toEqual({ kind: "words", words: "--help please" });
    expect(heard(AWAKE_NOT, "Hey Tandy.", WAKE, NOW).caught).toEqual({
      kind: "woke",
    });
  });

  test("a word far from the wake word, a short word off by a letter, a word off by a letter without the rest of the wake words said exactly, or the wake word late in the sentence does not wake", () => {
    expect(heard(AWAKE_NOT, "Hey Tommy, what's up?", WAKE, NOW).caught).toEqual(
      { kind: "nothing" },
    );
    expect(
      heard(AWAKE_NOT, "So then I said hey Tendy.", WAKE, NOW).caught,
    ).toEqual({ kind: "nothing" });
    for (const said of [
      "Hey Teddy",
      "Hey Trendy",
      "Hey Tend",
      "Tandi",
      "Tandi please",
      "Tandy",
      "Tendi",
      "I tend to forget this.",
      "Tend is slow today.",
      "Teddy bears are cute.",
      "Tend.",
      "Trendy shoes, aren't they?",
    ]) {
      expect([said, heard(AWAKE_NOT, said, WAKE, NOW).caught]).toEqual([
        said,
        { kind: "nothing" },
      ]);
    }
    expect(
      heard(AWAKE_NOT, "Hey Compute, listen", ["hey computer"], NOW).caught,
    ).toEqual({ kind: "nothing" });
    expect(
      heard(AWAKE_NOT, "Hey Tandy, listen", ["Tendy"], NOW).caught,
    ).toEqual({ kind: "nothing" });
    const press = pressFrom(NOW, { listen: true, wakeWords: WAKE });
    expect(
      pressHeard(press, {
        kind: "said",
        n: 1,
        said: "Hey Tendi, help",
        at: "1970-01-01T00:00:50Z",
      }).pressed,
    ).toEqual({ kind: "home" });
  });

  test("words still being said never count as a sentence for the talk press", () => {
    const press = pressFrom(NOW - 1_000, { listen: false, wakeWords: WAKE });
    const at = new Date(NOW).toISOString();
    expect(
      pressHeard(press, { kind: "hearing", n: 1, said: "Why is", at }).pressed,
    ).toBeNull();
    expect(
      pressHeard(press, { kind: "said", n: 2, said: "Why is it red?", at })
        .pressed,
    ).toEqual({ kind: "said", words: "Why is it red?" });
  });

  test("the wake words are the person's own", () => {
    expect(
      heard(AWAKE_NOT, "Computer, what is this?", ["computer"], NOW).caught,
    ).toEqual({ kind: "words", words: "what is this?" });
    expect(
      heard(AWAKE_NOT, "Hey Tendy, what is this?", ["computer"], NOW).caught,
    ).toEqual({ kind: "nothing" });
  });
});

describe("earOf", () => {
  const T = 5_000_000;
  const at = (state: EarState): EarClock => ({
    state,
    at: T,
    started: false,
    loudSince: null,
    quietSince: null,
    partialAt: null,
  });
  const after = (
    ear: EarClock,
    steps: readonly (readonly [EarEvent, number])[],
  ): EarState =>
    steps.reduce((now, [event, ms]) => earOf(now, event, T + ms), ear).state;

  test("off turns arming when listening is turned on, and anything turned off is off", () => {
    expect([
      earOf(EAR_OFF, { kind: "on" }, T).state,
      earOf(EAR_OFF, { kind: "ready" }, T).state,
    ]).toEqual(["arming", "off"]);
    expect(
      (["arming", "listening", "hearing", "thinking", "deaf"] as const).map(
        (state) => earOf(at(state), { kind: "off" }, T).state,
      ),
    ).toEqual(["off", "off", "off", "off", "off"]);
  });

  test("arming listens on the first ready, waits as long as the helper takes to start the microphone, and with no ready within its wait after that turns deaf", () => {
    expect(earOf(at("arming"), { kind: "ready" }, T).state).toBe("listening");
    expect([
      after(at("arming"), [[{ kind: "tick" }, 60_000]]),
      earWakesIn(at("arming"), T + 500),
    ]).toEqual(["arming", null]);
    const started: readonly (readonly [EarEvent, number])[] = [
      [{ kind: "started" }, 30_000],
    ];
    expect([
      after(at("arming"), [
        ...started,
        [{ kind: "tick" }, 30_000 + EAR_READY_MS - 1],
      ]),
      after(at("arming"), [
        ...started,
        [{ kind: "tick" }, 30_000 + EAR_READY_MS],
      ]),
    ]).toEqual(["arming", "deaf"]);
    expect(
      earWakesIn(earOf(at("arming"), { kind: "started" }, T), T + 500),
    ).toBe(EAR_READY_MS - 500);
  });

  test("listening hears a voice loud for long enough, or any words still being said", () => {
    const loud = { kind: "level", level: LOUD } as const;
    expect(
      after(at("listening"), [
        [loud, 0],
        [loud, LOUD_FOR_MS - 1],
      ]),
    ).toBe("listening");
    expect(
      after(at("listening"), [
        [loud, 0],
        [loud, LOUD_FOR_MS],
      ]),
    ).toBe("hearing");
    expect(
      after(at("listening"), [
        [loud, 0],
        [{ kind: "level", level: LOUD / 2 }, 60],
        [loud, LOUD_FOR_MS],
      ]),
    ).toBe("listening");
    expect(earOf(at("listening"), { kind: "partial" }, T).state).toBe(
      "hearing",
    );
  });

  test("hearing goes back to listening once quiet for long enough with no words coming", () => {
    const quiet = { kind: "level", level: QUIET / 2 } as const;
    expect(
      after(at("hearing"), [
        [quiet, 0],
        [{ kind: "tick" }, QUIET_FOR_MS - 1],
      ]),
    ).toBe("hearing");
    expect(
      after(at("hearing"), [
        [quiet, 0],
        [{ kind: "tick" }, QUIET_FOR_MS],
      ]),
    ).toBe("listening");
    expect(
      after(at("hearing"), [
        [quiet, 0],
        [{ kind: "partial" }, 400],
        [{ kind: "tick" }, QUIET_FOR_MS],
      ]),
    ).toBe("hearing");
    expect(
      after(at("hearing"), [
        [quiet, 0],
        [{ kind: "level", level: QUIET }, 300],
        [{ kind: "tick" }, QUIET_FOR_MS],
      ]),
    ).toBe("hearing");
    expect(
      after(at("arming"), [
        [{ kind: "partial" }, 0],
        [{ kind: "tick" }, QUIET_FOR_MS],
      ]),
    ).toBe("listening");
  });

  test("a sentence sent to Home thinks until Home replies or the wait runs out", () => {
    expect([
      earOf(at("hearing"), { kind: "sent" }, T).state,
      earOf(at("listening"), { kind: "sent" }, T).state,
    ]).toEqual(["thinking", "thinking"]);
    expect(earOf(at("thinking"), { kind: "replied" }, T).state).toBe(
      "listening",
    );
    expect([
      after(at("thinking"), [[{ kind: "tick" }, THINK_FOR_MS - 1]]),
      after(at("thinking"), [[{ kind: "tick" }, THINK_FOR_MS]]),
    ]).toEqual(["thinking", "listening"]);
    expect([
      earOf(at("thinking"), { kind: "partial" }, T).state,
      earOf(at("listening"), { kind: "replied" }, T).state,
    ]).toEqual(["thinking", "listening"]);
  });

  test("deaf from the helper wins over any state, and listening turned on again arms", () => {
    expect(
      (["arming", "listening", "hearing", "thinking"] as const).map(
        (state) => earOf(at(state), { kind: "deaf" }, T).state,
      ),
    ).toEqual(["deaf", "deaf", "deaf", "deaf"]);
    expect([
      earOf(at("deaf"), { kind: "on" }, T).state,
      earOf(at("deaf"), { kind: "tick" }, T + 60_000).state,
      earOf(at("deaf"), { kind: "ready" }, T).state,
    ]).toEqual(["arming", "deaf", "listening"]);
  });
});

describe("the person's words as they come", () => {
  test("what stays the same as the words before is settled, the rest may still change", () => {
    expect(splitHeard("", "what is")).toEqual({
      committed: "",
      tentative: "what is",
      ended: false,
    });
    expect(splitHeard("what is", "what is on my")).toEqual({
      committed: "what is",
      tentative: "on my",
      ended: false,
    });
    expect(splitHeard("what is on my", "what's on my screen")).toEqual({
      committed: "",
      tentative: "what's on my screen",
      ended: false,
    });
  });

  test("each new level moves three tenths of the way", () => {
    expect([smoothed(0, 1), smoothed(1, 0), smoothed(0.5, 0.5)]).toEqual([
      0.3, 0.7, 0.5,
    ]);
  });
});
