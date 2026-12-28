import "../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { StrictMode } from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";
import {
  answered,
  failed,
  fakeClient,
  type Script,
} from "../../../packages/client/src/fake";
import { TendyId, tendJobListed } from "../../../packages/protocol/src/index";
import { FIXTURE_NOW, fixture } from "../../../packages/view/src/fake";
import { manualClock, seqIds } from "../../../packages/world/src/fake";
import { RESTING_APPEARANCE } from "../test-support/appearance";
import { bubblesFolded } from "../test-support/descriptions/ports";
import { pickingNothing } from "../test-support/files";
import {
  JUNIPER,
  NO_TRANSCRIPT,
  NOWHERE_OUTSIDE,
  manualEvery,
  TURNS_AT_ONCE,
} from "../test-support/garden-app-harness";
import { DESK_SCREENS, heldScreens } from "../test-support/screens";
import { fakeScroll } from "../test-support/scroll";
import { meetTendy } from "../test-support/meet";
import { memoryNotes } from "../test-support/starts";
import { fakeVisibility } from "../test-support/visibility";
import { NO_ALERTS } from "./asks/alerts";
import { revealInBrowser } from "./files/downloads";
import { FirstWindow } from "./first-home";
import { GardenApp, HOME_OPENING } from "./garden-app";
import { everyOf } from "./kit/timers";
import Tour from "./tour";
import { phoneWordsFor } from "../../../packages/view/src/phone-line";
import { openingOf } from "./shell/tabs";
import { relayReach, WINDOW_REACH } from "./kit/offered";
import { fakeStored } from "./stored/fake";

afterEach(cleanup);

const available = {
  kind: "here",
  machine: "local",
  newHome: { kind: "offered" },
  unreached: null,
} as const;
const bare = {
  ...fixture(),
  tendies: [],
  machines: [available],
  asks: [],
  homesAway: [],
};
const home = {
  ...bare,
  tendies: fixture().tendies.filter((one) => one.id === JUNIPER),
};
const pi = {
  kind: "found",
  adapter: "pi",
  called: "Pi",
  path: "/example/bin/pi",
};
const claude = {
  kind: "found",
  adapter: "claude-code",
  called: "Claude Code",
  path: "/example/bin/claude",
};
const keptAs = (id: string, value: unknown) => ({
  setting: { id, path: [], label: id, value, control: { kind: "json" } },
  heading: "Tend",
  job: tendJobListed("gardens"),
  chosen: true,
  from: { kind: "chosen", at: JUNIPER },
  above: { kind: "default" },
  critical: null,
  passes: null,
  aboveValue: [],
  default: [],
  items: null,
});
const firstRun = (answer: string) =>
  answered([
    keptAs("first-run", answer),
    keptAs("programs", []),
    keptAs("gate.safety", "reviewing"),
  ]);
const kept = () => answered({ kind: "done", done: { started: JUNIPER } });
const single: Script = {
  "machines.programs": () => answered([pi]),
  "tendies.startHome": kept,
};
const live = {
  kind: "stand",
  epoch: "welcome",
  n: 0,
  page: { rows: [], older: null, newer: null },
  open: [],
  queued: [],
} as const;

const start = (
  script: Script,
  stream = [bare] as readonly ReturnType<typeof fixture>[],
  mode: "main" | "board" | "phone" | "settings" = "main",
  screens = DESK_SCREENS,
) => {
  const client = fakeClient({
    live: [live],
    reachable: true,
    stream,
    script: {
      ...NO_TRANSCRIPT,
      "settings.list": () => firstRun("answered"),
      "machines.hosts": () => answered({ hosts: [], notes: [] }),
      "machines.links": () => answered([]),
      ...script,
    },
  });
  const reach =
    mode === "phone"
      ? relayReach({
          name: "phone",
          relay: "https://relay.test",
          words: phoneWordsFor("phone"),
          versions: { here: "0.0.1", computer: null, outdated: false },
          forget: async () => {},
        })
      : WINDOW_REACH;
  const opening =
    mode === "settings"
      ? openingOf([{ kind: "settings" }], { kind: "settings" })
      : HOME_OPENING;
  const clock = manualClock(FIXTURE_NOW);
  const practice = ({ onReturn }: { onReturn: () => void }) => (
    <Tour
      ports={{
        clock,
        every: everyOf(clock),
        appearance: RESTING_APPEARANCE,
        screens,
        scroll: fakeScroll(),
        visibility: fakeVisibility(),
        platform: "other",
        leaves: { random: () => 0, still: () => true },
      }}
      onReturn={onReturn}
    />
  );
  const app = render(
    <StrictMode>
      <FirstWindow.Provider value={mode === "board" ? "board" : "main"}>
        <GardenApp
          client={client}
          clock={clock}
          every={manualEvery().every}
          opening={opening}
          practice={practice}
          viewer={{ timeZone: "UTC", locale: "en-US" }}
          outside={NOWHERE_OUTSIDE}
          leaves={{ random: () => 0, still: () => true }}
          turn={TURNS_AT_ONCE}
          appearance={RESTING_APPEARANCE}
          ids={seqIds()}
          scroll={fakeScroll()}
          visibility={fakeVisibility()}
          files={pickingNothing}
          reveal={revealInBrowser}
          alerts={NO_ALERTS}
          updates={null}
          overlay={null}
          screens={screens}
          reach={reach}
          platform="other"
          stashes={bubblesFolded}
          stored={fakeStored()}
          starts={memoryNotes().notes}
        />
      </FirstWindow.Provider>
    </StrictMode>,
  );
  const inputs = (name: string) =>
    client.calls.filter((call) => call.name === name).map((call) => call.input);
  return {
    app,
    client,
    inputs,
    clock,
    starts: () => inputs("tendies.startHome"),
  };
};

