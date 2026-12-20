import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render } from "@testing-library/react";

import {
  breakSegmentsOf,
  computedStyleOf,
  DESKTOP_LIGHT,
} from "../../test-support/drawn-style";
import { CodeLine } from "./code-line";

afterEach(cleanup);

const RUNS = "bun run relay --port 8443 --public https://relay.example";

test("a code line shows the line whole in mono, and its press copies it and says so", async () => {
  const copied: string[] = [];
  const view = render(
    <CodeLine
      code={RUNS}
      word="Copy the line"
      copy={async (text) => void copied.push(text)}
    />,
  );
  expect(view.getByText(RUNS).tagName).toBe("CODE");
  const press = view.getByRole("button", { name: "Copy the line" });
  expect(press.querySelector("svg")).not.toBeNull();
  await act(async () => {
    fireEvent.click(press);
  });
  expect(copied).toEqual([RUNS]);
  expect(view.getByRole("status").textContent).toBe("Copied.");
});

test("a clipboard that refuses is said, in place of Copied", async () => {
  const view = render(
    <CodeLine
      code={RUNS}
      word="Copy the line"
      copy={() => Promise.reject(new Error("denied"))}
    />,
  );
  await act(async () => {
    fireEvent.click(view.getByRole("button", { name: "Copy the line" }));
  });
  expect(view.getByRole("alert").textContent).toBe("The clipboard refused.");
  expect(view.queryByRole("status")).toBeNull();
});

test("a code line breaks at spaces and after /, -, . and :, never mid-word unless one word fills the line", () => {
  const view = render(
    <CodeLine code={RUNS} word="Copy the line" copy={async () => {}} />,
  );
  const code = view.getByText(RUNS);
  const style = computedStyleOf(code, DESKTOP_LIGHT);
  expect([
    style.get("word-break") === "break-all",
    style.get("overflow-wrap"),
  ]).toEqual([false, "break-word"]);
  expect(breakSegmentsOf(code)).toEqual([
    "bun run relay --port 8443 --public https://",
    "relay.",
    "example",
  ]);
  cleanup();
  const local = render(
    <CodeLine
      code="bun run rollback:local"
      word="Copy it"
      copy={async () => {}}
    />,
  );
  expect(breakSegmentsOf(local.getByText("bun run rollback:local"))).toEqual([
    "bun run rollback:",
    "local",
  ]);
});

test("a narrow code line gives its code room to wrap between words before squeezing beside a long copy press", () => {
  const view = render(
    <CodeLine code={RUNS} word="Copy the line" copy={async () => {}} />,
  );
  const code = view.getByText(RUNS);
  expect(
    Number.parseFloat(
      computedStyleOf(code, DESKTOP_LIGHT).get("flex-basis") ?? "0px",
    ),
  ).toBeGreaterThanOrEqual(240);
});
