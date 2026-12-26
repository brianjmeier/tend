import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  within,
} from "@testing-library/react";

import {
  answered,
  fakeClient,
  failed,
} from "../../../../../../packages/client/src/fake";
import {
  shippedBoard,
  TendyId,
} from "../../../../../../packages/protocol/src/index";
import {
  BACKYARD,
  FIXTURE_NOW,
  fixture,
  snoozedFixture,
  waitsBehindDetailsFixture,
} from "../../../../../../packages/view/src/fake";
import type { Data } from "../../../../../../packages/view/src/index";
import {
  EVERY_CALL,
  offeredBy,
} from "../../../../../../packages/view/src/offered";
import { Surface } from "../../description";
import { GARDEN_IN_VIEW } from "../../live";
import {
  computedStyleOf,
  DESKTOP_LIGHT,
  isVisibleIn,
  PHONE_LIGHT,
} from "../../../../test-support/drawn-style";
import { frame, openMenu, tipSaid } from "../../../../test-support/dom";
import {
  portsFor,
  windowFactsOn,
  UNSCRIPTED,
} from "../../../../test-support/descriptions/ports";
import { windowOf } from "../../window";
import { fakeScroll } from "../../../../test-support/scroll";
import { WINDOW_REACH } from "../../../kit/offered";
import {
  drawnLive,
  drawnLiveAt,
  drawnLiveCalling,
  recordedPresses,
  wrenHelpsMoss,
} from "../../../../test-support/descriptions/seen-live";

afterEach(cleanup);

const at = (id: string) => TendyId.spelled(id);

const LINDEN = at("t-tidal-wren");

const stripIn = (container: HTMLElement): HTMLElement =>
  container.querySelector<HTMLElement>("[data-garden-strip]")!;

test("a Head names the garden in view, its Tendy's role and machine, and holds what is put beside it", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Head([Text("Beside")])])',
    fixture(),
    at("t-ember"),
  );
  expect(view.getByRole("heading", { level: 1, name: "Poppy" })).toBeTruthy();
  expect(view.getByText("Fixer")).toBeTruthy();
  expect(view.getByText(/devbox/)).toBeTruthy();
  expect(view.getByText("Beside")).toBeTruthy();
});

test("a Head is one strip: back, the gardens around it, then its name, role and machine, and what is put beside it at its end", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Head([Text("Beside")])])',
    fixture(),
    LINDEN,
  );
  const strip = stripIn(view.container);
  const inside = within(strip);
  const order = [
    inside.getByRole("button", { name: /^Out/ }),
    inside.getByRole("navigation", { name: "Where you are" }),
    inside.getByRole("heading", { level: 1 }),
    strip.querySelector("[data-role-chip]")!,
    inside.getByText("this machine"),
    inside.getByText("Beside"),
  ];
  expect({
    strips: view.container.querySelectorAll("[data-garden-strip]").length,
    path: [
      ...inside
        .getByRole("navigation", { name: "Where you are" })
        .querySelectorAll("button"),
    ].map((step) => step.textContent),
    name: inside.getByRole("heading", { level: 1 }).textContent,
    inOrder: order.every(
      (one, index) =>
        index === 0 ||
        order[index - 1]!.compareDocumentPosition(one) ===
          Node.DOCUMENT_POSITION_FOLLOWING,
    ),
  }).toEqual({
    strips: 1,
    path: ["Home", "Moss"],
    name: "Linden",
    inOrder: true,
  });
});

test("Out in the strip steps out to the garden around this one, and a step of the path goes there", () => {
  const { view, seen } = drawnLiveAt(
    'root = Stack("stack", [Head([])])',
    fixture(),
    LINDEN,
  );
  const strip = within(stripIn(view.container));
  fireEvent.click(strip.getByRole("button", { name: /^Out/ }));
  fireEvent.click(
    within(strip.getByRole("navigation", { name: "Where you are" })).getByRole(
      "button",
      { name: "Home" },
    ),
  );
  expect(seen.acts).toEqual([
    { kind: "open", subject: { kind: "tendy", tendy: at("t-moss") } },
    { kind: "open", subject: { kind: "home" } },
  ]);
});

test("at Home the strip is named Home with its Tendy beside, and has no back and no path", () => {
  const { view } = drawnLive('root = Stack("stack", [Head([])])', fixture());
  const strip = within(stripIn(view.container));
  expect([
    strip.getByRole("heading", { level: 1 }).textContent,
    strip.getAllByText("Juniper").length,
    strip.queryByRole("button", { name: /^Out/ }),
    strip.queryByRole("navigation", { name: "Where you are" }),
  ]).toEqual(["Home", 1, null, null]);
});

