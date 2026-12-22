import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, render, within } from "@testing-library/react";

import { Confirm } from "./confirm";

afterEach(cleanup);

test("a confirm pressed inside a zoomed board covers the window, not the board that scales it", () => {
  const view = render(
    <div data-board="" style={{ transform: "scale(0.33)" }}>
      <Confirm
        title="Clear Linden's question?"
        verb="Clear"
        icon="x"
        press="primary"
        onConfirm={() => {}}
        onCancel={() => {}}
      >
        It closes without an answer.
      </Confirm>
    </div>,
  );
  const asked = view.getByRole("alertdialog", {
    name: "Clear Linden's question?",
  });
  expect(asked.closest("[data-board]")).toBeNull();
});

test("Tab in a confirm over another dialog stays in the confirm, not the dialog beneath", () => {
  const view = render(
    <Confirm
      title="Move Rowan into Home?"
      verb="Move"
      icon="check"
      press="primary"
      onConfirm={() => {}}
      onCancel={() => {}}
    >
      <Confirm
        title="Clear Linden's question?"
        verb="Clear"
        icon="x"
        press="primary"
        onConfirm={() => {}}
        onCancel={() => {}}
      >
        It closes without an answer.
      </Confirm>
    </Confirm>,
  );
  const cancel = within(
    view.getByRole("alertdialog", { name: "Clear Linden's question?" }),
  ).getByRole("button", { name: "Cancel" });
  cancel.focus();
  fireEvent.keyDown(cancel, { key: "Tab" });
  expect(document.activeElement === cancel).toBe(true);
});

test("a confirm closing with no press to go back to hands focus to the dialog beneath, on a press it can hold", () => {
  const beneath = (inner: boolean) => (
    <Confirm
      title="Move Rowan into Home?"
      verb="Move"
      icon="check"
      press="primary"
      onConfirm={() => {}}
      onCancel={() => {}}
    >
      {inner ? (
        <Confirm
          title="Clear Linden's question?"
          verb="Clear"
          icon="x"
          press="primary"
          onConfirm={() => {}}
          onCancel={() => {}}
        >
          It closes without an answer.
        </Confirm>
      ) : null}
    </Confirm>
  );
  const view = render(beneath(false));
  (document.activeElement as HTMLElement).blur();
  view.rerender(beneath(true));
  view.rerender(beneath(false));
  expect(document.activeElement?.textContent).toBe("Cancel");
});
