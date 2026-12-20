import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { act, cleanup, renderHook } from "@testing-library/react";

import { ToolkitId, TendyId } from "../../../../packages/protocol/src/index";
import { fixture } from "../../../../packages/view/src/fake";
import type { Data, Tendy } from "../../../../packages/view/src/index";
import { useLeaving, withoutLeaving } from "./leaving";

afterEach(cleanup);

const base = fixture();
const HOME = base.tendies.find((one) => one.parent === null)!;

const tendy = (id: string, parent: TendyId, helping: string | null): Tendy => ({
  ...HOME,
  id: TendyId.spelled(id),
  name: id,
  parent,
  helping: helping === null ? null : ToolkitId.spelled(helping),
});

const LEAD = TendyId.spelled("t-lead");
const HELPER = TendyId.spelled("t-helper");
const DEEPER = TendyId.spelled("t-deeper");
const WORKER = TendyId.spelled("t-worker");
const PEER = TendyId.spelled("t-peer");

const garden = (tendies: readonly Tendy[]): Data => ({
  ...base,
  tendies: [HOME, ...tendies],
});

const crew = (): Data =>
  garden([
    tendy("t-lead", HOME.id, null),
    tendy("t-helper", LEAD, "review"),
    tendy("t-deeper", HELPER, "search"),
    tendy("t-worker", HOME.id, null),
    tendy("t-under", WORKER, null),
    tendy("t-peer", HOME.id, null),
  ]);

const names = (data: Data | null): readonly string[] =>
  data === null
    ? []
    : data.tendies.filter((one) => one.parent !== null).map((one) => one.name);

test("an archive leaves with its helpers at once, helpers of helpers included, and nothing it helped in stands alone", () => {
  expect(names(withoutLeaving(crew(), new Set([LEAD])))).toEqual([
    "t-worker",
    "t-under",
    "t-peer",
  ]);
  expect(names(withoutLeaving(crew(), new Set([HELPER])))).toEqual([
    "t-lead",
    "t-worker",
    "t-under",
    "t-peer",
  ]);
  expect(
    withoutLeaving(crew(), new Set([DEEPER])).tendies.some(
      (one) => one.id === DEEPER,
    ),
  ).toBe(false);
});

test("a Tendy with Tendies under it that are not its helpers stays, because the daemon refuses to end it", () => {
  expect(names(withoutLeaving(crew(), new Set([WORKER])))).toEqual(
    names(crew()),
  );
  const helperWithWorker = garden([
    tendy("t-lead", HOME.id, null),
    tendy("t-helper", LEAD, "review"),
    tendy("t-worker", HELPER, null),
  ]);
  expect(names(withoutLeaving(helperWithWorker, new Set([LEAD])))).toEqual([
    "t-lead",
    "t-helper",
    "t-worker",
  ]);
});

test("the press hides at once, the data settles it, and a refusal or an answer that waits brings it back", async () => {
  const { result, rerender } = renderHook(
    ({ data }: { readonly data: Data | null }) => useLeaving(data),
    { initialProps: { data: crew() as Data | null } },
  );
  let answer: (left: boolean) => void = () => {};
  act(() =>
    result.current.archiving(
      LEAD,
      new Promise((resolve) => (answer = resolve)),
    ),
  );
  expect(names(result.current.shown)).toEqual([
    "t-worker",
    "t-under",
    "t-peer",
  ]);
  await act(async () => answer(false));
  expect(names(result.current.shown)).toEqual(names(crew()));

  let thrown: (error: Error) => void = () => {};
  act(() =>
    result.current.archiving(
      PEER,
      new Promise((_resolve, reject) => (thrown = reject)),
    ),
  );
  expect(names(result.current.shown)).not.toContain("t-peer");
  await act(async () => thrown(new Error("the daemon closed the line")));
  expect(names(result.current.shown)).toContain("t-peer");

  act(() => result.current.archiving(LEAD, new Promise(() => {})));
  rerender({
    data: garden(
      crew().tendies.filter(
        (one) => one.parent !== null && one.id !== HELPER && one.id !== DEEPER,
      ),
    ),
  });
  expect(names(result.current.shown)).toEqual([
    "t-worker",
    "t-under",
    "t-peer",
  ]);
  rerender({
    data: garden(
      crew().tendies.filter(
        (one) =>
          one.parent !== null &&
          one.id !== LEAD &&
          one.id !== HELPER &&
          one.id !== DEEPER,
      ),
    ),
  });
  rerender({ data: crew() });
  expect(names(result.current.shown)).toEqual(names(crew()));
  rerender({ data: null });
  expect(result.current.shown).toBeNull();
});
