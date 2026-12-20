import "../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render } from "@testing-library/react";

import {
  answered,
  fakeClient,
  type FakeClient,
} from "../../../../packages/client/src/fake";
import type { Client } from "../../../../packages/client/src/index";
import type { MachineEntry } from "../../../../packages/protocol/src/index";
import {
  manualClock,
  type ManualClock,
} from "../../../../packages/world/src/fake";
import { TimersContext } from "../kit/tip";
import {
  awaySentence,
  MachineAwayBanner,
  retryOf,
  UNREACHABLE_AFTER_MS,
  useMachineAway,
} from "./away";
import { machineSignInCalls } from "./sign-in";
import { WordsContext, type Words } from "../transcript/markdown";
import { NO_TENDY_REFS } from "../transcript/tendy-refs";

afterEach(cleanup);

const START = Date.parse("2026-11-19T10:00:00.000Z");
const SINCE = new Date(START).toISOString();

const down = (since: string, redials: boolean): MachineEntry => ({
  kind: "notConnected",
  machine: "devbox",
  lastConnected: null,
  reach: {
    kind: "down",
    since,
    cause: "no connection could be opened",
    alerting: false,
  },
  redials,
});
const trying: MachineEntry = {
  kind: "notConnected",
  machine: "devbox",
  lastConnected: null,
  reach: { kind: "trying" },
  redials: true,
};
const signIn: MachineEntry = {
  kind: "notConnected",
  machine: "devbox",
  lastConnected: null,
  reach: {
    kind: "signedOut",
    since: SINCE,
    cause: "its sign-in has run out",
    alerting: false,
  },
  redials: true,
};
const back: MachineEntry = { kind: "connected", machine: "devbox" };
const stopped: MachineEntry = {
  kind: "notConnected",
  machine: "devbox",
  lastConnected: SINCE,
  reach: { kind: "stopped", at: SINCE },
  redials: false,
};
const HERE: MachineEntry = {
  kind: "here",
  machine: "local",
  newHome: { kind: "offered" },
  unreached: null,
};

const redialling = (): FakeClient =>
  fakeClient({
    reachable: true,
    stream: [],
    live: [],
    script: {
      "machines.press": () =>
        answered({ kind: "done", done: { redialled: "devbox" } }),
    },
  });

function Away({
  machines,
  machine,
  call,
}: {
  readonly machines: readonly MachineEntry[];
  readonly machine: string;
  readonly call: Client["call"];
}) {
  const away = useMachineAway(machines, machine);
  return away === null ? null : (
    <MachineAwayBanner
      away={away}
      name={machine}
      retry={retryOf(call, machines, machine, () => {})}
      signIn={null}
      moveHome={null}
    />
  );
}

const mounted = (clock: ManualClock, machines: readonly MachineEntry[]) => {
  const client = redialling();
  const call = client.call;
  const tree = (now: readonly MachineEntry[]) => (
    <TimersContext.Provider value={clock}>
      <Away machines={now} machine="devbox" call={call} />
      <Away machines={now} machine="devbox" call={call} />
      <Away machines={now} machine="local" call={call} />
    </TimersContext.Provider>
  );
  const view = render(tree(machines));
  return {
    view,
    client,
    rerender: (now: readonly MachineEntry[]) => view.rerender(tree(now)),
  };
};

const pass = async (clock: ManualClock, ms: number): Promise<void> => {
  await act(async () => {
    clock.advance(ms);
  });
};

const said = (view: ReturnType<typeof render>): readonly string[] =>
  [...view.container.querySelectorAll('[role="status"], [role="alert"]')].map(
    (banner) => `${banner.getAttribute("role")}:${banner.textContent}`,
  );

