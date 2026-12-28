import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";

import { manualClock } from "../../../../packages/world/src/fake";
import {
  BUILDS_EVERY_MS,
  BuildsGate,
  UpdateSettings,
  UpdateSlot,
} from "./update-settings";
import type { Builds, Offers, UpdateSnapshot, UpdatesPort } from "./updates";
import type { Refreshing } from "./refreshing";
import { TimersContext } from "../kit/timers";
import { pressClass } from "../kit/primitives";
import {
  mountedWith,
  NOWHERE_OUTSIDE,
} from "../../test-support/garden-app-harness";
import { WINDOW_REACH } from "../kit/offered";
import { openingOf } from "../shell/tabs";
import { WordsContext, type Words } from "../transcript/words-context";

afterEach(cleanup);

const openUpdate = async (view: ReturnType<typeof render>) =>
  fireEvent.click(await view.findByRole("button", { name: "Updates" }));

function Slot(props: Parameters<typeof UpdateSlot>[0]) {
  return (
    <TimersContext.Provider value={manualClock(0)}>
      <UpdateSlot {...props} />
    </TimersContext.Provider>
  );
}

const idle: UpdateSnapshot = {
  revision: 1,
  phase: "idle",
  currentVersion: "0.0.1-alpha.85",
  version: null,
  token: null,
  downloaded: null,
  total: null,
  message: null,
  notes: null,
  staged: null,
  waiting: null,
  kept: null,
  refreshedFrom: null,
  build: "",
  running: "released",
  offered: null,
  page: null,
  offers: "released",
};
const staged: UpdateSnapshot = {
  ...idle,
  revision: 2,
  phase: "staged",
  version: "0.0.1-alpha.86",
  token: "staged-86",
  staged: { buildId: "0.0.1-alpha.86+cccccccccccc", untested: false },
};
const waiting: UpdateSnapshot = {
  ...staged,
  revision: 3,
  phase: "waiting",
  waiting: { conversations: 1, remote: 0, deploy: "devbox" },
};

const fixture = (initial: UpdateSnapshot) => {
  let current = initial;
  const listeners = new Set<(snapshot: UpdateSnapshot) => void>();
  const calls: string[] = [];
  const port = {
    state: async () => current,
    subscribe: async (callback: (snapshot: UpdateSnapshot) => void) => {
      listeners.add(callback);
      return () => {
        calls.push("dispose");
        listeners.delete(callback);
      };
    },
    cancel: async () => {
      calls.push("cancel");
      return current;
    },
    install: async (token: string) => {
      calls.push(`install:${token}`);
      return (current = waiting);
    },
    switchNow: async () => {
      calls.push("switchNow");
      return (current = {
        ...waiting,
        revision: 4,
        waiting: { conversations: 0, remote: 0, deploy: "devbox" },
      });
    },
    retry: async () => {
      calls.push("retry");
      return (current = { ...idle, revision: 9, phase: "checking" });
    },
    choose: async (offers: Offers) => {
      calls.push(`choose:${offers}`);
      return (current = { ...current, revision: current.revision + 1, offers });
    },
    builds: async (): Promise<Builds> => ({
      kind: "same",
      build: "0.0.1-alpha.85+aaaaaaaaaaaa",
    }),
    restart: async () => {
      calls.push("restart");
    },
  } satisfies UpdatesPort as {
    -readonly [K in keyof UpdatesPort]: UpdatesPort[K];
  };
  return {
    port,
    calls,
    emit: (next: UpdateSnapshot) => {
      current = next;
      act(() => {
        for (const listener of listeners) listener(next);
      });
    },
  };
};

const pressOf = (
  view: ReturnType<typeof render>,
  name: string,
): HTMLButtonElement => {
  const press = view.getByRole("button", { name }) as HTMLButtonElement;
  expect(press.querySelector("svg")).not.toBeNull();
  return press;
};

test("the row names the running version, each state reads as its words and a status beside one press that carries a glyph", async () => {
  const world = fixture(staged);
  const view = render(
    <UpdateSettings
      port={world.port}
      machines={null}
      phones
      copy={async () => {}}
    />,
  );
  await view.findByText("alpha.86 ready");
  expect([
    view.container.querySelector("[data-update-row] [data-row-label]")
      ?.firstChild?.textContent,
    view.container.querySelector("[data-status]")?.textContent,
  ]).toEqual(["Tend alpha.85", "update ready"]);
  pressOf(view, "Refresh");
  world.emit({
    ...staged,
    revision: 5,
    staged: { buildId: "0.0.1-alpha.86+cccccccccccc", untested: true },
  });
  await view.findByText("alpha.86 ready, untested");
  pressOf(view, "Refresh");
  world.emit({ ...waiting, revision: 6 });
  await view.findByText(
    "alpha.86 waits: 1 Tendy at work, a build being placed on devbox",
  );
  pressOf(view, "Switch now");
  world.emit({
    ...idle,
    revision: 7,
    phase: "installing",
    version: "0.0.1-alpha.86",
    token: null,
  });
  await view.findByText("Switching to alpha.86");
  expect(view.queryByRole("button")).toBeNull();
  world.emit({
    ...idle,
    revision: 8,
    phase: "ready",
    version: "0.0.1-alpha.86",
    token: "t",
    message:
      "Could not prepare alpha.86: The state document is from a newer build.",
  });
  await view.findByText(
    "Could not prepare alpha.86: The state document is from a newer build.",
  );
  pressOf(view, "Retry");
  world.emit({ ...idle, revision: 10 });
  await view.findByText("Tend alpha.85");
  expect([
    view.container.querySelector("[data-update-row] [data-row-sub]"),
    view.container.querySelector("[data-status]")?.textContent,
  ]).toEqual([null, "up to date"]);
  expect(pressOf(view, "Check for updates")).toBeTruthy();
});