test("the practice garden walks through its steps from Appearance and shortcuts, never from a new Home's talk, and sends nothing", async () => {
  const { app, inputs, starts, clock } = start(single, [home], "settings");
  const topic = await app.findByRole("button", {
    name: "Appearance and shortcuts",
  });
  await act(async () => void fireEvent.click(topic));
  const section = await app.findByRole("region", {
    name: "Appearance and shortcuts",
  });
  expect(app.getAllByRole("button", { name: "Take the tour" })).toHaveLength(1);
  expect(document.querySelector("[data-tour]")).toBeNull();
  await act(
    async () =>
      void fireEvent.click(
        within(section).getByRole("button", { name: "Take the tour" }),
      ),
  );
  const guide = await app.findByRole("region", { name: "Practice garden" });
  const next = () =>
    fireEvent.click(within(guide).getByRole("button", { name: "Next" }));
  await act(async () => void next());
  await act(async () => void next());
  await act(async () => clock.advance(100));
  expect(document.querySelector("[data-tour] [data-graph]")).not.toBeNull();
  const shell = document.querySelector<HTMLElement>(
    "[data-tour] [data-shell-body]",
  )!;
  await act(async () => void fireEvent.keyDown(shell, { key: "t" }));
  const question = document.activeElement as HTMLElement;
  expect(question.getAttribute("data-need")).toBe("you");
  expect(shell.contains(question)).toBe(true);
  expect(question).toBe(
    within(shell).getByRole("button", { name: "Merge #41 now, or wait?" }),
  );
  await act(async () => void fireEvent.click(question));
  const card = document.querySelector<HTMLElement>(
    '[data-tour] [data-ask="ask-merge-41"]',
  )!;
  await act(
    async () => void fireEvent.click(within(card).getAllByRole("radio")[1]!),
  );
  await act(
    async () =>
      void fireEvent.click(
        within(guide).getByRole("button", { name: "Skip the tour" }),
      ),
  );
  expect(document.querySelector("[data-tour]")).toBeNull();
  expect(starts()).toEqual([]);
  expect([
    ...inputs("tendies.say"),
    ...inputs("asks.answer"),
    ...inputs("terminals.open"),
    ...inputs("settings.write"),
  ]).toEqual([]);
});

test("the tour reopens from Appearance and shortcuts and returns to the same Settings row", async () => {
  const { app, starts } = start(single, [home], "settings");
  const topic = await app.findByRole("button", {
    name: "Appearance and shortcuts",
  });
  await act(async () => void fireEvent.click(topic));
  const section = await app.findByRole("region", {
    name: "Appearance and shortcuts",
  });
  const entry = within(section).getByRole("button", { name: "Take the tour" });
  await act(async () => void fireEvent.click(entry));
  await act(
    async () =>
      void fireEvent.click(app.getByRole("button", { name: "Skip the tour" })),
  );
  expect(await app.findByRole("button", { name: "Take the tour" })).toBe(entry);
  expect(document.activeElement).toBe(entry);
  expect(starts()).toEqual([]);
});