test("the desktop strip names the garden without a sprite in its breadcrumbs", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Head([])])',
    fixture(),
    at("t-ember"),
  );
  const classes = view
    .getByRole("heading", { level: 1, name: "Poppy" })
    .className.split(" ");
  expect([
    classes.includes("text-page-heading"),
    classes.includes("text-garden-title"),
  ]).toEqual([true, false]);
  const face = stripIn(view.container).querySelector(
    "[data-head-identity] [data-sprite]",
  );
  expect(isVisibleIn(face!, DESKTOP_LIGHT)).toBe(false);
});

test("the strip wraps onto a second line rather than cutting a word, the repository's name the one place that may cut, and draws no state or standing line", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Head([])])',
    fixture(),
    LINDEN,
  );
  const strip = stripIn(view.container);
  const cut = [
    strip,
    ...strip.querySelectorAll<HTMLElement>(":not([data-repository-name])"),
  ].filter((one) =>
    /\b(truncate|text-ellipsis|line-clamp-\d)\b/.test(
      one.getAttribute("class") ?? "",
    ),
  );
  expect([
    strip.className.split(" ").includes("flex-wrap"),
    cut.length,
    within(strip).queryByText(/^Working/),
  ]).toEqual([true, 0, null]);
});

const GARDEN_HEAD =
  'root = Stack("stack", [Head([details])])\ndetails = More("Details", "list", [Holds("Held here"), Listed("databases")])';

const FERN = at("t-fern");

const clusterIn = (container: HTMLElement): HTMLElement =>
  container.querySelector<HTMLElement>("[data-head-cluster]")!;

const moreIn = (container: HTMLElement): HTMLElement =>
  within(clusterIn(container)).getByRole("button", { name: /^More for / });

const opened = (trigger: HTMLElement) =>
  act(async () => {
    openMenu(trigger);
    await frame();
  });

const chosen = (name: RegExp) =>
  act(async () => {
    fireEvent.click(within(document.body).getByRole("menuitem", { name }));
    await frame();
  });

const itemsOf = (): readonly (readonly [string, boolean])[] =>
  within(document.body)
    .getAllByRole("menuitem")
    .map((item) => [
      item.textContent!.trim(),
      item.querySelector("svg") !== null,
    ]);

test("the strip ends in one cluster, in order: the repository chip, Open terminal, the garden's settings and More", () => {
  const { view } = drawnLiveAt(GARDEN_HEAD, fixture(), FERN);
  const cluster = clusterIn(view.container);
  const presses = [...cluster.querySelectorAll("button")];
  expect({
    order: presses.map(
      (press) => press.getAttribute("aria-label") ?? press.textContent!.trim(),
    ),
    last:
      stripIn(view.container).lastElementChild === cluster ||
      stripIn(view.container).lastElementChild!.contains(cluster),
    whole: !cluster.className.split(" ").includes("flex-wrap"),
  }).toEqual({
    order: [
      "Repository: shelf at /Users/you/code/shelf, from Home. Choose another.",
      "Open terminal",
      "Fern's settings",
      "More for Fern",
    ],
    last: true,
    whole: true,
  });
});

test("Open terminal, the settings gear and More are glyphs alone, each with its whole words as its name; the terminal and gear say them in the kit's tip on focus, More in its hover title", async () => {
  const { view } = drawnLiveAt(GARDEN_HEAD, fixture(), FERN);
  const cluster = within(clusterIn(view.container));
  const glyphOnly = (press: HTMLElement) => [
    press.getAttribute("aria-label"),
    press.closest("[title]")?.getAttribute("title") ?? null,
    press.textContent!.trim(),
    press.querySelector("svg") !== null,
  ];
  const gear = cluster.getByRole("button", { name: "Fern's settings" });
  fireEvent.focus(gear);
  const tip = (await within(document.body).findByRole("tooltip")).textContent;
  expect([
    glyphOnly(cluster.getByRole("button", { name: "Open terminal" })),
    glyphOnly(gear),
    glyphOnly(moreIn(view.container)),
    tip,
  ]).toEqual([
    ["Open terminal", null, "", true],
    ["Fern's settings", null, "", true],
    ["More for Fern", "More for Fern", "", true],
    "Fern's settings",
  ]);
});

test("Open terminal in the cluster opens the Tendy's terminal", () => {
  const { view, seen } = drawnLiveAt(GARDEN_HEAD, fixture(), FERN);
  fireEvent.click(
    within(clusterIn(view.container)).getByRole("button", {
      name: "Open terminal",
    }),
  );
  expect(seen.acts).toEqual([
    { kind: "open", subject: { kind: "terminal", tendy: FERN } },
  ]);
});

