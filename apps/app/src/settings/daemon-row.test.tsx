import { openMenu } from "../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";

import { useState, type ReactElement } from "react";

import type { Call } from "../../../../packages/client/src/index";
import {
  answered,
  fakeClient,
  type FakeClient,
} from "../../../../packages/client/src/fake";
import {
  BuildId,
  type DaemonReport,
  type MachineEntry,
  type MachineLink,
  type MachineStart,
  type OwnHandOff,
  type WorkState,
} from "../../../../packages/protocol/src/index";
import type { Data } from "../../../../packages/view/src/index";
import {
  fixture,
  fromDevboxFixture,
  linkDownFixture,
} from "../../../../packages/view/src/fake";
import { manualClock } from "../../../../packages/world/src/fake";
import { TimersContext, useEvery } from "../kit/timers";
import { TEST_VIEWER } from "../../test-support/picker";
import {
  atWorkOn,
  daemonCallsOf,
  daemonFactsOf,
  daemonView,
  reachStatusOf,
  DaemonRow,
  stopLines,
  type AtWork,
} from "./daemon-row";
import { LINKS_EVERY_MS, linksOf, useMachineLinks } from "../use-machine-links";
import { machineSignInCalls } from "../reach/sign-in";
import { WordsContext, type Words } from "../transcript/markdown";
import { NO_TENDY_REFS } from "../transcript/tendy-refs";

afterEach(cleanup);

const NOW = Date.parse("2026-11-19T21:50:00.000Z");
const AT = "2026-11-19T21:40:00.000Z";
const CONNECTED: MachineEntry = { kind: "connected", machine: "devbox" };
const STOPPED: MachineEntry = {
  kind: "notConnected",
  machine: "devbox",
  lastConnected: AT,
  reach: { kind: "stopped", at: AT },
  redials: false,
};
const DOWN: MachineEntry = {
  kind: "notConnected",
  machine: "devbox",
  lastConnected: AT,
  reach: {
    kind: "down",
    since: AT,
    cause: "no connection could be opened",
    alerting: false,
  },
  redials: true,
};

const handingOf = (
  start: MachineStart,
  ownHandOff: OwnHandOff,
): MachineLink => ({
  machine: "devbox",
  host: "tend-devbox",
  link: { kind: "connected" },
  seen: AT,
  build: "b1d2" as never,
  start,
  ownHandOff,
});

const linkOf = (start: MachineStart): MachineLink =>
  handingOf(start, { kind: "clear" });

const HANDED_NOT =
  "your folder /Users/ada/tend could not be put on devbox: the bulk lane to devbox closed while the archive was on its way";

const HERE_REPORT: DaemonReport = {
  build: BuildId.spelled("0.1.19+bbbbbbbbbbbb"),
  startedAt: AT,
  phases: [],
  groups: [],
};

const onBuild = (build: string): MachineLink => ({
  ...linkOf({ kind: "steady" }),
  build: BuildId.spelled(build),
});

const NOBODY: AtWork = { continues: [], judging: 0 };

const time = (at: string): string =>
  new Intl.DateTimeFormat(TEST_VIEWER.locale, {
    timeZone: TEST_VIEWER.timeZone,
    hour: "numeric",
    minute: "2-digit",
  }).format(Date.parse(at));

