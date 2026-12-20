import "../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  within,
} from "@testing-library/react";
import { FIXTURE_NOW } from "../../../packages/view/src/fake";
import { manualClock } from "../../../packages/world/src/fake";
import { MERGED_AFTER_MS } from "./decide";
import { PracticeGarden } from "./garden";

afterEach(cleanup);

const start = () => {
  const clock = manualClock(FIXTURE_NOW);
  const view = render(<PracticeGarden clock={clock} />);
  const press = async (name: string | RegExp) =>
    act(async () => void fireEvent.click(view.getByRole("button", { name })));
  return { view, clock, press };
};

test("both choices show their consequences before the visitor answers", () => {
  const { view } = start();
  expect(view.getByRole("button", { name: "Now" }).textContent).toContain(
    "Merge as it is",
  );
  expect(view.getByRole("button", { name: "Wait" }).textContent).toContain(
    "429",
  );
});

test("the practice garden keeps both dependencies visible and never promises a release just for merging", async () => {
  const { view, press, clock } = start();
  expect(view.getByText("Merge #41 now, or wait?")).toBeDefined();
  await press("Now");
  expect(view.getByText("Merging #41")).toBeDefined();
  await act(async () => clock.advance(MERGED_AFTER_MS));
  expect(view.getByText("#41 merged")).toBeDefined();
  expect(view.getByText("Working")).toBeDefined();
  await press(/Release.*Blocked/);
  expect(
    within(view.getByRole("dialog")).getByText(/still needs the 429 message/),
  ).toBeDefined();
});

test("Wait leaves the review open and the practice can be replayed", async () => {
  const { view, press, clock } = start();
  await press("Wait");
  await act(async () => clock.advance(MERGED_AFTER_MS));
  expect(view.getByText("Left #41 open")).toBeDefined();
  expect(view.getByText("#41 in review")).toBeDefined();
  await press("Try again");
  expect(document.activeElement).toBe(
    view.getByRole("button", { name: "Now" }),
  );
});

test("the garden path leads from Home to Plotmate to the code behind the question", async () => {
  const { view, press } = start();
  await press("Home");
  expect(document.activeElement?.textContent).toBe("Home");
  const garden = within(view.getByRole("dialog"));
  fireEvent.click(garden.getByRole("button", { name: /Plotmate/ }));
  expect(document.activeElement?.textContent).toBe("Plotmate");
  fireEvent.click(garden.getByRole("button", { name: /Sprig/ }));
  expect(document.activeElement?.textContent).toBe("Sprig");
  expect(garden.getByText(/Retry-After: 30/)).toBeDefined();
  await press("Close");
  expect(view.queryByRole("dialog")).toBeNull();
});

test("the board can zoom and return to its fitting size", async () => {
  const { view, press } = start();
  await press("Zoom in");
  expect(view.getByText("125%")).toBeDefined();
  await press("Fit");
  expect(view.getByText("100%")).toBeDefined();
});

test("the release shows the response and its message together, without answering on the person's behalf", async () => {
  const { view, press } = start();
  await press(/Release.*Blocked/);
  const release = within(view.getByRole("dialog"));
  expect(release.getByText(/Retry-After: 30/)).toBeDefined();
  expect(
    release.getByText("Too many requests. Try again in 30 seconds."),
  ).toBeDefined();
  await press("Close");
  expect(view.getByRole("button", { name: "Wait" })).toBeDefined();
});
