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

/** Sets a value in a field that reads so afterwards, reading by reading, or as null when it cannot be read. */
const sets = async (
  readings: readonly (string | null)[],
  value = VALUE,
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
    return readings[Math.min(read, readings.length) - 1]!;
  });
  const tend = g.wear("driver");
  allows(g, tend, ["Notes"]);
  await tend.call("computer.look", { window: 7 });
  meanwhile({ mac, g });
  let answer: Answer | null = null;
  void tend
    .call("computer.set", { ...field, value })
    .then((one) => (answer = one));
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

  test("a field that cannot be read leaves it open, and says so", async () => {
    const { kind, words } = await sets([null]);
    expect(kind).toBe("done");
    expect(words).toContain("not known whether the field holds it");
    expect(words).not.toContain("did not go in");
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
