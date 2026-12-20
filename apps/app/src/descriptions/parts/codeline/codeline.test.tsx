import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render } from "@testing-library/react";

import { Surface } from "../../description";
import type { Words } from "../../../transcript/markdown";
import { NO_TENDY_REFS } from "../../../transcript/tendy-refs";
import {
  pressingPorts,
  Timed,
} from "../../../../test-support/descriptions/seen";
import type { Ports } from "../../description";

const withWords = (words: Words): Ports => {
  const ports = pressingPorts(() => {});
  return { ...ports, window: { ...ports.window, words } };
};

afterEach(cleanup);

const LINE =
  'root = Stack("stack", [CodeLine("bun run rollback:local", "Copy the line")])';

test("a CodeLine copies its line through the app's clipboard", async () => {
  const copied: string[] = [];
  const view = render(
    <Surface
      text={LINE}
      ports={withWords({
        open: () => {},
        copy: async (text) => void copied.push(text),
        file: async () => ({ kind: "opened" }),
        notice: () => {},
        tendies: NO_TENDY_REFS,
        machine: null,
      })}
    />,
    { wrapper: Timed },
  );
  await act(async () => {
    fireEvent.click(view.getByRole("button", { name: "Copy the line" }));
  });
  expect([copied, view.getByRole("status").textContent]).toEqual([
    ["bun run rollback:local"],
    "Copied.",
  ]);
});

test("where no clipboard is handed in, copying says the clipboard refused", async () => {
  const view = render(
    <Surface
      text={LINE}
      ports={withWords({
        open: () => {},
        copy: () =>
          Promise.reject(new Error("No clipboard is handed in here.")),
        file: async () => ({ kind: "opened" }),
        notice: () => {},
        tendies: NO_TENDY_REFS,
        machine: null,
      })}
    />,
    { wrapper: Timed },
  );
  expect(view.getByText("bun run rollback:local")).toBeTruthy();
  await act(async () => {
    fireEvent.click(view.getByRole("button", { name: "Copy the line" }));
  });
  expect(view.getByRole("alert").textContent).toBe("The clipboard refused.");
});
