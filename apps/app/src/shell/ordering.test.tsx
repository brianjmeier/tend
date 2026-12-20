import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { act, cleanup, renderHook } from "@testing-library/react";

import { TendyId } from "../../../../packages/protocol/src/index";
import { fixture } from "../../../../packages/view/src/fake";
import type { Data, Tendy } from "../../../../packages/view/src/index";
import { useOrdering } from "./ordering";

afterEach(cleanup);

const base = fixture();
const HOME = base.tendies.find((one) => one.parent === null)!;

const tendy = (id: string, parent: TendyId): Tendy => ({
  ...HOME,
  id: TendyId.spelled(id),
  name: id,
  parent,
  helping: null,
});

const OAK = TendyId.spelled("t-oak");
const ELM = TendyId.spelled("t-elm");
const ASH = TendyId.spelled("t-ash");

const garden = (ids: readonly TendyId[]): Data => ({
  ...base,
  tendies: [HOME, ...ids.map((id) => tendy(id, HOME.id))],
});

const names = (data: Data | null): readonly string[] =>
  data === null
    ? []
    : data.tendies.filter((one) => one.parent !== null).map((one) => one.name);

test("a garden moves at once, stays put when the daemon agrees, and goes back when it refuses or the call fails", async () => {
  const { result, rerender } = renderHook(
    ({ data }: { readonly data: Data | null }) => useOrdering(data),
    { initialProps: { data: garden([OAK, ELM, ASH]) as Data | null } },
  );

  let answer: (landed: boolean) => void = () => {};
  act(() =>
    result.current.ordering(
      ASH,
      "first",
      new Promise((resolve) => (answer = resolve)),
    ),
  );
  expect(names(result.current.shown)).toEqual(["t-ash", "t-oak", "t-elm"]);
  await act(async () => answer(false));
  expect(names(result.current.shown)).toEqual(["t-oak", "t-elm", "t-ash"]);

  let thrown: (error: Error) => void = () => {};
  act(() =>
    result.current.ordering(
      OAK,
      ASH,
      new Promise((_resolve, reject) => (thrown = reject)),
    ),
  );
  expect(names(result.current.shown)).toEqual(["t-elm", "t-ash", "t-oak"]);
  await act(async () => thrown(new Error("the daemon closed the line")));
  expect(names(result.current.shown)).toEqual(["t-oak", "t-elm", "t-ash"]);

  act(() =>
    result.current.ordering(
      ELM,
      "first",
      new Promise((resolve) => (answer = resolve)),
    ),
  );
  await act(async () => answer(true));
  expect(names(result.current.shown)).toEqual(["t-elm", "t-oak", "t-ash"]);
  rerender({ data: garden([ELM, OAK, ASH]) });
  expect(names(result.current.shown)).toEqual(["t-elm", "t-oak", "t-ash"]);
  rerender({ data: garden([ASH, OAK, ELM]) });
  expect(names(result.current.shown)).toEqual(["t-ash", "t-oak", "t-elm"]);
});
