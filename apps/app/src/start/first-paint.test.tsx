import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { StrictMode, useState, type ReactElement } from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  within,
} from "@testing-library/react";

import { manualClock } from "../../../../packages/world/src/fake";
import { startDrawn, type StartPorts } from "./first-paint";
import { WAITS_HERE } from "./opening";

afterEach(cleanup);

type Held<R> = {
  readonly promise: Promise<R>;
  readonly answer: (ready: R) => void;
  readonly refuse: (error: Error) => void;
};

const held = <R,>(): Held<R> => {
  let answer: (ready: R) => void = () => undefined;
  let refuse: (error: Error) => void = () => undefined;
  const promise = new Promise<R>((resolve, reject) => {
    answer = resolve;
    refuse = reject;
  });
  return { promise, answer, refuse };
};

const LIMIT_MS = 10_000;

type Wrap = (page: ReactElement) => ReactElement;

const STRICT: Wrap = (page) => <StrictMode>{page}</StrictMode>;

const BARE: Wrap = (page) => page;

const started = <R,>(
  wrap: Wrap,
  reads: (signal: AbortSignal) => Promise<R>,
  app: (ready: R) => ReactElement,
) => {
  const clock = manualClock(0);
  const said: string[] = [];
  let draws = 0;
  const ports: StartPorts = {
    clock,
    limitMs: LIMIT_MS,
    waits: WAITS_HERE,
    said: (line) => said.push(line),
    draw: (page) => {
      draws += 1;
      render(wrap(page));
    },
  };
  startDrawn(ports, reads, app);
  return { clock, said, draws: () => draws };
};

const page = () => within(document.body);

const settled = () => act(async () => {});

test("the frame is drawn at once with the reaching words while the reads never settle", () => {
  const never = held<string>();
  const { draws } = started(
    STRICT,
    () => never.promise,
    (ready) => <p>{ready}</p>,
  );
  expect([
    draws(),
    page().getByText("Reaching Tend on this machine").textContent,
    page().queryByRole("button"),
  ]).toEqual([1, "Reaching Tend on this machine", null]);
});

test("a read that is refused says what failed and offers Try again, which starts again and draws the app", async () => {
  const tries: Held<string>[] = [];
  started(
    STRICT,
    () => {
      const one = held<string>();
      tries.push(one);
      return one.promise;
    },
    (ready) => <p>{ready}</p>,
  );
  await act(async () =>
    tries[0]!.refuse(new Error("the settings could not be read")),
  );
  const failed = [
    page().getByRole("alert").textContent,
    page().getByRole("button").textContent,
  ];
  fireEvent.click(page().getByRole("button", { name: "Try again" }));
  const again = [
    tries.length,
    page().getByText("Reaching Tend on this machine").textContent,
  ];
  await act(async () => tries[1]!.answer("Moss"));
  expect([
    failed,
    again,
    page().getByText("Moss").textContent,
    page().queryByRole("alert"),
  ]).toEqual([
    [
      "Tend on this machine could not start the window: the settings could not be read",
      "Try again",
    ],
    [2, "Reaching Tend on this machine"],
    "Moss",
    null,
  ]);
});

test("reads that answer after the limit replace the words with the app, mounted once", async () => {
  const late = held<string>();
  const mounts: string[] = [];
  function Garden({ name }: { readonly name: string }) {
    const [kept] = useState(() => {
      mounts.push(name);
      return name;
    });
    return <p>{kept}</p>;
  }
  const { clock } = started(
    BARE,
    () => late.promise,
    (ready) => <Garden name={ready} />,
  );
  act(() => clock.advance(LIMIT_MS));
  const failed = page().getByRole("alert").textContent;
  await act(async () => late.answer("Thistle"));
  expect([
    failed,
    page().getByText("Thistle").textContent,
    page().queryByRole("alert"),
    page().queryByRole("button"),
    mounts,
  ]).toEqual([
    "Tend on this machine has not answered in 10 seconds",
    "Thistle",
    null,
    null,
    ["Thistle"],
  ]);
});

test("a throw at the root draws what could not be drawn and Try again, not an empty page", async () => {
  function Broken(): ReactElement {
    throw new Error("the garden broke");
  }
  const { said } = started(
    STRICT,
    async () => "Moss",
    () => <Broken />,
  );
  await settled();
  expect([
    page().getByRole("alert").textContent,
    page().getByRole("button").textContent,
    said,
  ]).toEqual([
    "Tend could not draw: the garden broke",
    "Try again",
    ["Tend could not draw: the garden broke"],
  ]);
});

test("after the limit and Try again, the attempt that answers first stays drawn and mounted once, and the other is stopped when it answers later", async () => {
  const tries: { readonly held: Held<string>; readonly signal: AbortSignal }[] =
    [];
  const mounts: string[] = [];
  function Garden({ name }: { readonly name: string }) {
    const [kept] = useState(() => {
      mounts.push(name);
      return name;
    });
    return <p>{kept}</p>;
  }
  const { clock } = started(
    BARE,
    (signal) => {
      const one = held<string>();
      tries.push({ held: one, signal });
      return one.promise;
    },
    (ready) => <Garden name={ready} />,
  );
  act(() => clock.advance(LIMIT_MS));
  fireEvent.click(page().getByRole("button", { name: "Try again" }));
  await act(async () => tries[1]!.held.answer("Thistle"));
  const stoppedOnFirst = tries.map((one) => one.signal.aborted);
  await act(async () => tries[0]!.held.answer("Moss"));
  expect([
    page().getByText("Thistle").textContent,
    page().queryByText("Moss"),
    mounts,
    stoppedOnFirst,
    tries.map((one) => one.signal.aborted),
  ]).toEqual(["Thistle", null, ["Thistle"], [true, false], [true, false]]);
});
