import { describe, expect, test } from "bun:test";
import type { Answer, Json } from "tend";
import { garden, type Garden } from "tend/testing";
import {
  allows,
  personsSettings,
  calmMac,
  inTime,
  playMac,
  role,
  text,
  type Answers,
} from "./fixtures";
import computer from "./index";

/** The rule: this long after Stop, nothing more reaches an app. */
const STOPS_WITHIN_MS = 1_000;
const STEP_MS = 19;
// More than any action takes that ends by itself.
const TOUCHES = 2_000;

/** What a Tendy may call that sends nothing to an app. Every other tool that changes something falls under the rule. */
const SENDS_NOTHING = ["takeOver", "giveBack", "allow", "notNow", "cardGone"];

type Field = {
  readonly type?: string;
  readonly enum?: readonly Json[];
  readonly optional?: boolean;
};
const NAMED: { readonly [field: string]: Json } = {
  window: 7,
  element: "s00000001:1",
  app: "Notes",
  keys: ["command", "s"],
  path: ["File", "Close"],
  text: "a line of words ".repeat(100),
};
const valueOf = (name: string, field: Field | string): Json => {
  if (NAMED[name] !== undefined) return NAMED[name];
  const { type, enum: one }: Field =
    typeof field === "string" ? { type: field } : field;
  if (one !== undefined) return one[0]!;
  if (type === "number") return 20;
  if (type === "boolean") return true;
  return type === "array" ? ["a"] : "a";
};
/** An input made from what the tool says it takes, so that a new one needs no line here. */
const inputOf = (fields: object): Json =>
  Object.fromEntries(
    Object.entries(fields as { readonly [name: string]: Field | string })
      .filter(
        ([name, field]) =>
          name === "element" || typeof field === "string" || !field.optional,
      )
      .map(([name, field]) => [name, valueOf(name, field)]),
  );

const acting = Object.entries(computer.tools).filter(
  ([name, tool]) =>
    !tool.onlyReads &&
    tool.calledBy === "anyone" &&
    !SENDS_NOTHING.includes(name),
);

const turns = async () => {
  for (let turn = 0; turn < 300; turn += 1) await Promise.resolve();
};
const pass = async (g: Garden, ms: number) => {
  for (let gone = 0; gone < ms; gone += STEP_MS) {
    await turns();
    g.clock.advance(Math.min(STEP_MS, ms - gone));
  }
  await turns();
};

const plays = async (isFront: boolean, answers: Answers = calmMac) => {
  const g = garden({
    toolkits: [computer, personsSettings("", "not listed")],
    roles: [role("driver", ["computer"])],
  });
  const mac = playMac(
    g.world.processes,
    "/opt/tend",
    { screen: true, accessibility: true },
    answers,
  );
  const wear = () => {
    const tend = g.wear("driver");
    allows(g, tend, ["Notes"]);
    return tend;
  };
  const [tend, other] = [wear(), wear()];
  await tend.call("computer.look", { window: 7 });
  if (isFront) await tend.call("computer.takeOver", { why: "sorting" });
  return { g, mac, tend, other };
};
const playsSlowly = async (isFront: boolean) => {
  const all = await plays(isFront);
  all.mac.actsSlowly(all.g.clock, STEP_MS, TOUCHES);
  return all;
};