describe("what a linked machine's daemon row says, and the presses it offers", () => {
  test("each state reads in words, with the presses that fit it", () => {
    const views = [
      daemonView(
        "devbox",
        CONNECTED,
        linkOf({ kind: "steady" }),
        null,
        NOW,
        TEST_VIEWER,
      ),
      daemonView(
        "devbox",
        STOPPED,
        linkOf({ kind: "steady" }),
        null,
        NOW,
        TEST_VIEWER,
      ),
      daemonView(
        "devbox",
        CONNECTED,
        linkOf({ kind: "stopping" }),
        null,
        NOW,
        TEST_VIEWER,
      ),
      daemonView(
        "devbox",
        CONNECTED,
        linkOf({
          kind: "placing",
          build: "b1d2" as never,
          step: { kind: "sending", arrived: 51_380_224, bytes: 170_515_338 },
        }),
        null,
        NOW,
        TEST_VIEWER,
      ),
      daemonView(
        "devbox",
        DOWN,
        linkOf({ kind: "failed", why: "the far ends socket is taken" }),
        null,
        NOW,
        TEST_VIEWER,
      ),
      daemonView(
        "devbox",
        CONNECTED,
        linkOf({ kind: "stillHeld", pid: 4242 }),
        null,
        NOW,
        TEST_VIEWER,
      ),
      daemonView(
        "devbox",
        DOWN,
        linkOf({ kind: "steady" }),
        null,
        NOW,
        TEST_VIEWER,
      ),
      daemonView("devbox", CONNECTED, null, null, NOW, TEST_VIEWER),
      daemonView(
        "devbox",
        CONNECTED,
        handingOf({ kind: "steady" }, { kind: "failed", why: HANDED_NOT }),
        null,
        NOW,
        TEST_VIEWER,
      ),
    ];
    expect(views).toEqual([
      {
        words: `Linked over ssh · Tend b1d2 · connected since ${time(AT)}`,
        status: { tone: "fine", words: "running" },
        presses: ["stop", "restart"],
        ownHandOff: null,
      },
      {
        words: `Stopped by you at ${time(AT)}`,
        status: { tone: "off", words: "stopped" },
        presses: ["start"],
        ownHandOff: null,
      },
      {
        words: "Stopping",
        status: { tone: "off", words: "stopping" },
        presses: [],
        ownHandOff: null,
      },
      {
        words: "sending Tend b1d2 to devbox: 49 of 163 MB",
        status: { tone: "off", words: "updating" },
        presses: ["stop"],
        ownHandOff: null,
      },
      {
        words: "Tend did not start on devbox: the far ends socket is taken",
        status: { tone: "warn", words: "not running" },
        presses: ["stop", "restart"],
        ownHandOff: null,
      },
      {
        words:
          "Tend on devbox would not stop: the daemon with pid 4242 still holds its folder",
        status: { tone: "warn", words: "not running" },
        presses: ["forceStop", "start"],
        ownHandOff: null,
      },
      {
        words: `since ${time(AT)} · no connection could be opened`,
        status: { tone: "off", words: "out of reach" },
        presses: ["stop", "restart"],
        ownHandOff: null,
      },
      {
        words: null,
        status: { tone: "fine", words: "running" },
        presses: [],
        ownHandOff: null,
      },
      {
        words: `Linked over ssh · Tend b1d2 · connected since ${time(AT)}`,
        status: { tone: "fine", words: "running" },
        presses: ["stop", "restart"],
        ownHandOff: HANDED_NOT,
      },
    ]);
  });

  test("Settings does not mark a machine lost while waiting for its first link reading", () => {
    const entry: MachineEntry = { ...DOWN, reach: { kind: "trying" } };
    expect(reachStatusOf(entry)?.words).toBe("connecting");
    expect(
      daemonView("devbox", entry, null, null, NOW, TEST_VIEWER).status.words,
    ).toBe("connecting");
  });

  test("a stale update cannot hide the outage, sign-in or Start in Settings", () => {
    const link: MachineLink = {
      ...linkOf({
        kind: "placing",
        build: HERE_REPORT.build,
        step: { kind: "fetching" },
      }),
      link: { kind: "updating" },
    };
    const view = (entry: MachineEntry) =>
      daemonView("devbox", entry, link, null, NOW, TEST_VIEWER);
    expect(view({ ...DOWN, reach: { kind: "trying" } })).toMatchObject({
      status: { words: "updating" },
      presses: ["stop"],
    });
    expect(view(DOWN)).toMatchObject({
      status: { words: "out of reach" },
      words: `since ${time(AT)} · no connection could be opened`,
      presses: ["stop", "restart"],
    });
    expect(
      view({
        ...DOWN,
        reach: {
          kind: "signedOut",
          since: AT,
          cause: "expired",
          alerting: true,
        },
      }),
    ).toMatchObject({
      status: { words: "signed out" },
    });
    expect(view(STOPPED)).toMatchObject({
      status: { words: "stopped" },
      presses: ["start"],
    });
  });

  test("a connected machine whose daemon is still starting can be stopped and restarted, so one that never finishes is not left with no press; one not connected yet offers none", () => {
    const pressesOf = (entry: MachineEntry, start: MachineStart) => {
      const { words, presses } = daemonView(
        "devbox",
        entry,
        linkOf(start),
        null,
        NOW,
        TEST_VIEWER,
      );
      return [words, presses];
    };
    expect([
      pressesOf(CONNECTED, { kind: "starting" }),
      pressesOf(DOWN, { kind: "starting" }),
      pressesOf(CONNECTED, { kind: "asking" }),
    ]).toEqual([
      ["Starting", ["stop", "restart"]],
      ["Starting", []],
      ["Starting", []],
    ]);
  });

  test("a linked machine on another build than this computer says so once on its line, and one on the same build carries the build alone", () => {
    const words = (far: string, here: BuildId | null): string | null =>
      daemonView("devbox", CONNECTED, onBuild(far), here, NOW, TEST_VIEWER)
        .words;
    expect([
      words("0.1.18+aaaaaaaaaaaa", HERE_REPORT.build),
      words("0.1.19+aaaaaaaaaaaa", HERE_REPORT.build),
      words("0.1.19+bbbbbbbbbbbb", HERE_REPORT.build),
      words("0.1.19+bbbbbbbbbbbb", null),
    ]).toEqual([
      `Linked over ssh · Tend 0.1.18, another build than this computer (0.1.19) · connected since ${time(AT)}`,
      `Linked over ssh · Tend 0.1.19, the same version as this computer but another build · connected since ${time(AT)}`,
      `Linked over ssh · Tend 0.1.19 · connected since ${time(AT)}`,
      `Linked over ssh · Tend 0.1.19 · connected since ${time(AT)}`,
    ]);
  });

  test("the confirm names the Tendies at work there, who carry on when it starts again, and says so in one line when none are", () => {
    expect(stopLines("devbox", NOBODY)).toEqual([
      "No Tendy is at work on devbox.",
    ]);
    expect(stopLines("devbox", { continues: ["Ada"], judging: 0 })).toEqual([
      "1 Tendy is at work on devbox: Ada. Stopping ends its turn now.",
      "When devbox starts again, Ada continues the interrupted work.",
    ]);
    expect(
      stopLines("devbox", {
        continues: ["Ada", "Bo", "Cy"],
        judging: 0,
      }),
    ).toEqual([
      "3 Tendies are at work on devbox: Ada, Bo and Cy. Stopping ends their turns now.",
      "When devbox starts again, Ada, Bo and Cy continue the interrupted work.",
    ]);
  });

  test("a Safety reviewer judging on a machine is not named or counted as a Tendy at work there, and the confirm says in words that stopping ends its judgment", () => {
    const data = fixture();
    const sedge = data.tendies.find((one) => one.id === "t-still-sedge")!;
    const atWork = atWorkOn(data, sedge.machine);
    expect([atWork.continues.includes(sedge.name), atWork.judging]).toEqual([
      false,
      1,
    ]);
    expect(stopLines("devbox", { ...NOBODY, judging: 1 })).toEqual([
      "No Tendy is at work on devbox.",
      "1 Safety reviewer is judging a call on devbox; stopping ends that judgment.",
    ]);
    expect(stopLines("devbox", { continues: ["Ada"], judging: 2 })[2]).toBe(
      "2 Safety reviewers are judging calls on devbox; stopping ends those judgments.",
    );
  });

  test("all Tendies working on that machine continue even with listeners off", () => {
    const base = fixture();
    const [first, second, third] = base.tendies;
    const working: WorkState = {
      kind: "working",
      verb: "Writing",
      silentFor: null,
    };
    const data: Data = {
      ...base,
      tendies: [
        { ...first!, machine: "devbox", state: working },
        { ...second!, machine: "devbox", state: { kind: "idle" } },
        { ...third!, machine: "local", state: working },
      ],
    };
    expect(atWorkOn(data, "devbox")).toEqual({
      continues: [first!.name],
      judging: 0,
    });
  });
});