test("pressing Refresh calls the port's install once with the staged build's token", async () => {
  const world = fixture(staged);
  const install = Promise.withResolvers<UpdateSnapshot>();
  world.port.install = (token) => {
    world.calls.push(`install:${token}`);
    return install.promise;
  };
  const view = render(
    <UpdateSettings
      port={world.port}
      machines={null}
      phones
      copy={async () => {}}
    />,
  );
  await view.findByText("alpha.86 ready");
  const press = pressOf(view, "Refresh");
  fireEvent.click(press);
  fireEvent.click(press);
  await act(async () => install.resolve(waiting));
  await view.findByText(
    "alpha.86 waits: 1 Tendy at work, a build being placed on devbox",
  );
  expect(world.calls).toEqual(["install:staged-86"]);
  fireEvent.click(pressOf(view, "Switch now"));
  expect(world.calls).toEqual(["install:staged-86"]);
  fireEvent.click(pressOf(view, "Interrupt and refresh"), { detail: 2 });
  expect(world.calls).toEqual(["install:staged-86"]);
  fireEvent.click(pressOf(view, "Interrupt and refresh"));
  await view.findByText("alpha.86 waits: a build being placed on devbox");
  expect(world.calls).toEqual(["install:staged-86", "switchNow"]);
});

test("Retry asks the shell to prepare again, and a refused press says why", async () => {
  const world = fixture({
    ...idle,
    phase: "failed",
    token: null,
    message:
      "Could not prepare alpha.86: The prepared download changed on disk.",
  });
  const view = render(
    <UpdateSettings
      port={world.port}
      machines={null}
      phones
      copy={async () => {}}
    />,
  );
  fireEvent.click(await view.findByRole("button", { name: "Retry" }));
  await waitFor(() => expect(world.calls).toEqual(["retry"]));
  world.emit({ ...staged, revision: 12 });
  world.port.install = async () => {
    throw new Error("This prepared update is no longer ready.");
  };
  fireEvent.click(await view.findByRole("button", { name: "Refresh" }));
  expect((await view.findByRole("alert")).textContent).toBe(
    "This prepared update is no longer ready.",
  );
});

test("the panel names the kept previous build, with no press to go back to it", async () => {
  const world = fixture({
    ...idle,
    currentVersion: "0.0.1-alpha.86",
    kept: "0.0.1-alpha.85",
  });
  const view = render(
    <UpdateSettings
      port={world.port}
      machines={null}
      phones
      copy={async () => {}}
    />,
  );
  await view.findByText("alpha.85 is kept: bun run rollback:local");
  expect(view.getByText("Tend alpha.86")).toBeTruthy();
  expect(pressOf(view, "Check for updates")).toBeTruthy();
});

test("the update panel follows the waiting state and Escape returns focus to its button", async () => {
  const world = fixture(staged);
  const view = render(<Slot port={world.port} daemon="up" />);
  await openUpdate(view);
  await view.findByText("Tend alpha.86");
  world.emit(waiting);
  await waitFor(() =>
    expect(view.getByRole("status", { name: "Update" }).textContent).toContain(
      "alpha.86 waits: 1 Tendy at work",
    ),
  );
  fireEvent.keyDown(view.getByRole("dialog", { name: "Tend updates" }), {
    key: "Escape",
  });
  expect(document.activeElement).toBe(
    view.getByRole("button", { name: "Updates" }),
  );
  await waitFor(() =>
    expect(view.queryByRole("status", { name: "Update" })).toBeNull(),
  );
});

test("a failed download offers one Retry: the Updates row's while Settings shows it, the board's slot's once Settings is gone", async () => {
  const failedDownload: UpdateSnapshot = {
    ...idle,
    phase: "failed",
    version: "0.0.1-alpha.86",
    token: null,
    message: "Could not download alpha.86: the connection dropped.",
  };
  const world = fixture(failedDownload);
  const opening = openingOf([{ kind: "settings" }], { kind: "settings" });
  const { view } = mountedWith(
    {},
    opening,
    { runs: [] },
    world.port,
    "other",
    WINDOW_REACH,
    NOWHERE_OUTSIDE,
  );
  fireEvent.click(
    await view.findByRole("button", { name: "Updates and setup" }),
  );
  await view.findByText("Tend alpha.85");
  expect(view.getAllByRole("button", { name: "Retry" })).toHaveLength(1);
  const updates = view.getByRole("tabpanel", { name: "Settings" });
  expect([
    within(updates).getAllByRole("button", { name: "Retry" }).length,
    view.queryByRole("status", { name: "Update" }),
    view.getAllByText(failedDownload.message!).length,
  ]).toEqual([1, null, 1]);
  expect(within(updates).getByRole("button", { name: "Retry" }).className).toBe(
    pressClass("primary"),
  );
  fireEvent.click(view.getByRole("button", { name: "Retry" }));
  await waitFor(() => expect(world.calls).toEqual(["retry"]));
  world.emit(failedDownload);
  fireEvent.click(view.getByRole("button", { name: "Close Settings" }));
  const footer = view.container.querySelector(
    "[data-side-foot] [data-bar=foot]",
  )!;
  const buttons = [...footer.querySelectorAll("button")];
  expect(buttons).toHaveLength(4);
  expect(buttons[3]?.getAttribute("aria-label")).toBe("Updates");
  expect(buttons[3]?.querySelector("[data-glyph-mark]")).toBeTruthy();
  fireEvent.click(buttons[3]!);
  const slot = await view.findByRole("status", { name: "Update" });
  expect(slot.closest('nav[aria-label="Gardens"]')).not.toBeNull();
  expect(
    document.querySelector("[data-window-strip] [data-update-slot]"),
  ).toBeNull();
  expect([
    within(slot).getAllByRole("button", { name: "Retry" }).length,
    view.getAllByRole("button", { name: "Retry" }).length,
  ]).toEqual([1, 1]);
});

