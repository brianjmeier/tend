import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import type { ReactNode } from "react";

import type { MachineEntry } from "../../../../packages/protocol/src/index";
import type { AskNote, AskNotifier } from "../asks/alerts";
import {
  OutOfReachBanners,
  OutOfReachNotes,
  type Naming,
} from "./out-of-reach";
import type { MachineSignInCalls } from "./sign-in";
import { TimersContext } from "../kit/tip";
import { WordsContext, type Words } from "../transcript/markdown";
import { NO_TENDY_REFS } from "../transcript/tendy-refs";
import { manualClock } from "../../../../packages/world/src/fake";

afterEach(cleanup);

const SINCE = "2026-11-13T21:56:00.000Z";
const NOW = Date.parse("2026-11-13T22:10:00.000Z");
const NAMING: Naming = {
  nameOf: (machine) =>
    machine === "local" ? "the machine you sit at" : machine,
  now: NOW,
  viewer: { timeZone: "UTC", locale: "en-GB" },
};
const CAUSE = "it refused the connection: devbox runs another build";

type NotConnected = Extract<MachineEntry, { readonly kind: "notConnected" }>;

const devbox = (alerting: boolean, redials: boolean): NotConnected => ({
  kind: "notConnected",
  machine: "devbox",
  lastConnected: null,
  reach: { kind: "down", since: SINCE, cause: CAUSE, alerting },
  redials,
});

const HERE: MachineEntry = {
  kind: "here",
  machine: "local",
  newHome: { kind: "offered" },
  unreached: null,
};

const BACK: MachineEntry = { kind: "connected", machine: "devbox" };

type Redials = {
  readonly asked: string[];
  readonly answer: (refusal: string | null) => void;
};

const redialing = (): Redials & {
  readonly redial: (machine: string) => Promise<string | null>;
} => {
  const asked: string[] = [];
  let settle: (refusal: string | null) => void = () => {};
  return {
    asked,
    answer: (refusal) => settle(refusal),
    redial: (machine) => {
      asked.push(machine);
      return new Promise((resolve) => {
        settle = resolve;
      });
    },
  };
};

function Timed({ children }: { readonly children: ReactNode }) {
  return (
    <TimersContext.Provider value={manualClock(NOW)}>
      {children}
    </TimersContext.Provider>
  );
}

const TIMED = { wrapper: Timed };

const refuseLoudly = (why: string): void => {
  throw new Error(why);
};

test("a banner that cannot draw costs only its own line: the other machine's banner still stands", () => {
  const box: NotConnected = {
    kind: "notConnected",
    machine: "box",
    lastConnected: null,
    reach: {
      kind: "signedOut",
      since: SINCE,
      cause: "its sign-in has run out",
      alerting: true,
    },
    redials: false,
  };
  const signIn = (machine: string): MachineSignInCalls => {
    throw new Error(`no sign-in reaches ${machine}`);
  };
  const view = render(
    <TimersContext.Provider value={manualClock(NOW)}>
      <OutOfReachBanners
        machines={[HERE, devbox(true, false), box]}
        naming={NAMING}
        redial={null}
        onRefuse={refuseLoudly}
        signIn={signIn}
      />
    </TimersContext.Provider>,
  );
  expect(
    [...view.container.querySelectorAll("[data-out-of-reach]")].map(
      (one) => one.textContent,
    ),
  ).toEqual([
    `devbox has been out of reach since 21:56: ${CAUSE}.`,
    "box's banner could not draw: no sign-in reaches boxTry again",
  ]);
});

test("an alerting machine draws the sentence with its name, the time and the cause, and the full date and time as its title", () => {
  const view = render(
    <OutOfReachBanners
      machines={[HERE, devbox(true, true)]}
      naming={NAMING}
      redial={redialing().redial}
      onRefuse={refuseLoudly}
      signIn={null}
    />,
    TIMED,
  );
  const banner = view.getByRole("status");
  expect(banner.textContent).toBe(
    `devbox has been out of reach since 21:56: ${CAUSE}.Try again now`,
  );
  expect(banner.getAttribute("title")).toBe(
    "Friday, 13 November 2026 at 21:56:00",
  );
});