describe("where each machine's facts put Home", () => {
  test("Home's own machine holds it here; every other machine names the machine it runs on; a move that waits names both ends; with no Home heard, no machine says", () => {
    const here = fixture();
    const away = fromDevboxFixture();
    const rootless: Data = {
      ...here,
      tendies: here.tendies.filter((tendy) => tendy.parent !== null),
    };
    const moving: Data = {
      ...here,
      tendies: here.tendies.map((tendy) =>
        tendy.parent === null
          ? { ...tendy, state: { kind: "moving", to: "devbox" } }
          : tendy,
      ),
    };
    const chooses: Data = {
      ...here,
      tendies: here.tendies.map((tendy) =>
        tendy.parent === null
          ? { ...tendy, state: { kind: "chooses", to: "devbox" } }
          : tendy,
      ),
    };
    expect([
      daemonFactsOf(here, "local").home,
      daemonFactsOf(here, "devbox").home,
      daemonFactsOf(away, "devbox").home,
      daemonFactsOf(rootless, "devbox").home,
      daemonFactsOf(moving, "devbox").home,
      daemonFactsOf(chooses, "devbox").home,
    ]).toEqual([
      { kind: "here" },
      { kind: "elsewhere", on: "local" },
      { kind: "elsewhere", on: "local" },
      { kind: "unheard" },
      { kind: "moving", from: "local", to: "devbox" },
      { kind: "took", from: "local", to: "devbox" },
    ]);
  });

  test("a machine out of reach names where Home runs and that Home cannot move to it", () => {
    expect([
      daemonFactsOf(linkDownFixture(), "devbox").home,
      daemonFactsOf(linkDownFixture(), "local").home,
    ]).toEqual([{ kind: "out of reach", on: "local" }, { kind: "here" }]);
  });
});

