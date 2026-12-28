import { describe, expect, test } from "bun:test";
import { isRecord, type Answer, type Json } from "tend";
import { garden, type Garden } from "tend/testing";
import {
  allows,
  calmMac,
  inTime,
  personsSettings,
  playMac,
  role,
  text,
  type Answers,
  type HelpersKeyboard,
} from "./fixtures";
import computer from "./index";

/** A field of a window, by what its app says of it. */
type Field = {
  role: string;
  name: string;
  isSecure: boolean;
  value: string;
};
const town = (): Field => ({
  role: "AXTextField",
  name: "Town",
  isSecure: false,
  value: "",
});
const NEXT = "Street";
const WORDS = "Porto by the sea, second floor";
const WRITERS = ["set_value", "type_text", "press_key", "hotkey"];
/** Each way to write into a field by its row, and what stands there after it. */
const ACTS = {
  "computer.set": {
    call: "computer.set",
    input: { value: WORDS },
    held: WORDS,
  },
  "computer.type": {
    call: "computer.type",
    input: { text: WORDS },
    held: WORDS,
  },
  "computer.key": { call: "computer.key", input: { keys: ["a"] }, held: "a" },
  "computer.key with a shortcut": {
    call: "computer.key",
    input: { keys: ["command", "a"] },
    held: "cmd+a",
  },
} as const;
type Act = keyof typeof ACTS;

/**
 * A window with a field, whose driver writes into the very field a look read. What the window calls that field, and
 * which one stands in its place, can change in between, and the helper says so.
 */
