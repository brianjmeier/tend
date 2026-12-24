import { describe, expect, test } from "bun:test";
import type { Answer } from "tend";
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

const VALUE = "Porto by the sea";
const field = { window: 7, element: "s00000001:1" };

/** The calm Mac, whose element is of that kind. */
const as =
  (role: string): Answers =>
  (asked) => {
    const seen = calmMac(asked) as {
      readonly structuredContent: {
        readonly elements?: readonly object[];
      };
    };
    return asked.tool !== "get_window_state" || asked.input.since !== undefined
      ? calmMac(asked)
      : ({
          ...seen,
          structuredContent: {
            ...seen.structuredContent,
            elements: seen.structuredContent.elements!.map((one) => ({
              ...one,
              role,
            })),
          },
        } as ReturnType<typeof text>);
  };

/** Writes into a field that reads so afterwards, reading by reading, or as null when it cannot be read. */
const writes = async (
  act: readonly [call: string, input: { readonly [name: string]: string }],
  readings: readonly (string | null)[] | (() => string),
  answers: Answers = as("AXTextField"),
  meanwhile: (all: {
    readonly mac: ReturnType<typeof playMac>;
    readonly g: ReturnType<typeof garden>;
  }) => void = () => {},
) => {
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
  let read = 0;
  mac.fieldHolds(() => {
    read += 1;
    return typeof readings === "function"
      ? readings()
      : readings[Math.min(read, readings.length) - 1]!;
  });
  const tend = g.wear("driver");
  allows(g, tend, ["Notes"]);
  await tend.call("computer.look", { window: 7 });
  meanwhile({ mac, g });
  let answer: Answer | null = null;
  void tend.call(act[0], { ...field, ...act[1] }).then((one) => (answer = one));
  const began = g.clock.now();
  while (answer === null && g.clock.now() - began < 10_000) {
    for (let turn = 0; turn < 400 && answer === null; turn += 1)
      await Promise.resolve();
    if (answer === null) g.clock.advance(50);
  }
  const said = answer as Answer | null;
  return {
    kind: said?.kind,
    words:
      said?.kind === "done"
        ? String(said.done.said)
        : said?.kind === "refused"
          ? said.refusal.why
          : "",
    readings: () => read,
    took: g.clock.now() - began,
  };
};

const sets = (
  readings: readonly (string | null)[],
  value = VALUE,
  answers?: Answers,
  meanwhile?: Parameters<typeof writes>[3],
) => writes(["computer.set", { value }], readings, answers, meanwhile);