test("the gear in the strip opens Settings for the garden in view, Home's own at Home", () => {
  const inGarden = drawnLiveAt(GARDEN_HEAD, fixture(), FERN);
  fireEvent.click(
    within(clusterIn(inGarden.view.container)).getByRole("button", {
      name: "Fern's settings",
    }),
  );
  cleanup();
  const atHome = drawnLive('root = Stack("stack", [Head([])])', fixture());
  fireEvent.click(
    within(stripIn(atHome.view.container)).getByRole("button", {
      name: "Home's settings",
    }),
  );
  expect([...inGarden.seen.acts, ...atHome.seen.acts]).toEqual([
    { kind: "settings", garden: FERN },
    { kind: "settings", garden: at("t-juniper") },
  ]);
});

test("where settings are not offered the strip draws no gear", () => {
  const { presses } = recordedPresses(UNSCRIPTED);
  const offered = offeredBy(
    (name) => EVERY_CALL(name) && !name.startsWith("settings."),
  );
  const window = windowOf({
    ...windowFactsOn(UNSCRIPTED, []),
    granted: { ...WINDOW_REACH, offered },
  });
  const view = render(
    <Surface
      text={GARDEN_HEAD}
      ports={{
        ...portsFor(
          {
            data: fixture(),
            now: FIXTURE_NOW,
            here: FERN,
            inView: GARDEN_IN_VIEW,
          },
          presses,
          () => {},
        ),
        window,
      }}
    />,
  );
  expect(
    within(stripIn(view.container)).queryByRole("button", {
      name: "Fern's settings",
    }),
  ).toBeNull();
});

const withFern = (
  change: (one: Data["repositories"][number]) => Data["repositories"][number],
): Data => ({
  ...fixture(),
  repositories: fixture().repositories.map((one) =>
    one.garden === FERN ? change(one) : one,
  ),
});

const chipIn = (container: HTMLElement): HTMLElement =>
  clusterIn(container).querySelector<HTMLElement>(
    "[data-repository-line] button",
  )!;

test("the repository chip shows the repository's name alone with its folder glyph, and says the whole thing, its path and where it comes from, as its name and hover title", () => {
  const chipOf = (shown: Data) => {
    const chip = chipIn(drawnLiveAt(GARDEN_HEAD, shown, FERN).view.container);
    const seen = [
      chip.textContent!.trim(),
      [...chip.querySelectorAll("svg")].map((glyph) => glyph.dataset.glyph),
      chip.getAttribute("aria-label"),
      chip.getAttribute("title"),
    ];
    cleanup();
    return seen;
  };
  const remote = "git@github.com:you/shelf.git";
  expect([
    chipOf(withFern((one) => ({ ...one, repository: "" }))),
    chipOf(withFern((one) => ({ ...one, repository: remote }))),
    chipOf(withFern((one) => ({ ...one, from: { kind: "chosen", at: FERN } }))),
  ]).toEqual([
    [
      "No repository",
      ["folder"],
      "No repository. Choose one.",
      "No repository. Choose one.",
    ],
    [
      "shelf",
      ["folder"],
      `Repository: shelf at ${remote}, from Home. Choose another.`,
      `Repository: shelf at ${remote}, from Home. Choose another.`,
    ],
    [
      "shelf",
      ["folder"],
      "Repository: shelf at /Users/you/code/shelf. Choose another.",
      "Repository: shelf at /Users/you/code/shelf. Choose another.",
    ],
  ]);
});

test("a long repository name is cut with … inside a chip about 24 characters wide, its whole name and path in its accessible name", () => {
  const long =
    "/Users/you/code/speedwell-greenhouse-planting-records-and-seasonal-notes";
  const chip = chipIn(
    drawnLiveAt(
      GARDEN_HEAD,
      withFern((one) => ({ ...one, repository: long })),
      FERN,
    ).view.container,
  );
  const words = chip.querySelector<HTMLElement>("[data-repository-name]")!;
  expect([
    words.textContent,
    words.className
      .split(" ")
      .filter((one) => ["truncate", "max-w-[24ch]"].includes(one))
      .sort(),
    chip.getAttribute("aria-label"),
  ]).toEqual([
    "speedwell-greenhouse-planting-records-and-seasonal-notes",
    ["max-w-[24ch]", "truncate"],
    `Repository: speedwell-greenhouse-planting-records-and-seasonal-notes at ${long}, from Home. Choose another.`,
  ]);
});

