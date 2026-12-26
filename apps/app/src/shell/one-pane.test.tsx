import { frame, openMenu } from "../../test-support/dom";
import { TURNS_AT_ONCE } from "../../test-support/garden-app-harness";

import { renderOnTheMac } from "../../test-support/reach";
import {
  answered,
  failed,
  fakeClient,
} from "../../../../packages/client/src/fake";
import { lines } from "../../../../packages/kit/src/part";
import type { Data } from "../../../../packages/view/src/index";
import { FIXTURE_NOW, fixture } from "../../../../packages/view/src/fake";
import { manualClock, seqIds } from "../../../../packages/world/src/fake";
import { NO_ALERTS } from "../asks/alerts";
import { revealInBrowser } from "../files/downloads";
import { GardenApp, HOME_OPENING } from "../garden-app";
import { RESTING_APPEARANCE } from "../../test-support/appearance";
import { pickingNothing } from "../../test-support/files";
import { pageAt } from "../../test-support/page";
import { heldScreens } from "../../test-support/screens";
import { openingOf, type OpenTab } from "./tabs";
import { tabsOf, workspaceRead } from "./layout";
import { WINDOW_REACH } from "../kit/offered";
import { afterEach, describe, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";

import {
  questionsOf,
  TendyId,
  type Subject,
} from "../../../../packages/protocol/src/index";
import type { Layout } from "../screen/screen";
import { fakeVisibility } from "../../test-support/visibility";
import { fakeScroll } from "../../test-support/scroll";
import { memoryNotes } from "../../test-support/starts";
import { fakeStored } from "../stored/fake";
import { bubblesFolded } from "../../test-support/descriptions/ports";

afterEach(cleanup);

const JUNIPER = TendyId.spelled("t-juniper");
const MOSS = TendyId.spelled("t-moss");
const SPROUT = TendyId.spelled("t-sprout");

const REGIONS_ONLY = lines(
  'root = Stack("stack", [regions])',
  "regions = Regions()",
);

const listed = (data: Data): Data => ({
  ...data,
  descriptions: data.descriptions.map((one) =>
    one.tendy === JUNIPER ? { ...one, text: REGIONS_ONLY } : one,
  ),
});

const shell = async (
  layout: Layout,
  open: readonly OpenTab[] = [],
  active: Subject = { kind: "home" },
  data: Data = listed(fixture()),
) => {
  const mount = pageAt(layout, openingOf(open, active), data, fakeScroll(), {});
  await act(async () => frame());
  await act(async () => frame());
  return { ...mount, view: within(document.body) };
};

const shellIn = (): HTMLElement =>
  document.querySelector<HTMLElement>("[data-layout]")!;

const line = (id: string): HTMLElement =>
  document.querySelector(
    `[data-region-part="gardens"] [data-garden="${id}"]`,
  ) as HTMLElement;

const talkLine = (name: string): HTMLElement | null => {
  const talks = within(document.body).queryByRole("region", {
    name: "Conversations",
  });
  return talks === null
    ? null
    : ([...talks.querySelectorAll<HTMLElement>("[data-talk]")].find((one) =>
        one.textContent?.startsWith(name),
      ) ?? null);
};

const growingLine = (name: string): HTMLElement | null => {
  const tendies = within(document.body).queryByRole("radio", {
    name: /^Tendies/,
  });
  if (tendies !== null) fireEvent.click(tendies);
  const growing = within(document.body).queryByRole("region", {
    name: "Growing here",
  });
  return growing === null
    ? null
    : within(growing).queryByRole("button", { name });
};

const talkedTo = async (name: string) => {
  await act(async () => frame());
  fireEvent.click(
    await waitFor(() =>
      within(
        document.querySelector<HTMLElement>("[data-shell-body]")!,
      ).getByRole("button", { name: `Say something to ${name}` }),
    ),
  );
  await act(async () => frame());
};

const talkWith = (name: string): HTMLElement | null =>
  within(document.body).queryByRole("region", {
    name: `Conversation with ${name}`,
  });

const everPanelled = (name: string): (() => boolean) => {
  const panel = `[role="tabpanel"][aria-label="${name}"]`;
  const holds = (node: Node): boolean =>
    node.nodeType === Node.ELEMENT_NODE &&
    ((node as Element).matches(panel) ||
      (node as Element).querySelector(panel) !== null);
  const seen: MutationRecord[] = [];
  const watcher = new MutationObserver((records) => void seen.push(...records));
  watcher.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["aria-label"],
    attributeOldValue: true,
  });
  return () => {
    seen.push(...watcher.takeRecords());
    watcher.disconnect();
    return seen.some(
      (record) =>
        record.oldValue === name ||
        holds(record.target) ||
        [...record.addedNodes].some(holds),
    );
  };
};