test("a build on its way shows real progress in both update surfaces", async () => {
  const world = fixture({
    ...idle,
    revision: 2,
    phase: "downloading",
    version: "0.0.1-alpha.86",
    token: "update-1",
    downloaded: 2_202_009,
    total: 5_557_452,
  });
  const view = render(
    <>
      <Slot port={world.port} daemon="up" />
      <UpdateSettings
        port={world.port}
        machines={null}
        phones
        copy={async () => {}}
      />
    </>,
  );
  await openUpdate(view);
  await view.findAllByText("Downloading alpha.86: 2.1 of 5.3 MB");
  expect(view.getByText("Tend alpha.85")).toBeTruthy();
  const card = within(view.getByRole("status", { name: "Update" }));
  expect(card.getByRole("progressbar").getAttribute("aria-valuenow")).toBe(
    "40",
  );
  expect(card.getByText("40%")).toBeTruthy();
  world.emit({
    ...idle,
    revision: 3,
    phase: "staging",
    version: "0.0.1-alpha.86",
    token: "update-1",
  });
  await view.findAllByText("Preparing alpha.86");
  world.emit({ ...idle, revision: 4 });
  await waitFor(() =>
    expect(view.queryByText("Preparing alpha.86")).toBeNull(),
  );
});

test("a daemon that is down on a fresh build names the kept build in the slot, and an up one does not", async () => {
  const world = fixture({
    ...idle,
    currentVersion: "0.0.1-alpha.86",
    kept: "0.0.1-alpha.85",
  });
  const view = render(<UpdateSlot port={world.port} daemon="down" />);
  expect(
    (await view.findByRole("status", { name: "Update" })).textContent,
  ).toBe("alpha.85 is kept: bun run rollback:local");
  view.rerender(<Slot port={world.port} daemon="up" />);
  await waitFor(() =>
    expect(view.queryByRole("status", { name: "Update" })).toBeNull(),
  );
});

test("a press the shell refuses from the board's slot says why there", async () => {
  const world = fixture(staged);
  world.port.install = async () => {
    throw new Error("This prepared update is no longer ready.");
  };
  const view = render(<Slot port={world.port} daemon="up" />);
  await openUpdate(view);
  fireEvent.click(await view.findByRole("button", { name: "Refresh" }));
  expect((await view.findByRole("alert")).textContent).toBe(
    "This prepared update is no longer ready.",
  );
});

test("a shell that never answered reports the problem in Settings without a sidebar download", async () => {
  const world = fixture(idle);
  world.port.state = async () => {
    throw new Error("The update owner is unavailable.");
  };
  const view = render(
    <>
      <Slot port={world.port} daemon="up" />
      <UpdateSettings
        port={world.port}
        machines={null}
        phones
        copy={async () => {}}
      />
    </>,
  );
  expect((await view.findByRole("alert")).textContent).toBe(
    "The update owner is unavailable.",
  );
  expect(view.queryByRole("button", { name: "Updates" })).toBeNull();
});

test.each(["subscribe", "state"] as const)(
  "Settings retries a failed %s and follows the next offer",
  async (which) => {
    const world = fixture(idle);
    const port = { ...world.port };
    port[which] = async () => {
      throw new Error("Updater offline");
    };
    const view = render(
      <UpdateSettings
        port={port}
        machines={null}
        phones
        copy={async () => {}}
      />,
    );
    await view.findByRole("alert");
    Object.assign(port, world.port);
    fireEvent.click(pressOf(view, "Retry"));
    await view.findByRole("button", { name: "Check for updates" });
    expect(view.queryByRole("alert")).toBeNull();
    world.emit(staged);
    pressOf(view, "Refresh");
  },
);

test("checking again keeps a known release open while the channel answers", async () => {
  const world = fixture(staged);
  const view = render(<Slot port={world.port} daemon="up" />);
  await openUpdate(view);
  world.emit({ ...staged, revision: 3, phase: "checking" });
  expect(view.getByText("Looking for a new build")).toBeTruthy();
  world.emit({ ...staged, revision: 4 });
  pressOf(view, "Refresh");
});

test("a late subscription is released after unmount", async () => {
  const world = fixture(idle);
  const subscribed = Promise.withResolvers<() => void>();
  let disposed = false;
  const late = render(
    <UpdateSettings
      port={{ ...world.port, subscribe: () => subscribed.promise }}
      machines={null}
      phones
      copy={async () => {}}
    />,
  );
  late.unmount();
  subscribed.resolve(() => {
    disposed = true;
  });
  await waitFor(() => expect(disposed).toBe(true));
});

const STAYS = async (): Promise<void> => {};

const NOT_REFRESHING: Refreshing = { kind: "none" };
const OLDER_WORDS =
  "This app runs Tend 0.1.1; the daemon it reached runs 0.1.2. Restart this app to open the build that is installed.";

const gated = (
  builds: UpdatesPort["builds"],
  restart: UpdatesPort["restart"] = STAYS,
): UpdatesPort => ({ ...fixture(idle).port, builds, restart });