test("either chip opens the same repository picker for the garden", () => {
  const data = fixture();
  const none: Data = {
    ...data,
    repositories: data.repositories.map((one) =>
      one.garden === FERN ? { ...one, repository: "" } : one,
    ),
  };
  for (const [shown, name] of [
    [none, /^No repository/],
    [data, /^Repository: shelf/],
  ] as const) {
    const { view } = drawnLiveAt(GARDEN_HEAD, shown, FERN);
    fireEvent.click(
      within(clusterIn(view.container)).getByRole("button", { name }),
    );
    expect(
      view.getByRole("dialog", {
        name: "The repository Fern's Tendies work in",
      }),
    ).toBeTruthy();
    cleanup();
  }
});

test("the picker the chip opens offers no way back, at Home or where a garden chose its own, and the strip offers none of its own", () => {
  const waysIn = (shown: Data, garden: TendyId): readonly number[] => {
    const { view } = drawnLiveAt(GARDEN_HEAD, shown, garden);
    const inStrip = [
      ...stripIn(view.container).querySelectorAll("button"),
    ].filter((press) => /^Use /.test(press.textContent!.trim())).length;
    fireEvent.click(chipIn(view.container));
    const inPicker = within(view.getByRole("dialog")).queryAllByRole("button", {
      name: /^Use /,
    }).length;
    cleanup();
    return [inStrip, inPicker];
  };
  expect([
    waysIn(fixture(), at("t-juniper")),
    waysIn(
      withFern((one) => ({ ...one, from: { kind: "chosen", at: FERN } })),
      FERN,
    ),
  ]).toEqual([
    [0, 0],
    [0, 0],
  ]);
});

test("More holds the page's Details and Answered, then the same Tendy items as the garden's row in the sidebar", async () => {
  const { view } = drawnLiveAt(GARDEN_HEAD, fixture(), FERN);
  await opened(moreIn(view.container));
  expect(itemsOf().map(([words]) => words)).toEqual([
    "Details",
    "Answered",
    "Open terminal",
    "RenameR",
    "Board layout",
    "RoleBuilder",
    "Grows inHome",
    "Move up",
    "Snooze",
    "Start over",
    "Archive",
  ]);
});

test("Rename renames the garden at its name in the strip, Start over starts it over, Archive archives it", async () => {
  const { view, seen } = drawnLiveAt(GARDEN_HEAD, fixture(), FERN);
  for (const word of ["Rename", "Start over", "Archive"]) {
    await opened(moreIn(view.container));
    await chosen(new RegExp(`^${word}`));
  }
  expect(seen.acts).toEqual([
    { kind: "rename", tendy: FERN, spot: "head" },
    { kind: "restart", tendy: FERN },
    { kind: "archive", tendy: FERN },
  ]);
});

test("Details in More opens what the head's Details holds in a sheet named Details, and Close puts it away", async () => {
  const { view } = drawnLive(GARDEN_HEAD, waitsBehindDetailsFixture());
  await opened(moreIn(view.container));
  await chosen(/^Details/);
  const sheet = view.getByRole("dialog", { name: "Details" });
  expect(
    within(sheet).getByRole("heading", { name: "Held here" }),
  ).toBeTruthy();
  fireEvent.click(within(sheet).getByRole("button", { name: /^Close/ }));
  expect(view.queryByRole("dialog", { name: "Details" })).toBeNull();
});

test("what waits on the person behind Details is counted on More while it is closed, and on the Details item, with a listener that failed said apart in both", async () => {
  const { view } = drawnLive(GARDEN_HEAD, waitsBehindDetailsFixture());
  const more = moreIn(view.container);
  const said = (at: Element) =>
    ["[data-waits]", "[data-failed]"].map(
      (one) => at.querySelector(one)?.textContent ?? null,
    );
  const closed = said(more);
  await opened(more);
  const item = within(document.body).getByRole("menuitem", {
    name: /^Details/,
  });
  expect([closed, more.getAttribute("aria-label"), said(item)]).toEqual([
    ["1", "1 listener failed"],
    "More for Home, 1 waiting on you, 1 listener failed",
    ["1", "1 listener failed"],
  ]);
});

test("a Details whose databases list is not on this board is left out of More, so it never opens an empty sheet, and Answered still opens as a sheet with its heading", async () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Head([details])])\ndetails = More("Details", "list", [Listed("nowhere")])',
    fixture(),
    FERN,
  );
  await opened(moreIn(view.container));
  expect(
    itemsOf()
      .slice(0, 2)
      .map(([words]) => words),
  ).toEqual(["Answered", "Open terminal"]);
  await chosen(/^Answered/);
  const sheet = view.getByRole("dialog", { name: "Answered" });
  expect(
    within(sheet).getByRole("heading", { level: 2, name: "Answered" }),
  ).toBeTruthy();
});

test("at Home More holds no Archive, since Home is never archived", async () => {
  const { view } = drawnLive(GARDEN_HEAD, fixture());
  await opened(moreIn(view.container));
  expect(itemsOf().map(([words]) => words)).toEqual([
    "Details",
    "Answered",
    "Open terminal",
    "RenameR",
    "Board layout",
    "Start over",
  ]);
});

