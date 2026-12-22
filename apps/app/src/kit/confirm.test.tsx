import { afterEach, expect, test } from "bun:test";
import { cleanup, render } from "@testing-library/react";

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