const daemonOn = (
  links: () => readonly MachineLink[],
  answer: (verb: string) => unknown,
): FakeClient =>
  fakeClient({
    reachable: true,
    stream: [],
    live: [],
    script: {
      "machines.links": () => answered(links()),
      "machines.press": (input) => answered(answer(input.verb)),
    },
  });

const clock = manualClock(0);

const shown = (row: ReactElement) =>
  render(<TimersContext.Provider value={clock}>{row}</TimersContext.Provider>);

const ALWAYS = (): boolean => true;

function Watched({
  call,
  ...props
}: Omit<Parameters<typeof DaemonRow>[0], "links" | "daemon" | "row"> & {
  readonly call: Call;
}) {
  const [daemon] = useState(() => daemonCallsOf(call));
  const [readLinks] = useState(() => linksOf(call));
  const links = useMachineLinks(
    readLinks,
    useEvery(),
    JSON.stringify(props.entry),
    ALWAYS,
  );
  return (
    <DaemonRow
      {...props}
      daemon={daemon}
      links={links}
      row={{ label: props.name, facts: [], items: [], under: null }}
    />
  );
}

const said = (one: Element): string =>
  `${one.textContent}:${one.querySelector("svg") === null ? "bare" : "glyph"}`;

const pressesIn = (view: ReturnType<typeof render>): readonly string[] =>
  [...view.container.querySelectorAll("button:not([aria-haspopup])")].map(said);

const more = (view: ReturnType<typeof render>): HTMLElement | null =>
  view.queryByRole("button", { name: /^More for / });

const offeredIn = async (
  view: ReturnType<typeof render>,
): Promise<readonly string[]> => {
  const trigger = more(view);
  if (trigger === null) return [];
  await act(async () => openMenu(trigger));
  const menu = within(document.body).getByRole("menu");
  const items = within(menu).getAllByRole("menuitem").map(said);
  await act(async () => void fireEvent.keyDown(menu, { key: "Escape" }));
  return items;
};

const chose = async (
  view: ReturnType<typeof render>,
  item: string,
): Promise<void> => {
  await act(async () => openMenu(more(view)!));
  await act(
    async () =>
      void fireEvent.click(
        within(document.body).getByRole("menuitem", { name: item }),
      ),
  );
};

