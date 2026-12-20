import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, render } from "@testing-library/react";

import { SourceChip } from "./source-mark";

afterEach(cleanup);

test("a source mark says where the value comes from, and offers no press of its own", () => {
  const view = render(
    <SourceChip mark={{ words: "as Home", tone: "plain" }} />,
  );
  expect([
    view.getByText("as Home") !== null,
    view.queryByRole("button"),
  ]).toEqual([true, null]);
});

test("a source mark is a chip that carries its tone: accent for a value set here, plain for one from elsewhere", () => {
  const view = render(
    <>
      <SourceChip mark={{ words: "set here", tone: "accent" }} />
      <SourceChip mark={{ words: "as Home", tone: "plain" }} />
    </>,
  );
  expect(
    ["set here", "as Home"].map((words) => [
      view.getByText(words).hasAttribute("data-source-mark"),
      view.getByText(words).getAttribute("data-tone"),
    ]),
  ).toEqual([
    [true, "accent"],
    [true, "plain"],
  ]);
});

test("a source mark's chip has the line box of the fact voice at normal leading, so it is as tall as the design's", () => {
  const view = render(
    <SourceChip mark={{ words: "as Home", tone: "plain" }} />,
  );
  expect(
    view
      .getByText("as Home")
      .className.split(" ")
      .filter((one) => one === "text-fact" || one.startsWith("leading-")),
  ).toEqual(["text-fact", "leading-normal"]);
});

test("with nothing to say, no chip is drawn", () => {
  const view = render(<SourceChip mark={null} />);
  expect(view.container.querySelector("[data-source-mark]")).toBeNull();
});