const answering = (answers: Builds[]) => {
  const asked: number[] = [];
  const builds = async (): Promise<Builds> => {
    asked.push(asked.length);
    return answers[Math.min(asked.length - 1, answers.length - 1)]!;
  };
  return { builds, asked };
};

test("a window and a daemon of two builds show the banner and no garden, after the old grace, until the two agree", async () => {
  const clock = manualClock(0);
  const differ: Builds = {
    kind: "differ",
    window: "0.1.1+aaaaaaaaaaaa",
    daemon: "0.1.2+bbbbbbbbbbbb",
  };
  const daemon = answering([
    differ,
    differ,
    differ,
    { kind: "same", build: "0.1.2+bbbbbbbbbbbb" },
  ]);
  const view = render(
    <BuildsGate
      port={gated(daemon.builds)}
      clock={clock}
      again={0}
      refreshing={NOT_REFRESHING}
      reached
    >
      <p>the garden</p>
    </BuildsGate>,
  );
  await waitFor(() => expect(daemon.asked.length).toBe(1));
  expect(view.getByText("the garden")).toBeTruthy();
  expect(view.queryByRole("alert")).toBeNull();
  await act(async () => clock.advance(BUILDS_EVERY_MS));
  await act(async () => clock.advance(BUILDS_EVERY_MS));
  await waitFor(() => expect(daemon.asked.length).toBe(3));
  expect(
    within(await view.findByRole("alert")).getByText(OLDER_WORDS),
  ).toBeTruthy();
  expect(view.queryByText("the garden")).toBeNull();
  await act(async () => clock.advance(BUILDS_EVERY_MS));
  await view.findByText("the garden");
  expect(view.queryByRole("alert")).toBeNull();
  await act(async () => clock.advance(BUILDS_EVERY_MS * 5));
  expect(daemon.asked.length).toBe(4);
});

test("after a Refresh the starting screen owns the moment: reaching the old daemon shows no builds-differ banner, the new one opens the garden, and past the limit the banner is the real error", async () => {
  const clock = manualClock(0);
  const old: Builds = {
    kind: "differ",
    window: "0.1.2+bbbbbbbbbbbb",
    daemon: "0.1.1+aaaaaaaaaaaa",
  };
  const starting: Refreshing = {
    kind: "starting",
    from: "Tend 0.1.1",
    to: "Tend 0.1.2",
  };
  const gate = (refreshing: Refreshing, builds: () => Promise<Builds>) => (
    <BuildsGate
      port={gated(builds)}
      clock={clock}
      again={0}
      refreshing={refreshing}
      reached
    >
      <p>the garden</p>
    </BuildsGate>
  );
  const daemon = answering([
    old,
    old,
    old,
    { kind: "same", build: old.window },
  ]);
  const view = render(gate(starting, daemon.builds));
  await waitFor(() => expect(daemon.asked.length).toBe(1));
  for (const _ of [1, 2]) await act(async () => clock.advance(BUILDS_EVERY_MS));
  await waitFor(() => expect(daemon.asked.length).toBe(3));
  expect(view.getByText("Starting the new Tend…")).toBeTruthy();
  expect([view.queryByRole("alert"), view.queryByText("the garden")]).toEqual([
    null,
    null,
  ]);
  await act(async () => clock.advance(BUILDS_EVERY_MS));
  await view.findByText("the garden");
  expect(view.queryByText("Starting the new Tend…")).toBeNull();
  cleanup();
  const stuck = answering([old, old, old]);
  const late = render(gate({ ...starting, kind: "late" }, stuck.builds));
  await waitFor(() => expect(stuck.asked.length).toBe(1));
  for (const _ of [1, 2]) await act(async () => clock.advance(BUILDS_EVERY_MS));
  await waitFor(() => expect(stuck.asked.length).toBe(3));
  expect(await late.findByRole("alert")).toBeTruthy();
  expect(late.queryByText("Starting the new Tend…")).toBeNull();
});

test("a window and a daemon of the same build show the garden and ask once", async () => {
  const clock = manualClock(0);
  const daemon = answering([{ kind: "same", build: "0.1.1+aaaaaaaaaaaa" }]);
  const view = render(
    <BuildsGate
      port={gated(daemon.builds)}
      clock={clock}
      again={0}
      refreshing={NOT_REFRESHING}
      reached
    >
      <p>the garden</p>
    </BuildsGate>,
  );
  await waitFor(() => expect(daemon.asked.length).toBe(1));
  await act(async () => clock.advance(BUILDS_EVERY_MS * 5));
  expect(view.getByText("the garden")).toBeTruthy();
  expect(daemon.asked.length).toBe(1);
});

test("a build check the shell refuses keeps the garden and asks again", async () => {
  const clock = manualClock(0);
  let asked = 0;
  const view = render(
    <BuildsGate
      port={gated(async () => {
        asked += 1;
        throw new Error("The builds could not be compared.");
      })}
      clock={clock}
      again={0}
      refreshing={NOT_REFRESHING}
      reached
    >
      <p>the garden</p>
    </BuildsGate>,
  );
  await waitFor(() => expect(asked).toBe(1));
  for (const step of [2, 3, 4]) {
    await act(async () => clock.advance(BUILDS_EVERY_MS));
    await waitFor(() => expect(asked).toBe(step));
  }
  expect(view.getByText("the garden")).toBeTruthy();
});