test("a head narrower than its presses keeps the repository and the gear behind its More, before what More holds, and Open terminal among the Tendy's items", async () => {
  const { presses } = recordedPresses(UNSCRIPTED);
  const scroll = fakeScroll();
  scroll.wide = 360;
  const window = windowOf({ ...windowFactsOn(UNSCRIPTED, []), scroll });
  const view = render(
    <Surface
      text={GARDEN_HEAD}
      ports={{
        ...portsFor(
          {
            data: fixture(),
            now: FIXTURE_NOW,
            here: FERN,
            inView: GARDEN_IN_VIEW,
          },
          presses,
          () => {},
        ),
        window,
      }}
    />,
  );
  expect([
    within(stripIn(view.container)).queryByRole("button", {
      name: "Open terminal",
    }),
    within(stripIn(view.container)).queryByRole("button", {
      name: /^Repository/,
    }),
    within(stripIn(view.container)).queryByRole("button", {
      name: "Fern's settings",
    }),
  ]).toEqual([null, null, null]);
  await opened(moreIn(view.container));
  expect(
    itemsOf()
      .slice(0, 5)
      .map(([words]) => words),
  ).toEqual([
    expect.stringMatching(/^Repository/),
    "Fern's settings",
    expect.stringMatching(/^Details/),
    "Answered",
    "Open terminal",
  ]);
  await chosen(/^Repository/);
  expect(within(document.body).getByRole("dialog")).toBeTruthy();
});

test("a head crossing the narrow width either way keeps a name being typed and its More open", async () => {
  const { presses } = recordedPresses(UNSCRIPTED);
  const scroll = fakeScroll();
  scroll.wide = 900;
  const window = windowOf({ ...windowFactsOn(UNSCRIPTED, []), scroll });
  const view = render(
    <Surface
      text={GARDEN_HEAD}
      ports={{
        ...portsFor(
          {
            data: fixture(),
            now: FIXTURE_NOW,
            here: FERN,
            inView: GARDEN_IN_VIEW,
          },
          presses,
          () => {},
        ),
        window,
        renaming: { tendy: FERN, spot: "head", refusal: null },
      }}
    />,
  );
  const typed = () =>
    view.getByRole("textbox", { name: "Tendy name" }) as HTMLInputElement;
  fireEvent.change(typed(), { target: { value: "Bracken" } });
  await opened(moreIn(view.container));
  const crossed = async (wide: number) => {
    scroll.wide = wide;
    await act(async () => {
      scroll.resize();
      await frame();
    });
    return [
      typed().value,
      within(document.body).queryAllByRole("menuitem").length > 0,
    ];
  };
  expect([await crossed(360), await crossed(900)]).toEqual([
    ["Bracken", true],
    ["Bracken", true],
  ]);
});

test("where terminals are not offered the cluster draws no Open terminal", () => {
  const { presses } = recordedPresses(UNSCRIPTED);
  const offered = offeredBy(
    (name) => EVERY_CALL(name) && !name.startsWith("terminals."),
  );
  const window = windowOf({
    ...windowFactsOn(UNSCRIPTED, []),
    granted: { ...WINDOW_REACH, offered },
  });
  const view = render(
    <Surface
      text={GARDEN_HEAD}
      ports={{
        ...portsFor(
          {
            data: fixture(),
            now: FIXTURE_NOW,
            here: FERN,
            inView: GARDEN_IN_VIEW,
          },
          presses,
          () => {},
        ),
        window,
      }}
    />,
  );
  expect(
    within(clusterIn(view.container)).queryByRole("button", {
      name: "Open terminal",
    }),
  ).toBeNull();
});

test("the strip has no Say… press: the conversation's own composer takes the words", () => {
  const { view } = drawnLiveAt(GARDEN_HEAD, fixture(), FERN);
  expect([
    view.queryByRole("button", { name: /^Say/ }),
    view.container.querySelector("[data-say]"),
  ]).toEqual([null, null]);
});

test("a stored description that names Strips and Details beside the head still draws, with nothing of the repository or the terminal in their places", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Head([Strips(), details]), Details("State")])\ndetails = More("Details", "list", [Holds("Held here")])',
    fixture(),
    FERN,
  );
  expect([
    view.container.querySelectorAll("[data-repository-line]").length,
    view.getAllByRole("button", { name: "Open terminal" }).length,
    view.container.querySelector("[data-problems]"),
  ]).toEqual([1, 1, null]);
});