describe("after a value was set", () => {
  test("the Tendy hears that the field holds it", async () => {
    const { kind, words, took } = await sets([VALUE]);
    expect(kind).toBe("done");
    expect(words).toContain("Read back, the field holds it as you set it.");
    expect(took).toBeLessThan(100);
  });

  test.each([
    [
      "a part of it",
      "Porto by the se",
      'holds 15 characters now where you gave 16: "Porto by the se".',
    ],
    [
      "a space in place of its last letter",
      "Porto by the se ",
      'holds 16 characters now where you gave 16: "Porto by the se ".',
    ],
    ["nothing", "", "holds nothing now."],
    [
      "it written another way",
      "PORTO BY THE SEA",
      'holds 16 characters now where you gave 16: "PORTO BY THE SEA".',
    ],
  ])("the Tendy hears that it holds %s", async (_what, held, says) => {
    const { kind, words } = await sets([held]);
    expect(kind).toBe("done");
    expect(words).toContain("did not go in as you gave it");
    expect(words).toContain(says);
    expect(words).toContain("Set it again");
    expect(words).not.toContain("the field holds it as you set it");
  });

  test("one that reads right a little later is no fault", async () => {
    const { words, readings } = await sets(["", "Porto", VALUE]);
    expect(words).toContain("the field holds it as you set it");
    expect(readings()).toBe(3);
  });

  test("the reading ends within a second", async () => {
    const { took } = await sets(["Porto"]);
    expect(took).toBeLessThanOrEqual(1_000);
  });

  test("it is read where its page has moved it, such as by scrolling to it", async () => {
    const { words } = await sets([VALUE], VALUE, as("AXTextField"), ({ mac }) =>
      mac.fieldIs((_looked, isBegun) =>
        isBegun || !mac.asked.some(({ tool }) => tool === "set_value")
          ? "same"
          : "changed",
      ),
    );
    expect(words).toContain("the field holds it as you set it");
  });

  test("the driver is not asked for a panel while the field is read back, which leaves it open too", async () => {
    let looksForPanel = 0;
    let isSet = false;
    let mac: ReturnType<typeof playMac> | null = null;
    const { kind, words } = await sets(
      [VALUE],
      VALUE,
      (asked) => {
        if (asked.tool === "set_value") {
          isSet = true;
          mac!.now({ panel: "unsure" });
        }
        if (isSet && String(asked.input.session).endsWith("-panel"))
          looksForPanel += 1;
        return as("AXTextField")(asked);
      },
      (all) => {
        mac = all.mac;
      },
    );
    expect(kind).toBe("done");
    expect(words).toContain("not known whether the field holds it");
    // Its rows and the app's windows are read after it, with a look for a panel before and after each.
    expect(looksForPanel).toBe(4);
  });

  test("a field that cannot be read leaves it open, and says so", async () => {
    const { kind, words } = await sets([null]);
    expect(kind).toBe("done");
    expect(words).toContain("not known whether the field holds it");
    expect(words).not.toContain("did not go in");
  });

  test("the Tendy hears to type a number that a field takes no other way", async () => {
    const { words } = await sets([""], "12", as("AXIncrementor"));
    expect(words).toContain("Type it there with computer.type instead");
    expect(words).not.toContain("Set it again");
  });

  test("a number and the name of an option are the same however they are written", async () => {
    for (const [role, value, held] of [
      ["AXSlider", "8", "8.0"],
      ["AXSlider", "0.5", "0.50"],
      ["AXPopUpButton", " saturday", "Saturday"],
    ] as const)
      expect((await sets([held], value, as(role))).words).toContain(
        "the field holds it as you set it",
      );
    // In a text each letter counts.
    expect((await sets(["8.0"], "8")).words).toContain(
      "did not go in as you gave it",
    );
  });

  test("a long one is not repeated whole", async () => {
    const { words } = await sets(["a".repeat(1_900)], "a".repeat(2_000));
    expect(words).toContain("holds 1900 characters now where you gave 2000");
    expect(words.length).toBeLessThan(900);
  });

  test("one the driver refused is not read back", async () => {
    const { kind, readings } = await sets([VALUE], VALUE, (asked) =>
      asked.tool === "set_value"
        ? { ...text("It has no settable value."), isError: true }
        : calmMac(asked),
    );
    expect(kind).toBe("refused");
    expect(readings()).toBe(0);
  });

  test("it stays done when the person closes the app before it is read back", async () => {
    const { kind, words } = await sets(
      [VALUE],
      VALUE,
      as("AXTextField"),
      ({ mac, g }) =>
        // The first question comes before the value is set.
        mac.atQuestion(4, () => g.choose("overlay.allowed", [])),
    );
    expect(kind).toBe("done");
    expect(words).toContain("not known whether the field holds it");
  });
});