test("a window that matched its daemon asks again when told to, and shows the banner once the two builds differ", async () => {
  const clock = manualClock(0);
  const daemon = answering([
    { kind: "same", build: "0.1.1+aaaaaaaaaaaa" },
    {
      kind: "differ",
      window: "0.1.1+aaaaaaaaaaaa",
      daemon: "0.1.2+bbbbbbbbbbbb",
    },
  ]);
  const gate = (again: number) => (
    <BuildsGate
      port={gated(daemon.builds)}
      clock={clock}
      again={again}
      refreshing={NOT_REFRESHING}
      reached
    >
      <p>the garden</p>
    </BuildsGate>
  );
  const view = render(gate(0));
  await waitFor(() => expect(daemon.asked.length).toBe(1));
  await act(async () => clock.advance(BUILDS_EVERY_MS * 2));
  view.rerender(gate(1));
  await waitFor(() => expect(daemon.asked.length).toBe(2));
  await act(async () => clock.advance(BUILDS_EVERY_MS * 2));
  expect(
    within(await view.findByRole("alert")).getByText(OLDER_WORDS),
  ).toBeTruthy();
  expect(view.queryByText("the garden")).toBeNull();
});

const shownDiffering = async (
  window: string,
  daemon: string,
  restart: () => Promise<void>,
) => {
  const clock = manualClock(0);
  const builds = answering([{ kind: "differ", window, daemon }]);
  const view = render(
    <BuildsGate
      port={gated(builds.builds, restart)}
      clock={clock}
      again={0}
      refreshing={NOT_REFRESHING}
      reached
    >
      <p>the garden</p>
    </BuildsGate>,
  );
  await waitFor(() => expect(builds.asked.length).toBe(1));
  await act(async () => clock.advance(BUILDS_EVERY_MS * 2));
  return { view, alert: await view.findByRole("alert") };
};

test("a window older than its daemon says so with one Restart press, glyph and word, that restarts the window onto the installed build", async () => {
  const restarts: string[] = [];
  const { view, alert } = await shownDiffering(
    "0.1.1+aaaaaaaaaaaa",
    "0.1.2+bbbbbbbbbbbb",
    async () => void restarts.push("restart"),
  );
  const press = within(alert).getByRole("button", { name: "Restart" });
  expect([
    within(alert).getByText(OLDER_WORDS).textContent,
    within(alert).getAllByRole("button").length,
    press.querySelector("svg") === null,
    view.queryByText("the garden"),
  ]).toEqual([OLDER_WORDS, 1, false, null]);
  await act(async () => void fireEvent.click(press));
  expect(restarts).toEqual(["restart"]);
});

test("a window newer than its daemon, or of another build of the same version, offers no restart", async () => {
  const newer = await shownDiffering(
    "0.1.2+aaaaaaaaaaaa",
    "0.1.1+bbbbbbbbbbbb",
    STAYS,
  );
  expect(within(newer.alert).queryByRole("button")).toBeNull();
  cleanup();
  const same = await shownDiffering(
    "0.1.1+aaaaaaaaaaaa",
    "0.1.1+bbbbbbbbbbbb",
    STAYS,
  );
  expect(within(same.alert).queryByRole("button")).toBeNull();
});

test("a restart the shell refuses is said beside the sentence, and the press stays", async () => {
  const { alert } = await shownDiffering(
    "0.1.1+aaaaaaaaaaaa",
    "0.1.2+bbbbbbbbbbbb",
    async () => {
      throw new Error("the command native_restart is not allowed");
    },
  );
  await act(
    async () =>
      void fireEvent.click(
        within(alert).getByRole("button", { name: "Restart" }),
      ),
  );
  await waitFor(() =>
    expect(
      within(alert).getByText(
        `${OLDER_WORDS} The window could not restart: the command native_restart is not allowed.`,
      ),
    ).toBeTruthy(),
  );
  expect(within(alert).getByRole("button", { name: "Restart" })).toBeTruthy();
});

test("when personal code blocks a new build, only Ask Home can start a conversation, and the error stays local", async () => {
  const refusal =
    "Could not prepare alpha.86: Tend could not port /Users/example/garden to the SDK of build 0.0.1-alpha.86+cccccccccccc: the agent could not finish: it did not start. The update waits until the folder type-checks against the new SDK. the code in /Users/example/garden has type errors under the SDK build 0.0.1-alpha.86+cccccccccccc carries that it does not have under the running build, so the current build keeps running: toolkits/lamp/index.ts (1 error, first TS2345). Ask Home to review these files against the new SDK, then try the update again.";
  const problem = `${refusal} Trying again at 14:45.`;
  const world = fixture({
    ...idle,
    phase: "ready",
    version: staged.version,
    token: "staged-86",
    downloaded: 1_000,
    total: 1_000,
    message: problem,
  });
  const opening = openingOf([{ kind: "settings" }], { kind: "settings" });
  const { view, client } = mountedWith(
    {},
    opening,
    { runs: [] },
    world.port,
    "other",
    WINDOW_REACH,
    NOWHERE_OUTSIDE,
  );
  fireEvent.click(
    await view.findByRole("button", { name: "Updates and setup" }),
  );
  await view.findByText(problem);
  const sends = () =>
    client.calls.filter((call) => call.name === "tendies.say");
  expect(sends()).toEqual([]);
  fireEvent.click(view.getByRole("button", { name: "Ask Home" }));
  const preview = view.getByRole("alertdialog");
  expect(preview.textContent).toContain("SDK");
  expect(preview.textContent).not.toContain("/Users");
  expect(sends()).toEqual([]);
  fireEvent.click(within(preview).getByRole("button", { name: "Cancel" }));
  world.emit({
    ...idle,
    revision: 2,
    phase: "ready",
    version: staged.version,
    token: "staged-86",
    downloaded: 1_000,
    total: 1_000,
    message: refusal,
  });
  await view.findByText(refusal);
  expect(view.getByRole("button", { name: "Ask Home" })).toBeDefined();
  const full =
    "Could not prepare alpha.86: It needs 1 MiB of free disk space and 0 MiB are free. Trying again at 14:55.";
  world.emit({
    ...idle,
    revision: 3,
    phase: "ready",
    version: staged.version,
    token: "staged-86",
    downloaded: 1_000,
    total: 1_000,
    message: full,
  });
  await view.findByText(full);
  expect(view.queryByRole("button", { name: "Ask Home" })).toBeNull();
  expect(view.getByRole("button", { name: "Retry" })).toBeDefined();
  expect(sends()).toEqual([]);
});