const page = async (
  first: Field,
  front = false,
  /** Its names in a look, where it has more than one. */
  names: { readonly [name: string]: string } = {},
  isInPage = true,
) => {
  /** The one a look read last, which the driver keeps. */
  let read = first;
  let there = first;
  let isMoved = false;
  let isUnread = false;
  const next: Field = { ...town(), name: NEXT };
  /** After how many keys the window's cursor is in the next field. */
  let goesOnAfter = Number.POSITIVE_INFINITY;
  let onceWritten = (): void => {};
  let whilePanelIsRead = (): void => {};
  const written = (words: string): void => {
    if (first.role !== "AXPopUpButton") read.value += words;
    else
      for (const [at, letter] of [...words].entries())
        (at < goesOnAfter ? read : next).value += letter;
  };
  const answers: Answers = (asked) => {
    const { tool, input } = asked;
    if (String(input.session).endsWith("-panel")) {
      whilePanelIsRead();
      return calmMac(asked);
    }
    if (tool === "get_window_state" && input.since === undefined) {
      read = there;
      return text("read", {
        snapshot_id: "s00000001",
        screenshot_width: 1280,
        screenshot_height: 800,
        window_bounds: { x: 100, y: 50, width: 640, height: 400 },
        tree_markdown: `- [1] ${there.role} "${there.name}"`,
        elements: [
          {
            element_token: "s00000001:1",
            role: there.role,
            title: there.name,
            ...names,
            in_web_content: isInPage,
            ...(there.isSecure ? { subrole: "AXSecureTextField" } : {}),
            frame: { x: 200, y: 100, w: 40, h: 20 },
          },
        ],
      });
    }
    if (!WRITERS.includes(tool)) return calmMac(asked);
    if (read !== there)
      return { ...text("That element is gone."), isError: true };
    written(
      String(
        input.value ??
          input.text ??
          input.key ??
          (input.keys as readonly string[]).join("+"),
      ),
    );
    onceWritten();
    return text("Written.", { verified: true, route: "accessibility" });
  };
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
  mac.now({ front });
  const asked: Json[] = [];
  mac.fieldIs((looked, isBegun) => {
    asked.push(looked);
    // Once a text has begun, the field itself counts and not its place.
    if (isMoved && !isBegun) return "changed";
    if (there.isSecure) return "secure";
    if (isUnread) return "unread";
    if (looked.role !== there.role) return "changed";
    return looked.name === there.name ? "same" : "renamed";
  });
  const tend = g.wear("driver");
  allows(g, tend, ["Notes"]);
  await tend.call("computer.look", { window: 7 });
  const field = { window: 7, element: "s00000001:1" };
  /** What the helper was asked that brings the window to the front. */
  const raises = () =>
    mac.questions.filter((one) => isRecord(one) && one.raise === true);
  return {
    /** What the page does with the same field. */
    becomes: (now: Partial<Field>) => void Object.assign(there, now),
    /** The field stands at another place now. */
    moves: () => {
      isMoved = true;
    },
    /** The helper cannot read what stands there. */
    cannotBeRead: () => {
      isUnread = true;
    },
    /** Another field stands where that one was. */
    replaced: (by: Field) => {
      there = by;
    },
    goesOn: (after: number) => {
      goesOnAfter = after;
    },
    /** What the page does each time something was written. */
    onceWritten: (then: () => void) => {
      onceWritten = then;
    },
    /** The Mac cannot tell whether a panel is up, so the driver reads the window for one, and the page does this meanwhile. */
    whilePanelIsRead: (then: () => void) => {
      mac.now({ panel: "unsure" });
      whilePanelIsRead = then;
    },
    look: () => tend.call("computer.look", { window: 7 }),
    act: (act: Act) =>
      tend.call(ACTS[act].call, { ...field, ...ACTS[act].input } as Json),
    uses: (call: string, input: { readonly [name: string]: Json }) =>
      inTime(g, tend.call(call, input)),
    /** What stands in any field of the window. */
    held: () => ({ [there.name]: there.value, [NEXT]: next.value }),
    writes: () => mac.asked.filter(({ tool }) => WRITERS.includes(tool)),
    /** How often the driver was given one of its tools. */
    sent: (tool: string) => mac.asked.filter((one) => one.tool === tool).length,
    /** What comes of giving the field the keyboard of its page, and what the page does meanwhile. */
    keyboard: (is: HelpersKeyboard, meanwhile = (): void => {}) =>
      mac.keyboardIs(() => {
        meanwhile();
        return is;
      }),
    /** Its app gives a field the keyboard only once its window was brought to the front. */
    needsFront: (onceThere = (): void => {}) =>
      mac.keyboardIs(() => {
        if (raises().length === 0) return "front";
        onceThere();
        return "has";
      }),
    /** The person types there, or a password is typed somewhere. */
    now: mac.now,
    chat: g.chat,
    /** The person takes every app off the list of what a Tendy may use. */
    closes: () => g.choose("overlay.allowed", []),
    takesOver: () =>
      tend.call("computer.takeOver", { why: "filling in a form" }),
    raises,
    /** The fields that were given the keyboard of their page. */
    givenKeyboard: () => mac.given,
    /** What the helper was asked about a field before anything was written into it. */
    fieldQuestions: () =>
      mac.questions.filter(
        (one) => isRecord(one) && one.field !== undefined && one.reads !== true,
      ),
    /** What the helper was asked about the field. */
    asked,
  };
};
const why = (answer: Answer): string =>
  answer.kind === "refused" ? answer.refusal.why : "";
const needsTakingOver = (answer: Answer): void => {
  expect(why(answer)).toContain("only once you have taken over");
  expect(why(answer)).toContain("nothing was done");
  expect(why(answer)).toContain("computer.takeOver");
  expect(why(answer)).toContain("leave it to the person");
};

