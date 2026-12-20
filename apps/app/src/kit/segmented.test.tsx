import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, render, within } from "@testing-library/react";

import { Segmented } from "./segmented";

afterEach(cleanup);

test("a long choice wraps whole inside its pill rather than being cut at a narrow width, and the pill grows with it", () => {
  const long = "Refuse, unless a more exact rule allows";
  const { container } = render(
    <Segmented
      label="Then"
      value="deny"
      options={[
        { value: "allow", label: "Allow" },
        { value: "deny", label: long },
      ]}
      onChange={() => {}}
    />,
  );
  const pill = within(container).getByText(long);
  const cuts = [
    "truncate",
    "text-ellipsis",
    "whitespace-nowrap",
    "overflow-hidden",
    "line-clamp",
  ];
  const classes = pill.className.split(" ");
  expect([
    cuts.filter((cut) => pill.className.includes(cut)),
    classes.includes("h-6"),
    classes.includes("min-h-6"),
    pill.textContent,
  ]).toEqual([[], false, true, long]);
});