test("the sidebar follows an update Tend downloads and prepares by itself, whose one press is Refresh, and can fold away", async () => {
  const world = fixture({
    ...idle,
    phase: "downloading",
    version: "0.0.2",
    token: "offer",
    downloaded: 109,
  });
  const view = render(<Slot port={world.port} daemon="up" />);
  await openUpdate(view);
  expect(view.getByRole("progressbar").hasAttribute("aria-valuenow")).toBe(
    false,
  );
  expect(
    view
      .getAllByRole("button")
      .map((one) => one.getAttribute("aria-label") ?? one.textContent),
  ).toEqual(["Updates", "Close updates", "Cancel"]);
  fireEvent.click(pressOf(view, "Close updates"));
  world.emit({
    ...idle,
    revision: 3,
    phase: "staging",
    version: "0.0.2",
    token: "offer",
  });
  await openUpdate(view);
  expect(view.queryByRole("button", { name: "Refresh" })).toBeNull();
  world.emit({ ...staged, revision: 4, version: "0.0.2", token: "offer" });
  fireEvent.click(pressOf(view, "Refresh"), { detail: 2 });
  expect(world.calls).toEqual([]);
  await act(async () => void fireEvent.click(pressOf(view, "Refresh")));
  expect(world.calls).toEqual(["install:offer"]);
});

test("waiting for active work can be cancelled without forcing a restart", async () => {
  const world = fixture(waiting);
  const view = render(<Slot port={world.port} daemon="up" />);
  await openUpdate(view);
  fireEvent.click(await view.findByRole("button", { name: "Cancel" }));
  expect(world.calls).toEqual(["cancel"]);
  world.emit({ ...staged, revision: 4 });
  expect(pressOf(view, "Refresh")).toBeTruthy();
});

test("the sidebar only adds a fourth button for a newer release, and forgets an open panel when it disappears", async () => {
  const world = fixture(idle);
  const view = render(
    <>
      <Slot port={world.port} daemon="up" />
      <UpdateSettings
        port={world.port}
        machines={null}
        phones
        copy={async () => {}}
      />
    </>,
  );
  const button = () => view.queryByRole("button", { name: "Updates" });
  expect(button()).toBeNull();
  fireEvent.click(
    await view.findByRole("button", { name: "Check for updates" }),
  );
  await view.findByText("Looking for a new build");
  expect(world.calls).toEqual(["retry"]);
  expect(button()).toBeNull();
  world.emit({
    ...idle,
    revision: 10,
    message: "No newer version is available.",
  });
  expect(view.getByText("No newer version is available.")).toBeTruthy();
  expect(button()).toBeNull();
  world.emit({
    ...idle,
    revision: 11,
    phase: "unavailable",
    message: "Move Tend to Applications.",
  });
  expect(view.getByText("Move Tend to Applications.")).toBeTruthy();
  expect(button()).toBeNull();
  world.emit({
    ...idle,
    revision: 12,
    phase: "failed",
    token: null,
    message: "Channel offline",
  });
  expect(button()).toBeNull();
  expect(view.getByText("Channel offline")).toBeTruthy();
  pressOf(view, "Retry");
  const offer = {
    ...idle,
    phase: "downloading",
    token: "new",
    version: "0.0.2",
  } as const;
  world.emit({ ...offer, revision: 13, version: idle.currentVersion });
  expect(button()).toBeNull();
  world.emit({ ...offer, revision: 14, version: "0.0.1-alpha.80" });
  expect(button()).toBeNull();
  world.emit({ ...offer, revision: 15 });
  expect(button()).not.toBeNull();
  await openUpdate(view);
  fireEvent.pointerDown(document.body);
  expect(view.queryByRole("dialog")).toBeNull();
  await openUpdate(view);
  world.emit({ ...idle, revision: 16 });
  expect(button()).toBeNull();
  expect(view.queryByRole("dialog")).toBeNull();
  world.emit({ ...offer, revision: 17 });
  expect(button()?.getAttribute("aria-expanded")).toBe("false");
});

test("the sidebar's dot waits while Tend checks, downloads and prepares, and shows once the update is ready or has failed", async () => {
  const under = {
    ...idle,
    version: "0.0.2",
    token: "offer",
  } as const;
  const world = fixture({ ...under, phase: "checking" });
  const view = render(<Slot port={world.port} daemon="up" />);
  const dot = () =>
    view
      .getByRole("button", { name: "Updates" })
      .querySelector("[data-glyph-mark]");
  await view.findByRole("button", { name: "Updates" });
  expect(dot()).toBeNull();
  world.emit({ ...under, revision: 2, phase: "downloading", downloaded: 9 });
  expect(dot()).toBeNull();
  world.emit({ ...under, revision: 3, phase: "staging" });
  expect(dot()).toBeNull();
  world.emit({ ...staged, revision: 4, version: "0.0.2", token: "offer" });
  expect(dot()?.className).toContain("bg-accent");
  world.emit({
    ...under,
    revision: 5,
    phase: "failed",
    token: null,
    message: "Could not download 0.0.2. The download stalled and was stopped.",
  });
  expect(dot()?.className).toContain("bg-red");
});