test("Try again now redials that banner's machine, is busy while it runs, ignores further presses, and shows a refusal in the page's notice", async () => {
  const redials = redialing();
  const refused: string[] = [];
  const away: MachineEntry = { ...devbox(true, true), machine: "studio" };
  const view = render(
    <OutOfReachBanners
      machines={[devbox(true, true), away]}
      naming={NAMING}
      redial={redials.redial}
      signIn={null}
      onRefuse={(why) => refused.push(why)}
    />,
    TIMED,
  );
  const press = () =>
    fireEvent.click(view.getAllByRole("button", { name: "Try again now" })[0]!);
  expect(
    view
      .getAllByRole("button", { name: "Try again now" })[0]!
      .querySelector("svg"),
  ).not.toBeNull();
  press();
  press();
  expect([
    redials.asked,
    view
      .getAllByRole("status")
      .map((banner) => banner.getAttribute("aria-busy")),
  ]).toEqual([["devbox"], ["true", "false"]]);
  await act(async () => redials.answer("Tend links no machine devbox"));
  expect([
    refused,
    view
      .getAllByRole("status")
      .map((banner) => banner.getAttribute("aria-busy")),
  ]).toEqual([["Tend links no machine devbox"], ["false", "false"]]);
  press();
  expect(redials.asked).toEqual(["devbox", "devbox"]);
});

test("no banner under the threshold, and none for a machine that is reached", () => {
  const view = render(
    <OutOfReachBanners
      machines={[HERE, devbox(false, true), BACK]}
      naming={NAMING}
      redial={redialing().redial}
      onRefuse={refuseLoudly}
      signIn={null}
    />,
    TIMED,
  );
  expect(view.queryByRole("status")).toBeNull();
});

test("one banner per alerting machine, each named as the page names it", () => {
  const home: MachineEntry = {
    ...devbox(true, false),
    machine: "local",
    reach: {
      kind: "signedOut",
      since: SINCE,
      cause: "its sign-in has run out",
      alerting: true,
    },
  };
  const view = render(
    <OutOfReachBanners
      machines={[devbox(true, true), home]}
      naming={NAMING}
      redial={redialing().redial}
      onRefuse={refuseLoudly}
      signIn={null}
    />,
    TIMED,
  );
  expect(
    view.getAllByRole("status").map((banner) => banner.textContent),
  ).toEqual([
    `devbox has been out of reach since 21:56: ${CAUSE}.Try again now`,
    "the machine you sit at has been out of reach since 21:56: its sign-in has run out.",
  ]);
});

test("a machine whose presses are refused here still draws the banner, without the press", () => {
  const view = render(
    <OutOfReachBanners
      machines={[devbox(true, false)]}
      naming={NAMING}
      redial={redialing().redial}
      onRefuse={refuseLoudly}
      signIn={null}
    />,
    TIMED,
  );
  expect(view.getByRole("status")).toBeTruthy();
  expect(view.queryByRole("button")).toBeNull();
});

const noting = (notes: AskNote[]): AskNotifier => ({
  notify: async (note) => {
    notes.push(note);
  },
});

test("crossing the threshold sends exactly one notification, and reconnecting sends one that it is back", () => {
  const notes: AskNote[] = [];
  const notifier = noting(notes);
  const view = render(
    <OutOfReachNotes machines={[HERE]} notifier={notifier} naming={NAMING} />,
  );
  view.rerender(
    <OutOfReachNotes
      machines={[HERE, devbox(false, true)]}
      notifier={notifier}
      naming={NAMING}
    />,
  );
  expect(notes).toEqual([]);
  view.rerender(
    <OutOfReachNotes
      machines={[HERE, devbox(true, true)]}
      notifier={notifier}
      naming={NAMING}
    />,
  );
  view.rerender(
    <OutOfReachNotes
      machines={[
        HERE,
        {
          ...devbox(true, true),
          reach: {
            kind: "down",
            since: SINCE,
            cause: "no connection could be opened",
            alerting: true,
          },
        },
      ]}
      notifier={notifier}
      naming={NAMING}
    />,
  );
  expect(notes).toEqual([
    {
      title: "devbox is out of reach",
      body: `devbox has been out of reach since 21:56: ${CAUSE}.`,
    },
  ]);
  view.rerender(
    <OutOfReachNotes
      machines={[HERE, BACK]}
      notifier={notifier}
      naming={NAMING}
    />,
  );
  expect(notes).toEqual([
    {
      title: "devbox is out of reach",
      body: `devbox has been out of reach since 21:56: ${CAUSE}.`,
    },
    { title: "devbox is back", body: "Tend reaches it again." },
  ]);
});