describe("the daemon row on a linked machine's page", () => {
  test("it reads what the daemon is doing, and each press carries a glyph", async () => {
    const client = daemonOn(
      () => [linkOf({ kind: "steady" })],
      () => ({ kind: "done", done: { stopped: "devbox" } }),
    );
    const view = shown(
      <Watched
        call={client.call}
        ours={null}
        machine="devbox"
        name="devbox"
        entry={CONNECTED}
        atWork={NOBODY}
        now={NOW}
        viewer={TEST_VIEWER}
        signIn={null}
      />,
    );
    await waitFor(() =>
      expect(
        view.getByText(
          `Linked over ssh · Tend b1d2 · connected since ${time(AT)}`,
        ),
      ).toBeTruthy(),
    );
    expect([pressesIn(view), await offeredIn(view)]).toEqual([
      [],
      ["Stop:glyph", "Restart:glyph"],
    ]);
  });

  test("it says when the linked machine runs another build than the one this computer's is handed, and reads no build itself", async () => {
    const client = fakeClient({
      reachable: true,
      stream: [],
      live: [],
      script: {
        "machines.links": () => answered([onBuild("0.1.18+aaaaaaaaaaaa")]),
        "daemon.report": () => answered(HERE_REPORT),
      },
    });
    const view = shown(
      <Watched
        call={client.call}
        ours={HERE_REPORT.build}
        machine="devbox"
        name="devbox"
        entry={CONNECTED}
        atWork={NOBODY}
        now={NOW}
        viewer={TEST_VIEWER}
        signIn={null}
      />,
    );
    await waitFor(() =>
      expect(
        view.getByText(
          `Linked over ssh · Tend 0.1.18, another build than this computer (0.1.19) · connected since ${time(AT)}`,
        ),
      ).toBeTruthy(),
    );
    expect(client.calls.filter((one) => one.name === "daemon.report")).toEqual(
      [],
    );
  });

  test("Stop asks first, naming the Tendies at work, and acts only once confirmed", async () => {
    const client = daemonOn(
      () => [linkOf({ kind: "steady" })],
      () => ({ kind: "done", done: { stopped: "devbox" } }),
    );
    const view = shown(
      <Watched
        call={client.call}
        ours={null}
        machine="devbox"
        name="devbox"
        entry={CONNECTED}
        atWork={{ continues: ["Ada"], judging: 0 }}
        now={NOW}
        viewer={TEST_VIEWER}
        signIn={null}
      />,
    );
    await waitFor(() => expect(more(view)).not.toBeNull());
    await chose(view, "Stop");
    const dialog = view.getByRole("alertdialog", {
      name: "Stop devbox's daemon?",
    });
    expect(dialog.textContent).toContain(
      "1 Tendy is at work on devbox: Ada. Stopping ends its turn now.",
    );
    expect(client.calls.filter((one) => one.name === "machines.press")).toEqual(
      [],
    );
    await act(
      async () =>
        void fireEvent.click(view.getByRole("button", { name: "Stop daemon" })),
    );
    expect(
      client.calls
        .filter((one) => one.name === "machines.press")
        .map((one) => one.input),
    ).toEqual([{ machine: "devbox", verb: "stop" }]);
    expect(view.queryByRole("alertdialog")).toBeNull();
  });

  test("a stop that did not take shows its words and offers Force stop, which asks first too", async () => {
    let start: MachineStart = { kind: "steady" };
    const client = daemonOn(
      () => [linkOf(start)],
      (verb) => {
        if (verb === "stop") start = { kind: "stillHeld", pid: 4242 };
        return verb === "stop"
          ? {
              kind: "refused",
              refusal: {
                kind: { kind: "invalid" },
                why: "devbox's daemon, pid 4242, was asked to stop and still holds its folder after 30 s: Force stop ends it",
              },
            }
          : { kind: "done", done: { stopped: "devbox" } };
      },
    );
    const view = shown(
      <Watched
        call={client.call}
        ours={null}
        machine="devbox"
        name="devbox"
        entry={CONNECTED}
        atWork={NOBODY}
        now={NOW}
        viewer={TEST_VIEWER}
        signIn={null}
      />,
    );
    await waitFor(() => expect(more(view)).not.toBeNull());
    await chose(view, "Stop");
    await act(
      async () =>
        void fireEvent.click(view.getByRole("button", { name: "Stop daemon" })),
    );
    await waitFor(() =>
      expect(view.getByRole("alert").textContent).toBe(
        "devbox's daemon, pid 4242, was asked to stop and still holds its folder after 30 s: Force stop ends it",
      ),
    );
    expect(await offeredIn(view)).toEqual(["Force stop:glyph", "Start:glyph"]);
    await chose(view, "Force stop");
    expect(
      view.getByRole("alertdialog", { name: "Force stop devbox's daemon?" })
        .textContent,
    ).toContain("pid 4242");
    await act(
      async () =>
        void fireEvent.click(
          view.getByRole("button", { name: "Kill pid 4242" }),
        ),
    );
    expect(
      client.calls
        .filter((one) => one.name === "machines.press")
        .map((one) => one.input),
    ).toEqual([
      { machine: "devbox", verb: "stop" },
      { machine: "devbox", verb: "forceStop" },
    ]);
  });

  test("a stopped machine offers Start alone, which acts at once", async () => {
    const client = daemonOn(
      () => [linkOf({ kind: "steady" })],
      () => ({ kind: "done", done: { started: "devbox" } }),
    );
    const view = shown(
      <Watched
        call={client.call}
        ours={null}
        machine="devbox"
        name="devbox"
        entry={STOPPED}
        atWork={NOBODY}
        now={NOW}
        viewer={TEST_VIEWER}
        signIn={null}
      />,
    );
    await waitFor(() =>
      expect(view.getByText(`Stopped by you at ${time(AT)}`)).toBeTruthy(),
    );
    await waitFor(() => expect(more(view)).not.toBeNull());
    expect(await offeredIn(view)).toEqual(["Start:glyph"]);
    await chose(view, "Start");
    expect(
      client.calls
        .filter((one) => one.name === "machines.press")
        .map((one) => one.input),
    ).toEqual([{ machine: "devbox", verb: "start" }]);
  });

  test("a hand-off of your folder that fails shows on the row in its own words whole, and the next one that works clears it", async () => {
    let handOff: OwnHandOff = { kind: "clear" };
    const client = daemonOn(
      () => [handingOf({ kind: "steady" }, handOff)],
      () => ({ kind: "done", done: {} }),
    );
    const view = shown(
      <Watched
        call={client.call}
        ours={null}
        machine="devbox"
        name="devbox"
        entry={CONNECTED}
        atWork={NOBODY}
        now={NOW}
        viewer={TEST_VIEWER}
        signIn={null}
      />,
    );
    await waitFor(() =>
      expect(
        view.getByText(
          `Linked over ssh · Tend b1d2 · connected since ${time(AT)}`,
        ),
      ).toBeTruthy(),
    );
    const before = view.queryByRole("alert");
    handOff = { kind: "failed", why: HANDED_NOT };
    await act(async () => clock.advance(LINKS_EVERY_MS));
    await waitFor(() =>
      expect(view.getByRole("alert").textContent).toBe(HANDED_NOT),
    );
    handOff = { kind: "clear" };
    await act(async () => clock.advance(LINKS_EVERY_MS));
    await waitFor(() => expect(view.queryByRole("alert")).toBeNull());
    expect([
      before,
      view.getByText(
        `Linked over ssh · Tend b1d2 · connected since ${time(AT)}`,
      ).textContent,
      await offeredIn(view),
    ]).toEqual([
      null,
      `Linked over ssh · Tend b1d2 · connected since ${time(AT)}`,
      ["Stop:glyph", "Restart:glyph"],
    ]);
  });

  test("the links it picks from are read again on each beat while it is shown, and no more once it leaves the page", async () => {
    const client = daemonOn(
      () => [linkOf({ kind: "steady" })],
      () => ({ kind: "done", done: {} }),
    );
    const asked = (): number =>
      client.calls.filter((one) => one.name === "machines.links").length;
    const view = shown(
      <Watched
        call={client.call}
        ours={null}
        machine="devbox"
        name="devbox"
        entry={CONNECTED}
        atWork={NOBODY}
        now={NOW}
        viewer={TEST_VIEWER}
        signIn={null}
      />,
    );
    await waitFor(() => expect(asked()).toBe(1));
    await act(async () => clock.advance(LINKS_EVERY_MS));
    await waitFor(() => expect(asked()).toBe(2));
    view.unmount();
    await act(async () => clock.advance(LINKS_EVERY_MS * 3));
    expect(asked()).toBe(2);
  });

  test("on a second machine's own page, where the machine you sit at is no link this daemon keeps, the row reads its state and offers no press", async () => {
    const client = daemonOn(
      () => [],
      () => ({ kind: "done", done: {} }),
    );
    const view = shown(
      <Watched
        call={client.call}
        ours={null}
        machine="local"
        name="the machine you sit at"
        entry={CONNECTED}
        atWork={NOBODY}
        now={NOW}
        viewer={TEST_VIEWER}
        signIn={null}
      />,
    );
    await waitFor(() =>
      expect(client.calls.some((one) => one.name === "machines.links")).toBe(
        true,
      ),
    );
    expect([
      view.container.querySelector("[data-status]")?.textContent,
      view.container.querySelector("[data-row-sub]"),
      pressesIn(view),
      more(view),
    ]).toEqual(["running", null, [], null]);
  });
});