test("back in the strip is the ‹ glyph alone, with no border and no word, named Out, with Esc as a key in its tip", async () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Head([])])',
    fixture(),
    LINDEN,
  );
  const back = within(stripIn(view.container)).getByRole("button", {
    name: "Out",
  });
  fireEvent.focus(back);
  expect([
    back.textContent,
    tipSaid(await view.findByRole("tooltip")),
    [...back.querySelectorAll("svg")].map((glyph) => glyph.dataset.glyph),
    back.className.split(" ").includes("border"),
  ]).toEqual(["", ["Out", "Esc"], ["chevron_l"], false]);
});

test("the path in the strip is each garden's name followed by ›, as quiet words with no border and no other glyph", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Head([])])',
    fixture(),
    LINDEN,
  );
  const steps = [
    ...within(stripIn(view.container))
      .getByRole("navigation", { name: "Where you are" })
      .querySelectorAll("button"),
  ];
  expect(
    steps.map((step) => [
      step.textContent,
      [...step.querySelectorAll("svg")].map((glyph) => glyph.dataset.glyph),
      step.className.split(" ").includes("border"),
    ]),
  ).toEqual([
    ["Home", ["chevron_r"], false],
    ["Moss", ["chevron_r"], false],
  ]);
});

test("the machine in the strip is its bare name", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Head([])])',
    fixture(),
    at("t-ember"),
  );
  const strip = within(stripIn(view.container));
  expect([
    strip.getAllByText("devbox").length,
    strip.queryByText(/^on /),
  ]).toEqual([1, null]);
});

const heightOf = (press: HTMLElement): number | null => {
  const sized = press.className
    .split(" ")
    .flatMap(
      (one) => /^(?:h|size|leading)-(\d+(?:\.\d+)?)$/.exec(one)?.slice(1) ?? [],
    );
  if (sized.length > 0) return Number(sized[0]) * 4;
  return press.style.height === ""
    ? null
    : Number.parseFloat(press.style.height);
};

test("every press in the strip is at most 28px tall on a pointer screen and 44px on touch", () => {
  const { view } = drawnLiveAt(GARDEN_HEAD, fixture(), LINDEN);
  const presses = [
    ...stripIn(view.container).querySelectorAll<HTMLElement>("button"),
  ];
  const sized = presses.map(
    (press) =>
      [
        press.getAttribute("aria-label") ?? press.textContent!.trim(),
        (heightOf(press) ?? 99) <= 28,
        press.className
          .split(" ")
          .some((one) => one === "touch:min-h-11" || one === "touch:size-11"),
      ] as const,
  );
  expect([
    presses.length > 6,
    sized.filter(([, low, touch]) => !low || !touch),
  ]).toEqual([true, []]);
});

test("the cluster never breaks apart, sits at the row's end and is never wider than the strip: the repository's name gives way down to a few characters while its other presses keep their size, and the garden's name wraps rather than being cut", () => {
  const { view } = drawnLiveAt(GARDEN_HEAD, fixture(), LINDEN);
  const cluster = clusterIn(view.container);
  const classesOf = (one: Element): readonly string[] =>
    one.className.split(" ");
  const classes = classesOf(cluster);
  const name = classesOf(view.getByRole("heading", { level: 1 }));
  const chipName = classesOf(cluster.querySelector("[data-repository-name]")!);
  const others = [...cluster.children].filter(
    (one) => !one.hasAttribute("data-repository-line"),
  );
  expect([
    classes.includes("flex-none"),
    classes.includes("max-w-full"),
    classes.includes("flex-wrap"),
    classesOf(cluster.parentElement!).includes("ml-auto"),
    name.includes("[overflow-wrap:anywhere]"),
  ]).toEqual([false, true, false, true, true]);
  expect([
    ["min-w-[6ch]", "max-w-[24ch]", "truncate"].filter((one) =>
      chipName.includes(one),
    ),
    others.length,
    others.filter((one) => !classesOf(one).includes("flex-none")),
  ]).toEqual([["min-w-[6ch]", "max-w-[24ch]", "truncate"], 3, []]);
});

test("the name in the strip is a press reached by Tab, named for what it does; one pointer click, a key or a screen reader starts the rename", () => {
  const { view, seen } = drawnLiveAt(
    'root = Stack("stack", [Head([])])',
    fixture(),
    LINDEN,
  );
  const name = within(stripIn(view.container)).getByRole("button", {
    name: "Rename Linden",
  });
  fireEvent.click(name, { detail: 1 });
  const byPointer = [...seen.acts];
  fireEvent.click(name, { detail: 0 });
  const rename = { kind: "rename", tendy: LINDEN, spot: "head" } as const;
  expect([
    name.tagName,
    name.closest("h1") !== null,
    view.getByRole("heading", { level: 1, name: "Linden" }) !== null,
    byPointer,
    seen.acts,
  ]).toEqual(["BUTTON", true, true, [rename], [rename, rename]]);
});

