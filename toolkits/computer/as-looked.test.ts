import { describe, expect, test } from "bun:test";
import type { Answer, Json } from "tend";
import { garden } from "tend/testing";
import {
  allows,
  calmMac,
  personsSettings,
  playMac,
  role,
  text,
  type Answers,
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
) => {
  /** The one a look read last, which the driver keeps. */
  let read = first;
  let there = first;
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
            in_web_content: true,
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
    toolkits: [computer, personsSettings("")],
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
  mac.fieldIs((looked) => {
    asked.push(looked);
    if (looked.role === there.role && looked.name === there.name)
      return there.isSecure ? "secure" : "same";
    return there.isSecure ? "secure" : "changed";
  });
  const tend = g.wear("driver");
  allows(g, tend, ["Notes"]);
  await tend.call("computer.look", { window: 7 });
  const field = { window: 7, element: "s00000001:1" };
  return {
    /** What the page does with the same field. */
    becomes: (now: Partial<Field>) => void Object.assign(there, now),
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
    /** Presses a key that is meant for no row. */
    press: () => tend.call("computer.key", { window: 7, keys: ["a"] }),
    /** What stands in any field of the window. */
    held: () => ({ [there.name]: there.value, [NEXT]: next.value }),
    writes: () => mac.asked.filter(({ tool }) => WRITERS.includes(tool)),
    /** What the helper was asked about the field. */
    asked,
  };
};
const why = (answer: Answer): string =>
  answer.kind === "refused" ? answer.refusal.why : "";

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
    expect(window.held()).toMatchObject({ Town: WORDS.slice(0, 16) });
    expect(why(answer)).toContain("That is a password field");
    expect(why(answer)).toContain("The first 16 of 30 characters were sent.");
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

test("a key without a row goes to the window as before", async () => {
  const window = await page(town());
  expect((await window.press()).kind).toBe("done");
  expect(window.writes()).toHaveLength(1);
  expect(window.asked).toEqual([]);
});
