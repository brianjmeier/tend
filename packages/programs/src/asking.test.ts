import { describe, expect, test } from "bun:test";

import { answeredWith, answerRefusal, book } from "./asking";
import { askedId, nothingToPick, type Asked } from "./index";

const ONE = askedId("q-1");

const asked = (
  several: boolean,
  ownWords: "none" | "shown" | "masked",
): Asked => ({
  id: ONE,
  title: "Claude Code asks",
  questions: [
    {
      words: "Which colour?",
      options: [
        { label: "Red", description: "", recommended: true },
        { label: "Blue", description: "", recommended: false },
      ],
      several,
      ownWords,
    },
  ],
  deadlineMs: null,
});

describe("an answer is checked against the questions it answers", () => {
  test("one pick of an option, several where several may be picked, and words only where the question takes them", () => {
    const picks = (labels: readonly string[]) =>
      ({ kind: "replies", replies: [{ kind: "picked", labels }] }) as const;
    const words = (said: string) =>
      ({ kind: "replies", replies: [{ kind: "words", words: said }] }) as const;
    expect([
      answerRefusal(asked(false, "none"), picks(["Red"])),
      answerRefusal(asked(true, "none"), picks(["Red", "Blue"])),
      answerRefusal(asked(false, "shown"), words("green")),
      answerRefusal(asked(false, "masked"), { kind: "dismissed" }),
    ]).toEqual([null, null, null, null]);
    expect([
      answerRefusal(asked(false, "none"), picks(["Red", "Blue"])),
      answerRefusal(asked(false, "none"), picks(["Green"])),
      answerRefusal(asked(false, "none"), picks([])),
      answerRefusal(asked(true, "none"), picks(["Red", "Red"])),
      answerRefusal(asked(false, "none"), words("green")),
      answerRefusal(asked(false, "shown"), words("  ")),
      answerRefusal(asked(false, "none"), { kind: "replies", replies: [] }),
      answerRefusal(
        nothingToPick(ONE, "Tend cannot show this"),
        picks(["Red"]),
      ),
    ]).toEqual([
      '"Which colour?" takes one option, not 2',
      '"Green" is not an option of "Which colour?": pick Red, Blue',
      '"Which colour?" takes one of its options',
      '"Which colour?" was given the same option twice',
      '"Which colour?" takes one of its options, not your own words',
      '"Which colour?" takes words, and none were given',
      "it asks 1 question, so it takes 1 reply, not 0",
      "this question cannot be shown, so it can only be dismissed",
    ]);
  });
});

describe("the open questions an adapter holds", () => {
  test("an answer is spelled once and the question leaves; a second answer, or one to an id never raised, is refused in words", async () => {
    const asks = book<string>();
    const written: string[] = [];
    const write = async (frames: readonly string[]): Promise<boolean> => {
      written.push(...frames);
      return true;
    };
    const spell = () => ({ kind: "spoken", frames: ["answered"] }) as const;
    expect(asks.raise(asked(false, "none"), "kept")).toEqual({
      kind: "asked",
      asked: asked(false, "none"),
    });
    const first = await answeredWith(
      "Claude Code",
      asks,
      ONE,
      { kind: "dismissed" },
      spell,
      write,
    );
    const again = await answeredWith(
      "Claude Code",
      asks,
      ONE,
      { kind: "dismissed" },
      spell,
      write,
    );
    const never = await answeredWith(
      "Claude Code",
      asks,
      askedId("q-9"),
      { kind: "dismissed" },
      spell,
      write,
    );
    expect([first, again, never, written]).toEqual([
      { kind: "taken" },
      {
        kind: "not-waiting",
        why: "Claude Code no longer waits on the question q-1",
      },
      {
        kind: "not-waiting",
        why: "Claude Code no longer waits on the question q-9",
      },
      ["answered"],
    ]);
  });

  test("taking every open question back says so once for each, and a refused spelling leaves the question open", async () => {
    const asks = book<string>();
    asks.raise(asked(false, "none"), "kept");
    asks.raise({ ...asked(false, "none"), id: askedId("q-2") }, "kept");
    const refused = await answeredWith(
      "Pi",
      asks,
      ONE,
      { kind: "dismissed" },
      () => ({ kind: "refused", why: "Pi's dialog takes one option" }),
      async () => true,
    );
    expect(refused).toEqual({
      kind: "refused",
      why: "Pi's dialog takes one option",
    });
    expect(asks.backAll("turn-ended")).toEqual([
      { kind: "ask-taken-back", id: ONE, because: "turn-ended" },
      { kind: "ask-taken-back", id: askedId("q-2"), because: "turn-ended" },
    ]);
    expect([asks.backAll("exited"), asks.back(ONE, "program")]).toEqual([
      [],
      [],
    ]);
  });
});