describe.each(Object.keys(ACTS) as Act[])("before %s", (act) => {
  const { held } = ACTS[act];

  test("the field is held against its row in the look, by kind, name and place", async () => {
    const window = await page(town());
    expect((await window.act(act)).kind).toBe("done");
    expect(window.held()).toMatchObject({ Town: held });
    // Its middle, from the corner of the window.
    expect(window.asked[0]).toEqual({
      role: "AXTextField",
      name: "Town",
      x: 120,
      y: 60,
    });
  });

  test("it goes by its title, else by its description, else by its placeholder", async () => {
    const title = "Town";
    const description = "Where you live";
    const placeholder = "Such as Porto";
    for (const [names, name] of [
      [{ title, description, placeholder }, title],
      [{ title: "", description, placeholder }, description],
      [{ title: " ", description: "", placeholder }, placeholder],
      [{ title: "" }, ""],
    ] as const) {
      const window = await page({ ...town(), name }, false, names);
      expect((await window.act(act)).kind).toBe("done");
      expect(window.asked[0]).toMatchObject({ name });
    }
  });

  test.each<readonly [string, Partial<Field>]>([
    ["another name", { name: "County" }],
    ["another kind", { role: "AXComboBox" }],
    ["no name any more", { name: "" }],
  ])(
    "one with %s is not written into, until it is looked at again",
    async (_what, now) => {
      const window = await page(town());
      window.becomes(now);
      const answer = await window.act(act);
      expect(why(answer)).toContain("changed or went away since your look");
      expect(why(answer)).toContain("Look again");
      expect(window.writes()).toEqual([]);

      await window.look();
      expect((await window.act(act)).kind).toBe("done");
      expect(window.held()).toMatchObject({ [now.name ?? "Town"]: held });
    },
  );

  test("one that takes a password now is the person's to fill in, whatever its name", async () => {
    for (const name of ["Town", "Password"]) {
      const window = await page(town());
      window.becomes({ isSecure: true, name });
      expect(why(await window.act(act))).toContain("That is a password field");
      expect(window.writes()).toEqual([]);
    }
  });

  test("the app is the person's to type in while it is in front, until the Tendy has taken over", async () => {
    const window = await page(town(), true);
    window.now({ persons: true });
    needsTakingOver(await window.act(act));
    expect(window.writes()).toEqual([]);

    await window.takesOver();
    expect((await window.act(act)).kind).toBe("done");
    expect(window.held()).toMatchObject({ Town: held });
  });

  test("nothing goes in while a password is typed somewhere, also after taking over", async () => {
    const window = await page(town(), true);
    window.now({ secure: "on" });
    for (const isOver of [false, true]) {
      if (isOver) await window.takesOver();
      const words = why(await window.act(act));
      expect(words).toContain("secure keyboard entry on");
      expect(words).toContain("nothing goes into any field");
      expect(window.writes()).toEqual([]);
      // Elsewhere a click could take the person out of the password they type.
      expect(words.includes("computer.click")).toBe(isOver);
    }
  });

  test("what cannot be read is not written into, and the Tendy hears so", async () => {
    const window = await page(town());
    window.cannotBeRead();
    const words = why(await window.act(act));
    expect(words).toContain("could not read what stands at that place");
    expect(words).toContain("into view with computer.scroll");
    expect(words).toContain("leave it to the person");
    expect(window.writes()).toEqual([]);
  });

  test("it is read again after the window was read for a panel", async () => {
    const window = await page(town());
    let readings = 0;
    window.whilePanelIsRead(() => {
      readings += 1;
      // The first is before the Tendy may use the app at all.
      if (readings === 2) window.becomes({ name: "County" });
    });
    expect(why(await window.act(act))).toContain("went away since your look");
    expect(window.writes()).toEqual([]);
  });

  test("a field drawn anew at its place is written as before", async () => {
    const window = await page(town());
    window.replaced(town());
    await window.act(act);
    expect(window.writes()).toHaveLength(1);
  });
});

