import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, render, within } from "@testing-library/react";
import type { ReactNode } from "react";

import { CallId } from "../../../../packages/protocol/src/index";
import type { ClearOne } from "../../../../packages/view/src/index";
import { ModalLayer } from "../kit/modal-layer";
import { useCover } from "../kit/use-overlay-focus";
import { ClearPress } from "./clear-all";

afterEach(cleanup);

const CLEAR: ClearOne = {
  act: { kind: "dismiss", ask: CallId.spelled("ask-cap") },
  word: "Clear",
  says: "Clear without answering: Linden is told you cleared it",
  asks: {
    title: "Clear Linden's question?",
    body: "It closes without an answer, and Linden is told you cleared it.",
  },
};

function Sheet({ children }: { readonly children: ReactNode }) {
  const cover = useCover("button", () => {});
  return (
    <ModalLayer over="window" dismiss={() => {}} {...cover}>
      {children}
    </ModalLayer>
  );
}

test("Tab from Clear's question on the card wraps inside the sheet that holds it", () => {
  const view = render(
    <Sheet>
      <ClearPress clear={CLEAR} run={() => {}} disabled={false} />
    </Sheet>,
  );
  const press = view.getByRole("button", { name: CLEAR.says });
  fireEvent.click(press);
  const sure = within(
    view.getByRole("group", { name: "Clear Linden's question?" }),
  ).getByRole("button", { name: "Clear" });
  sure.focus();
  fireEvent.keyDown(sure, { key: "Tab" });
  expect(document.activeElement === press).toBe(true);
});