test("a machine already alerting when the window opens shows no notification, a brief drop never notifies, and a note that fails is swallowed", async () => {
  const notes: AskNote[] = [];
  const notifier = noting(notes);
  const view = render(
    <OutOfReachNotes
      machines={[HERE, devbox(true, true)]}
      notifier={notifier}
      naming={NAMING}
    />,
  );
  expect(notes).toEqual([]);
  view.rerender(
    <OutOfReachNotes
      machines={[HERE, BACK]}
      notifier={notifier}
      naming={NAMING}
    />,
  );
  expect(notes.map((note) => note.title)).toEqual(["devbox is back"]);
  view.rerender(
    <OutOfReachNotes
      machines={[HERE, devbox(false, true)]}
      notifier={notifier}
      naming={NAMING}
    />,
  );
  view.rerender(
    <OutOfReachNotes
      machines={[HERE, BACK]}
      notifier={notifier}
      naming={NAMING}
    />,
  );
  expect(notes.map((note) => note.title)).toEqual(["devbox is back"]);
  const failing: AskNotifier = {
    notify: () => Promise.reject(new Error("the system refused the note")),
  };
  view.rerender(
    <OutOfReachNotes
      machines={[HERE, devbox(true, true)]}
      notifier={failing}
      naming={NAMING}
    />,
  );
  await act(async () => {});
  expect(view.container.textContent).toBe("");
});

test("a machine the person stopped draws no banner and sends no notification, however long it stays stopped", () => {
  const stopped: MachineEntry = {
    kind: "notConnected",
    machine: "devbox",
    lastConnected: SINCE,
    reach: { kind: "stopped", at: SINCE },
    redials: false,
  };
  const sent: AskNote[] = [];
  const notifier: AskNotifier = {
    notify: async (note) => {
      sent.push(note);
    },
  };
  const view = render(
    <OutOfReachBanners
      machines={[HERE, stopped]}
      naming={NAMING}
      redial={async () => null}
      signIn={null}
      onRefuse={refuseLoudly}
    />,
    TIMED,
  );
  const notes = render(
    <OutOfReachNotes
      machines={[HERE, BACK]}
      notifier={notifier}
      naming={NAMING}
    />,
  );
  notes.rerender(
    <OutOfReachNotes
      machines={[HERE, stopped]}
      notifier={notifier}
      naming={NAMING}
    />,
  );
  expect([view.container.textContent, sent]).toEqual(["", []]);
});

test("a machine whose sign-in has run out offers Sign in for that machine first and Try again now beside it, and the sign-in opens under its banner", async () => {
  const begun: string[] = [];
  const calls = (machine: string): MachineSignInCalls => ({
    begin: async () => {
      begun.push(machine);
      return {
        key: "k-1",
        page: {
          kind: "anywhere",
          url: "https://sign-in.example.test/authorize",
        },
        code: { kind: "asked" },
      };
    },
    finish: async () => ({
      step: 1,
      status: { kind: "checking", startOver: false },
    }),
    status: async () => ({ step: 0, status: { kind: "waiting" } }),
    cancel: async () => ({
      step: 1,
      status: { kind: "failed", why: "The sign-in was cancelled.", said: [] },
    }),
    underWay: async () => null,
  });
  const signedOut: MachineEntry = {
    kind: "notConnected",
    machine: "devbox",
    lastConnected: null,
    reach: {
      kind: "signedOut",
      since: SINCE,
      cause: "its sign-in has run out",
      alerting: true,
    },
    redials: true,
  };
  const words: Words = {
    open: () => {},
    copy: async () => {},
    file: async () => ({ kind: "opened" }),
    notice: () => {},
    tendies: NO_TENDY_REFS,
    machine: null,
  };
  const view = render(
    <WordsContext.Provider value={words}>
      <TimersContext.Provider value={manualClock(NOW)}>
        <OutOfReachBanners
          machines={[HERE, signedOut]}
          naming={NAMING}
          redial={redialing().redial}
          signIn={calls}
          onRefuse={refuseLoudly}
        />
      </TimersContext.Provider>
    </WordsContext.Provider>,
  );
  expect(view.getByRole("status").textContent).toBe(
    "devbox has been out of reach since 21:56: its sign-in has run out.Sign inTry again now",
  );
  await act(
    async () =>
      void fireEvent.click(view.getByRole("button", { name: "Sign in" })),
  );
  expect([
    begun,
    view.getByLabelText("Code from the sign-in page").getAttribute("type"),
    view.getByRole("button", { name: "Try again now" }).textContent,
  ]).toEqual([["devbox"], "password", "Try again now"]);
});