describe("a text that goes in piece by piece", () => {
  test("ends where its field takes a password, and the Tendy hears how far it came", async () => {
    const window = await page(town());
    window.onceWritten(() => window.becomes({ isSecure: true }));
    const answer = await window.act("computer.type");
    expect(window.held()).toMatchObject({ Town: WORDS.slice(0, 1) });
    expect(why(answer)).toContain("That is a password field");
    expect(why(answer)).toContain("The first 1 of 30 characters were sent.");
  });

  test("ends where the person goes into its app, and the Tendy hears how far it came", async () => {
    const window = await page(town());
    window.onceWritten(() => window.now({ persons: true }));
    const answer = await window.act("computer.type");
    expect(window.held()).toMatchObject({ Town: WORDS.slice(0, 1) });
    expect(why(answer)).toContain("computer.takeOver");
    expect(why(answer)).toContain("The first 1 of 30 characters were sent.");
  });

  test("goes on in its field where the page moves it, such as by scrolling to it", async () => {
    const window = await page(town());
    window.onceWritten(() => window.moves());
    expect((await window.act("computer.type")).kind).toBe("done");
    expect(window.held()).toMatchObject({ Town: WORDS });
  });

  test("ends where the field takes a password at its new place", async () => {
    const window = await page(town());
    window.onceWritten(() => {
      window.moves();
      window.becomes({ isSecure: true });
    });
    const answer = await window.act("computer.type");
    expect(window.held()).toMatchObject({ Town: WORDS.slice(0, 1) });
    expect(why(answer)).toContain("That is a password field");
    expect(why(answer)).toContain("The first 1 of 30 characters were sent.");
  });

  test("does not begin in a field that moved since the look", async () => {
    const window = await page(town());
    window.moves();
    expect(why(await window.act("computer.type"))).toContain(
      "went away since your look",
    );
    expect(window.writes()).toEqual([]);
  });

  test.each<readonly [string, Partial<Field> | null, string]>([
    ["is of another kind", { role: "AXGroup" }, "went away since your look"],
    ["cannot be read", null, "could not read what stands at that place"],
  ])("ends where its field %s", async (_what, now, says) => {
    const window = await page(town());
    window.onceWritten(() =>
      now === null ? window.cannotBeRead() : window.becomes(now),
    );
    const answer = await window.act("computer.type");
    expect(window.writes()).toHaveLength(1);
    expect(why(answer)).toContain(says);
    expect(why(answer)).toContain("The first 1 of 30 characters were sent.");
  });

  test("arrives whole in a field that counts its letters in its name", async () => {
    const window = await page(town());
    window.onceWritten(() => window.becomes({ name: "Town, 16 of 40" }));
    expect((await window.act("computer.type")).kind).toBe("done");
    expect(window.held()).toMatchObject({ "Town, 16 of 40": WORDS });
  });
});

describe("a dropdown of a web page", () => {
  const dropdown = (): Field => ({ ...town(), role: "AXPopUpButton" });

  test("is chosen from by its name only while its app is in front", async () => {
    const window = await page(dropdown());
    window.goesOn(3);
    const answer = await window.act("computer.set");
    expect(window.held()).toEqual({ Town: "", [NEXT]: "" });
    expect(why(answer)).toContain("computer.takeOver");
    expect(why(answer)).toContain("nothing was done");
  });

  test("takes an option there, where the driver uses its menu", async () => {
    const window = await page(dropdown(), true);
    expect((await window.act("computer.set")).kind).toBe("done");
    expect(window.held()).toMatchObject({ Town: WORDS });
  });

  test("takes a single key from behind", async () => {
    const window = await page(dropdown());
    expect((await window.act("computer.key")).kind).toBe("done");
    expect(window.held()).toMatchObject({ Town: "a" });
  });

  test("is held against the look as well", async () => {
    const window = await page(dropdown(), true);
    window.becomes({ name: "Country" });
    expect(why(await window.act("computer.set"))).toContain(
      "changed or went away since your look",
    );
    expect(window.writes()).toEqual([]);
  });
});