test("the real footer only has three controls when a check returns no release", async () => {
  const world = fixture(idle);
  const { view } = mountedWith(
    {},
    openingOf([], { kind: "home" }),
    { runs: [] },
    world.port,
    "other",
    WINDOW_REACH,
    NOWHERE_OUTSIDE,
  );
  const footer = () =>
    view.container.querySelectorAll("[data-side-foot] [data-bar=foot] button")
      .length;
  await waitFor(() => expect(footer()).toBe(3));
  world.emit(staged);
  await waitFor(() => expect(footer()).toBe(4));
  world.emit({ ...idle, revision: 3 });
  expect(footer()).toBe(3);
});

const BEHIND: Builds = {
  kind: "behind",
  window: "0.0.22+aaaaaaaaaaaa",
  data: "0.0.24+bbbbbbbbbbbb",
};
const offered: UpdateSnapshot = {
  ...idle,
  revision: 10,
  phase: "downloading",
  currentVersion: "0.0.22",
  version: "0.0.25",
  token: "offered-25",
};
const prepared: UpdateSnapshot = {
  ...offered,
  revision: 13,
  phase: "staged",
  staged: { buildId: "0.0.25+cccccccccccc", untested: false },
};
const behind = async (initial: UpdateSnapshot, shown: string) => {
  const updates = fixture(initial);
  const port: UpdatesPort = { ...updates.port, builds: async () => BEHIND };
  const view = render(
    <BuildsGate
      port={port}
      clock={manualClock(0)}
      again={0}
      refreshing={NOT_REFRESHING}
      reached
    >
      <p>the garden</p>
    </BuildsGate>,
  );
  await view.findByText(shown);
  view.getByText("Your gardens were last used with Tend 0.0.24");
  return { ...updates, view };
};

test("a copy older than its data shows no garden, prepares the update by itself and installs it with one press", async () => {
  const { view, calls, emit } = await behind(offered, "0.0.25 offered");
  expect(view.queryByText("the garden")).toBeNull();
  view.getByText(
    "This copy is 0.0.22, which is older. Update it to open them again.",
  );
  emit({ ...offered, revision: 11, downloaded: 1_048_576, total: 2_097_152 });
  view.getByText("Downloading 0.0.25: 1.0 of 2.0 MB");
  expect(view.queryByRole("button")).toBeNull();
  emit({ ...offered, revision: 12, phase: "staging" });
  view.getByText("Preparing 0.0.25");
  emit(prepared);
  const press = await view.findByRole("button", { name: "Update Tend" });
  expect(calls).toEqual([]);
  await act(async () => void fireEvent.click(press));
  await waitFor(() => expect(calls).toEqual(["install:offered-25"]));
});

test("an update that stops says why, and Retry asks again", async () => {
  const { view, calls, emit } = await behind(offered, "0.0.25 offered");
  emit({
    ...offered,
    revision: 11,
    phase: "failed",
    token: null,
    message:
      "Could not download 0.0.25. The download stalled and was stopped. Trying again at 14:55.",
  });
  expect((await view.findByRole("alert")).textContent).toBe(
    "Could not download 0.0.25. The download stalled and was stopped. Trying again at 14:55.",
  );
  expect(calls).toEqual([]);
  await act(async () => void fireEvent.click(pressOf(view, "Retry")));
  expect(calls).toEqual(["retry"]);
});

test("a check begun before the copy knew it was behind is made again, not shown as a failure", async () => {
  const { view, calls, emit } = await behind(
    { ...idle, phase: "checking" },
    "Looking for a new build",
  );
  expect(calls).toEqual([]);
  emit({
    ...idle,
    revision: 5,
    phase: "failed",
    token: null,
    message: "The Tend user service has no running daemon.",
  });
  await waitFor(() => expect(calls).toEqual(["retry"]));
  emit(prepared);
  await view.findByRole("button", { name: "Update Tend" });
  expect(view.queryByRole("alert")).toBeNull();
});

test("a copy that cannot update itself, or has nothing new enough to update to, names the way out and offers no update", async () => {
  const stays = "Tend in /nix/store/tend cannot replace itself.";
  const nix = await behind(
    { ...idle, phase: "unavailable", message: stays },
    stays,
  );
  await nix.view.findByText(
    "This copy is 0.0.22, which is older. Open the copy you used last.",
  );
  expect(nix.view.getByRole("alert").textContent).toBe(stays);
  expect(nix.view.queryByRole("button")).toBeNull();
  expect(nix.calls).toEqual([]);
  cleanup();
  const none = await behind(idle, "Looking for a new build");
  await waitFor(() => expect(none.calls).toEqual(["retry"]));
  none.emit({ ...idle, revision: 20 });
  await none.view.findByText(
    "This copy is 0.0.22, which is older. No published Tend is new enough to update it to. Open the copy you used last.",
  );
  expect(none.view.queryByRole("button")).toBeNull();
});

const CANDIDATE: UpdateSnapshot = {
  ...idle,
  currentVersion: "0.0.26",
  build: "0.0.26+872.ab12cd34.0123456789ab",
  running: "candidate",
  offers: "candidates",
};

const settings = (
  snapshot: UpdateSnapshot,
  phones: boolean,
  copy: (text: string) => Promise<void>,
) => {
  const world = fixture(snapshot);
  return {
    ...world,
    view: render(
      <UpdateSettings
        port={world.port}
        machines={null}
        phones={phones}
        copy={copy}
      />,
    ),
  };
};

