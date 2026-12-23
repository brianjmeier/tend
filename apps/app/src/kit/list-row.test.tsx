import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";

import { RegionId, TendyId } from "../../../../packages/protocol/src/index";
import type { ListItem } from "../../../../packages/view/src/index";
import { wordsGiven } from "../../test-support/words";
import { ListRow } from "./list-row";

afterEach(cleanup);

const AT = "https://shop.example/plan";

test("a row that opens a garden still opens the web address it shows", () => {
  const opened: string[] = [];
  const item: ListItem = {
    id: "plan",
    title: "The plan",
    opens: TendyId.spelled("t-moss"),
    reference: null,
    address: AT,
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
  const view = render(
    <ListRow
      item={item}
      on={{
        board: { kind: "tendy", tendy: TendyId.spelled("t-moss") },
        region: RegionId.spelled("plans"),
      }}
      onOpen={() => {}}
    />,
    { wrapper: wordsGiven(opened) },
  );
  fireEvent.click(view.getByRole("link", { name: AT }));
  expect(opened).toEqual([AT]);
});