describe("a field of a web page", () => {
  test("is given the keyboard of its page before its value is set, whatever kind it is", async () => {
    for (const role of [
      "AXTextField",
      "AXTextArea",
      "AXComboBox",
      "AXIncrementor",
      "AXDateField",
      "AXGroup",
    ]) {
      const window = await page({ ...town(), role });
      let writesBefore = -1;
      window.keyboard("has", () => {
        writesBefore = window.writes().length;
      });
      expect((await window.act("computer.set")).kind).toBe("done");
      expect(writesBefore).toBe(0);
      expect(window.givenKeyboard()).toEqual([
        { role, name: "Town", x: 120, y: 60 },
      ]);
      expect(window.held()).toMatchObject({ Town: WORDS });
      expect(window.fieldQuestions()).toHaveLength(1);
    }
  });

  test("is given no keyboard once the person closed its app to the Tendy, also while a panel is looked for", async () => {
    const window = await page(town());
    let readings = 0;
    window.whilePanelIsRead(() => {
      readings += 1;
      // The first is before the Tendy may use the app at all.
      if (readings === 2) window.closes();
    });
    expect((await window.act("computer.set")).kind).toBe("refused");
    expect(readings).toBe(2);
    expect(window.givenKeyboard()).toEqual([]);
    expect(window.writes()).toEqual([]);
  });

  test("is not written into when it does not take the keyboard, and the Tendy hears what to do", async () => {
    const window = await page(town());
    window.keyboard("none");
    const answer = await window.act("computer.set");
    expect(why(answer)).toContain("did not take the keyboard");
    expect(why(answer)).toContain("nothing was done");
    expect(why(answer)).toContain("computer.click");
    expect(window.writes()).toEqual([]);
  });

  test("is set only after taking over where its app has to be in front for it", async () => {
    const window = await page(town(), true);
    window.needsFront();
    needsTakingOver(await window.act("computer.set"));
    expect(window.writes()).toEqual([]);
    expect(window.raises()).toEqual([]);

    await window.takesOver();
    expect((await window.act("computer.set")).kind).toBe("done");
    expect(window.held()).toMatchObject({ Town: WORDS });
    expect(window.raises()).toHaveLength(1);
  });

  test("is not given the keyboard once the person goes into its window, or types a password, meanwhile", async () => {
    for (const [now, words] of [
      [{ persons: true }, "only once you have taken over"],
      [{ secure: "on" }, "secure keyboard entry on"],
    ] as const) {
      const window = await page(town());
      window.keyboard("has", () => window.now(now));
      expect(why(await window.act("computer.set"))).toContain(words);
      expect(window.writes()).toEqual([]);
    }
  });

  test("is set also when its own page has a password field ready once it comes to the front", async () => {
    const window = await page(town(), true);
    window.needsFront(() => window.now({ secure: "on" }));
    await window.takesOver();
    expect((await window.act("computer.set")).kind).toBe("done");
    expect(window.held()).toMatchObject({ Town: WORDS });
  });

  test("a Tendy that has taken over is not told to do so when the window does not stay in front", async () => {
    const window = await page(town(), true);
    window.keyboard("front");
    await window.takesOver();
    const answer = await window.act("computer.set");
    expect(answer.kind).toBe("refused");
    expect(why(answer)).not.toContain("computer.takeOver");
    expect(window.writes()).toEqual([]);
  });

  test("is held against the look once more while it is given the keyboard", async () => {
    for (const [now, words] of [
      [{ name: "County" }, "changed or went away since your look"],
      [{ isSecure: true }, "That is a password field"],
    ] as const) {
      const window = await page(town());
      window.keyboard("has", () => window.becomes(now));
      expect(why(await window.act("computer.set"))).toContain(words);
      expect(window.writes()).toEqual([]);
    }
  });

  test("is not asked for the keyboard for a text, a key or a shortcut, which the driver gives it itself", async () => {
    for (const act of [
      "computer.type",
      "computer.key",
      "computer.key with a shortcut",
    ] as const) {
      const window = await page(town());
      expect((await window.act(act)).kind).toBe("done");
      expect(window.givenKeyboard()).toEqual([]);
    }
  });
});