test("Settings offers released versions first, and choosing candidates asks the window at once", async () => {
  const { view, calls } = settings(idle, true, async () => {});
  const choice = await view.findByRole("radiogroup", {
    name: "Versions Tend offers on this computer",
  });
  const [released, candidates] = within(choice).getAllByRole("radio");
  expect([
    released!.getAttribute("aria-checked"),
    candidates!.getAttribute("aria-checked"),
  ]).toEqual(["true", "false"]);
  expect(view.queryByText(/phone/)).toBeNull();
  await act(async () => {
    fireEvent.click(candidates!);
  });
  expect(calls).toContain("choose:candidates");
  await view.findByText(/still being tested\. Your phone needs the same/);
});

test("without a paired phone nothing is said about phones", async () => {
  const { view } = settings(CANDIDATE, false, async () => {});
  await view.findByText("Candidates are new builds still being tested.");
});

test("a running candidate goes by its 8 characters, which one press copies, and never by a bare number", async () => {
  const copied: string[] = [];
  const { view } = settings(CANDIDATE, false, async (text) => {
    copied.push(text);
  });
  await view.findByText("Candidate ab12cd34");
  expect(view.container.textContent).not.toContain("0.0.26");
  await act(async () => {
    fireEvent.click(view.getByRole("button", { name: "Copy ab12cd34" }));
  });
  expect(copied).toEqual(["ab12cd34"]);
  await view.findByText("Copied.");
});

test("back on released versions a candidate says it stays, and a released build never does", async () => {
  const stays =
    "You keep Candidate ab12cd34 until a newer version is released.";
  const { view, emit } = settings(
    { ...CANDIDATE, offers: "released" },
    true,
    async () => {},
  );
  await view.findByText(stays);
  emit({ ...CANDIDATE, revision: 9, offers: "released", running: "released" });
  expect(view.queryByText(stays)).toBeNull();
  await view.findByText("Tend 0.0.26");
  expect(view.queryByRole("button", { name: /^Copy/ })).toBeNull();
});

test("the update card names a candidate as one, even when it has the running number", async () => {
  const offer: UpdateSnapshot = {
    ...CANDIDATE,
    revision: 2,
    phase: "downloading",
    version: "0.0.26",
    token: "update-2",
    notes: "0.0.26+880.bbbbbbbb.0123456789ab",
    offered: "candidate",
  };
  const { port, emit } = fixture(offer);
  const view = render(<Slot port={port} daemon="up" />);
  await openUpdate(view);
  const card = await view.findByRole("dialog", { name: "Tend updates" });
  expect(card.textContent).toContain("Candidate bbbbbbbb");
  expect(card.textContent).toContain("Running Candidate ab12cd34");
  emit({ ...offer, revision: 3, offered: "released" });
  expect(card.textContent).toContain("Tend 0.0.26");
  emit({
    ...offer,
    revision: 4,
    notes: "0.0.26+860.cccccccc.0123456789ab",
  });
  expect(view.queryByRole("button", { name: "Updates" })).toBeNull();
});

test("with one candidate prepared, a newer one is offered by its own name", async () => {
  const { port } = fixture({
    ...CANDIDATE,
    phase: "downloading",
    version: "0.0.26",
    token: "update-3",
    notes: "0.0.26+890.cccccccc.0123456789ab",
    offered: "candidate",
    staged: { buildId: "0.0.26+880.bbbbbbbb.0123456789ab", untested: false },
  });
  const view = render(<Slot port={port} daemon="up" />);
  await openUpdate(view);
  const card = await view.findByRole("dialog", { name: "Tend updates" });
  expect(card.textContent).toContain("Candidate cccccccc");
  expect(card.textContent).not.toContain("bbbbbbbb");
});

test("once a newer version is released, a candidate no longer says that it stays until then", async () => {
  const { view } = settings(
    {
      ...CANDIDATE,
      offers: "released",
      phase: "staged",
      version: "0.0.26",
      token: "update-4",
      notes: "0.0.26+900.dddddddd.0123456789ab",
      offered: "released",
      staged: { buildId: "0.0.26+900.dddddddd.0123456789ab", untested: false },
    },
    false,
    async () => {},
  );
  await view.findByText("0.0.26 ready");
  expect(view.queryByText(/You keep/)).toBeNull();
});

test("a build nobody has said is released or a candidate goes by its number and commit", async () => {
  const { view } = settings(
    { ...CANDIDATE, currentVersion: "0.0.26", running: "unknown" },
    false,
    async () => {},
  );
  await view.findByText("Tend 0.0.26 (ab12cd34)");
  expect(view.queryByText(/You keep/)).toBeNull();
});

test("the card opens the candidate's page, which lists what landed, and a released version has no such link", async () => {
  const opened: string[] = [];
  const page =
    "https://github.com/example/tend/releases/tag/candidate-bbbbbbbb";
  const offer: UpdateSnapshot = {
    ...CANDIDATE,
    phase: "downloading",
    version: "0.0.26",
    token: "update-4",
    notes: "0.0.26+880.bbbbbbbb.0123456789ab",
    offered: "candidate",
    page,
  };
  const { port, emit } = fixture(offer);
  const words = { open: (href: string) => opened.push(href) };
  const view = render(
    <WordsContext.Provider value={words as unknown as Words}>
      <Slot port={port} daemon="up" />
    </WordsContext.Provider>,
  );
  await openUpdate(view);
  fireEvent.click(await view.findByRole("button", { name: "See what’s new" }));
  expect(opened).toEqual([page]);
  emit({ ...offer, revision: 5, offered: "released", page: null });
  expect(view.queryByRole("button", { name: "See what’s new" })).toBeNull();
});
