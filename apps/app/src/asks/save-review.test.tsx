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
const show = () => {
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
              folder: "/garden",
              machine: "devbox",
              revision: "draft",
              approval: "reviewed",
              edits: [edit],
            },
          },
        }),
      "code.decide": () => answered({ kind: "done", done: { saved: "saved" } }),
    },
  });
  const view = render(
    <OnTheMac>
      <SavingCalls.Provider value={client.call}>
        <SaveCard request={request} />
      </SavingCalls.Provider>
    </OnTheMac>,
  );
  return { view, client };
};

test("the board shows the diff and destination before allowing approval of that exact revision", async () => {
  const { view, client } = show();
  expect(view.queryByText("Approve and save")).toBeNull();
  fireEvent.click(view.getByText("Review diff"));
  await view.findByText("/garden");
  expect(view.getByText("- old")).toBeTruthy();
  expect(view.getByText("+ new")).toBeTruthy();
  expect(client.calls.map((c) => c.name)).toEqual(["code.review"]);
  fireEvent.click(view.getByText("Approve and save"));
  await view.findByText("Decision sent");
  expect(client.calls.at(-1)).toEqual({
    name: "code.decide",
    input: { ...request, approval: "reviewed" },
  });
});
test("dropping a draft sends no approval", async () => {
  const { view, client } = show();
  fireEvent.click(view.getByText("Drop"));
  await view.findByText("Decision sent");
  expect(client.calls).toEqual([
    { name: "code.decide", input: { ...request, approval: null } },
  ]);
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