test("a field outside of a page and a slider or a box to tick are set without the keyboard", async () => {
  for (const [field, isInPage] of [
    [town(), false],
    [{ ...town(), role: "AXSlider" }, true],
    [{ ...town(), role: "AXCheckBox" }, true],
  ] as const) {
    const window = await page(field, false, {}, isInPage);
    expect((await window.act("computer.set")).kind).toBe("done");
    expect(window.givenKeyboard()).toEqual([]);
  }
});

const AT = { window: 7 };
const POINT = { ...AT, x: 40, y: 40 };
/** What a Tendy does in a window beside writing into a field of it. */
const USES = [
  ["a key without a row", "computer.key", { ...AT, keys: ["a"] }, "press_key"],
  [
    "a click on a row",
    "computer.click",
    { ...AT, element: "s00000001:1" },
    "click",
  ],
  ["a click at a point", "computer.click", POINT, "click"],
  ["a double click", "computer.click", { ...POINT, count: 2 }, "click"],
  ["a right click", "computer.click", { ...POINT, button: "right" }, "click"],
  [
    "a menu",
    "computer.menu",
    { ...AT, path: ["File", "Export…"] },
    "invoke_menu",
  ],
] as const;

describe.each(USES)("%s", (_what, call, input, tool) => {
  test("stays out of the app the person uses, until the Tendy has taken over", async () => {
    const window = await page(town(), true);
    window.now({ persons: true });
    needsTakingOver(await window.uses(call, input));
    expect(window.sent(tool)).toBe(0);

    await window.takesOver();
    expect((await window.uses(call, input)).kind).toBe("done");
    expect(window.sent(tool)).toBe(1);
  });

  test("goes to a window of another app as before", async () => {
    const window = await page(town());
    expect((await window.uses(call, input)).kind).toBe("done");
    expect(window.sent(tool)).toBe(1);
    expect(window.asked).toEqual([]);
  });
});

/** What goes to an app from behind, also once the Tendy has taken over. */
const FROM_BEHIND = [
  ...USES.filter(([, call]) => call !== "computer.click"),
  ["opening the app", "computer.open", { app: "Notes" }, "launch_app"] as const,
  ...Object.entries(ACTS).map(
    ([what, { call, input }]) =>
      [
        what,
        call,
        { ...AT, element: "s00000001:1", ...input },
        {
          "computer.set": "set_value",
          "computer.type": "type_text",
          "computer.key":
            "keys" in input && input.keys.length > 1 ? "hotkey" : "press_key",
        }[call],
      ] as const,
  ),
];
describe.each(FROM_BEHIND)(
  "%s, once the Tendy has taken over and Home's chat lies over the app",
  (_what, call, input, tool) => {
    const over = async (
      keyboard: Awaited<ReturnType<Parameters<Garden["chat"]>[0]>>,
    ) => {
      const window = await page(town(), true);
      await window.takesOver();
      window.now({ persons: true, keys: "over" });
      let asks = 0;
      window.chat(() => {
        asks += 1;
        window.now({ keys: keyboard === "let-go" ? "here" : "over" });
        return keyboard;
      });
      const answer = await window.uses(
        call,
        input as { readonly [name: string]: Json },
      );
      return { window, answer, asks: () => asks };
    };

    test("waits while the person writes there", async () => {
      const { window, answer } = await over("writing");
      expect(why(answer)).toContain("writing in Tend's chat");
      expect(window.sent(tool)).toBe(0);
      expect(window.givenKeyboard()).toEqual([]);
    });

    test("goes on once the chat let the keyboard go, by how the window stands then", async () => {
      const { window, answer, asks } = await over("let-go");
      expect(answer.kind).toBe("done");
      expect(asks()).toBe(1);
      expect(window.sent(tool)).toBeGreaterThan(0);
    });

    test("waits when something else than the chat has the keyboard, such as a search of macOS", async () => {
      const { window, answer } = await over("elsewhere");
      expect(why(answer)).toContain("Something else has the keyboard");
      expect(window.sent(tool)).toBe(0);
    });
  },
);