describe("after the driver stopped in the middle of a text", () => {
  const LONG = "a house by the sea with a wide door";
  /** Types it, and the driver says of one piece that so many of its letters arrived. The first reading is of the field before that. */
  const types = (
    typed: string,
    nth: number,
    delivered_chars: number,
    ...readings: readonly (string | null)[]
  ) => {
    let pieces = 0;
    return writes(["computer.type", { text: typed }], readings, (asked) => {
      if (asked.tool !== "type_text") return as("AXTextField")(asked);
      pieces += 1;
      return pieces < nth
        ? text("Typed.", { verified: true, route: "accessibility" })
        : {
            ...text("type_text incomplete: delivered some of it.", {
              code: "type_text_incomplete",
              delivered_chars,
              effect: "partial",
            }),
            isError: true,
          };
    });
  };

  test.each([
    ["a long one", LONG, 2, 3, "", "a house by the sea with", " a wide door"],
    ["a short one", VALUE, 1, 2, "", "Porto", " by the sea"],
    ["one after an o", "over there", 1, 0, "Porto", "Portoov", "er there"],
  ] as const)(
    "the Tendy hears what of %s is still missing, by the field and not by the driver's number",
    async (_what, typed, nth, counted, before, held, rest) => {
      const { kind, words } = await types(typed, nth, counted, before, held);
      expect(kind).toBe("done");
      expect(words).toContain(
        `the field took the first ${held.length - before.length} of ${typed.length} characters`,
      );
      expect(words).toContain(`Still missing is "${rest}"`);
      expect(words).not.toContain("were sent");
    },
  );

  test("the Tendy hears that all of it is there, also when that shows a little later", async () => {
    const { kind, words } = await types(LONG, 2, 3, "", "a house", LONG);
    expect(kind).toBe("done");
    expect(words).toContain("the field holds the whole text");
    expect(words).not.toContain("missing");
  });

  test("the Tendy hears what the field holds when that is something else", async () => {
    const { words } = await types(LONG, 2, 3, "", "Harbour");
    expect(words).toContain('holds 7 characters now: "Harbour"');
    expect(words).not.toContain("were sent");
  });

  test("a long one goes on while the field holds all that was sent, whatever the driver counts", async () => {
    const sent: string[] = [];
    const { kind, words } = await writes(
      ["computer.type", { text: LONG }],
      () => `Porto ${sent.join("")}`,
      (asked) => {
        if (asked.tool !== "type_text") return as("AXTextField")(asked);
        sent.push(String(asked.input.text));
        return {
          ...text("type_text incomplete: delivered some of it.", {
            code: "type_text_incomplete",
            delivered_chars: 2,
            effect: "partial",
          }),
          isError: true,
        };
      },
    );
    expect(kind).toBe("done");
    expect(sent.join("")).toBe(LONG);
    expect(words).toContain("All 35 characters were typed.");
  });

  /** Types it, and the driver counts too little in the second piece. The field shows so much of what was sent, so long after its first reading then. */
  const shows = async (held: (sent: string, ms: number) => string) => {
    let now = () => 0;
    let sent = "";
    let since: number | null = null;
    let pieces = 0;
    return writes(
      ["computer.type", { text: LONG }],
      () => {
        if (pieces < 2) return sent;
        since ??= now();
        return held(sent, now() - since);
      },
      (asked) => {
        if (asked.tool !== "type_text") return as("AXTextField")(asked);
        pieces += 1;
        sent += String(asked.input.text);
        return pieces === 2
          ? {
              ...text("type_text incomplete: delivered some of it.", {
                code: "type_text_incomplete",
                delivered_chars: 2,
                effect: "partial",
              }),
              isError: true,
            }
          : text("Typed.", { verified: true, route: "accessibility" });
      },
      ({ g }) => {
        now = () => g.clock.now();
      },
    );
  };

  test("a page that stands still for a while and then shows the rest is waited for", async () => {
    const { kind, words } = await shows((sent, ms) =>
      ms < 1_500 ? sent.slice(0, 4) : sent,
    );
    expect(kind).toBe("done");
    expect(words).toContain("All 35 characters were typed.");
  });

  test("while a page shows letter after letter with pauses, nothing is called missing", async () => {
    const { kind, words } = await shows((sent, ms) =>
      sent.slice(0, 4 + Math.floor(ms / 300)),
    );
    expect(kind).toBe("done");
    expect(words).toContain("Do not type it again yet");
    expect(words).not.toContain("Still missing");
  });

  test("the missing part is named once the field took something new and then stood still", async () => {
    const { words, took } = await shows((sent, ms) =>
      sent.slice(0, ms < 300 ? 4 : 9),
    );
    expect(words).toContain("the field took the first 9 of 35 characters");
    expect(took).toBeLessThan(1_500);
  });

  test("the field is read once for what became of a stopped text, not once more for the words", async () => {
    const { readings, took } = await types(LONG, 2, 3, "", "a house");
    // The first is from before the text, the others within one wait of 2 seconds.
    expect(readings()).toBe(22);
    expect(took).toBeLessThan(2_500);
  });

  test("a field that cannot be read leaves the driver's own number", async () => {
    const { words } = await types(LONG, 2, 3, null);
    expect(words).toContain("The first 4 of 35 characters were sent");
  });

  test("it stays refused when the field took nothing", async () => {
    const { kind } = await types("over there", 1, 0, "Porto");
    expect(kind).toBe("refused");
  });
});