const PANE_CHROME = ["Split right", "Open in its own window", "Close pane"];

describe("one pane at a time", () => {
  test("opens on the list of Tendies with what needs you, and none of the panes' chrome", async () => {
    const { view } = await shell("one", [], { kind: "home" }, fixture());

    expect(talkLine("Moss")).not.toBeNull();
    expect(
      view.getByRole("region", { name: "Needs you" }).textContent,
    ).toContain(questionsOf(fixture().asks[0]!)[0]!.question);
    expect(view.queryByRole("tablist")).toBeNull();
    expect(document.querySelector("[data-pane-strip]")).toBeNull();
    expect(
      within(shellIn()).queryByRole("button", {
        name: /Jump to a garden, a Tendy or a setting/,
      }),
    ).toBeNull();
    for (const chrome of PANE_CHROME)
      expect(view.queryByRole("button", { name: chrome })).toBeNull();
    expect(
      within(shellIn()).queryByRole("button", { name: "Settings" }),
    ).toBeNull();
  });

  test("pressing a Tendy shows its conversation alone, the way back being the frame's", async () => {
    const { view } = await shell("one", [], { kind: "home" }, fixture());

    fireEvent.click(talkLine("Moss")!);
    await act(async () => frame());
    expect(talkLine("Moss")).toBeNull();
    expect(within(talkWith("Moss")!).getByRole("log")).toBeDefined();
    expect(view.queryByRole("tablist")).toBeNull();
  });

  test("opens on the list even when a Tendy was open when the page was left, and that Tendy is still a press away", async () => {
    await shell("one", [{ kind: "tendy", tendy: MOSS }], {
      kind: "tendy",
      tendy: MOSS,
    });

    expect(talkLine("Moss")).not.toBeNull();
    expect(talkWith("Moss")).toBeNull();
  });

  test("the Tendy that was open when the page was left is not drawn, not even for a moment, before the list", async () => {
    const everDrawn = everPanelled("Moss");
    await shell("one", [{ kind: "tendy", tendy: MOSS }], {
      kind: "tendy",
      tendy: MOSS,
    });

    expect(everDrawn()).toBe(false);
    expect(
      document.querySelector('[role="tabpanel"][aria-label="Home"]'),
    ).not.toBeNull();
  });

  test("drawn again while the page stays, as when Tend comes back after a drop, the person stays in the Tendy they were reading", async () => {
    const { client, clock } = await shell(
      "one",
      [],
      { kind: "home" },
      fixture(),
    );
    fireEvent.click(talkLine("Moss")!);
    await act(async () => frame());

    client.reaches(false);
    await act(async () => client.breaks("the daemon ended the data stream"));
    client.reaches(true);
    for (const wait of [1_000, 2_000])
      await act(async () => clock.advance(wait));
    await waitFor(() =>
      expect(document.querySelector("[data-board-lost]")).toBeNull(),
    );
    expect(talkWith("Moss")).not.toBeNull();
    expect(talkLine("Moss")).toBeNull();
  });

  test("the list itself is left where the person scrolls it: nothing bottoms it", async () => {
    const { scroll } = await shell("one");

    expect(scroll.bottomed).toEqual([]);
  });

  test("a row's More holds what can be done to that Tendy, none of it a pane or a window; on touch it is centred on the whole row, so it stays inside it, and each of its rows is a finger's height", async () => {
    const { view } = await shell("beside");
    const more = within(line(MOSS)).getByRole("button", { name: /^More: / });
    expect(
      (more.parentElement as HTMLElement).parentElement!.classList.contains(
        "touch:static",
      ),
    ).toBe(true);

    await act(async () => {
      openMenu(more);
      await frame();
    });
    const rows = within(
      view.getByRole("menu", { name: /^More: / }),
    ).getAllByRole("menuitem");
    expect(rows.every((row) => row.classList.contains("touch:min-h-11"))).toBe(
      true,
    );
    const items = rows.map((item) => item.textContent);
    expect(items.length).toBeGreaterThan(0);
    expect(
      items.filter((item) => /split|window|pane/i.test(item ?? "")),
    ).toEqual([]);
  });

  test("on touch, a garden's row keeps the More's width clear at its end, so neither of its lines runs under it", async () => {
    await shell("beside");
    const more = within(line(MOSS)).getByRole("button", { name: /^More: / });
    const slot = (more.parentElement as HTMLElement)
      .parentElement as HTMLElement;

    expect(line(MOSS).classList.contains("touch:pr-11")).toBe(true);
    expect([
      slot.classList.contains("touch:w-0"),
      slot.classList.contains("touch:ml-0"),
    ]).toEqual([true, true]);
  });
});

