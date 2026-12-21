import "../../test-support/dom";
import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { fakeClient, answered } from "../../../../packages/client/src/fake";
import { CallId } from "../../../../packages/protocol/src/index";
import { OnTheMac } from "../../test-support/reach";
import { editLines, SaveCard, SavingCalls } from "./save-review";

afterEach(cleanup);

const request = { ask: CallId.spelled("ask-save"), version: 2 };
const edit = {
  path: "toolkits/fruit/index.ts",
  before: "// one\nold\n",
  after: "// one\nnew\n",
};
const explanation = {
  title: "Update the fruit tool",
  why: "Find fresh fruit sooner.",
  statements:
    'root = Stack("stack", [Table("Checks", ["Fruit", "Interval"], [["Pear", "Hourly"]], false)])',
};
const listener = {
  id: "watch-files",
  role: "builder",
  every: 5000,
  when: "async () => true",
  then: "async () => null",
  sdk: 65,
};
const show = (withExplanation = true, lock = false) => {
  const client = fakeClient({
    reachable: true,
    stream: [],
    live: [],
    script: {
      "code.review": () =>
        answered({
          kind: "done",
          done: {
            review: {
              ...(withExplanation ? { explanation } : {}),
              ...(lock ? { listener } : { folder: "/garden", edits: [edit] }),
              machine: "devbox",
              revision: "draft",
              approval: "reviewed",
            },
          },
        }),
      "code.decide": () => answered({ kind: "done", done: { saved: "saved" } }),
    },
  });
  const view = render(
    <OnTheMac>
      <SavingCalls.Provider
        value={{
          call: client.call,
          draw: (text) => <div data-drawing={text}>Hourly</div>,
        }}
      >
        <SaveCard request={request} />
      </SavingCalls.Provider>
    </OnTheMac>,
  );
  return { view, client };
};

test("the explanation and approval appear together without opening the diff", async () => {
  const { view, client } = show();
  expect(view.queryByText("Approve and save")).toBeNull();
  await view.findByText(explanation.why);
  expect(view.getByText("Hourly").getAttribute("data-drawing")).toBe(
    explanation.statements,
  );
  expect(view.getByText("/garden")).toBeTruthy();
  expect(view.queryByText("+ new")).toBeNull();
  fireEvent.click(view.getByText("Approve and save"));
  await view.findByText("Decision sent");
  expect(client.calls).toEqual([
    { name: "code.review", input: request },
    { name: "code.decide", input: { ...request, approval: "reviewed" } },
  ]);
});
test("opening and closing the diff leaves the same explanation and approval in place", async () => {
  const { view, client } = show();
  const toggle = await view.findByRole("button", { name: /Show diff/ });
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(toggle);
  expect(view.getByText("- old")).toBeTruthy();
  expect(view.getByText("+ new")).toBeTruthy();
  expect(view.getByText(explanation.why)).toBeTruthy();
  expect(view.getByText("Approve and save")).toBeTruthy();
  fireEvent.click(view.getByRole("button", { name: /Hide diff/ }));
  expect(view.queryByText("- old")).toBeNull();
  expect(client.calls.map((c) => c.name)).toEqual(["code.review"]);
  fireEvent.click(view.getByText("Drop"));
  await view.findByText("Decision sent");
  expect(client.calls.at(-1)).toEqual({
    name: "code.decide",
    input: { ...request, approval: null },
  });
});
test("a draft missing an explanation cannot be approved", async () => {
  const { view } = show(false);
  await view.findByRole("alert");
  expect(view.queryByText("Approve and save")).toBeNull();
  expect(view.getByText("Drop")).toBeTruthy();
});
test("edits keep separate changes, trailing newlines and directional controls visible", () => {
  const shown = editLines({
    ...edit,
    before: "start\nwas\nkept\nend\n",
    after: "start\nnow\nkept\nend\u202e",
  });
  expect(shown.slice(1).map((l) => l.text)).toEqual([
    "  start",
    "- was",
    "+ now",
    "  kept",
    "- end",
    "+ end\\u202e",
    "No newline at end of file",
  ]);
});

test("lock review shows the scope and checks the same proposal once, with source on demand", async () => {
  const { view, client } = show(true, true);
  const lock = await view.findByRole("button", {
    name: "Lock for all Builders",
  });
  expect(
    view.getByText("All Builders in every garden · every 5s"),
  ).toBeTruthy();
  expect(view.getByText(explanation.why)).toBeTruthy();
  expect(view.queryByText("Approve and save")).toBeNull();
  expect(view.queryByText(listener.when)).toBeNull();
  fireEvent.click(view.getByRole("button", { name: "Show source" }));
  expect(view.getByText(listener.when)).toBeTruthy();
  expect(view.getByText(listener.then)).toBeTruthy();
  fireEvent.click(lock);
  await view.findByText("Decision sent");
  expect(client.calls).toEqual([
    { name: "code.review", input: request },
    { name: "code.decide", input: { ...request, approval: "reviewed" } },
  ]);
});