describe("the daemon row of a machine whose sign-in has run out", () => {
  const SIGNED_OUT: MachineEntry = {
    kind: "notConnected",
    machine: "devbox",
    lastConnected: AT,
    reach: {
      kind: "signedOut",
      since: AT,
      cause: "its sign-in has run out",
      alerting: false,
    },
    redials: true,
  };
  const WORDS: Words = {
    open: () => {},
    copy: async () => {},
    file: async () => ({ kind: "opened" }),
    notice: () => {},
    tendies: NO_TENDY_REFS,
    machine: null,
  };

  test("offers Sign in beside its presses, which starts that machine's sign-in and opens the sign-in panel under the row", async () => {
    const client = fakeClient({
      reachable: true,
      stream: [],
      live: [],
      script: {
        "machines.links": () => answered([linkOf({ kind: "steady" })]),
        "machines.signIn.begin": () =>
          answered({
            key: "k-1",
            page: {
              kind: "anywhere",
              url: "https://sign-in.example.test/authorize",
            },
            code: { kind: "asked" },
          }),
        "machines.signIn.status": () =>
          answered({ step: 0, status: { kind: "waiting" } }),
        "machines.signIn.underWay": () => answered(null),
      },
    });
    const view = render(
      <WordsContext.Provider value={WORDS}>
        <TimersContext.Provider value={clock}>
          <Watched
            call={client.call}
            ours={null}
            machine="devbox"
            name="devbox"
            entry={SIGNED_OUT}
            atWork={NOBODY}
            now={NOW}
            viewer={TEST_VIEWER}
            signIn={machineSignInCalls(client.call, "devbox")}
          />
        </TimersContext.Provider>
      </WordsContext.Provider>,
    );
    await waitFor(() =>
      expect(view.getByText("The sign-in to devbox has run out.")).toBeTruthy(),
    );
    expect([pressesIn(view), await offeredIn(view)]).toEqual([
      ["Sign in:glyph"],
      ["Stop:glyph", "Restart:glyph"],
    ]);
    await act(
      async () =>
        void fireEvent.click(view.getByRole("button", { name: "Sign in" })),
    );
    expect(
      client.calls
        .filter((one) => one.name === "machines.signIn.begin")
        .map((one) => one.input),
    ).toEqual([{ machine: "devbox" }]);
    expect([
      view.getByLabelText("Code from the sign-in page").getAttribute("type"),
      pressesIn(view),
    ]).toEqual(["password", ["Finish signing in:glyph", "Cancel:glyph"]]);
  });
});