test("a Backyard's name in the strip is its heading alone, with no press that renames it", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Head([])])',
    snoozedFixture(),
    BACKYARD,
  );
  const strip = within(stripIn(view.container));
  expect([
    strip.getByRole("heading", { level: 1 }).textContent,
    strip.queryByRole("button", { name: /^Rename/ }),
  ]).toEqual(["Backyard", null]);
});

test("the cluster is the strip's last thing: Home's automations words come before it, never inside it, and the strip keeps no corner for a drawing's presses", () => {
  const { view } = drawnLive(
    'root = Stack("stack", [Head([strips])])\nstrips = Strips()',
    fixture(),
  );
  const strip = stripIn(view.container);
  const cluster = clusterIn(view.container);
  const automations = strip.querySelector("[data-automations]")!;
  const before = (one: Element) =>
    one.compareDocumentPosition(cluster) === Node.DOCUMENT_POSITION_FOLLOWING;
  const last = [...strip.querySelectorAll("*")]
    .filter((one) => !cluster.contains(one))
    .every((one) => one.contains(cluster) || before(one));
  expect([
    before(automations),
    cluster.contains(automations),
    last,
    view.container.querySelector("[data-head-corner]"),
  ]).toEqual([true, false, true, null]);
});

const OWN_BOARD = 'root = Stack("stack", [Head([]), Text("What I keep here")])';

const answeredSheet = async (container: HTMLElement): Promise<HTMLElement> => {
  await opened(moreIn(container));
  await chosen(/^Answered/);
  return within(document.body).getByRole("dialog", { name: "Answered" });
};

const titlesIn = (sheet: HTMLElement): readonly string[] =>
  [...sheet.querySelectorAll<HTMLElement>("[data-answered-line]")].map(
    (line) => line.dataset.answeredLine ?? "",
  );

const NIGHTLY = "What should the nightly report say when a slice fails?";

const ROUNDING = "Round invoice lines half up, or half to even?";

const PASSWORD =
  "The staging database needs a password before the sign-in tests can run against it.";

const asLead = (data: Data, lead: TendyId): Data => ({
  ...data,
  tendies: data.tendies.map((one) =>
    one.id === lead ? { ...one, board: shippedBoard("lead") } : one,
  ),
});

test("on a board whose Tendy wrote its own description, More still holds Answered, which opens a sheet named Answered drawing every question answered further in, and Close puts it away", async () => {
  const { view } = drawnLive(OWN_BOARD, fixture());
  const sheet = await answeredSheet(view.container);
  expect([
    view.getByText("What I keep here") !== null,
    titlesIn(sheet),
  ]).toEqual([true, [PASSWORD, NIGHTLY, ROUNDING]]);
  fireEvent.click(within(sheet).getAllByRole("button", { name: /^Close/ })[0]!);
  expect(view.queryByRole("dialog", { name: "Answered" })).toBeNull();
});

test("a garden's Answered reaches every garden further in, and a lead's only its own and its helpers'", async () => {
  const titlesAt = async (data: Data): Promise<readonly string[]> => {
    const { view } = drawnLiveAt(OWN_BOARD, data, at("t-moss"));
    const titles = titlesIn(await answeredSheet(view.container));
    cleanup();
    return titles;
  };
  expect([
    await titlesAt(fixture()),
    await titlesAt(asLead(fixture(), at("t-moss"))),
    await titlesAt(asLead(wrenHelpsMoss(fixture()), at("t-moss"))),
  ]).toEqual([[NIGHTLY, ROUNDING], [NIGHTLY], [NIGHTLY, ROUNDING]]);
});

test("with nothing answered in reach More still holds Answered, and its sheet says so in one sentence", async () => {
  const { view } = drawnLiveAt(OWN_BOARD, { ...fixture(), answered: [] }, FERN);
  const sheet = await answeredSheet(view.container);
  expect([
    titlesIn(sheet),
    within(sheet).getByText("You have not answered any question here yet.") !==
      null,
  ]).toEqual([[], true]);
});

test("a Safety reviewer's Head is named for the Tendy it reviews and says its role only there, and its path leads back through that Tendy", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Head([])])',
    fixture(),
    at("t-still-sedge"),
  );
  const strip = stripIn(view.container);
  expect([
    view.getByRole("heading", { level: 1 }).textContent,
    strip.querySelector("[data-role-chip]") !== null,
    within(view.getByRole("navigation", { name: "Where you are" }))
      .getAllByRole("button")
      .map((one) => one.textContent),
  ]).toEqual(["Safety reviewer for Fern", false, ["Home", "Fern"]]);
});