describe("the list beside the conversation", () => {
  test("the list stays while a Tendy is opened beside it, the one open marked in the list", async () => {
    const { view } = await shell("beside");

    expect(line(MOSS)).not.toBeNull();
    fireEvent.click(line(MOSS));
    await talkedTo("Moss");
    expect(line(MOSS).getAttribute("aria-current")).toBe("true");
    expect(talkWith("Moss")).not.toBeNull();
    expect(view.queryByRole("tablist")).toBeNull();
    for (const chrome of PANE_CHROME)
      expect(view.queryByRole("button", { name: chrome })).toBeNull();
  });
});

describe("at the desktop's layout", () => {
  test("a pane with one tab draws no strip", async () => {
    const { view } = await shell("panes");

    expect(view.queryByRole("tablist")).toBeNull();
    expect(document.querySelector("[data-pane]")).not.toBeNull();
  });
});

describe("starting a Tendy where no tab strip is drawn", () => {
  test.each(["one", "beside"] as const)(
    "on %s, the new garden opens in place of the one in view and no tab nobody can see is kept",
    async (layout) => {
      const kept: string[] = [];
      const opening = {
        ...openingOf([], { kind: "home" }),
        place: {
          read: () => null,
          write: (text: string) => void kept.push(text),
        },
      };
      pageAt(layout, opening, listed(fixture()), fakeScroll(), {
        "tendies.start": () =>
          answered({ kind: "done", done: { started: SPROUT } }),
      });
      await act(async () => frame());
      await act(
        async () =>
          void fireEvent.keyDown(document.body, { key: "n", metaKey: true }),
      );
      const sheet = await within(document.body).findByRole("region", {
        name: "New Tendy in Home",
      });
      fireEvent.input(
        within(sheet).getByRole("textbox", { name: "What it is for" }),
        { target: { value: "Add the products test" } },
      );
      await act(async () =>
        fireEvent.click(within(sheet).getByRole("button", { name: /^Start/ })),
      );
      expect(tabsOf(workspaceRead(kept.at(-1)!)!)).toEqual([
        { kind: "tendy", tendy: SPROUT },
      ]);
    },
  );
});

