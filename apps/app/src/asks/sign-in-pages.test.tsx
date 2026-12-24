import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, render } from "@testing-library/react";

import {
  CallId,
  TendyId,
  type Call,
  type SignInOpens,
} from "../../../../packages/protocol/src/index";
import type { WindowFocus } from "./alerts";
import { SignInPages } from "./sign-in-pages";

afterEach(cleanup);

const FERN = TendyId.spelled("t-fern");

const PAGE = "https://notes.example/authorize?client_id=made-up";

const signIn = (id: string, opens: SignInOpens): Call => ({
  id: CallId.spelled(id),
  from: FERN,
  askedBy: "tendy",
  key: null,
  version: 1,
  changes: [],
  context: "Sign in to the MCP server notes: the weekly summary reads it",
  raisedAt: "2026-12-24T12:00:00Z",
  wants: {
    kind: "secret",
    signIn: { url: `${PAGE}&card=${id}`, opens },
    questions: [
      {
        question: "The address your browser landed on",
        options: [],
        several: false,
        ownWords: "masked",
        settings: null,
      },
    ],
    wait: { kind: "blocks" },
    holdsUp: null,
    answerBy: "2026-12-24T12:05:00Z",
    overdue: false,
    argument: { kind: "none" },
  },
});

const focusOf = (focused: boolean): WindowFocus => ({
  focused: () => focused,
});

const watched = (focused: boolean) => {
  const opened: string[] = [];
  const open = (href: string): void => void opened.push(href);
  const shown = render(
    <SignInPages asks={[]} connected focus={focusOf(focused)} open={open} />,
  );
  const now = (asks: readonly Call[]): void =>
    shown.rerender(
      <SignInPages
        asks={asks}
        connected
        focus={focusOf(focused)}
        open={open}
      />,
    );
  return { opened, now };
};

test("a sign-in card the person asked to open at once opens its page once, in the window they are at", () => {
  const { opened, now } = watched(true);
  const card = signIn("a1", "atOnce");
  now([card]);
  now([card]);
  expect(opened).toEqual([`${PAGE}&card=a1`]);
});

test("a sign-in card opened from its link, a card already there when the window came up, or a window the person is not at opens nothing", () => {
  const away = watched(false);
  away.now([signIn("a1", "atOnce")]);
  const here = render(
    <SignInPages
      asks={[signIn("a2", "atOnce")]}
      connected
      focus={focusOf(true)}
      open={(href) => void away.opened.push(href)}
    />,
  );
  here.rerender(
    <SignInPages
      asks={[signIn("a2", "atOnce"), signIn("a3", "fromTheCard")]}
      connected
      focus={focusOf(true)}
      open={(href) => void away.opened.push(href)}
    />,
  );
  expect(away.opened).toEqual([]);
});

test("a card raised while the window was cut off from the daemon is not new when it reconnects, and opens nothing", () => {
  const opened: string[] = [];
  const open = (href: string): void => void opened.push(href);
  const drawn = (asks: readonly Call[], connected: boolean) => (
    <SignInPages
      asks={asks}
      connected={connected}
      focus={focusOf(true)}
      open={open}
    />
  );
  const shown = render(drawn([], true));
  shown.rerender(drawn([], false));
  shown.rerender(drawn([signIn("a1", "atOnce")], true));
  shown.rerender(drawn([signIn("a1", "atOnce"), signIn("a2", "atOnce")], true));
  expect(opened).toEqual([`${PAGE}&card=a2`]);
});