const touchOf = (one: Element | null): readonly string[] =>
  one === null
    ? []
    : one.className
        .split(" ")
        .filter(
          (name) =>
            name === "hidden" ||
            name.startsWith("touch:") ||
            name.startsWith("keyboard:"),
        );

test("on touch the head is the garden's identity: the trail out on its own row with More at its end, the Tendy's sprite in its palette beside a big name, then role and machine, the sprite folding away and the name shrinking under the keyboard", () => {
  const { view } = drawnLiveAt(GARDEN_HEAD, fixture(), LINDEN);
  const strip = stripIn(view.container);
  const trail = strip.querySelector("[data-head-trail]")!;
  const identity = strip.querySelector("[data-head-identity]")!;
  const sprite = identity.querySelector("[data-sprite]")!;
  expect({
    trail: [
      within(trail as HTMLElement).queryByRole("button", { name: "Out" }) !==
        null,
      within(trail as HTMLElement).queryByRole("navigation", {
        name: "Where you are",
      }) !== null,
      touchOf(trail),
    ],
    sprite: [sprite.getAttribute("data-sprite"), touchOf(sprite.parentElement)],
    name: touchOf(
      within(identity as HTMLElement).getByRole("heading", { level: 1 }),
    ),
    more: touchOf(clusterIn(view.container)),
    strip: touchOf(strip),
  }).toEqual({
    trail: [
      true,
      true,
      [
        "touch:col-start-1",
        "touch:flex",
        "touch:min-w-0",
        "touch:items-center",
        "touch:empty:hidden",
      ],
    ],
    sprite: [
      "role-2",
      ["hidden", "touch:block", "touch:row-span-2", "touch:keyboard:hidden"],
    ],
    name: ["touch:leading-tight", "keyboard:text-pane-title"],
    more: ["touch:col-start-2", "touch:row-start-1", "touch:self-center"],
    strip: [
      "touch:grid",
      "touch:grid-cols-[minmax(0,1fr)_auto]",
      "touch:items-center",
    ],
  });
});

test("at Home on touch the trail is empty and folds away, so More sits beside Home's sprite and name", () => {
  const { view } = drawnLive(GARDEN_HEAD, fixture());
  const strip = stripIn(view.container);
  expect([
    strip.querySelector("[data-head-trail]")!.childElementCount,
    strip
      .querySelector("[data-head-identity] [data-sprite]")
      ?.getAttribute("data-sprite"),
  ]).toEqual([0, "home"]);
});

test("the phone identity uses the compact page heading and leaves room for the role and machine", () => {
  const { view } = drawnLive(GARDEN_HEAD, fixture());
  const name = within(stripIn(view.container)).getByRole("heading", {
    level: 1,
  });
  expect(
    parseFloat(computedStyleOf(name, PHONE_LIGHT).get("font-size")!),
  ).toBeLessThanOrEqual(21);
  expect(
    computedStyleOf(name, { ...PHONE_LIGHT, containerWidth: 768 }).get(
      "font-size",
    ),
  ).toBe("26px");
});

test("Board layout checks first and uses only the offered choice, then offers to restore", async () => {
  const choices: (string | null)[] = [];
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "boards.layout": ({ choice }) => {
        choices.push(choice);
        return answered(
          choice === null
            ? { kind: "saved", component: "quill.desk", choice: "apply" }
            : { kind: "following", component: "quill.desk", choice: "undo" },
        );
      },
    },
  });
  const { view } = drawnLiveCalling(GARDEN_HEAD, fixture(), client.call);
  await opened(moreIn(view.container));
  await chosen(/^Board layout/);
  expect(choices).toEqual([null]);
  const dialog = within(view.getByRole("dialog", { name: "Board layout" }));
  expect(dialog.getByText("quill.desk")).toBeTruthy();
  await act(async () =>
    fireEvent.click(dialog.getByRole("button", { name: "Use toolkit layout" })),
  );
  expect(choices).toEqual([null, "apply"]);
  expect(
    dialog.getByRole("button", { name: "Restore saved layout" }),
  ).toBeTruthy();
});

test("a garden on an older host explains which machine needs the update without sending a change", async () => {
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "boards.layout": () => failed(404, "unwired", "unknown procedure"),
    },
  });
  const { view } = drawnLiveCalling(GARDEN_HEAD, fixture(), client.call);
  await opened(moreIn(view.container));
  await chosen(/^Board layout/);
  const dialog = within(view.getByRole("dialog", { name: "Board layout" }));
  expect(dialog.getByText(/Update Tend on the machine hosting/)).toBeTruthy();
  expect(
    dialog.queryByRole("button", { name: "Use toolkit layout" }),
  ).toBeNull();
});