test("the tour's last words name the topic of Settings that takes the tour again", async () => {
  const { app } = start(single, [home], "settings");
  const topic = (name: string) =>
    within(
      app.getByRole("navigation", { name: "Settings sections" }),
    ).getByRole("button", { name });
  await app.findByRole("navigation", { name: "Settings sections" });
  await act(
    async () => void fireEvent.click(topic("Appearance and shortcuts")),
  );
  await act(
    async () =>
      void fireEvent.click(app.getByRole("button", { name: "Take the tour" })),
  );
  const guide = await app.findByRole("region", { name: "Practice garden" });
  for (;;) {
    const next = within(guide).queryByRole("button", { name: "Next" });
    if (next === null) break;
    await act(async () => void fireEvent.click(next));
  }
  const named = /in Settings under ([^.]+)\./.exec(guide.textContent)![1]!;
  await act(
    async () =>
      void fireEvent.click(
        within(guide).getAllByRole("button").at(-1) as HTMLElement,
      ),
  );
  await act(async () => void fireEvent.click(topic("Machines")));
  expect(app.queryByRole("button", { name: "Take the tour" })).toBeNull();
  await act(async () => void fireEvent.click(topic(named)));
  expect(app.getByRole("button", { name: "Take the tour" })).toBeTruthy();
});

test("even when starting Home in a touch layout the desktop tour is not offered", async () => {
  const { app, client } = start(
    single,
    [bare],
    "main",
    heldScreens("phone", "one"),
  );
  await meetTendy();
  await app.findByText("Starting Home with Pi…");
  await act(async () => client.show(home));
  expect(document.querySelector("[data-tour]")).toBeNull();
  expect(app.queryByText("Take the tour")).toBeNull();
});

test("the same Appearance and shortcuts section in a separate board window cannot launch practice", async () => {
  const { app } = start(single, [home], "board");
  await app.findByRole("tabpanel", { name: "Home" });
  await act(
    async () =>
      void fireEvent.keyDown(document.body, { key: ",", ctrlKey: true }),
  );
  const topic = await app.findByRole("button", {
    name: "Appearance and shortcuts",
  });
  await act(async () => void fireEvent.click(topic));
  const look = await app.findByRole("region", {
    name: "Appearance and shortcuts",
  });
  expect(
    within(look).queryByRole("button", { name: "Take the tour" }),
  ).toBeNull();
});

test("a lone program is found while Tendy sleeps and starts only after the person has met him", async () => {
  const { app, inputs, starts } = start(single);
  await waitFor(() =>
    expect(inputs("machines.programs")).toEqual([{ machine: "local" }]),
  );
  await act(async () => {});
  expect(starts()).toEqual([]);
  expect(app.queryByText("Starting Home with Pi…")).toBeNull();
  await meetTendy();
  await app.findByText("Starting Home with Pi…");
  expect(starts()).toEqual([{ machine: "local", program: "pi" }]);
  expect(inputs("machines.programs")).toHaveLength(1);
});

test("a topic pressed at the end of the setup is sent to Home as the person's own message, word for word", async () => {
  const { app, client, inputs } = start({
    ...single,
    "settings.write": kept,
    "tendies.say": () => answered({ kind: "done", done: { delivered: true } }),
  });
  await meetTendy();
  await act(async () => client.show(home));
  const conversation = await app.findByRole("region", {
    name: /Conversation with/,
  });
  for (const reply of [
    "Nice garden!",
    "Nothing yet",
    "Got it",
    "Yes, check them",
    "Good!",
    "No need",
  ])
    await act(
      async () =>
        void fireEvent.click(
          await within(conversation).findByRole("button", { name: reply }),
        ),
    );
  await act(
    async () =>
      void fireEvent.click(
        within(conversation).getByRole("button", {
          name: "What roles are there?",
        }),
      ),
  );
  await waitFor(() =>
    expect(
      inputs("tendies.say").map((said) => [
        (said as { tendy: unknown }).tendy,
        (said as { words: unknown }).words,
      ]),
    ).toEqual([[JUNIPER, "What roles are there?"]]),
  );
  expect(document.querySelector("[data-setup-tour]")).toBeNull();
});