describe("the app's edges on a touch screen", () => {
  const EDGES = [
    "safe-area-inset-top",
    "safe-area-inset-right",
    "safe-area-inset-bottom",
    "safe-area-inset-left",
  ];
  const padded = (element: Element): boolean =>
    EDGES.every((edge) => element.className.includes(edge));

  const DEVBOX_AWAY: Data = {
    ...fixture(),
    machines: [
      {
        kind: "here",
        machine: "local",
        newHome: { kind: "offered" },
        unreached: null,
      },
      {
        kind: "notConnected",
        machine: "devbox",
        lastConnected: "2026-11-11T11:00:00.000Z",
        reach: {
          kind: "down",
          since: "2026-11-11T11:00:00.000Z",
          cause: "no connection could be opened",
          alerting: true,
        },
        redials: true,
      },
    ],
  };

  const app = (layout: Layout) => appOn(layout, DEVBOX_AWAY);
  const appOn = async (layout: Layout, data: Data) => {
    const client = fakeClient({
      live: [],
      reachable: true,
      stream: [data],
      script: {
        "tendies.transcript": () =>
          answered({ rows: [], older: null, newer: null }),
        "machines.press": () =>
          failed(503, "unreachable", "devbox did not answer"),
      },
    });
    renderOnTheMac(
      <GardenApp
        practice={null}
        stashes={bubblesFolded}
        stored={fakeStored()}
        starts={memoryNotes().notes}
        client={client}
        clock={manualClock(FIXTURE_NOW)}
        every={() => () => {}}
        opening={HOME_OPENING}
        viewer={{ timeZone: "UTC", locale: "en-US" }}
        outside={{
          open: () => {},
          copy: async () => {},
          file: async () => ({ kind: "opened" }),
        }}
        leaves={{ random: () => 0, still: () => false }}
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
        screens={heldScreens(layout === "panes" ? "desktop" : "phone", layout)}
        reach={WINDOW_REACH}
        platform="other"
      />,
    );
    await act(async () => frame());
    await act(async () => frame());
    await act(async () => {
      fireEvent.click(
        within(
          document.querySelector("[data-out-of-reach]") as HTMLElement,
        ).getByRole("button", { name: "Try again now" }),
      );
      await frame();
    });
    await act(async () => frame());
    const box = [...document.querySelectorAll("[class]")].filter(padded);
    return {
      box,
      banner: document.querySelector("[data-out-of-reach]"),
      strip: document.querySelector("[data-board-refusal]"),
    };
  };

  test("on a phone and beside, the banner over the shell and the refusal strip under it sit inside the one box kept clear of the status bar, the island, the home bar and the rounded sides", async () => {
    const seen = [];
    for (const layout of ["one", "beside"] as const) {
      const { box, banner, strip } = await app(layout);
      seen.push([
        layout,
        box.length,
        box[0]?.hasAttribute("data-app"),
        banner !== null && box[0]?.contains(banner),
        strip !== null && box[0]?.contains(strip),
      ]);
      cleanup();
    }
    expect(seen).toEqual([
      ["one", 1, true, true, true],
      ["beside", 1, true, true, true],
    ]);
  });

  test("on a phone the ground under the home bar is the screen's own: the column paints none, and the settings page carries its own ground down into the clear edge", async () => {
    const { box } = await appOn("one", DEVBOX_AWAY);
    const column = box[0] as HTMLElement;
    const reaches = (element: Element | null): boolean =>
      element !== null &&
      ["after:bg-inherit", "after:h-[var(--safe-bottom"].every((part) =>
        element.className.includes(part),
      );
    fireEvent.click(
      within(
        document.querySelector("[data-shell-side]") as HTMLElement,
      ).getByRole("button", { name: "Settings" }),
    );
    await act(async () => frame());
    const settings = document.querySelector(
      '[role="tabpanel"][aria-label="Settings"]',
    );
    expect([
      column.className.split(" ").filter((name) => name.startsWith("bg-")),
      reaches(settings),
      settings?.className.includes("bg-paper"),
    ]).toEqual([[], true, true]);
  });

  test("the Mac's panes keep no clear edges at all", async () => {
    const { box } = await app("panes");
    expect([box.length, document.body.innerHTML.includes("safe-area")]).toEqual(
      [0, false],
    );
  });
});