test("a key does not follow the keyboard from the chat into a password field", async () => {
  const window = await page(town(), true);
  await window.takesOver();
  window.now({ persons: true, keys: "over" });
  window.chat(() => {
    window.now({ keys: "here", secure: "on" });
    return "let-go";
  });
  const key = await window.uses("computer.key", { ...AT, keys: ["a"] });
  expect(why(key)).toContain("secure keyboard entry on");
  expect(window.writes()).toEqual([]);
});

const IN_PASSWORD = {
  is: "moved",
  role: "AXTextField",
  name: "Password",
  isPassword: true,
} as const;
const ELSEWHERE = { ...IN_PASSWORD, name: "Street", isPassword: false };
const LETTERS = [
  ["a"],
  ["7"],
  ["space"],
  ["shift", "a"],
  ["option", "e"],
  ["option", "shift", "/"],
  ["cmd", "v"],
  ["command", "shift", "v"],
  ["ctrl", "y"],
];

describe.each([
  ["without a row", AT],
  ["on a row", { ...AT, element: "s00000001:1" }],
] as const)("a key %s", (_what, at) => {
  test("types nothing while the cursor is in a password field, one letter at a time or with shift and option", async () => {
    for (const isFront of [false, true]) {
      const window = await page(town());
      if (isFront) await window.takesOver();
      window.now({ cursor: IN_PASSWORD });
      for (const keys of LETTERS) {
        const words = why(await window.uses("computer.key", { ...at, keys }));
        expect(words).toContain("cursor is in a password field");
        expect(words).toContain("left to the person");
        expect(words).toContain("computer.click");
      }
      expect(window.writes()).toEqual([]);
    }
  });

  test("types nothing while nobody can read what has the cursor, and the Tendy hears to try again", async () => {
    const window = await page(town());
    window.now({ cursor: { is: "unread" } });
    const words = why(
      await window.uses("computer.key", { ...at, keys: ["a"] }),
    );
    expect(words).toContain("could not read which field has the cursor");
    expect(words).toContain("nothing was done");
    expect(window.writes()).toEqual([]);
  });

  test("missing or malformed cursor answers cannot authorize a key", async () => {
    const window = await page(town());
    const answers: Json[] = [
      null,
      {},
      { is: "unknown" },
      { is: "moved", isPassword: true },
    ];
    for (const cursor of answers) {
      window.now({ cursor });
      await window.uses("computer.key", { ...at, keys: ["a"] });
    }
    expect(window.writes()).toEqual([]);
  });

  test("goes through when it types nothing, and in any other field", async () => {
    const window = await page(town());
    const goes = async (keys: readonly string[]): Promise<void> => {
      const answer = await window.uses("computer.key", { ...at, keys });
      expect(answer.kind).toBe("done");
    };
    for (const cursor of [IN_PASSWORD, { is: "unread" }]) {
      window.now({ cursor });
      for (const keys of [["return"], ["tab"], ["escape"], ["command", "s"]])
        await goes(keys);
    }
    for (const cursor of [ELSEWHERE, { is: "there" }, { is: "plain" }]) {
      window.now({ cursor });
      for (const keys of LETTERS) await goes(keys);
    }
  });
});

test.each(FROM_BEHIND)(
  "%s: where macOS does not say who has the keyboard, the chat is asked first, and then it goes on",
  async (_what, call, input, tool) => {
    const window = await page(town(), true);
    await window.takesOver();
    window.now({ persons: true, keys: "unknown" });
    const givenWhenAsked: number[] = [];
    window.chat(() => {
      givenWhenAsked.push(window.givenKeyboard().length);
      return "elsewhere";
    });
    const does = () =>
      window.uses(call, input as { readonly [name: string]: Json });
    expect((await does()).kind).toBe("done");
    expect(givenWhenAsked[0]).toBe(0);

    const sent = window.sent(tool);
    window.chat(() => "writing");
    expect(why(await does())).toContain("writing in Tend's chat");
    expect(window.sent(tool)).toBe(sent);
  },
);

