import { expect, test } from "bun:test";

import { faceTurnOn, type CrossFader } from "./face-turn";

type Seen = {
  readonly page: CrossFader;
  readonly said: string[];
  readonly fade: () => void;
  readonly done: () => void;
};

const crossFading = (ready: () => Promise<unknown>): Seen => {
  const said: string[] = [];
  let pending: () => void = () => {};
  let finish: () => void = () => {};
  const finished = new Promise<void>((resolve) => {
    finish = resolve;
  });
  return {
    said,
    page: {
      startViewTransition: (update) => {
        said.push("fade starts");
        pending = update;
        return { ready: ready(), finished };
      },
    },
    fade: () => pending(),
    done: () => finish(),
  };
};

const SETTLES = (): Promise<unknown> => Promise.resolve();

const settledBy =
  (said: string[]) =>
  (change: () => void): void => {
    said.push("settled");
    change();
  };

test("a turn of face cross-fades the window: the change runs inside the fade, settled at once", () => {
  const seen = crossFading(SETTLES);
  faceTurnOn(
    seen.page,
    () => false,
    settledBy(seen.said),
  )(() => seen.said.push("painted"));
  const before = [...seen.said];
  seen.fade();
  expect([before, seen.said]).toEqual([
    ["fade starts"],
    ["fade starts", "settled", "painted"],
  ]);
});

test("a turn cut short by the next one still lands its change and fails nothing", async () => {
  const seen = crossFading(() =>
    Promise.reject(new DOMException("Transition was skipped", "AbortError")),
  );
  faceTurnOn(
    seen.page,
    () => false,
    settledBy(seen.said),
  )(() => seen.said.push("painted"));
  seen.fade();
  await Promise.resolve();
  expect(seen.said).toEqual(["fade starts", "settled", "painted"]);
});

test("a turn is over only once its fade has finished", async () => {
  const seen = crossFading(SETTLES);
  const over = faceTurnOn(
    seen.page,
    () => false,
    settledBy(seen.said),
  )(() => seen.said.push("painted")).then(() => seen.said.push("over"));
  seen.fade();
  await Promise.resolve();
  const before = [...seen.said];
  seen.done();
  await over;
  expect([before, seen.said]).toEqual([
    ["fade starts", "settled", "painted"],
    ["fade starts", "settled", "painted", "over"],
  ]);
});

test("with reduced motion asked for, the face changes at once and nothing fades", () => {
  const seen = crossFading(SETTLES);
  faceTurnOn(
    seen.page,
    () => true,
    settledBy(seen.said),
  )(() => seen.said.push("painted"));
  expect(seen.said).toEqual(["painted"]);
});

test("where the window cannot cross-fade, the face changes at once", () => {
  const said: string[] = [];
  faceTurnOn(
    { startViewTransition: undefined },
    () => false,
    settledBy(said),
  )(() => said.push("painted"));
  expect(said).toEqual(["painted"]);
});