describe("the back and forward arrows when one pane shows at a time", () => {
  const sayingOf = (arrow: HTMLElement): string =>
    `${arrow.getAttribute("aria-label")}${arrow.getAttribute("aria-disabled") === "true" ? " · unable" : ""}`;
  const arrowsIn = (): readonly string[] =>
    within(shellIn().querySelector<HTMLElement>("[data-pane-steps]")!)
      .getAllByRole("button")
      .map(sayingOf);
  const topBar = (): HTMLElement =>
    document.querySelector<HTMLElement>("[data-shell-top]")!;
  const barArrows = (): readonly string[] =>
    within(topBar().querySelector<HTMLElement>("[data-pane-steps]")!)
      .getAllByRole("button")
      .map(sayingOf);

  test("on a tablet beside its list, both arrows stand above what is shown and walk the trail as the keys do", async () => {
    await shell("beside", [], { kind: "home" }, fixture());
    expect(arrowsIn()).toEqual([
      "Nothing to go back to · unable",
      "Nothing to go forward to · unable",
    ]);

    fireEvent.click(growingLine("Moss")!);
    await act(async () => frame());
    expect(arrowsIn()).toEqual([
      "Back to Home",
      "Nothing to go forward to · unable",
    ]);

    fireEvent.click(
      within(shellIn()).getByRole("button", { name: "Back to Home" }),
    );
    await act(async () => frame());
    expect(arrowsIn()).toEqual([
      "Nothing to go back to · unable",
      "Forward to Moss",
    ]);
    expect(growingLine("Moss")).not.toBeNull();
  });

  test("on a phone Settings, opened from the sheet of gardens, has Back in the top bar, and it goes to the list", async () => {
    await shell("one", [], { kind: "home" }, fixture());
    fireEvent.click(
      within(
        document.querySelector<HTMLElement>("[data-shell-side]")!,
      ).getByRole("button", { name: "Settings" }),
    );
    await act(async () => frame());
    const inSettings = [barArrows()[0], talkLine("Moss")];
    fireEvent.click(
      within(topBar()).getByRole("button", { name: "Back to Home" }),
    );
    await act(async () => frame());
    expect([inSettings, talkLine("Moss") !== null]).toEqual([
      ["Back to Home", null],
      true,
    ]);
  });

  test("on a phone the back key goes from a page to the list, and at the list it goes nowhere", async () => {
    await shell("one", [], { kind: "home" }, fixture());
    fireEvent.click(talkLine("Moss")!);
    await act(async () => frame());
    const back = async () => {
      await act(
        async () =>
          void fireEvent.keyDown(document.body, { key: "[", metaKey: true }),
      );
      await act(async () => frame());
      return talkLine("Moss") !== null;
    };
    expect([talkWith("Moss") !== null, await back(), await back()]).toEqual([
      true,
      true,
      true,
    ]);
  });

  test("off a phone, at the trail's start away from Home, Back is unable and goes nowhere, by the arrow and by the key", async () => {
    await shell("beside", [], { kind: "home" }, fixture());
    fireEvent.click(growingLine("Moss")!);
    await act(async () => frame());
    await act(
      async () =>
        void fireEvent.keyDown(document.body, { key: "[", metaKey: true }),
    );
    await act(async () => frame());
    expect(arrowsIn()).toEqual([
      "Nothing to go back to · unable",
      "Forward to Moss",
    ]);
    await act(
      async () =>
        void fireEvent.keyDown(document.body, { key: "]", metaKey: true }),
    );
    await act(async () => frame());
    expect(arrowsIn()).toEqual([
      "Back to Home",
      "Nothing to go forward to · unable",
    ]);
  });
});
