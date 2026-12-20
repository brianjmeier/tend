import { expect, test } from "bun:test";

import { decodedOr } from "./decode";
import { gardenPress } from "./described";

const PRESSED = { kind: "pressed" } as const;

test("a press in a garden names the Tendy, the word of the control pressed, the whole sentence and whether it was pressed or set; one without the word, or without saying which, is not a press", () => {
  const sentence = `${"Read every migration first, ".repeat(40)}then run the one that drops the legacy columns.`;
  expect(
    decodedOr(
      gardenPress,
      {
        tendy: "t-ash",
        word: "Let it go ahead",
        what: sentence,
        done: PRESSED,
      },
      null,
    ),
  ).toEqual({
    tendy: "t-ash" as never,
    word: "Let it go ahead",
    what: sentence,
    done: PRESSED,
  });
  expect(
    decodedOr(
      gardenPress,
      { tendy: "t-ash", what: sentence, done: PRESSED },
      null,
    ),
  ).toBeNull();
  expect(
    decodedOr(
      gardenPress,
      { tendy: "t-ash", word: "Let it go ahead", what: sentence },
      null,
    ),
  ).toBeNull();
});

test("a set carries words, a whole or broken number, on or off, or a list of words, and no press sets a secret; anything else is not a press", () => {
  const press = (done: unknown) =>
    decodedOr(
      gardenPress,
      { tendy: "t-ash", word: "Table", what: "Use this table.", done },
      null,
    )?.done ?? null;
  const values = ["charges", "", 3, 2.5, true, ["Thistle", "Moss"], []];
  expect(values.map((value) => press({ kind: "set", value }))).toEqual(
    values.map((value) => ({ kind: "set", value })),
  );
  expect([
    press({ kind: "set secret" }),
    press({ kind: "set secret", value: "sk-live" }),
    press({ kind: "set" }),
    press({ kind: "set", value: { a: 1 } }),
    press({ kind: "set", value: [1, 2] }),
    press({ kind: "set", value: null }),
    press({ kind: "set", value: Number.NaN }),
  ]).toEqual([null, null, null, null, null, null, null]);
});