describe("a second after Stop nothing more reaches an app, and the next look does not wait behind it", () => {
  test("the rule covers the tools that act", () => {
    expect(acting.length).toBeGreaterThan(7);
  });

  test.each(acting.map(([name, tool]) => [name, inputOf(tool.input)] as const))(
    "computer.%s",
    async (name, input) => {
      let reachedOnce = false;
      for (const isFront of [false, true])
        // Before it is sent, as it begins, in the middle, and in Tend's own waits between two pieces.
        for (const after of [0, STEP_MS, 330, 2_000]) {
          const { g, mac, tend, other } = await playsSlowly(isFront);
          let answer: Answer | null = null;
          void tend
            .call(`computer.${name}`, input)
            .then((one) => (answer = one));
          await pass(g, after);
          reachedOnce ||= mac.touched() !== "";
          if (tend.caller.kind !== "tendy") throw new Error("no Tendy");
          await mac.press(String(tend.caller.who.tendy));
          let looked: Answer | null = null;
          void other
            .call("computer.look", { window: 9 })
            .then((one) => (looked = one));
          await pass(g, STOPS_WITHIN_MS);
          const reached = mac.touched();
          expect(answer).not.toBeNull();
          expect((looked as Answer | null)?.kind).toBe("done");
          await pass(g, 6_000);
          expect(mac.touched()).toBe(reached);
        }
      // One that never got there shows nothing: say above what it takes, or that it sends nothing.
      expect(reachedOnce).toBe(true);
    },
  );

  const ROW = { window: 7, element: "s00000001:1" };
  test.each([
    ["a click on a row", "click", ROW],
    ["a click at a place", "click", { window: 7, x: 240, y: 120 }],
    ["a double click on a row", "click", { ...ROW, count: 2 }],
    ["a key", "key", { window: 7, keys: ["return"] }],
    ["a key on a row", "key", { ...ROW, keys: ["a"] }],
    ["a value", "set", { ...ROW, value: "Porto" }],
    ["a text", "type", { ...ROW, text: "Porto" }],
  ] as const)(
    "%s: nothing goes out once Stop came, whatever the Mac is just asked for it",
    async (_what, name, input) => {
      const acts = (mac: Awaited<ReturnType<typeof plays>>["mac"]) =>
        mac.asked.filter(
          ({ tool }) => !["get_window_state", "list_windows"].includes(tool),
        ).length;
      for (const isFront of [false, true]) {
        let before = 0;
        // The Mac is asked a few times for one action. The Stop lands right before each of its answers in turn.
        for (let nth = 1; before === 0; nth += 1) {
          const { g, mac, tend } = await plays(isFront);
          const { caller } = tend;
          if (caller.kind !== "tendy") throw new Error("no Tendy");
          let atStop: number | null = null;
          mac.atQuestion(nth, () => {
            atStop = acts(mac);
            void mac.press(String(caller.who.tendy));
          });
          const answer = await tend.call(`computer.${name}`, input);
          await pass(g, 6_000);
          expect(atStop).not.toBeNull();
          before = atStop!;
          expect(acts(mac)).toBe(before);
          if (before === 0) expect(JSON.stringify(answer)).toContain("Stop");
          expect(nth).toBeLessThan(20);
        }
        // Once it was sent, there is nothing left to hold back.
        expect(before).toBeGreaterThan(0);
      }
    },
  );

  const CLICK = ["click", { window: 7, x: 10, y: 20 }] as const;
  const DRAG = ["drag", { ...CLICK[1], toX: 30, toY: 40 }] as const;
  test.each([
    ["Stop ends the driver in a drag", true, DRAG, "Stop", 1],
    ["the driver ends by itself in a drag", true, DRAG, "itself", 1],
    ["Stop ends the driver in a click in front", true, CLICK, "Stop", 0],
    ["Stop ends it behind the person's windows", false, CLICK, "Stop", 0],
    ["the driver ends by itself between two calls", true, null, "itself", 0],
  ] as const)(
    "the bar is asked to let go of a button only when the driver may hold the person's own: %s",
    async (_when, isFront, action, how, asked) => {
      const { g, mac, tend } = await playsSlowly(isFront);
      if (tend.caller.kind !== "tendy") throw new Error("no Tendy");
      if (action !== null) void tend.call(`computer.${action[0]}`, action[1]);
      await pass(g, 100);
      const releases = () =>
        mac.questions.filter(
          (one) => (one as { readonly action: string }).action === "release",
        ).length;
      expect(releases()).toBe(0);
      if (how === "Stop") await mac.press(String(tend.caller.who.tendy));
      else mac.ends("driver");
      await pass(g, STOPS_WITHIN_MS);
      expect(releases()).toBe(asked);
      expect(mac.running()).toEqual(["bar"]);
      await pass(g, 6_000);
      expect(releases()).toBe(asked);
    },
  );
});