test.each(FROM_BEHIND.filter(([, call]) => call !== "computer.open"))(
  "%s: once the person went to the desktop, the Tendy hears to click the window first, and then it goes on",
  async (_what, call, input, tool) => {
    const window = await page(town(), true);
    await window.takesOver();
    window.now({ persons: true, keys: "away" });
    const does = () =>
      window.uses(call, input as { readonly [name: string]: Json });
    // Tend's own window can be in front as well, with the chat over it.
    window.chat(() => "writing");
    expect(why(await does())).toContain("writing in Tend's chat");
    window.chat(() => "elsewhere");
    const words = why(await does());
    expect(words).toContain("Click its window with computer.click");
    expect(words).toContain("nothing was sent");
    expect(words).not.toContain("Wait until");
    expect(window.sent(tool)).toBe(0);

    expect((await window.uses("computer.click", POINT)).kind).toBe("done");
    expect(window.raises()).not.toEqual([]);
    window.now({ keys: "here" });
    expect((await does()).kind).toBe("done");
  },
);

test("a click after taking over waits as well while something else has the keyboard, and brings no window forward", async () => {
  for (const [keyboard, words] of [
    ["elsewhere", "Something else has the keyboard"],
    ["writing", "writing in Tend's chat"],
  ] as const) {
    const window = await page(town(), true);
    await window.takesOver();
    // Whichever app is beneath it.
    for (const persons of [true, false]) {
      window.now({ persons, keys: "over" });
      window.chat(() => keyboard);
      expect(why(await window.uses("computer.click", POINT))).toContain(words);
    }
    expect(window.raises()).toEqual([]);
    expect(window.sent("click")).toBe(0);
  }
});

test("a click asks the chat too while the person is in another app, and brings its window forward only when they do not write there", async () => {
  const window = await page(town(), true);
  await window.takesOver();
  window.now({ keys: "away" });
  window.chat(() => "writing");
  expect(why(await window.uses("computer.click", POINT))).toContain(
    "writing in Tend's chat",
  );
  expect(window.raises()).toEqual([]);
  expect(window.sent("click")).toBe(0);

  window.chat(() => "elsewhere");
  expect((await window.uses("computer.click", POINT)).kind).toBe("done");
  expect(window.raises()).not.toEqual([]);
});

test("the chat is not asked while the app has the keyboard itself", async () => {
  const window = await page(town(), true);
  await window.takesOver();
  window.now({ persons: true });
  let asks = 0;
  window.chat(() => {
    asks += 1;
    return "elsewhere";
  });
  expect((await window.act("computer.set")).kind).toBe("done");
  expect(asks).toBe(0);
});

test("the app the person uses is opened again only once the Tendy has taken over, which hears how to see it instead", async () => {
  const window = await page(town(), true);
  const opens = () => window.uses("computer.open", { app: "Notes" });
  window.now({ persons: true });
  const answer = why(await opens());
  expect(answer).toContain("computer.windows");
  expect(answer).toContain("computer.takeOver");
  expect(window.sent("launch_app")).toBe(0);

  await window.takesOver();
  expect((await opens()).kind).toBe("done");
  expect(window.sent("launch_app")).toBe(1);
});

test("a window in the app the person uses can be scrolled and looked at", async () => {
  const window = await page(town());
  window.now({ persons: true });
  const down = { ...POINT, direction: "down", notches: 2 };
  expect((await window.uses("computer.scroll", down)).kind).toBe("done");
  expect((await window.look()).kind).toBe("done");
});

test("a click goes on while a password is typed somewhere", async () => {
  const window = await page(town());
  window.now({ secure: "on" });
  const click = await window.uses("computer.click", POINT);
  expect(click.kind).toBe("done");
});
