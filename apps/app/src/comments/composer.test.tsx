import "../../test-support/dom";
import { afterEach, expect, test } from "bun:test";
import { cleanup, render } from "@testing-library/react";

import { fakeClient } from "../../../../packages/client/src/fake";
import { PageId, TendyId } from "../../../../packages/protocol/src/index";
import { FIXTURE_NOW } from "../../../../packages/view/src/fake";
import { seqIds } from "../../../../packages/world/src/fake";
import { Timed } from "../../test-support/descriptions/seen";
import { CommentsGiven } from "../../test-support/comments";
import { FIELD_LINE_FOCUS, FOCUS_RING } from "../kit/primitives";
import { Composer } from "./composer";

afterEach(() => {
  cleanup();
  delete document.documentElement.dataset.phone;
});

const ringOf = (phone: boolean): readonly string[] => {
  if (phone) document.documentElement.dataset.phone = "";
  const view = render(
    <CommentsGiven
      call={
        fakeClient({ live: [], reachable: true, script: {}, stream: [] }).call
      }
      ids={seqIds()}
      threads={[]}
      waiting={[]}
      named={[]}
      now={FIXTURE_NOW}
    >
      <Composer
        heading="On the page as a whole"
        spot="page"
        editing={null}
        unsent={{
          key: "page",
          tendy: TendyId.spelled("t-reed"),
          about: {
            kind: "page",
            page: PageId.spelled("notes"),
            on: { kind: "page" },
          },
          number: null,
        }}
        onCommit={() => {}}
        onClose={() => {}}
      />
    </CommentsGiven>,
    { wrapper: Timed },
  );
  const field = view.getByRole("textbox", { name: "Comment" });
  const ring = [
    ...FIELD_LINE_FOCUS.split(" "),
    ...FOCUS_RING.split(" "),
  ].filter((one) => field.classList.contains(one));
  cleanup();
  return ring;
};

test("the focused comment field shows a thin accent line on its rounded corners, never the thick outline, on a wide screen and on a phone alike", () => {
  expect([ringOf(false), ringOf(true)]).toEqual([
    FIELD_LINE_FOCUS.split(" "),
    FIELD_LINE_FOCUS.split(" "),
  ]);
});

const REED = TendyId.spelled("t-reed");

const ABOUT = {
  kind: "page" as const,
  page: PageId.spelled("notes"),
  on: { kind: "page" as const },
};

const composerWith = (
  editing: { readonly id: string; readonly body: string } | null,
  number: number | null,
) =>
  render(
    <CommentsGiven
      call={
        fakeClient({ live: [], reachable: true, script: {}, stream: [] }).call
      }
      ids={seqIds()}
      threads={[]}
      waiting={[]}
      named={[]}
      now={FIXTURE_NOW}
    >
      <Composer
        heading="On the page as a whole"
        spot="page"
        editing={
          editing === null ? null : { ...editing, tendy: REED, about: ABOUT }
        }
        unsent={{ key: "page", tendy: REED, about: ABOUT, number }}
        onCommit={() => {}}
        onClose={() => {}}
      />
    </CommentsGiven>,
    { wrapper: Timed },
  );

test("the composer names the spot, keeps the draft status visible and puts Add comment inside the field", () => {
  const view = composerWith(null, 3);
  const head = view.container.querySelector<HTMLElement>(
    "[data-composer-head]",
  )!;
  const foot = view.container.querySelector<HTMLElement>(
    "[data-composer-foot]",
  )!;
  expect([
    head.querySelector("[data-number]")?.textContent,
    head.textContent?.includes("On the page as a whole"),
    view
      .getByRole("button", { name: "Close" })
      .closest("[data-composer-head]") === head,
    view.getByRole("textbox", { name: "Comment" }).getAttribute("placeholder"),
    foot.textContent,
    view
      .getByRole("button", { name: "Add comment" })
      .closest("[data-comment-input]")
      ?.contains(view.getByRole("textbox")),
  ]).toEqual(["3", true, true, "Leave a comment…", "Draft · not sent", true]);
});

test("a draft opened to change its words offers Save and Delete draft, as the old composer did", () => {
  const view = composerWith({ id: "d-1", body: "Shorter, please." }, 1);
  expect([
    view.queryByRole("button", { name: "Save" }) !== null,
    view.queryByRole("button", { name: "Delete draft" }) !== null,
  ]).toEqual([true, true]);
});
