import { describe, expect, test } from "bun:test";
import { z } from "zod/v4";

import { GONE_PARTS, KIT, TENDS_OWN } from "./kit";
import { Do } from "./language";
import { actionsOf, part, shown, words, type Control } from "./part";
import { pressesIn } from "./presses";
import { said, saidShipped } from "./said";
import { goneIn, KIT_NUMBERED, signatureProblems } from "./signature";
import { GONE_WRITTEN } from "./test-support/kept-board";
import { KIT_VERSION } from "./version";

describe("the part list", () => {
  test("each part has its own name and a line saying what it is", () => {
    const names = KIT.map((part) => part.name);
    expect(new Set(names).size).toBe(names.length);
    expect(
      KIT.filter((part) => part.description.length === 0).map(
        (part) => part.name,
      ),
    ).toEqual([]);
  });

  test("no part takes the name of one that is gone, which a kept board may still name", () => {
    const names = new Set<string>(KIT.map((part) => part.name));
    expect(GONE_PARTS.filter((name) => names.has(name))).toEqual([]);
    expect([...GONE_WRITTEN].sort()).toEqual([...GONE_PARTS].sort());
  });

  test("a part that holds only some parts names parts the kit has", () => {
    const names = new Set(KIT.map((part) => part.name));
    const held = KIT.flatMap((part) =>
      Array.isArray(part.holds) ? part.holds : [],
    );
    expect(held.filter((name) => !names.has(name))).toEqual([]);
  });

  test("each part's sample is a description of that part with no problems", () => {
    expect(
      KIT.filter((part) => !part.sample.text.includes(`${part.name}(`)).map(
        (part) => part.name,
      ),
    ).toEqual([]);
    const garden = KIT.filter((part) => !TENDS_OWN.includes(part));
    expect([
      ...garden.flatMap((part) =>
        said(part.sample.text).map(
          (problem) => `${part.name}'s sample: ${problem}`,
        ),
      ),
      ...TENDS_OWN.flatMap((part) =>
        saidShipped(part.sample.text).map(
          (problem) => `${part.name}'s sample: ${problem}`,
        ),
      ),
    ]).toEqual([]);
  });

  test("every action in a part's sample is a whole sentence a Tendy could act on", () => {
    const sentence = /^[A-Z][^]* [^]*[.?!]$/;
    expect(
      KIT.flatMap((part) =>
        pressesIn(part.sample.text)
          .filter((press) => !sentence.test(press.what))
          .map((press) => `${part.name}'s sample: ${press.what}`),
      ),
    ).toEqual([]);
  });
});

describe("the kit's signatures", () => {
  test("every part's props match its signature record, and KIT_VERSION is the latest version recorded", () => {
    expect(
      signatureProblems(
        KIT.map((part) => ({
          name: part.name,
          folder: part.name.toLowerCase(),
          signed: part.signed,
          gone: goneIn(part.signed),
          now: Object.keys(part.props.shape),
          shapes: [],
          shapesNow: [],
        })),
        KIT_VERSION,
        KIT_NUMBERED,
      ),
    ).toEqual([]);
  });
});

describe("the word of each control that carries an action", () => {
  test("every part names a word for each of its actions, and for nothing else", () => {
    expect(
      KIT.filter(
        (one) =>
          JSON.stringify(Object.keys(one.controls)) !==
          JSON.stringify(actionsOf(one)),
      ).map((one) => one.name),
    ).toEqual([]);
  });

  test("a part that names a word for something that is not one of its actions is refused when the part is defined", () => {
    const named = (controls: { readonly does: Control<"label"> }) => () =>
      part({
        name: "Lamp",
        description: "A lamp.",
        props: z.object({ label: words, does: Do.ref }),
        controls,
        sample: { text: "", narrow: false },
        signed: [
          ["label", 1],
          ["does", 1],
        ],
      });
    const extra = { does: shown("Light"), label: shown("Label") };
    expect(named(extra)).toThrow(
      "Lamp names the word of each of its actions (does) and nothing else",
    );
    expect(named({ does: shown("Light") })).not.toThrow();
  });
});

describe("what a part holds", () => {
  test("a children prop not made with holdsAny or holdsOnly is refused when the part is defined", () => {
    const loose = () =>
      part({
        name: "Loose",
        description: "Holds things.",
        props: z.object({ children: z.array(z.any()) }),
        controls: {},
        sample: { text: "", narrow: false },
        signed: [["children", 1]],
      });
    expect(loose).toThrow(
      "Loose's children prop is made with holdsAny or holdsOnly",
    );
  });
});
