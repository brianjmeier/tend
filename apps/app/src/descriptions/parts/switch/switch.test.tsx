import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent } from "@testing-library/react";

import type { Done, Pressed } from "../../description";
import { drawnPressing } from "../../../../test-support/descriptions/seen";

afterEach(cleanup);

const told = (): {
  readonly heard: [string, Done][];
  readonly onDo: (pressed: Pressed) => void;
} => {
  const heard: [string, Done][] = [];
  return { heard, onDo: ({ what, done }) => heard.push([what, done]) };
};

test("a Switch says whether it is on, and flipping it hands on the other side", () => {
  const { heard, onDo } = told();
  const view = drawnPressing(
    'root = Stack("stack", [Switch("Starts work by itself", true, @Do("auto"))])',
    onDo,
  );
  const flip = view.getByRole("switch", { name: "Starts work by itself" });
  expect(flip.getAttribute("aria-checked")).toBe("true");
  fireEvent.click(flip);
  expect(heard).toEqual([["auto", { kind: "set", value: false }]]);
  expect(flip.getAttribute("aria-checked")).toBe("false");
});

test("a Switch is described by the whole sentence its Tendy is told when it is flipped", () => {
  const view = drawnPressing(
    'root = Stack("stack", [Switch("Starts work by itself", true, @Do("Start work by yourself, or wait to be asked, as the person set."))])',
    () => {},
  );
  expect(
    view.getByRole("group", {
      name: "Starts work by itself",
      description:
        "Start work by yourself, or wait to be asked, as the person set.",
    }),
  ).toBeTruthy();
  expect(
    view.getByRole("switch", { name: "Starts work by itself" }),
  ).toBeTruthy();
});