describe("no answer names a tool or an argument of the driver, which a Tendy does not have", () => {
  /** A name in the driver's way of writing, outside what it quotes of an app. */
  const theirs = (answer: Answer) =>
    JSON.stringify(answer.kind === "refused" ? answer.refusal : answer)
      .replaceAll(/\\"[^"]*\\"/g, "")
      .match(/\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b/g) ?? [];
  /** What it says beside the reason, as in its own refusals, and with a tool that it may get one day. */
  const SAYS = [
    "Background input refused (window_not_key): the window did not take the keyboard.",
    'Find the item with a get_window_state query and act on it by element_token, or make the window taller with set_window_frame. If the user allows it, retry with delivery_mode:"foreground" (same window_id, element_token or x,y).',
    "For a browser tab use `browser_type` (it drives the DOM), `set_value` on the field, or `press_key`.",
    'Call bring_to_front first, then use_some_new_tool. It has no option "my_file".',
  ];

  test.each(acting.map(([name, tool]) => [name, inputOf(tool.input)] as const))(
    "computer.%s",
    async (name, input) => {
      for (const isFront of [false, true])
        for (const isError of [false, true])
          for (const words of [...SAYS, SAYS.join(" "), SAYS[2]!])
            for (const code of ["", "background_unavailable"]) {
              const { g, tend } = await plays(isFront, (asked) =>
                asked.tool === "get_window_state" ||
                asked.tool === "list_windows"
                  ? calmMac(asked)
                  : { ...text(words, { code }), isError },
              );
              const answer = await inTime(
                g,
                tend.call(`computer.${name}`, {
                  ...(input as object),
                  ...(name === "type" ? { text: "Ana" } : {}),
                }),
              );
              expect({ words, theirs: theirs(answer) }).toEqual({
                words,
                theirs: [],
              });
              expect(JSON.stringify(answer)).not.toMatch(
                /"(?:why|said)":"\s*"/,
              );
            }
    },
  );

  test("the reason is kept, and what an app calls something", async () => {
    const { tend } = await plays(false, (asked) =>
      asked.tool === "click"
        ? { ...text(`${SAYS[0]} ${SAYS[3]}`), isError: true }
        : calmMac(asked),
    );
    const answer = await tend.call("computer.click", {
      window: 7,
      element: "s00000001:1",
    });
    expect(answer).toMatchObject({
      refusal: {
        why: 'Background input refused: the window did not take the keyboard. It has no option "my_file".',
      },
    });
  });

  test.each([
    [
      "scroll",
      { direction: "down", notches: 3 },
      "Nothing moved: that is the end in that direction, or this app takes no scroll from behind",
    ],
    ["click", {}, "This app takes no click from behind, so nothing was done"],
  ] as const)(
    "a %s that an app takes only in front says to take over",
    async (name, more, words) => {
      const { tend } = await plays(false, (asked) =>
        asked.tool === name
          ? {
              ...text(
                "Background scroll is unavailable for this Electron/Chromium window on macOS: it drops background wheel events and keystrokes.",
                { code: "background_unavailable", effect: "refused" },
              ),
              isError: true,
            }
          : calmMac(asked),
      );
      const answer = await tend.call(`computer.${name}`, {
        window: 7,
        element: "s00000001:1",
        ...more,
      });
      const why = answer.kind === "refused" ? answer.refusal.why : "";
      expect(why).toStartWith(words);
      expect(why).toContain("computer.takeOver");
      expect(why).not.toMatch(/Electron|wheel/);
    },
  );

  test.each([
    ["context_menu_would_raise_window", "computer.menu"],
    ["popup_menu_would_raise_window", "computer.set"],
    ["windowserver_connection_invalid", "connection to macOS"],
    ["one_it_may_get_one_day", "The page is still loading"],
  ])(
    "a more exact reason than that the app is behind is kept: %s",
    async (reason, says) => {
      const { tend } = await plays(false, (asked) =>
        asked.tool === "click"
          ? {
              ...text("The page is still loading, so nothing was sent.", {
                code: "background_unavailable",
                effect: "refused",
                reason,
              }),
              isError: true,
            }
          : calmMac(asked),
      );
      const answer = await tend.call("computer.click", {
        window: 7,
        element: "s00000001:1",
      });
      const why = answer.kind === "refused" ? answer.refusal.why : "";
      expect(why).toContain(says);
      expect(why).toMatch(/nothing was (?:done|sent)/);
      expect(why).not.toContain("takes no click from behind");
    },
  );
});
