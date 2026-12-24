import "../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  within,
} from "@testing-library/react";

import { Timed } from "../../test-support/descriptions/seen";
import { KeyboardSection } from "../settings/keyboard-section";
import { keptOverlay, type OverlayChoice } from "./switch";

afterEach(cleanup);

const CONTROL_OPTION_SPACE = {
  modifiers: ["Control", "Option"],
  key: "Space",
} as const;

const switched = async (kept: OverlayChoice, shellSays: string | null) => {
  const written: OverlayChoice[] = [];
  const applied: OverlayChoice[] = [];
  const overlay = await keptOverlay({
    read: async () => ({ ...kept, outOfCaptures: false }),
    write: async (choice) => {
      written.push(choice);
      return null;
    },
    set: async (choice) => {
      applied.push(choice);
      return choice.on ? shellSays : null;
    },
    onShown: () => {},
  });
  const view = render(
    <Timed>
      <KeyboardSection overlay={overlay} />
    </Timed>,
  );
  const part = within(
    view.getByRole("region", { name: "Home's Tendy over your other windows" }),
  );
  return { overlay, written, applied, part };
};

const printedKeys = (part: ReturnType<typeof within>): readonly string[] =>
  part
    .getAllByTestId("overlay-key")
    .map((key: HTMLElement) => key.textContent ?? "");

describe("Settings, Keyboard holds Home's Tendy over your other windows on the Mac", () => {
  test("its switch turns it on and off through the daemon and the shell", async () => {
    const { written, applied, part } = await switched(
      { on: false, keys: CONTROL_OPTION_SPACE },
      null,
    );
    const flip = part.getByRole("switch", {
      name: "Home's Tendy over your other windows",
    });
    expect(flip.getAttribute("aria-checked")).toBe("false");
    await act(async () => void fireEvent.click(flip));
    expect([
      written,
      applied.at(-1),
      flip.getAttribute("aria-checked"),
    ]).toEqual([
      [{ on: true, keys: CONTROL_OPTION_SPACE }],
      { on: true, keys: CONTROL_OPTION_SPACE },
      "true",
    ]);
  });

  test("it shows the keys as the Mac marks them, and a press of Change takes the next combination pressed, with no names typed", async () => {
    const { written, part } = await switched(
      { on: true, keys: CONTROL_OPTION_SPACE },
      null,
    );
    expect(printedKeys(part)).toEqual(["⌃", "⌥", "Space"]);
    await act(
      async () =>
        void fireEvent.click(
          part.getByRole("button", { name: "Change the keys" }),
        ),
    );
    expect(part.getByText("Press the new keys")).toBeTruthy();
    await act(
      async () =>
        void fireEvent.keyDown(window, {
          code: "ShiftLeft",
          key: "Shift",
          shiftKey: true,
        }),
    );
    expect(written).toEqual([]);
    await act(
      async () =>
        void fireEvent.keyDown(window, {
          code: "KeyK",
          key: "K",
          shiftKey: true,
          metaKey: true,
        }),
    );
    expect([written, printedKeys(part)]).toEqual([
      [{ on: true, keys: { modifiers: ["Shift", "Command"], key: "KeyK" } }],
      ["⇧", "⌘", "K"],
    ]);
  });

  test("Escape, or Keep these, leaves the keys as they were", async () => {
    const { written, part } = await switched(
      { on: true, keys: CONTROL_OPTION_SPACE },
      null,
    );
    await act(
      async () =>
        void fireEvent.click(
          part.getByRole("button", { name: "Change the keys" }),
        ),
    );
    await act(
      async () =>
        void fireEvent.keyDown(window, { code: "Escape", key: "Escape" }),
    );
    await act(
      async () =>
        void fireEvent.click(
          part.getByRole("button", { name: "Change the keys" }),
        ),
    );
    await act(
      async () =>
        void fireEvent.click(part.getByRole("button", { name: "Keep these" })),
    );
    expect([
      written,
      printedKeys(part),
      part.queryByText("Press the new keys"),
    ]).toEqual([[], ["⌃", "⌥", "Space"], null]);
  });

  test("it says only what it knows: the keys are set, and if nothing happens another app may hold them", async () => {
    const { part } = await switched(
      { on: true, keys: CONTROL_OPTION_SPACE },
      null,
    );
    expect(
      part.getByText(
        "If nothing happens when you press them, another app may hold them: change them here.",
      ),
    ).toBeTruthy();
  });

  test("when the shell refuses the keys its words are shown", async () => {
    const { part } = await switched(
      { on: false, keys: CONTROL_OPTION_SPACE },
      "Tend could not take those keys",
    );
    await act(
      async () =>
        void fireEvent.click(
          part.getByRole("switch", {
            name: "Home's Tendy over your other windows",
          }),
        ),
    );
    expect(part.getByRole("alert").textContent).toBe(
      "Tend could not take those keys",
    );
  });

  test("keys the shell would not take when Tend started are said here, whole, not swallowed", async () => {
    const { part } = await switched(
      { on: true, keys: CONTROL_OPTION_SPACE },
      "Tend could not take those keys: HotKey already registered",
    );
    expect(part.getByRole("alert").textContent).toBe(
      "Tend could not take those keys: HotKey already registered",
    );
  });

  test("off the Mac there is nothing of it", () => {
    const view = render(<KeyboardSection overlay={null} />);
    expect(
      view.queryByRole("region", {
        name: "Home's Tendy over your other windows",
      }),
    ).toBeNull();
  });
});