test("one local program starts Home once, waits for the data stream, and opens its empty conversation without sending anything", async () => {
  const { app, client, inputs, starts } = start(single);
  await meetTendy();
  await app.findByText("Starting Home with Pi…");
  await act(async () => client.show(bare));
  expect(inputs("machines.programs")).toEqual([{ machine: "local" }]);
  expect(starts()).toEqual([{ machine: "local", program: "pi" }]);
  expect(inputs("machines.hosts")).toEqual([]);
  await act(async () => client.show(home));
  const conversation = await app.findByRole("region", {
    name: /Conversation with/,
  });
  expect(
    await within(conversation).findByRole("heading", {
      name: "This is Home, my garden. Every Tendy has one.",
    }),
  ).toBeDefined();
  expect(
    within(conversation).getAllByRole("button", { name: "Nice garden!" }),
  ).toHaveLength(1);
  expect(
    within(conversation).getByRole("textbox", { name: "Message" }).textContent,
  ).toBe("");
  expect([...inputs("settings.write"), ...inputs("tendies.say")]).toEqual([]);
  expect(app.queryByText("Go on to Safety")).toBeNull();
  expect(starts()).toHaveLength(1);
  await act(async () =>
    client.tell({
      kind: "change",
      n: 1,
      change: {
        kind: "row",
        row: {
          n: 0,
          at: "2026-11-11T11:31:00.000Z",
          row: {
            kind: "agent",
            words: "Here is the garden you requested.",
            ended: { kind: "whole" },
          },
        },
      },
    }),
  );
  await within(conversation).findByText("Here is the garden you requested.");
  expect(document.querySelector("[data-setup-tour]")).toBeNull();
});

test("a choice sends just the requested adapter, even when the board arrives before the start reply", async () => {
  const { app, client, starts } = start({
    ...single,
    "machines.programs": () => answered([pi, claude]),
  });
  await meetTendy();
  const choice = await app.findByRole("button", { name: "Claude Code" });
  expect(app.queryByText("Take the tour")).toBeNull();
  const release = client.holds();
  expect(starts()).toEqual([]);
  await act(async () => fireEvent.click(choice));
  await act(async () => client.show(home));
  expect(app.getByText("Starting Home with Claude Code…")).toBeDefined();
  await act(async () => release());
  await app.findByRole("textbox", { name: "Message" });
  expect(
    await app.findByRole("heading", { name: /This is Home, my garden/ }),
  ).toBeDefined();
  expect(starts()).toEqual([{ machine: "local", program: "claude-code" }]);
});

test("missing programs and a failed search allow retry or explicit manual setup", async () => {
  let attempts = 0;
  const { app, inputs, starts } = start({
    "machines.programs": () =>
      ++attempts === 1
        ? answered([{ kind: "missing", adapter: "pi", called: "Pi" }])
        : failed(500, "unknown", "Search failed"),
  });
  await meetTendy();
  fireEvent.click(await app.findByRole("button", { name: "Try again" }));
  expect((await app.findByRole("alert")).textContent).toContain(
    "Search failed",
  );
  expect(inputs("machines.hosts")).toEqual([]);
  fireEvent.click(app.getByRole("button", { name: "Set up manually" }));
  await app.findByRole("heading", { name: "Where should Home run?" });
  expect(starts()).toEqual([]);
});

test("a kept Home whose program failed to launch opens with a way to change the program, never creates another Home", async () => {
  const { app, client, starts } = start({
    ...single,
    "tendies.startHome": () =>
      answered({
        kind: "done",
        done: { started: JUNIPER, launchFailure: "Pi is signed out" },
      }),
  });
  await meetTendy();
  await waitFor(() => expect(starts()).toHaveLength(1));
  await act(async () => client.show(home));
  expect(await app.findByText(/Pi is signed out/)).toBeDefined();
  expect(app.queryByText("Take the tour")).toBeNull();
  fireEvent.click(app.getByRole("button", { name: "Open settings" }));
  await app.findByRole("tabpanel", { name: "Settings" });
  expect(starts()).toHaveLength(1);
  expect(document.querySelector("[data-setup-tour]")).toBeNull();
});

test("secondary windows, a machine waiting for a linked Home, and existing Homes do not discover or start a program", async () => {
  const pending = {
    ...bare,
    machines: [
      {
        ...available,
        newHome: { kind: "waiting", machines: ["loft"] } as const,
      },
    ],
  };
  const returned = {
    ...home,
    homesAway: [{ home: JUNIPER, to: { kind: "unnamed" } as const }],
  };
  for (const [data, mode] of [
    [bare, "board"],
    [bare, "phone"],
    [pending, "main"],
    [home, "main"],
    [returned, "main"],
  ] as const) {
    const { app, inputs, starts } = start(single, [data], mode);
    await act(async () => {});
    expect([inputs("machines.programs"), starts()]).toEqual([[], []]);
    expect(document.querySelector("[data-setup-tour]")).toBeNull();
    expect(app.queryByText("Take the tour")).toBeNull();
    expect(document.querySelector("[data-tour]")).toBeNull();
    cleanup();
  }
});