describe("a conversation says its machine is away", () => {
  test("a machine reconnecting inside the window reads calm: reconnecting, busy and with no press, never unreachable", async () => {
    const clock = manualClock(START);
    const { view } = mounted(clock, [HERE, down(SINCE, true)]);
    expect(said(view)).toEqual([
      "status:Reconnecting to devbox. This chat may be behind.",
      "status:Reconnecting to devbox. This chat may be behind.",
    ]);
    expect(
      view
        .getAllByRole("status")
        .map((banner) => banner.getAttribute("aria-busy")),
    ).toEqual(["true", "true"]);
    await pass(clock, UNREACHABLE_AFTER_MS - 1);
    expect(said(view)).toEqual([
      "status:Reconnecting to devbox. This chat may be behind.",
      "status:Reconnecting to devbox. This chat may be behind.",
    ]);
    expect(view.queryByRole("button")).toBeNull();
  });

  test("a machine away past the window turns unreachable on its own, counted from the data's since, for every conversation on that machine", async () => {
    const clock = manualClock(START + 30_000);
    const { view } = mounted(clock, [HERE, down(SINCE, true)]);
    await pass(clock, UNREACHABLE_AFTER_MS - 30_000);
    expect(said(view)).toEqual([
      "alert:devbox is unreachable. This chat stopped updating.Retry",
      "alert:devbox is unreachable. This chat stopped updating.Retry",
    ]);
  });

  test("a machine already away longer than the window reads unreachable at once", () => {
    const clock = manualClock(START + UNREACHABLE_AFTER_MS);
    const { view } = mounted(clock, [HERE, down(SINCE, true)]);
    expect(said(view)[0]).toBe(
      "alert:devbox is unreachable. This chat stopped updating.Retry",
    );
  });

  test("coming back forgets the absence: the next drop starts a fresh window", async () => {
    const clock = manualClock(START);
    const { view, rerender } = mounted(clock, [HERE, down(SINCE, true)]);
    await pass(clock, UNREACHABLE_AFTER_MS - 10_000);
    rerender([HERE, back]);
    expect(said(view)).toEqual([]);
    await pass(clock, 5_000);
    rerender([HERE, down(new Date(clock.now()).toISOString(), true)]);
    await pass(clock, UNREACHABLE_AFTER_MS - 1);
    expect(said(view)[0]).toBe(
      "status:Reconnecting to devbox. This chat may be behind.",
    );
    await pass(clock, 1);
    expect(said(view)[0]).toBe(
      "alert:devbox is unreachable. This chat stopped updating.Retry",
    );
  });

  test("a link that waits for a sign-in reads as signed out at once and stays so past the window, with Retry, until the machine answers", async () => {
    const clock = manualClock(START);
    const { view, rerender } = mounted(clock, [HERE, signIn]);
    expect(said(view)[0]).toBe(
      "alert:devbox needs you to sign in. This chat stopped updating.Retry",
    );
    await pass(clock, UNREACHABLE_AFTER_MS);
    expect(said(view)[0]).toBe(
      "alert:devbox needs you to sign in. This chat stopped updating.Retry",
    );
    rerender([HERE, back]);
    expect(said(view)).toEqual([]);
  });

  test("a link redialing before any try has failed reads calm, and a machine that is reached or is this one draws nothing", () => {
    const clock = manualClock(START);
    const { view, rerender } = mounted(clock, [HERE, trying]);
    expect(said(view)[0]).toBe(
      "status:Reconnecting to devbox. This chat may be behind.",
    );
    rerender([HERE, back]);
    expect(said(view)).toEqual([]);
  });

  test("Retry redials that conversation's machine, and a machine whose presses are refused here draws no press", async () => {
    const clock = manualClock(START + UNREACHABLE_AFTER_MS);
    const { view, client, rerender } = mounted(clock, [
      HERE,
      down(SINCE, true),
    ]);
    const retry = view.getAllByRole("button", { name: "Retry" })[0]!;
    expect(retry.querySelector("svg")).not.toBeNull();
    await act(async () => void fireEvent.click(retry));
    expect(client.calls).toEqual([
      {
        name: "machines.press",
        input: { machine: "devbox", verb: "reconnect" },
      },
    ]);
    rerender([HERE, down(SINCE, false)]);
    expect([said(view)[0], view.queryByRole("button")]).toEqual([
      "alert:devbox is unreachable. This chat stopped updating.",
      null,
    ]);
  });

  test("each way a machine is away says what it means for the chat", () => {
    expect([
      awaySentence("reconnecting", "devbox"),
      awaySentence("unreachable", "devbox"),
      awaySentence("signIn", "devbox"),
      awaySentence("stopped", "devbox"),
    ]).toEqual([
      "Reconnecting to devbox. This chat may be behind.",
      "devbox is unreachable. This chat stopped updating.",
      "devbox needs you to sign in. This chat stopped updating.",
      "devbox is stopped. Start it in devbox's settings.",
    ]);
  });

  test("a machine the person stopped says so in place of reconnecting, calm, with no press, and never turns unreachable", async () => {
    const clock = manualClock(START);
    const { view } = mounted(clock, [HERE, stopped]);
    expect(said(view)).toEqual([
      "status:devbox is stopped. Start it in devbox's settings.",
      "status:devbox is stopped. Start it in devbox's settings.",
    ]);
    expect(
      view
        .getAllByRole("status")
        .map((banner) => banner.getAttribute("aria-busy")),
    ).toEqual(["false", "false"]);
    await pass(clock, 2 * UNREACHABLE_AFTER_MS);
    expect([said(view)[0], view.queryByRole("button")]).toEqual([
      "status:devbox is stopped. Start it in devbox's settings.",
      null,
    ]);
  });
});

