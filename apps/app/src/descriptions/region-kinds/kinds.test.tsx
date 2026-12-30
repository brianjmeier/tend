import { frame, openMenu } from "../../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import { act, cleanup, fireEvent, within } from "@testing-library/react";

import {
  CallId,
  bindsSource,
  ComponentId,
  RegionId,
  RoleId,
  TendyId,
  type Download,
  type Region,
  type Template,
} from "../../../../../packages/protocol/src/index";
import type {
  Act,
  AskView,
  Board,
  SourceView,
  TendyRowView,
} from "../../../../../packages/view/src/index";
import type { Act as Acted, Presses } from "../acts";
import {
  BILLING,
  CALM_MOTH,
  DUSK_OTTER,
  drawnWith,
  gardenBoard,
  HOME,
  homeBoard,
  PAIRING,
  QUIET_HERON,
  SAMPLE_GARDEN,
  SAMPLE_HOME,
  SAMPLE_SCENE,
  TIDAL_WREN,
  type Scene,
} from "../../../test-support/boards";
import {
  computedStyleOf,
  DESKTOP_LIGHT,
} from "../../../test-support/drawn-style";
import { ListingKept } from "../listing";
import { PressesIn } from "../presses";
import { DownloadsShelf, type DownloadsView } from "../../files/downloads";
import { RegionBody } from "./region-body";
import { startingBoard } from "../../../../../packages/protocol/test-support/garden-boards";
import { pressPort } from "../../../test-support/descriptions/ports";
import { UNSCRIPTED } from "../../../test-support/descriptions/ports";

afterEach(cleanup);

const region = (id: string): HTMLElement =>
  document.querySelector(`[data-region="${id}"]`) as HTMLElement;

const QUIET: Presses = pressPort({ sent: () => {}, answers: UNSCRIPTED });

const Kinds = ({
  board,
  presses,
  last,
}: {
  readonly board: Board;
  readonly presses: Presses;
  readonly last: TendyId | null;
}) => (
  <ListingKept current={last}>
    <PressesIn presses={presses}>
      {board.regions.map((shown) => (
        <section key={shown.region.id} data-region={shown.region.id}>
          <RegionBody
            region={shown.region}
            view={shown.view}
            trouble={shown.trouble}
          />
        </section>
      ))}
    </PressesIn>
  </ListingKept>
);

const drawnFrom = (board: Board, last: TendyId | null) => {
  const acts: Acted[] = [];
  const { view } = drawnWith(
    <Kinds
      board={board}
      presses={pressPort({
        sent: (act) => void acts.push(act),
        answers: UNSCRIPTED,
      })}
      last={last}
    />,
  );
  return { view, acts };
};

const drawn = (board: Board) => drawnFrom(board, null);

const listing = (
  board: Board,
  change: (rows: readonly TendyRowView[]) => readonly TendyRowView[],
): Board => ({
  ...board,
  regions: board.regions.map((each) =>
    each.region.id === "gardens" && each.view?.shape === "tendies"
      ? {
          ...each,
          view: {
            shape: "tendies",
            view: { tendies: change(each.view.view.tendies) },
          },
        }
      : each,
  ),
});

const gardenLine = (id: string): HTMLElement =>
  document.querySelector(
    `[data-region="gardens"] [data-garden="${id}"]`,
  ) as HTMLElement;
const gardenLines = (): (string | null)[] =>
  [...document.querySelectorAll('[data-region="gardens"] [data-garden]')].map(
    (line) => line.getAttribute("data-garden"),
  );

const said = (id: string): (string | null)[] => {
  const words = gardenLine(id).querySelector("[data-said]")!;
  return [words.textContent, words.getAttribute("data-said")];
};

const unfold = (inside: Element) =>
  fireEvent.click(inside.querySelector('button[aria-expanded="false"]')!);

const opened = (tendy: TendyId): Act => ({
  kind: "open",
  subject: { kind: "tendy", tendy },
});

const withView = (board: Board, id: string, view: SourceView): Board => ({
  ...board,
  regions: board.regions.map((each) =>
    each.region.id === id ? { ...each, view } : each,
  ),
});

const ASK: AskView = {
  key: "ask-cap",
  who: {
    id: TIDAL_WREN,
    name: "Linden",
    role: "Workers",
    palette: "role-2",
    garden: "Billing rewrite",
  },
  at: "41m",
  version: 1,
  holdsUp: "the rate limiter",
  changed: null,
  overdue: null,
  ask: CallId.spelled("ask-cap"),
  title: "Cap per endpoint, or per plan?",
  line: "Cap per endpoint, or per plan?",
  why: null,
  wordsDrawn: "linked",
  wants: { kind: "answer" },
  questions: [],
  forAll: [],
  sendsOnPick: false,
  raisedBy: "itself",
  clear: {
    act: { kind: "dismiss", ask: CallId.spelled("ask-cap") },
    word: "Clear",
    says: "Clear without answering: Linden is told you cleared it",
    asks: {
      title: "Clear Linden's question?",
      body: "It closes without an answer, and Linden is told you cleared it.",
    },
  },
  clearAll: null,
  open: { kind: "ask", tendy: TIDAL_WREN, ask: CallId.spelled("ask-cap") },
  argument: null,
  waitsFor: null,
  wentAheadOn: null,
};

