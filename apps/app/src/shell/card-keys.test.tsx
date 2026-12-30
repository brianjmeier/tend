import "../../test-support/dom";

import { fileURLToPath } from "node:url";
import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";

import { pressesCardKey } from "../asks/keys";
import { PressButton } from "../kit/press-button";
import {
  CARD_KEYS,
  cardKeyPrinted,
  cardKeys,
  KEY_ROWS,
  type CardKey,
} from "./keys";

afterEach(cleanup);

const letterOf = (key: CardKey): string => cardKeyPrinted(key).slice(1);

const drawn = (key: CardKey, disabled = false) => {
  const pressed: string[] = [];
  const view = render(
    <section data-testid="card" tabIndex={-1} onKeyDown={pressesCardKey}>
      <PressButton
        look="plain"
        glyph="check"
        word="Press"
        pressedBy={key}
        disabled={disabled}
        onPress={() => void pressed.push(key)}
      />
      <input aria-label="Field" />
    </section>,
  );
  return { view, pressed, card: view.getByTestId("card") };
};

for (const key of cardKeys)
  test(`${cardKeyPrinted(key)} presses the ${key} button on its card, shows on it, and is listed once in Settings`, () => {
    const { view, pressed, card } = drawn(key);
    const letter = letterOf(key);
    const button = view.getByRole("button", { name: "Press" });
    expect([
      button.textContent,
      button.getAttribute("aria-keyshortcuts"),
      KEY_ROWS.filter((row) => row.keys.printed === cardKeyPrinted(key)).map(
        (row) => row.words,
      ),
    ]).toEqual([
      `Press${cardKeyPrinted(key)}`,
      `Shift+${letter}`,
      [CARD_KEYS[key][1]],
    ]);
    fireEvent.keyDown(card, { key: letter.toLowerCase() });
    fireEvent.keyDown(card, { key: letter, shiftKey: true, repeat: true });
    fireEvent.keyDown(card, { key: letter, shiftKey: true, metaKey: true });
    fireEvent.keyDown(view.getByLabelText("Field"), {
      key: letter,
      shiftKey: true,
    });
    expect(pressed).toEqual([]);
    fireEvent.keyDown(card, { key: letter, shiftKey: true });
    fireEvent.keyDown(button, { key: letter, shiftKey: true });
    expect(pressed).toEqual([key, key]);
  });

test("a card key presses nothing while its button is disabled", () => {
  const { pressed, card } = drawn("deleteAll", true);
  fireEvent.keyDown(card, { key: "D", shiftKey: true });
  expect(pressed).toEqual([]);
});

test("every card key is on a button somewhere in the app", async () => {
  const source = fileURLToPath(new URL("../", import.meta.url));
  const files = [...new Bun.Glob("**/*.tsx").scanSync(source)].filter(
    (file) => !file.includes(".test."),
  );
  const texts = await Promise.all(
    files.map((file) => Bun.file(source + file).text()),
  );
  expect(
    cardKeys.filter((key) => !texts.some((text) => text.includes(`"${key}"`))),
  ).toEqual([]);
});
