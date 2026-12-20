import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  within,
} from "@testing-library/react";

import { answered, fakeClient } from "../../../../packages/client/src/fake";
import type { SignInOpen } from "../../../../packages/protocol/src/index";
import { manualClock } from "../../../../packages/world/src/fake";
import { TimersContext } from "../kit/tip";
import { WordsContext, type Words } from "../transcript/markdown";
import { NO_TENDY_REFS } from "../transcript/tendy-refs";
import { machineSignInCalls, SignInBanner } from "./sign-in";

afterEach(cleanup);

const START = Date.parse("2026-12-01T06:00:00.000Z");
const PAGE = "https://sign-in.example.test/authorize?client=sky";
const STARTED = {
  key: "k-1",
  page: { kind: "anywhere", url: PAGE },
  code: { kind: "asked" },
} as const;
const CODE = "Code from the sign-in page";
const WORDS: Words = {
  open: () => {},
  copy: async () => {},
  file: async () => ({ kind: "opened" }),
  notice: () => {},
  tendies: NO_TENDY_REFS,
  machine: null,
};
const TOP = "box has been out of reach since 06:00: its sign-in has run out.";
const CHAT = "box needs you to sign in. This chat stopped updating.";

test("one sign-in shows in every place: a press in one opens it in the other, a code finished in either reads signed in in both, calm and busy, until the machine is back, and a redial refused again offers Sign in again", async () => {
  let open: SignInOpen | null = null;
  const client = fakeClient({
    reachable: true,
    stream: [],
    live: [],
    script: {
      "machines.signIn.begin": () => {
        open = {
          started: STARTED,
          standing: { step: 0, status: { kind: "waiting" } },
        };
        return answered(STARTED);
      },
      "machines.signIn.complete": () => {
        open = {
          started: STARTED,
          standing: { step: 2, status: { kind: "signedIn" } },
        };
        return answered(open.standing);
      },
      "machines.signIn.underWay": () => answered(open),
    },
  });
  const call = client.call;
  const clock = manualClock(START);
  const view = render(
    <WordsContext.Provider value={WORDS}>
      <TimersContext.Provider value={clock}>
        <div data-place="top">
          <SignInBanner
            calls={machineSignInCalls(call, "box")}
            name="box"
            tone="warn"
            busy={false}
            title={null}
            redial={null}
          >
            {TOP}
          </SignInBanner>
        </div>
        <div data-place="chat">
          <SignInBanner
            calls={machineSignInCalls(call, "box")}
            name="box"
            tone="lost"
            busy={false}
            title={null}
            redial={null}
          >
            {CHAT}
          </SignInBanner>
        </div>
      </TimersContext.Provider>
    </WordsContext.Provider>,
  );
  const top = within(
    view.container.querySelector('[data-place="top"]') as HTMLElement,
  );
  const chat = within(
    view.container.querySelector('[data-place="chat"]') as HTMLElement,
  );
  const pressesNamed = (name: string): number =>
    view.queryAllByRole("button", { name }).length;
  await act(async () => {});
  await act(
    async () =>
      void fireEvent.click(top.getByRole("button", { name: "Sign in" })),
  );
  await act(async () => clock.advance(2_000));
  const opened = [
    top.queryAllByLabelText(CODE).length,
    chat.queryAllByLabelText(CODE).length,
    pressesNamed("Sign in"),
    chat.getByText("Paste the code the page gives you here.").tagName,
  ];
  fireEvent.change(chat.getByLabelText(CODE), {
    target: { value: "code-from-the-page" },
  });
  await act(
    async () =>
      void fireEvent.click(
        chat.getByRole("button", { name: "Finish signing in" }),
      ),
  );
  await act(async () => clock.advance(2_000));
  const held = [
    top.getByRole("status").textContent,
    chat.getByRole("status").textContent,
    view.queryAllByLabelText(CODE).length,
    pressesNamed("Sign in"),
  ];
  open = null;
  await act(async () => clock.advance(2_000));
  const again = [
    top.getByRole("status").textContent,
    chat.getByRole("alert").textContent,
    pressesNamed("Sign in"),
  ];
  expect(opened).toEqual([1, 1, 0, "P"]);
  expect(held).toEqual([
    "Signed in. Reconnecting to box…",
    "Signed in. Reconnecting to box…",
    0,
    0,
  ]);
  expect(again).toEqual([`${TOP}Sign in`, `${CHAT}Sign in`, 2]);
  expect(
    client.calls
      .map((one) => one.name)
      .filter((name) => name !== "machines.signIn.underWay"),
  ).toEqual(["machines.signIn.begin", "machines.signIn.complete"]);
});