const asking = (board: Board): Board => ({
  ...board,
  regions: board.regions.map((each) =>
    each.view?.shape === "asks"
      ? {
          ...each,
          view: { shape: "asks", view: { ...each.view.view, asks: [ASK] } },
        }
      : each,
  ),
});

const homeOn = (template: Template, scene: Scene = SAMPLE_SCENE): Board =>
  asking(homeBoard(scene, template));

const HOME_BOARD = homeOn(SAMPLE_HOME);

const BILLING_BOARD = gardenBoard(SAMPLE_SCENE, BILLING, SAMPLE_GARDEN);

const STARTER_HOME = startingBoard("home").template;

describe("the region kinds a garden's regions are drawn by", () => {
  test("the header over a board opens its Tendy's terminal with a pressed glyph", () => {
    const { view, acts } = drawn(homeOn(SAMPLE_HOME));
    const press = within(region("tendy")).getByRole("button", {
      name: "Open terminal",
    });
    expect(press.querySelector("svg.lucide-terminal")).not.toBeNull();
    fireEvent.click(press);
    expect(acts).toEqual([
      { kind: "open", subject: { kind: "terminal", tendy: HOME } },
    ]);
    expect(view.queryByRole("tabpanel")).toBeNull();
  });

  test("what needs you says so when nothing does", () => {
    drawn(
      withView(homeBoard(SAMPLE_SCENE, STARTER_HOME), "asks", {
        shape: "asks",
        view: { calls: [], waiting: [], none: "Nothing waits on you." },
      }),
    );

    expect(region("asks").textContent).toBe("Needs you0Nothing waits on you.");
  });

  test("a helper's line offers no Role and no Grows in, and keeps Rename, Start over and Archive", async () => {
    const helper = (row: TendyRowView): TendyRowView =>
      row.id === BILLING
        ? {
            ...row,
            moves: { ...row.moves, roles: [], parents: [] },
            snooze: { kind: "never" },
          }
        : row;
    const { view } = drawn(
      listing(homeOn(STARTER_HOME), (rows) => rows.map(helper)),
    );
    await act(async () => {
      openMenu(
        within(gardenLine("billing")).getByRole("button", { name: /^More: / }),
      );
      await frame();
    });
    expect(
      within(view.getByRole("menu", { name: /^More: / }))
        .getAllByRole("menuitem")
        .map((item) => item.querySelector("span")?.textContent),
    ).toEqual([
      "Open terminal",
      "Rename",
      "Board layout",
      "Start over",
      "Archive",
    ]);
  });

  test("a line in the gardens list offers what can be done to its Tendy, and using it does not open the garden", async () => {
    const { view, acts } = drawn(homeOn(STARTER_HOME));
    const chosen = async (id: string, verb: string) => {
      await act(async () => {
        openMenu(
          within(gardenLine(id)).getByRole("button", { name: /^More: / }),
        );
        await frame();
      });
      await act(async () => {
        fireEvent.click(view.getByRole("menuitem", { name: verb }));
        await frame();
      });
    };

    await chosen("billing", "Archive");
    await chosen("dusk-otter", "Rename");
    await chosen("billing", "Open terminal");

    expect(acts).toEqual([
      { kind: "archive", tendy: BILLING },
      { kind: "rename", tendy: DUSK_OTTER, spot: `line:${DUSK_OTTER}` },
      { kind: "open", subject: { kind: "terminal", tendy: BILLING } },
    ]);
    expect(view.queryByRole("menu")).toBeNull();
  });

  test("the gardens list is one line per garden, its face and name over its own words; inside a garden that stands open, one line per Tendy it started in that Tendy's words, coloured by its state, with no face and nothing deeper; a press opens that garden", () => {
    const { acts } = drawn(homeOn(STARTER_HOME));
    const list = region("gardens");
    const tree = within(list).getByRole("tree", { name: "Gardens" });

    expect(
      within(tree)
        .getAllByRole("treeitem")
        .map((line) => [
          line.getAttribute("data-garden"),
          line.getAttribute("aria-level"),
        ]),
    ).toEqual([
      ["billing", "1"],
      ["tidal-wren", "2"],
      ["quiet-heron", "2"],
      ["dusk-otter", "2"],
      ["pairing", "1"],
    ]);
    expect(list.querySelector("header")!.textContent).toBe("Gardens2");
    expect(
      ["billing", "pairing"].map((id) =>
        gardenLine(id)
          .querySelector("[data-sprite]")!
          .getAttribute("data-pose"),
      ),
    ).toEqual(["attentive", "quiet"]);
    expect(
      ["tidal-wren", "quiet-heron", "dusk-otter"].map((id) =>
        gardenLine(id).querySelector("[data-sprite]"),
      ),
    ).toEqual([null, null, null]);
    expect(["billing", "pairing"].map(said)).toEqual([
      ["2 of 6 shipped", "idle"],
      ["1 of 4 shipped", "idle"],
    ]);
    expect(["tidal-wren", "quiet-heron", "dusk-otter"].map(said)).toEqual([
      ["Cap per endpoint, or per plan?", "needs"],
      ["Waiting on one Tendy it started.", "working"],
      ["Done for today.", "idle"],
    ]);
    expect(gardenLine("tidal-wren").textContent).toContain("needs you");
    expect(gardenLine("tidal-wren").getAttribute("title")).toContain("Linden");
    expect(list.querySelector("[data-plays]")).toBeNull();
    expect(list.textContent).not.toContain("Workers");

    fireEvent.click(gardenLine("pairing"));
    expect(acts).toEqual([opened(PAIRING)]);
  });

  test("a line whose Tendy has changes waiting for a link counts them beside its machine, with what waits in its tip; one with none shows no count", () => {
    const waits = [
      "Rename Linden waits for the link to devbox",
      "Words to Linden waits for the link to devbox",
    ];
    drawn(
      listing(homeOn(STARTER_HOME), (rows) =>
        rows.map((row) => ({
          ...row,
          machine: "devbox",
          callsHeld: waits,
          started: row.started.map((kid) =>
            kid.id === TIDAL_WREN
              ? { ...kid, machine: "devbox", callsHeld: waits }
              : kid,
          ),
        })),
      ),
    );
    const count = (id: string) =>
      gardenLine(id).querySelector("[data-row-held]");
    expect([
      count("billing")!.textContent,
      count("tidal-wren")!.textContent,
      count("dusk-otter"),
    ]).toEqual(["2 calls held", "2 calls held", null]);
    expect(gardenLine("billing").getAttribute("title")).toBe(
      "Leads · 2 of 6 shipped · started 4 · on devbox · Rename Linden waits for the link to devbox · Words to Linden waits for the link to devbox",
    );
    expect(gardenLine("tidal-wren").getAttribute("title")).toContain(
      "Words to Linden waits for the link to devbox",
    );
  });

  test("the gardens list puts what waits on you first, then what is working, then what rests, among gardens and inside each", () => {
    drawn(
      listing(homeOn(STARTER_HOME), (rows) =>
        [...rows]
          .reverse()
          .map((row) => ({ ...row, started: [...row.started].reverse() })),
      ),
    );

    expect(gardenLines()).toEqual([
      "billing",
      "tidal-wren",
      "quiet-heron",
      "dusk-otter",
      "pairing",
    ]);
  });

  test("a garden at work has no dot on its face, where its pose and its words say so; only a garden that waits on you has one", () => {
    drawn(
      listing(homeOn(STARTER_HOME), (rows) =>
        rows.map((row) =>
          row.id === PAIRING ? { ...row, state: "working" } : row,
        ),
      ),
    );

    expect([
      gardenLine("pairing")
        .querySelector("[data-sprite]")!
        .getAttribute("data-pose"),
      gardenLine("pairing").querySelector("[data-state]"),
      gardenLine("billing")
        .querySelector("[data-state]")!
        .getAttribute("data-state"),
    ]).toEqual(["working", null, "needs"]);
  });

  test("a Tendy with no words of its own is listed by its name", () => {
    drawn(
      listing(homeOn(STARTER_HOME), (rows) =>
        rows.map((row) => ({
          ...row,
          line: "",
          started: row.started.map((kid) => ({
            ...kid,
            line: "",
            started: [],
          })),
        })),
      ),
    );

    expect(said("dusk-otter")).toEqual(["Willow", "idle"]);
    expect(gardenLine("pairing").querySelector("[data-said]")).toBeNull();
    expect(gardenLine("pairing").textContent).toContain("Phone pairing");
  });

  test("on touch, a garden's line under its name starts with the word for its state that the tree already reads out, before its own words or alone", () => {
    drawn(
      listing(homeOn(STARTER_HOME), (rows) =>
        rows.map((row) => ({
          ...row,
          line: "",
          started: row.started.map((kid) => ({
            ...kid,
            line: "",
            started: [],
          })),
        })),
      ),
    );

    const alone = gardenLine("pairing").querySelector(
      "[data-state-words]",
    ) as HTMLElement;
    expect(alone.textContent).toBe(
      gardenLine("pairing").querySelector(".sr-only")!.textContent,
    );
    expect([
      alone.classList.contains("hidden"),
      alone.classList.contains("touch:inline"),
      alone.getAttribute("aria-hidden"),
    ]).toEqual([true, true, "true"]);
    expect([
      alone.parentElement!.classList.contains("hidden"),
      alone.parentElement!.classList.contains("touch:block"),
    ]).toEqual([true, true]);

    cleanup();
    drawn(homeOn(STARTER_HOME));
    const before = gardenLine("billing").querySelector(
      "[data-state-words]",
    ) as HTMLElement;
    expect(before.textContent).toBe(
      `${gardenLine("billing").querySelector(".sr-only")!.textContent} · `,
    );
    expect(before.parentElement!.classList.contains("hidden")).toBe(false);
    expect(said("billing")[0]).toBe("2 of 6 shipped");
  });

  test("a garden stands open unasked only where something inside waits on you or where you were last; either is the person's to change", () => {
    const working = homeOn(STARTER_HOME, { gone: [TIDAL_WREN] });
    drawn(working);

    expect(gardenLines()).toEqual(["billing", "pairing"]);
    expect(gardenLine("billing").getAttribute("aria-expanded")).toBe("false");
    expect(gardenLine("pairing").getAttribute("aria-expanded")).toBeNull();

    fireEvent.click(
      within(gardenLine("billing")).getByRole("button", { name: "Unfold" }),
    );
    expect(gardenLines()).toEqual([
      "billing",
      "quiet-heron",
      "dusk-otter",
      "pairing",
    ]);
    expect(gardenLine("billing").getAttribute("aria-expanded")).toBe("true");

    cleanup();
    drawnFrom(working, CALM_MOTH);
    expect(gardenLines()).toEqual([
      "billing",
      "quiet-heron",
      "dusk-otter",
      "pairing",
    ]);
    expect(
      [...region("gardens").querySelectorAll('[aria-current="true"]')].map(
        (line) => line.getAttribute("data-garden"),
      ),
    ).toEqual(["quiet-heron"]);

    cleanup();
    const { acts } = drawn(homeOn(STARTER_HOME));
    expect(gardenLine("billing").getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(
      within(gardenLine("billing")).getByRole("button", { name: "Fold" }),
    );
    expect(gardenLines()).toEqual(["billing", "pairing"]);
    expect(acts).toEqual([]);
  });

  test("a folded garden says its own words in the colour of the most pressing thing inside it, and the question itself once something inside waits on you, counting them when more than one does", () => {
    const board = homeOn(STARTER_HOME);
    drawn(board);
    const fold = (id: string) =>
      fireEvent.click(
        within(gardenLine(id)).getByRole("button", { name: "Fold" }),
      );
    const pose = (id: string) =>
      gardenLine(id).querySelector("[data-sprite]")!.getAttribute("data-pose");

    expect([said("billing"), pose("billing")]).toEqual([
      ["2 of 6 shipped", "idle"],
      "attentive",
    ]);
    fold("billing");
    expect([said("billing"), pose("billing")]).toEqual([
      ["Cap per endpoint, or per plan?", "needs"],
      "attentive",
    ]);
    expect(gardenLine("billing").textContent).toContain("needs you");
    expect(gardenLine("billing").querySelector("[data-waiting]")).toBeNull();

    cleanup();
    drawn(homeOn(STARTER_HOME, { gone: [TIDAL_WREN] }));
    expect([said("billing"), pose("billing")]).toEqual([
      ["2 of 6 shipped", "working"],
      "working",
    ]);

    cleanup();
    drawn(
      listing(board, (rows) =>
        rows.map((row) => ({
          ...row,
          started: row.started.map((kid) => ({
            ...kid,
            state: "needs" as const,
          })),
        })),
      ),
    );
    fold("billing");
    expect(
      gardenLine("billing").querySelector("[data-waiting]")!.textContent,
    ).toBe("3");
    expect([
      gardenLine("billing")
        .querySelector("[data-waiting]")!
        .className.includes("text-waits-text"),
      gardenLine("billing")
        .querySelector("[data-waiting]")!
        .className.includes("amber"),
    ]).toEqual([true, false]);
  });

  test("the gardens list is one stop for the Tab key: the arrow keys walk its lines, Right unfolds then steps in, Left steps out then folds, and Enter opens the line", () => {
    const { acts } = drawn(homeOn(STARTER_HOME));
    const stops = () =>
      [...region("gardens").querySelectorAll('[role="treeitem"]')]
        .filter((line) => (line as HTMLElement).tabIndex === 0)
        .map((line) => line.getAttribute("data-garden"));
    const at = () => document.activeElement!.getAttribute("data-garden");
    const key = (name: string) =>
      fireEvent.keyDown(document.activeElement!, { key: name });

    expect(stops()).toEqual(["billing"]);
    act(() => gardenLine("billing").focus());
    key("ArrowDown");
    key("ArrowDown");
    expect(at()).toBe("quiet-heron");
    expect(stops()).toEqual(["quiet-heron"]);

    key("ArrowRight");
    expect(at()).toBe("quiet-heron");
    key("ArrowLeft");
    expect(at()).toBe("billing");
    key("ArrowLeft");
    expect(gardenLines()).toEqual(["billing", "pairing"]);
    key("ArrowRight");
    expect(gardenLines()).toEqual([
      "billing",
      "tidal-wren",
      "quiet-heron",
      "dusk-otter",
      "pairing",
    ]);
    key("ArrowRight");
    expect(at()).toBe("tidal-wren");
    key("End");
    expect(at()).toBe("pairing");
    key("Home");
    expect(at()).toBe("billing");

    key("Enter");
    expect(acts).toEqual([opened(BILLING)]);
  });

  test("a region whose component throws shows its failure in place, and the rest of the board still draws", () => {
    const broken: SourceView = {
      shape: "tendies",
      view: {
        get tendies(): never {
          throw new Error("the feed broke");
        },
      },
    };
    drawn(withView(HOME_BOARD, "tendies", broken));

    expect(within(region("tendies")).getByRole("alert").textContent).toBe(
      "Tendies could not draw: the feed broke",
    );
    expect(region("asks").textContent).toContain("disk 94%");
    expect(
      within(region("tendy")).getByRole("heading", { name: "Home" }),
    ).toBeDefined();
  });

  test("a region that could not draw draws again once the board is redrawn with a view that no longer throws", () => {
    const broken = {
      shape: "tendies",
      view: { tendies: null },
    } as unknown as SourceView;
    const { view } = drawn(withView(HOME_BOARD, "tendies", broken));
    expect(within(region("tendies")).getByRole("alert")).toBeDefined();
    view.rerender(<Kinds board={HOME_BOARD} presses={QUIET} last={null} />);

    expect(within(region("tendies")).queryByRole("alert")).toBeNull();
    expect(
      within(region("tendies")).getByRole("button", {
        name: "Open Billing rewrite",
      }),
    ).toBeDefined();
  });

  const alwaysBroken = (): {
    readonly view: SourceView;
    readonly tries: () => number;
  } => {
    let tries = 0;
    const view = {
      shape: "tendies",
      view: {
        get tendies(): never {
          tries += 1;
          throw new Error("the feed broke");
        },
        toJSON: () => "the broken feed",
      },
    } as unknown as SourceView;
    return { view, tries: () => tries };
  };

  test("a region that throws every time draws its trouble once and is not drawn again while the board is redrawn with the same region and view", () => {
    const broken = alwaysBroken();
    const board = withView(HOME_BOARD, "tendies", broken.view);
    const { view } = drawn(board);
    const first = broken.tries();
    Array.from({ length: 10 }).forEach(() =>
      view.rerender(
        <Kinds
          board={{
            ...board,
            regions: board.regions.map((shown) => ({
              ...shown,
              region: { ...shown.region },
            })),
          }}
          presses={QUIET}
          last={null}
        />,
      ),
    );

    expect(broken.tries()).toBe(first);
    expect(
      document.querySelectorAll('[data-region="tendies"] [data-could-not-draw]')
        .length,
    ).toBe(1);
    expect(within(region("tendies")).getByRole("alert").textContent).toBe(
      "Tendies could not draw: the feed broke",
    );
  });

  test("a region that could not draw gets one new try when the source it draws from changes", () => {
    const broken = alwaysBroken();
    const board = withView(HOME_BOARD, "tendies", broken.view);
    const { view } = drawn(board);
    const first = broken.tries();
    const moved: Board = {
      ...board,
      regions: board.regions.map((shown) =>
        shown.region.id === "tendies" && bindsSource(shown.region)
          ? {
              ...shown,
              region: {
                ...shown.region,
                source: {
                  ...shown.region.source,
                  params: { ...shown.region.source.params, page: "2" },
                },
              },
            }
          : shown,
      ),
    };
    view.rerender(<Kinds board={moved} presses={QUIET} last={null} />);
    view.rerender(<Kinds board={moved} presses={QUIET} last={null} />);

    expect(broken.tries()).toBe(2 * first);
    expect(
      region("tendies").querySelector("[data-could-not-draw]")?.textContent,
    ).toBe("Tendies could not draw: the feed broke");
  });

  test("a region whose source has sent nothing says so in words, inside the region, never naming the source by its id", () => {
    const pulls: Region = {
      id: "pulls",
      title: "Pull requests",
      component: "bound-list",
      source: { name: "prs.open", params: {} },
    };
    drawn(homeOn({ ...SAMPLE_HOME, regions: [...SAMPLE_HOME.regions, pulls] }));

    expect(region("pulls").textContent).toBe(
      "Pull requestsNothing has arrived here yet.",
    );
  });

  test("a region fed a shape its component does not show says so, inside the region", () => {
    drawn(
      withView(HOME_BOARD, "running", {
        shape: "list",
        view: {
          from: "databases",
          groups: [],
          items: [],
          on: { board: { kind: "home" }, region: RegionId.spelled("running") },
          unpressed: null,
          here: true,
          read: {
            source: { name: "garden.running", params: {} },
            at: null,
            failed: null,
            quiet: null,
          },
        },
      }),
    );

    expect(within(region("running")).getByRole("alert").textContent).toBe(
      "Always running could not draw: garden.running sent list, and always-running shows running.",
    );
  });

  test("a region in trouble says why inside that region alone, and the rest of the board still draws", () => {
    const queue: Region = {
      id: "queue",
      title: "Queue",
      component: "pr-queue",
      source: { name: "garden.tendies", params: {} },
    };
    const why = "pr-queue is a component this version of Tend does not draw.";
    drawn({
      ...HOME_BOARD,
      regions: [
        ...HOME_BOARD.regions,
        { region: queue, view: null, trouble: why, proposals: [] },
      ],
    });

    expect(within(region("queue")).getByRole("alert").textContent).toBe(
      `Queue cannot be drawn: ${why}`,
    );
    expect(within(region("running")).queryByRole("alert")).toBeNull();
  });

  test("a region naming what every object answers to, as constructor, is padded as any region is", () => {
    const odd: Region = {
      id: "odd",
      title: "Odd",
      component: "constructor",
      source: { name: "garden.tendies", params: {} },
    };
    drawn(
      withView(HOME_BOARD, "running", {
        shape: "component",
        view: {
          id: ComponentId.spelled("greeting.odd"),
          regions: [
            {
              region: odd,
              view: null,
              trouble:
                "constructor is a component this version of Tend does not draw.",
              proposals: [],
            },
          ],
        },
      }),
    );

    expect([
      region("odd").querySelector(".px-4.py-3") !== null,
      region("odd").innerHTML.includes("native code"),
    ]).toEqual([true, false]);
  });

  test("Tendies stand side by side with no names, one level only, each in its role's colour and holding the pose of its state; a press opens that Tendy and hovering says its role, what it is doing and how many it started", async () => {
    const { view, acts } = drawn(BILLING_BOARD);
    const tendies = region("tendies");
    const mark = (id: string) =>
      tendies.querySelector(`[data-tendy-mark="${id}"]`) as HTMLElement;

    expect(within(tendies).getByRole("heading").textContent).toBe("Tendies");
    expect(tendies.querySelector("header")!.textContent).toBe(
      "Tendies3Details",
    );
    expect(tendies.querySelector("[data-tendy]")).toBeNull();
    expect(tendies.querySelector("[data-tendy-cluster]")!.textContent).toBe("");
    expect(
      [...tendies.querySelectorAll("[data-tendy-mark]")].map((each) => [
        each.getAttribute("data-tendy-mark"),
        each.getAttribute("data-state"),
        each.querySelector("[data-plays]")!.getAttribute("data-plays"),
      ]),
    ).toEqual([
      ["tidal-wren", "needs", "attentive"],
      ["quiet-heron", "idle", "quiet"],
      ["dusk-otter", "idle", "quiet"],
    ]);
    expect(
      mark("quiet-heron")
        .querySelector("[data-sprite]")!
        .getAttribute("data-sprite"),
    ).toBe(
      mark("tidal-wren")
        .querySelector("[data-sprite]")!
        .getAttribute("data-sprite"),
    );

    await act(async () => {
      mark("quiet-heron").focus();
    });
    expect(view.getByRole("tooltip").textContent).toBe(
      "Workers · Waiting on one Tendy it started. · started 1",
    );

    fireEvent.click(mark("quiet-heron"));
    expect(acts).toEqual([opened(QUIET_HERON)]);
  });

  test("hovering a Tendy says what it is only after a moment", async () => {
    const { clock, view } = drawnWith(
      <Kinds board={BILLING_BOARD} presses={QUIET} last={null} />,
    );
    const mark = region("tendies").querySelector(
      '[data-tendy-mark="dusk-otter"]',
    ) as HTMLElement;

    await act(async () => {
      fireEvent.pointerEnter(mark, { pointerType: "mouse" });
      fireEvent.mouseEnter(mark);
      fireEvent.mouseMove(mark);
    });
    expect(view.queryByRole("tooltip")).toBeNull();
    await act(async () => clock.advance(400));
    expect(view.getByRole("tooltip").textContent).toBe(
      "Workers · Done for today.",
    );
  });

  test("unfolded, Tendies sort into Needs you, Working and Idle each by its own state, one line each with its name, role and what it last said; a Tendy another started says where it sits, and a press opens it", () => {
    const { acts } = drawn(BILLING_BOARD);
    const tendies = region("tendies");
    const line = (id: string) =>
      tendies.querySelector(`[data-tendy="${id}"]`) as HTMLElement;
    unfold(tendies);

    expect(tendies.querySelector("[data-tendy-cluster]")).toBeNull();
    expect(
      [...tendies.querySelectorAll("[data-plate]")].map((plate) => [
        plate.getAttribute("data-plate"),
        [...plate.querySelectorAll("[data-tendy]")].map((row) =>
          row.getAttribute("data-tendy"),
        ),
      ]),
    ).toEqual([
      ["needs", ["tidal-wren"]],
      ["working", ["calm-moth"]],
      ["idle", ["quiet-heron", "dusk-otter"]],
    ]);
    expect(line("calm-moth").textContent).toContain(
      "in Rowan · Listing the rounding cases.",
    );
    expect(line("tidal-wren").textContent).not.toContain("in Billing rewrite");
    expect(
      line("calm-moth")
        .querySelector("[data-sprite]")!
        .getAttribute("data-sprite"),
    ).toBe(
      line("calm-moth")
        .querySelector("[data-role-chip]")!
        .getAttribute("data-role-chip"),
    );
    expect(
      line("tidal-wren")
        .querySelector("[data-state]")!
        .getAttribute("data-state"),
    ).toBe("needs");
    expect(
      ["tidal-wren", "calm-moth", "dusk-otter"].map((id) =>
        computedStyleOf(
          line(id).querySelector("[data-state]")!,
          DESKTOP_LIGHT,
        ).get("visibility"),
      ),
    ).toEqual([undefined, "hidden", "hidden"]);
    expect(
      within(tendies).queryByRole("button", { name: "Answer" }),
    ).toBeNull();

    fireEvent.click(line("tidal-wren"));
    expect(acts).toEqual([opened(TIDAL_WREN)]);
  });

  test("a row whose Tendy gave files offers Downloads (n) with a glyph, and it opens that Tendy's downloads until Close", async () => {
    const record = (id: string, tendy: string): Download => ({
      kind: "done",
      id,
      give: `g-${id}`,
      machine: "devbox",
      tendy: TendyId.spelled(tendy),
      named: "Rowan",
      name: `${id}.csv`,
      label: null,
      bytes: 10,
      at: "2026-11-19T10:00:00.000Z",
      path: `/Users/person/Downloads/Tend/Rowan/${id}.csv`,
    });
    const shelf: DownloadsView = {
      records: [
        record("a", "quiet-heron"),
        record("b", "quiet-heron"),
        record("c", "someone-else"),
      ],
      open: () => {},
      again: () => {},
      retry: () => {},
    };
    const { view } = drawnWith(
      <DownloadsShelf.Provider value={shelf}>
        <Kinds board={BILLING_BOARD} presses={QUIET} last={null} />
      </DownloadsShelf.Provider>,
    );
    unfold(region("tendies"));
    const row = () =>
      region("tendies").querySelector(
        '[data-tendy="quiet-heron"]',
      ) as HTMLElement;
    await act(async () => {
      openMenu(within(row()).getByRole("button", { name: /^More: / }));
      await frame();
    });
    const item = view.getByRole("menuitem", { name: "Downloads (2)" });
    expect(item.querySelector("svg")).not.toBeNull();
    await act(async () => {
      fireEvent.click(item);
      await frame();
    });
    const dialog = view.getByRole("dialog", { name: /^Downloads from / });
    expect([...dialog.querySelectorAll("[data-download]")].length).toBe(2);
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    expect(view.queryByRole("dialog")).toBeNull();
  });

  test("a row's ⋯ is a menu that renames, changes role, gives a new parent, starts over and archives, without opening the row", async () => {
    const { view, acts } = drawn(BILLING_BOARD);
    unfold(region("tendies"));
    const row = () =>
      region("tendies").querySelector(
        '[data-tendy="quiet-heron"]',
      ) as HTMLElement;
    const openedMenu = async () => {
      await act(async () => {
        openMenu(within(row()).getByRole("button", { name: /^More: / }));
        await frame();
      });
      return view.getByRole("menu", { name: /^More: / });
    };
    const chosen = async (chooser: RegExp, option: string) => {
      await act(async () => {
        fireEvent.mouseDown(
          within(await openedMenu()).getByRole("menuitem", { name: chooser }),
          { button: 0 },
        );
        await frame();
        await frame();
      });
      await act(async () => {
        fireEvent.click(view.getByRole("menuitemradio", { name: option }));
        await frame();
      });
      expect(view.queryByRole("menu")).toBeNull();
    };
    const pressed = async (verb: string) => {
      await openedMenu();
      await act(async () => {
        fireEvent.click(view.getByRole("menuitem", { name: verb }));
        await frame();
      });
    };

    expect(
      within(await openedMenu())
        .getAllByRole("menuitem")
        .map((item) => item.querySelector("span")?.textContent),
    ).toEqual([
      "Open terminal",
      "Rename",
      "Board layout",
      "Role",
      "Grows in",
      "Snooze",
      "Start over",
      "Archive",
    ]);
    await act(async () => {
      fireEvent.click(view.getByRole("menuitem", { name: "Rename" }));
      await frame();
    });
    await chosen(/^Role/, "Planners");
    await act(async () => {
      fireEvent.click(
        within(await openedMenu()).getByRole("menuitem", { name: /^Grows in/ }),
      );
      await frame();
    });
    await act(async () => {
      fireEvent.click(
        within(
          view.getByRole("dialog", { name: "Move Rowan into…" }),
        ).getByRole("option", { name: "Home" }),
      );
      await frame();
    });
    const asked = view.getByRole("alertdialog", {
      name: "Move Rowan into Home?",
    });
    await act(async () => {
      fireEvent.change(within(asked).getByRole("textbox", { name: "Why" }), {
        target: { value: "it plans for everyone now" },
      });
      fireEvent.submit(asked);
      await frame();
    });
    await pressed("Start over");
    await pressed("Archive");

    expect(acts).toEqual([
      { kind: "rename", tendy: QUIET_HERON, spot: `line:${QUIET_HERON}` },
      {
        kind: "takeRole",
        tendy: QUIET_HERON,
        role: RoleId.spelled("planners"),
      },
      {
        kind: "move",
        tendy: QUIET_HERON,
        parent: HOME,
        why: "it plans for everyone now",
      },
      { kind: "restart", tendy: QUIET_HERON },
      { kind: "archive", tendy: QUIET_HERON },
    ]);
  });

  test("what a Tendy drew is shown in its region in its own words, saying who drew it", () => {
    const note: Region = {
      id: "note",
      title: "Note",
      component: "drawn",
      source: { name: "garden.drawing", params: { drawing: "note" } },
    };
    drawn({
      ...BILLING_BOARD,
      regions: [
        {
          region: note,
          view: {
            shape: "drawing",
            view: {
              by: "Linden",
              maker: "Linden",
              line: "Linden drew this · just now",
              drawing: {
                kind: "view",
                pieces: [
                  { kind: "heading", text: "Retries", level: 2 },
                  { kind: "word", words: "Retries back off.", tone: "calm" },
                ],
                on: {
                  board: { kind: "home" },
                  region: RegionId.spelled("note"),
                },
              },
            },
          },
          trouble: null,
          proposals: [],
        },
      ],
    });

    expect(region("note").querySelector("header")!.textContent).toBe(
      "Note · Linden drew this · just now",
    );
    expect([
      region("note").querySelector("[data-drawn] h4")!.textContent,
      region("note").querySelector("[data-drawn] [data-tone]")!.textContent,
    ]).toEqual(["Retries", "Retries back off."]);
  });

  test("a long name in a header a board draws carries the whole name in its title", () => {
    const long =
      "Rewrite the billing service so every endpoint caps its retries per plan and per endpoint alike";
    drawn(
      withView(HOME_BOARD, "tendy", {
        shape: "tendy",
        view: {
          tendy: HOME,
          name: long,
          palette: "home",
          role: null,
          facts: [],
          heard: null,
        },
      }),
    );

    expect(
      within(region("tendy"))
        .getByRole("heading", { name: long })
        .getAttribute("title"),
    ).toBe(long);
    expect(
      within(region("tendy"))
        .getAllByRole("button")
        .map((button) => button.getAttribute("aria-label")),
    ).toEqual(["Open terminal"]);
  });
});

describe("a Tendy on a machine whose link is down", () => {
  const LAST = "last heard 5m ago";
  const heardIn = (inside: Element | null): readonly (string | boolean)[] => {
    const shown = inside?.querySelector("[data-heard]") ?? null;
    return shown === null
      ? []
      : [shown.textContent ?? "", shown.querySelector("svg") !== null];
  };
  const rowsIn = (
    board: Board,
    id: string,
    change: (row: TendyRowView) => TendyRowView,
  ): Board => {
    const each = (rows: readonly TendyRowView[]): readonly TendyRowView[] =>
      rows.map((row) => change({ ...row, started: each(row.started) }));
    return {
      ...board,
      regions: board.regions.map((one) =>
        one.region.id === id && one.view?.shape === "tendies"
          ? {
              ...one,
              view: {
                shape: "tendies",
                view: { tendies: each(one.view.view.tendies) },
              },
            }
          : one,
      ),
    };
  };

  test("a line in the gardens list says it in its tip beside its machine, or alone where no machine is shown", () => {
    drawn(
      rowsIn(homeOn(STARTER_HOME), "gardens", (row) =>
        row.id === BILLING
          ? { ...row, machine: "devbox", heard: LAST }
          : { ...row, heard: row.id === PAIRING ? LAST : null },
      ),
    );
    expect([
      gardenLine("billing").getAttribute("title"),
      gardenLine("pairing").getAttribute("title"),
    ]).toEqual([
      "Leads · 2 of 6 shipped · started 4 · on devbox · last heard 5m ago",
      "Leads · 1 of 4 shipped · last heard 5m ago",
    ]);
  });

  test("a row of Tendies, with its details shown, says it in words with a glyph, and a row heard from says nothing new", () => {
    drawn(
      rowsIn(BILLING_BOARD, "tendies", (row) => ({
        ...row,
        heard: row.id === TIDAL_WREN ? LAST : null,
      })),
    );
    unfold(region("tendies"));
    const line = (id: string) =>
      region("tendies").querySelector(`[data-tendy="${id}"]`);
    expect([heardIn(line(TIDAL_WREN)), heardIn(line(DUSK_OTTER))]).toEqual([
      [LAST, true],
      [],
    ]);
  });

  test("its header says it in words with a glyph", () => {
    drawn(
      withView(HOME_BOARD, "tendy", {
        shape: "tendy",
        view: {
          tendy: HOME,
          name: "Home",
          palette: "home",
          role: null,
          facts: ["6 Tendies"],
          heard: LAST,
        },
      }),
    );
    expect(heardIn(region("tendy"))).toEqual([LAST, true]);
  });

  test("with the link connected, the header says nothing new", () => {
    drawn(HOME_BOARD);
    expect(heardIn(region("tendy"))).toEqual([]);
  });
});