describe("a machine whose sign-in has run out offers the sign-in in its banner", () => {
  const PAGE = "https://sign-in.example.test/authorize?client=sky";
  const STARTED = {
    key: "k-1",
    page: { kind: "anywhere", url: PAGE },
    code: { kind: "asked" },
  } as const;
  const SIGNED_IN = { step: 2, status: { kind: "signedIn" } } as const;
  const signing = (): FakeClient => {
    let signedIn = false;
    return fakeClient({
      reachable: true,
      stream: [],
      live: [],
      script: {
        "machines.signIn.begin": () => answered(STARTED),
        "machines.signIn.complete": () => {
          signedIn = true;
          return answered(SIGNED_IN);
        },
        "machines.signIn.status": () =>
          answered({ step: 0, status: { kind: "waiting" } }),
        "machines.signIn.underWay": () =>
          answered(signedIn ? { started: STARTED, standing: SIGNED_IN } : null),
      },
    });
  };

  test("Sign in starts that machine's sign-in on the machine you sit at, links its page, takes the code where nothing else sees it, and once signed in says so until the machine is back", async () => {
    const retried: string[] = [];
    const client = signing();
    const opened: string[] = [];
    const words: Words = {
      open: (href) => void opened.push(href),
      copy: async () => {},
      file: async () => ({ kind: "opened" }),
      notice: () => {},
      tendies: NO_TENDY_REFS,
      machine: null,
    };
    const view = render(
      <WordsContext.Provider value={words}>
        <TimersContext.Provider value={manualClock(START)}>
          <MachineAwayBanner
            away="signIn"
            name="devbox"
            retry={() => void retried.push("devbox")}
            signIn={machineSignInCalls(client.call, "devbox")}
            moveHome={null}
          />
        </TimersContext.Provider>
      </WordsContext.Provider>,
    );
    expect(said(view)).toEqual([
      "alert:devbox needs you to sign in. This chat stopped updating.Sign inRetry",
    ]);
    await act(
      async () =>
        void fireEvent.click(view.getByRole("button", { name: "Retry" })),
    );
    const press = view.getByRole("button", { name: "Sign in" });
    expect(press.querySelector("svg")).not.toBeNull();
    await act(async () => void fireEvent.click(press));
    const page = view.getByRole("link", { name: "Open the sign-in page" });
    const code = view.getByLabelText("Code from the sign-in page");
    fireEvent.click(page);
    expect([
      opened,
      code.getAttribute("type"),
      view.queryByRole("button", { name: "Sign in" }),
    ]).toEqual([[PAGE], "password", null]);
    fireEvent.change(code, { target: { value: "code-from-the-page" } });
    await act(
      async () =>
        void fireEvent.click(
          view.getByRole("button", { name: "Finish signing in" }),
        ),
    );
    expect([
      retried,
      client.calls.filter(
        (one) =>
          one.name !== "machines.signIn.underWay" &&
          one.name !== "machines.signIn.status",
      ),
    ]).toEqual([
      ["devbox"],
      [
        { name: "machines.signIn.begin", input: { machine: "devbox" } },
        {
          name: "machines.signIn.complete",
          input: { machine: "devbox", key: "k-1", code: "code-from-the-page" },
        },
      ],
    ]);
    expect([
      view.queryByLabelText("Code from the sign-in page"),
      view.queryByRole("button", { name: "Sign in" }),
      said(view),
    ]).toEqual([
      null,
      null,
      ["status:Signed in. Reconnecting to devbox…Retry"],
    ]);
  });
});

describe("Home's conversation while its machine is unreachable and a copy of Home is kept here", () => {
  const banner = (away: "reconnecting" | "unreachable", moved: string[]) =>
    render(
      <MachineAwayBanner
        away={away}
        name="devbox"
        retry={() => moved.push("retry")}
        signIn={null}
        moveHome={() => moved.push("move")}
      />,
    );

  test("says the chat is Home as this machine last kept it and that sends wait, and offers Move Home here beside Retry", () => {
    const moved: string[] = [];
    const view = banner("unreachable", moved);
    fireEvent.click(view.getByRole("button", { name: "Move Home here" }));
    fireEvent.click(view.getByRole("button", { name: "Retry" }));
    expect([said(view), moved]).toEqual([
      [
        "alert:devbox is unreachable. This is Home as this machine last kept it, and what you send waits for devbox.RetryMove Home here",
      ],
      ["move", "retry"],
    ]);
  });

  test("while it is still reconnecting it reads calm, with no Move Home here", () => {
    const view = banner("reconnecting", []);
    expect([said(view), view.queryByRole("button")]).toEqual([
      ["status:Reconnecting to devbox. This chat may be behind."],
      null,
    ]);
  });
});