test("a previously open Settings pane gives way to a new Home, once", async () => {
  const { app, client } = start(single, [bare], "settings");
  await meetTendy();
  await app.findByText("Starting Home with Pi…");
  await act(async () => client.show(home));
  await app.findByRole("tabpanel", { name: "Home" });
  expect(await app.findByRole("textbox", { name: "Message" })).toBeDefined();
});

test("a Home that appears before program discovery returns cancels the proposed start", async () => {
  const pending = {
    ...bare,
    machines: [
      {
        ...available,
        newHome: { kind: "waiting", machines: ["loft"] } as const,
      },
    ],
  };
  const { app, client, inputs, starts } = start(single, [pending]);
  await meetTendy();
  await app.findByText(/Checking for an existing Home/);
  expect(app.getByRole("button", { name: "Review machines" })).toBeDefined();
  const release = client.holds();
  await act(async () => client.show(bare));
  expect(inputs("machines.programs")).toHaveLength(1);
  await act(async () => client.show(home));
  await act(async () => release());
  expect(starts()).toEqual([]);
  expect(document.querySelector("[data-setup-tour]")).toBeNull();
});

test("a refused start can be retried, and each click asks once", async () => {
  let attempts = 0;
  const { app, starts } = start({
    ...single,
    "tendies.startHome": () =>
      ++attempts === 1
        ? answered({
            kind: "refused",
            refusal: { kind: { kind: "invalid" }, why: "Pi is unavailable" },
          })
        : kept(),
  });
  await meetTendy();
  expect((await app.findByRole("alert")).textContent).toContain(
    "Pi is unavailable",
  );
  fireEvent.click(app.getByRole("button", { name: "Try again" }));
  await app.findByText("Starting Home with Pi…");
  expect(starts()).toHaveLength(2);
});

test("reviewing machines never grants permission to change Safety on a configured Home that arrives later", async () => {
  const pending = {
    ...bare,
    machines: [
      {
        ...available,
        newHome: { kind: "waiting", machines: ["loft"] } as const,
      },
    ],
  };
  const { app, client, inputs, starts } = start(single, [pending]);
  await meetTendy();
  fireEvent.click(await app.findByRole("button", { name: "Review machines" }));
  await act(async () => client.show(home));
  expect(app.queryByText("Go on to Safety")).toBeNull();
  expect(app.getByRole("tabpanel", { name: "Home" })).toBeDefined();
  expect([
    starts(),
    inputs("settings.write"),
    inputs("machines.programs"),
  ]).toEqual([[], [], []]);
});

test("the primary window recovers an unfinished manual Home, including one placed on a linked machine", async () => {
  const linked = {
    ...home,
    tendies: home.tendies.map((tendy) => ({ ...tendy, machine: "loft" })),
    homesAway: [
      { home: JUNIPER, to: { kind: "machine", machine: "loft" } as const },
    ],
  };
  for (const data of [home, linked]) {
    const { app, inputs, starts } = start(
      { ...single, "settings.list": () => firstRun("asks") },
      [data],
    );
    expect(await app.findByText("Go on to Safety")).toBeDefined();
    expect(inputs("settings.list").length).toBeGreaterThan(0);
    expect(starts()).toEqual([]);
    cleanup();
  }
});

test("a replacement Home recorded on a linked machine still gets its own unfinished setup, while a configured return does not", async () => {
  const old = TendyId.spelled("t-old-root");
  const onLoft = { kind: "machine", machine: "loft" } as const;
  const away = {
    ...bare,
    machines: [available, { kind: "connected", machine: "loft" } as const],
    homesAway: [{ home: old, to: onLoft }],
  };
  for (const returned of [false, true]) {
    const id = returned ? old : JUNIPER;
    const connected = {
      ...away,
      tendies: home.tendies.map((tendy) => ({ ...tendy, id, machine: "loft" })),
      homesAway: returned
        ? away.homesAway
        : [...away.homesAway, { home: id, to: onLoft }],
    };
    const { app, client, inputs } = start(
      {
        ...single,
        "settings.list": () => firstRun(returned ? "answered" : "asks"),
      },
      [away],
    );
    fireEvent.click(
      await app.findByRole("button", { name: "Start a new, empty Home" }),
    );
    if (!returned) {
      fireEvent.click(await app.findByRole("radio", { name: /loft/ }));
      fireEvent.click(
        await app.findByRole("button", { name: "Start Home on loft" }),
      );
      expect(inputs("tendies.startHome")).toEqual([{ machine: "loft" }]);
    }
    await act(async () => client.show(connected));
    expect(app.queryByText("Go on to Safety") !== null).toBe(!returned);
    expect(inputs("settings.write")).toEqual([]);
    cleanup();
  }
});
