import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";

import { RegionId, TendyId } from "../../../../packages/protocol/src/index";
import type { ListItem } from "../../../../packages/view/src/index";
import { wordsGiven } from "../../test-support/words";
import { ListRow } from "./list-row";

afterEach(cleanup);

const AT = "https://shop.example/plan";

const PLAN: ListItem = {
  id: "plan",
  title: "The plan",
  opens: null,
  reference: null,
  address: null,
  word: null,
  tone: "plain",
  end: "",
  tags: [],
  progress: null,
  press: null,
  also: null,
  asks: null,
  group: null,
};

const ON = {
  board: { kind: "tendy", tendy: TendyId.spelled("t-moss") },
  region: RegionId.spelled("plans"),
} as const;

test("a row that opens a garden still opens the web address it shows", () => {
  const opened: string[] = [];
  const item: ListItem = {
    ...PLAN,
    opens: TendyId.spelled("t-moss"),
    address: AT,
  };
  const view = render(<ListRow item={item} on={ON} onOpen={() => {}} />, {
    wrapper: wordsGiven(opened),
  });
  fireEvent.click(view.getByRole("link", { name: AT }));
  expect(opened).toEqual([AT]);
});

test("a row that waits on you says its word plainly behind the waits mark, and a caution colours its word and has no mark", () => {
  const view = render(
    <>
      <ListRow
        item={{ ...PLAN, id: "held", word: "held for you", tone: "waits" }}
        on={ON}
        onOpen={() => {}}
      />
      <ListRow
        item={{ ...PLAN, id: "red", word: "CI red", tone: "warn" }}
        on={ON}
        onOpen={() => {}}
      />
    </>,
    { wrapper: wordsGiven([]) },
  );
  const look = (words: string) => {
    const { classList } = view.getByText(words).closest("[class*=text-meta]")!;
    return [
      classList.contains("before:bg-waits"),
      classList.contains("text-ink"),
      classList.contains("text-amber"),
    ];
  };
  expect([look("held for you"), look("CI red")]).toEqual([
    [true, true, false],
    [false, false, true],
  ]);
});
