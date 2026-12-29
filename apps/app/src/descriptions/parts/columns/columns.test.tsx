import "../../../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";

import {
  answered,
  failed,
  fakeClient,
  type Script,
} from "../../../../../../packages/client/src/fake";
import {
  RegionId,
  TendyId,
  TO_BEGIN,
  type BoundRegion,
  type Json,
} from "../../../../../../packages/protocol/src/index";
import {
  draftsIn,
  fixture,
  FIXTURE_NOW,
  LEASES,
  LEASES_VALUE,
  planted,
} from "../../../../../../packages/view/src/fake";
import type { Data } from "../../../../../../packages/view/src/index";
import {
  drawnWith,
  portsFor,
} from "../../../../test-support/descriptions/ports";
import {
  drawnLive,
  drawnLiveCalling,
  recordedPresses,
} from "../../../../test-support/descriptions/seen-live";
import { selected, sprout } from "../../../../test-support/garden-app-harness";
import { pageOn } from "../../../../test-support/page";
import { phoneWordsFor } from "../../../../../../packages/view/src/phone-line";
import { relayReach } from "../../../kit/offered";
import { GARDEN_IN_VIEW } from "../../live";
import { FRAMES } from "../../region-kinds/frames";

afterEach(cleanup);

const JUNIPER = TendyId.spelled("t-juniper");

const COLUMNS = 'root = Stack("stack", [Columns("databases")])';

const card = (
  id: string,
  title: string,
  group: string,
  more: Readonly<Record<string, Json>>,
): Json => ({
  id,
  title,
  end: "",
  word: null,
  tone: "plain",
  press: null,
  also: null,
  address: null,
  opens: null,
  asks: null,
  group,
  tags: [],
  progress: null,
  ...more,
});

const opening = (id: string) => ({
  label: `Open ${id}`,
  tool: "quill.open",
  input: { id },
  open: [],
  glyph: "play",
});

const REVIEWS: Json = {
  from: "Quills",
  groups: [
    { name: "Answered by code", waits: false },
    { name: "Being read", waits: false },
    { name: "Held for you", waits: true },
  ],
  items: [
    card("#483", "Webhook signatures, second key", "Answered by code", {
      end: "Told iris 2 hours ago.",
      tags: [{ word: "Conflicts with main", tone: "plain" }],
    }),
    card("#467", "Split the invoice mailer", "Being read", {
      end: "Larch",
      progress: { done: 3, of: 5, words: "3 of 5 files read" },
    }),
    card("#455", "Move invoice totals to integer cents", "Held for you", {
      end: "by iris · +88 −61 in 4 files",
      word: "Approves, and holds it",
      tone: "waits",
      tags: [
        { word: "Critical code: money", tone: "waits" },
        { word: "Approved before", tone: "ok" },
      ],
      press: opening("#455"),
    }),
  ],
};

const PROJECT: Json = {
  from: "Orchard",
  groups: [
    { name: "Not started", waits: false },
    { name: "In work", waits: false },
    { name: "Done", waits: false },
  ],
  items: [
    card("OR-4", "Seed the demo tenant", "Not started", {
      tags: [{ word: "Small", tone: "plain" }],
      press: opening("OR-4"),
    }),
    card("OR-2", "Typed errors in the importer", "In work", {
      progress: { done: 2, of: 6, words: "2 of 6 steps" },
    }),
    card("OR-3", "Rate-limit the search endpoint", "In work", {
      progress: { done: 5, of: 6, words: "5 of 6 steps" },
    }),
  ],
};

const homeReading = (value: Json): Data => {
  const data = fixture();
  return {
    ...data,
    tendies: data.tendies.map((tendy) =>
      tendy.id === JUNIPER
        ? {
            ...tendy,
            readings: [
              {
                source: { name: LEASES, params: {} },
                every: 60_000,
                read: {
                  at: "2026-11-11T11:30:00.000Z",
                  kind: "read" as const,
                  value,
                },
              },
            ],
          }
        : tendy,
    ),
  };
};

const homeColumns = (value: Json, part: "Columns" | "GardenColumns"): Data => {
  const data = homeReading(value);
  return {
    ...data,
    descriptions: data.descriptions.map((one) =>
      one.tendy === JUNIPER
        ? {
            ...one,
            text: one.text.replace(
              'Listed("databases")',
              `${part}("databases")`,
            ),
          }
        : one,
    ),
  };
};

const drawn = (value: Json) => drawnLive(COLUMNS, homeReading(value)).view;

const cardsIn = (column: HTMLElement): readonly string[] =>
  [...column.querySelectorAll("[data-card]")].map(
    (one) => one.getAttribute("data-card") ?? "",
  );

const columnNamed = (shownOn: HTMLElement, name: string): HTMLElement =>
  shownOn.querySelector<HTMLElement>(`[data-group="${name}"]`)!;

const wordsRead = (root: Element): readonly string[] => {
  const words: string[] = [];
  const visit = (node: Node): void => {
    if (node.nodeType === Node.TEXT_NODE) {
      const piece = (node.textContent ?? "").trim();
      if (piece !== "") words.push(piece);
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const element = node as Element;
    if (element.getAttribute("aria-hidden") === "true") return;
    element.childNodes.forEach(visit);
  };
  visit(root);
  return words;
};

describe("Columns draws the rows a toolkit publishes as cards in the groups it gives", () => {
  test("each group a column in the order the toolkit gives, named with its count, holding its own cards", () => {
    const shownOn = drawn(PROJECT).container;
    const columns = [...shownOn.querySelectorAll<HTMLElement>("[data-group]")];
    expect(
      columns.map((one) => [
        one.getAttribute("data-group"),
        within(one).getByRole("heading").textContent,
        cardsIn(one),
      ]),
    ).toEqual([
      ["Not started", "Not started1", ["OR-4"]],
      ["In work", "In work2", ["OR-2", "OR-3"]],
      ["Done", "Done0", []],
    ]);
  });

  test("a card says its reference, its title, its line of facts, its tags and its word", () => {
    const held = columnNamed(
      drawn(REVIEWS).container,
      "Held for you",
    ).querySelector("[data-card]")!;
    const said = held.textContent ?? "";
    expect(
      [
        "#455",
        "Move invoice totals to integer cents",
        "by iris · +88 −61 in 4 files",
        "Critical code: money",
        "Approved before",
        "Approves, and holds it",
      ].filter((one) => !said.includes(one)),
    ).toEqual([]);
  });

  test("a card draws its reference before its title, never its key; a card with no reference starts at its title; a card from a toolkit written before references draws its id as before", () => {
    const held: Json = {
      from: "Orchard",
      groups: [{ name: "Reported", waits: false }],
      items: [
        card(
          "call:lamp.light:the shelf o/shed## is held by #",
          "The lamp will not light",
          "Reported",
          { reference: "#12" },
        ),
        card("words:the lamp hums", "The lamp hums", "Reported", {
          reference: null,
        }),
        card("#41", "The lamp flickers", "Reported", {}),
      ],
    };
    const cards = [
      ...columnNamed(drawn(held).container, "Reported").querySelectorAll(
        "[data-card]",
      ),
    ];
    expect(cards.map((one) => wordsRead(one).slice(0, 2))).toEqual([
      ["#12", "The lamp will not light"],
      ["The lamp hums"],
      ["#41", "The lamp flickers"],
    ]);
  });

  test("a card's progress is a bar that says how far, with its words", () => {
    const bars = within(
      columnNamed(drawn(PROJECT).container, "In work"),
    ).getAllByRole("progressbar");
    expect(
      bars.map((one) => [
        one.getAttribute("aria-label"),
        one.getAttribute("aria-valuenow"),
        one.getAttribute("aria-valuemax"),
      ]),
    ).toEqual([
      ["2 of 6 steps", "2", "6"],
      ["5 of 6 steps", "5", "6"],
    ]);
  });

  test("the group the toolkit says waits on the person is drawn as a band above the columns, wherever it comes in the groups, and only that one", () => {
    const shownOn = drawn(REVIEWS).container;
    const band = shownOn.querySelector<HTMLElement>("[data-waits]")!;
    const columns = shownOn.querySelector<HTMLElement>("[data-columns]")!;
    expect([
      band.getAttribute("data-group"),
      Boolean(
        band.compareDocumentPosition(columns) &
        Node.DOCUMENT_POSITION_FOLLOWING,
      ),
      [...columns.querySelectorAll("[data-group]")].map((one) =>
        one.getAttribute("data-group"),
      ),
    ]).toEqual(["Held for you", true, ["Answered by code", "Being read"]]);
  });

  test("the waiting band is its own named region above the columns, holding its cards as articles with its name and count", () => {
    const shownOn = drawn(REVIEWS).container;
    const band = within(shownOn).getByRole("region", {
      name: "Held for you 1",
    });
    const columns = shownOn.querySelector<HTMLElement>("[data-columns]")!;
    const articles = within(band).getAllByRole("article");
    expect([
      columns.contains(band),
      articles.length,
      articles[0]!.textContent?.includes(
        "Move invoice totals to integer cents",
      ) ?? false,
    ]).toEqual([false, 1, true]);
  });

  test("with no group that waits, no band is drawn", () => {
    expect(drawn(PROJECT).container.querySelector("[data-waits]")).toBeNull();
  });

  test("a group that waits on the person and has no rows is not drawn at all: no heading, no count, nothing in the waiting colour", () => {
    const emptyWaits: Json = {
      from: "Quills",
      groups: [
        { name: "Answered by code", waits: false },
        { name: "Being read", waits: false },
        { name: "Held for you", waits: true },
      ],
      items: [
        card("#483", "Webhook signatures, second key", "Answered by code", {}),
        card("#467", "Split the invoice mailer", "Being read", {}),
      ],
    };
    const shownOn = drawn(emptyWaits).container;
    const onlyEmptyWaits = drawn({
      from: "Quills",
      groups: [{ name: "Held for you", waits: true }],
      items: [],
    }).container;
    expect([
      shownOn.querySelector("[data-waits]") === null,
      shownOn.querySelector('[data-group="Held for you"]') === null,
      (shownOn.textContent ?? "").includes("Held for you"),
      [...shownOn.querySelectorAll("[data-group]")].map((one) =>
        one.getAttribute("data-group"),
      ),
      (onlyEmptyWaits.textContent ?? "").includes("Held for you"),
      (onlyEmptyWaits.textContent ?? "").includes(
        "Nothing is listed here yet.",
      ),
    ]).toEqual([
      true,
      true,
      false,
      ["Answered by code", "Being read"],
      false,
      true,
    ]);
  });

  test("many groups each draw as their own named column in order inside the columns region, holding their own cards", () => {
    const names = [
      "Backlog",
      "Planned",
      "Ready",
      "In work",
      "In review",
      "Blocked",
      "Waiting",
      "Done",
    ] as const;
    const eight: Json = {
      from: "Orchard",
      groups: names.map((name) => ({ name, waits: false })),
      items: names.map((name, index) =>
        card(`OR-${index + 1}`, `Task ${index + 1}`, name, {}),
      ),
    };
    const columns =
      drawn(eight).container.querySelector<HTMLElement>("[data-columns]")!;
    const groups = [...columns.querySelectorAll<HTMLElement>("[data-group]")];
    expect(
      groups.map((one) => [
        within(one).getByRole("heading").textContent,
        cardsIn(one),
      ]),
    ).toEqual(names.map((name, index) => [`${name}1`, [`OR-${index + 1}`]]));
  });

  test("a card about a Tendy is named by that Tendy, pressed to open it, and never shows its raw id", () => {
    const { view, seen } = drawnLive(COLUMNS, fixture());
    fireEvent.click(view.getByRole("button", { name: "Fern" }));
    expect([
      seen.acts,
      (view.container.textContent ?? "").includes("t-fern"),
    ]).toEqual([
      [
        {
          kind: "open",
          subject: { kind: "tendy", tendy: TendyId.spelled("t-fern") },
        },
      ],
      false,
    ]);
  });

  test("a web reference and a title that opens a Tendy have separate buttons", () => {
    const value = {
      from: "Shed",
      groups: [{ name: "Reading", waits: false }],
      items: [
        card("#41", "Read invoices", "Reading", {
          opens: "t-fern",
          address: "https://example.com/pull/41",
          reference: "#41",
        }),
      ],
    };
    const { view, seen } = drawnLive(COLUMNS, homeReading(value));
    fireEvent.click(view.getByRole("button", { name: "#41" }));
    expect(seen.acts).toEqual([]);
    expect(view.container.textContent).not.toContain("https://");
    fireEvent.click(view.getByRole("button", { name: "Read invoices" }));
    expect(seen.acts).toEqual([
      {
        kind: "open",
        subject: { kind: "tendy", tendy: TendyId.spelled("t-fern") },
      },
    ]);
  });

  test("of a region whose toolkit says its list is not here draws nothing at all", () => {
    expect(
      drawn({ from: "Orchard", kind: "not here" }).container.textContent,
    ).toBe("");
  });

  test("the same rows Listed draws as a list, showing every word a person reads on each row including its address", () => {
    const { view } = drawnLive(
      'root = Stack("stack", [Listed("databases"), Columns("databases")])',
      fixture(),
    );
    const listedWords = [
      ...view.container.querySelectorAll("[data-list-row]"),
    ].map(wordsRead);
    const cardWords = [...view.container.querySelectorAll("[data-card]")].map(
      wordsRead,
    );
    expect([
      cardWords,
      listedWords[0]!.includes("127.0.0.1:54322"),
      (LEASES_VALUE as { readonly items: readonly unknown[] }).items.length,
    ]).toEqual([listedWords, true, 2]);
  });

  test("moving a row from one group to another while the page is open moves its card to the new column and updates the counts", async () => {
    const moved: Json = {
      from: "Orchard",
      groups: [
        { name: "Not started", waits: false },
        { name: "In work", waits: false },
        { name: "Done", waits: false },
      ],
      items: [
        card("OR-4", "Seed the demo tenant", "In work", {
          tags: [{ word: "Small", tone: "plain" }],
          press: opening("OR-4"),
        }),
        card("OR-2", "Typed errors in the importer", "In work", {
          progress: { done: 2, of: 6, words: "2 of 6 steps" },
        }),
        card("OR-3", "Rate-limit the search endpoint", "In work", {
          progress: { done: 5, of: 6, words: "5 of 6 steps" },
        }),
      ],
    };
    const { client, view } = pageOn(homeColumns(PROJECT, "Columns"), {});
    await waitFor(() =>
      expect(columnNamed(view.container, "Not started")).toBeTruthy(),
    );
    const before = [
      cardsIn(columnNamed(view.container, "Not started")),
      cardsIn(columnNamed(view.container, "In work")),
    ];
    await act(async () => {
      client.show(homeColumns(moved, "Columns"));
    });
    await waitFor(() =>
      expect(cardsIn(columnNamed(view.container, "In work"))).toContain("OR-4"),
    );
    const notStarted = columnNamed(view.container, "Not started");
    const inWork = columnNamed(view.container, "In work");
    expect([
      before,
      within(notStarted).getByRole("heading").textContent,
      cardsIn(notStarted),
      notStarted.textContent?.includes("Nothing here.") ?? false,
      within(inWork).getByRole("heading").textContent,
      cardsIn(inWork),
    ]).toEqual([
      [["OR-4"], ["OR-2", "OR-3"]],
      "Not started0",
      [],
      true,
      "In work3",
      ["OR-4", "OR-2", "OR-3"],
    ]);
  });
});

describe("a press on a card", () => {
  const pressed = (value: Json, script: Script): HTMLElement => {
    const call = fakeClient({
      live: [],
      reachable: true,
      script,
      stream: [],
    }).call;
    return drawnWith(
      COLUMNS,
      portsFor(
        {
          data: homeReading(value),
          now: FIXTURE_NOW,
          here: JUNIPER,
          inView: GARDEN_IN_VIEW,
        },
        recordedPresses(call).presses,
        () => {},
      ),
    ).container;
  };

  test("carries its glyph and its whole words, and sends boards.press as a row's press does, numbered among the region's presses", async () => {
    const sent: unknown[] = [];
    const shownOn = pressed(PROJECT, {
      "boards.press": (input) => {
        sent.push(input);
        return answered({ kind: "done", done: { opened: "OR-4" } });
      },
    });
    const button = within(columnNamed(shownOn, "Not started")).getByRole(
      "button",
      { name: "Open OR-4" },
    );
    fireEvent.click(button);
    await waitFor(() => expect(sent).toHaveLength(1));
    expect([
      button.querySelector("svg") !== null,
      button.textContent,
      sent,
    ]).toEqual([
      true,
      "Open OR-4",
      [
        {
          board: { kind: "home" },
          region: "databases",
          at: 0,
          label: "Open OR-4",
          tool: "quill.open",
          input: { id: "OR-4" },
        },
      ],
    ]);
  });

  test("a card draws every press its row has in its own inline press area, and each sends boards.press with its own number", async () => {
    const keeping = (id: string): Json => ({
      label: `Keep ${id}`,
      tool: "quill.keep",
      input: { id },
      open: [],
      glyph: "on",
    });
    const twoPresses: Json = {
      from: "Orchard",
      groups: [{ name: "Not started", waits: false }],
      items: [
        card("OR-4", "Seed the demo tenant", "Not started", {
          press: opening("OR-4"),
          also: keeping("OR-4"),
        }),
        card("OR-5", "Keep the seed fixture", "Not started", {
          also: keeping("OR-5"),
        }),
      ],
    };
    const sent: unknown[] = [];
    const shownOn = pressed(twoPresses, {
      "boards.press": (input) => {
        sent.push(input);
        return answered({ kind: "done", done: { ok: true } });
      },
    });
    const first = shownOn.querySelector<HTMLElement>('[data-card="OR-4"]')!;
    const second = shownOn.querySelector<HTMLElement>('[data-card="OR-5"]')!;
    const firstBar = first.querySelector<HTMLElement>("[data-card-presses]");
    const secondBar = second.querySelector<HTMLElement>("[data-card-presses]");
    expect([firstBar !== null, secondBar !== null]).toEqual([true, true]);
    const open = within(firstBar!).getByRole("button", { name: "Open OR-4" });
    const keepFirst = within(firstBar!).getByRole("button", {
      name: "Keep OR-4",
    });
    const keepSecond = within(secondBar!).getByRole("button", {
      name: "Keep OR-5",
    });
    fireEvent.click(open);
    fireEvent.click(keepFirst);
    fireEvent.click(keepSecond);
    await waitFor(() => expect(sent).toHaveLength(3));
    expect([
      [open, keepFirst, keepSecond].every(
        (one) => one.querySelector("svg") !== null,
      ),
      sent,
    ]).toEqual([
      true,
      [
        {
          board: { kind: "home" },
          region: "databases",
          at: 0,
          label: "Open OR-4",
          tool: "quill.open",
          input: { id: "OR-4" },
        },
        {
          board: { kind: "home" },
          region: "databases",
          at: 1,
          label: "Keep OR-4",
          tool: "quill.keep",
          input: { id: "OR-4" },
        },
        {
          board: { kind: "home" },
          region: "databases",
          at: 2,
          label: "Keep OR-5",
          tool: "quill.keep",
          input: { id: "OR-5" },
        },
      ],
    ]);
  });
});

describe("a region added with board.add as bound-columns draws its rows as Columns does, folded", () => {
  const REGIONS = 'root = Stack("stack", [Regions()])';

  const STATUSES = ["Todo", "In progress", "In review", "Done"] as const;

  const tickets = (
    counts: Readonly<Record<(typeof STATUSES)[number], number>>,
  ): Json => ({
    from: "Shed · Shed",
    groups: STATUSES.map((name) => ({ name, waits: false })),
    items: STATUSES.flatMap((name) =>
      Array.from({ length: counts[name] }, (_, at) =>
        card(
          `${name.slice(0, 2).toUpperCase()}-${at + 1}`,
          `Shed job ${at + 1}`,
          name,
          {
            word: name,
            tags: [{ word: "shed", tone: "plain" }],
            address: `https://shed.example/${name.slice(0, 2).toUpperCase()}-${at + 1}`,
          },
        ),
      ),
    ),
  });

  const titledColumns = (value: Json, title: string): Data => {
    const data = homeReading(value);
    return {
      ...data,
      tendies: data.tendies.map((tendy) =>
        tendy.id === JUNIPER
          ? {
              ...tendy,
              board: {
                ...tendy.board,
                template: {
                  ...tendy.board.template,
                  regions: tendy.board.template.regions.map((region) =>
                    region.id === "databases"
                      ? {
                          ...(region as BoundRegion),
                          title,
                          component: "bound-columns",
                        }
                      : region,
                  ),
                },
              },
            }
          : tendy,
      ),
    };
  };

  const regionOf = (value: Json) =>
    drawnLive(REGIONS, titledColumns(value, "Databases")).view;

  test("each status a column in the order the source gives, each card its title, its status word, its tags and its link", () => {
    const shownOn = regionOf(
      tickets({ Todo: 2, "In progress": 1, "In review": 0, Done: 1 }),
    ).container;
    const columns = [...shownOn.querySelectorAll<HTMLElement>("[data-group]")];
    const first = shownOn.querySelector<HTMLElement>('[data-card="TO-1"]')!;
    expect([
      columns.map((one) => [
        one.getAttribute("data-group"),
        within(one).getByRole("heading").textContent,
        cardsIn(one),
      ]),
      ["Shed job 1", "shed"].filter(
        (one) => !(first.textContent ?? "").includes(one),
      ),
    ]).toEqual([
      [
        ["Todo", "Todo2", ["TO-1", "TO-2"]],
        ["In progress", "In progress1", ["IN-1"]],
        ["In review", "In review0", []],
        ["Done", "Done1", ["DO-1"]],
      ],
      [],
    ]);
  });

  test("a card in the column of its own status does not say that status again; one whose word differs from its column says it", () => {
    const value = tickets({
      Todo: 1,
      "In progress": 1,
      "In review": 0,
      Done: 0,
    }) as {
      readonly from: string;
      readonly groups: Json;
      readonly items: readonly Json[];
    };
    const blocked = card("IN-9", "Shed job 9", "In progress", {
      word: "Blocked",
      tone: "warn",
    });
    const shownOn = regionOf({
      ...value,
      items: [...value.items, blocked],
    }).container;
    const said = (id: string) =>
      shownOn.querySelector<HTMLElement>(`[data-card="${id}"]`)!.textContent ??
      "";
    expect([
      said("TO-1").includes("Todo"),
      said("IN-1").includes("In progress"),
      said("IN-9").includes("Blocked"),
    ]).toEqual([false, false, true]);
  });

  test("a card's web link is a press with a glyph on its title that opens it, never the address as text; an address that is no web link stays a fact", () => {
    const value = tickets({
      Todo: 1,
      "In progress": 0,
      "In review": 0,
      Done: 0,
    }) as {
      readonly from: string;
      readonly groups: Json;
      readonly items: readonly Json[];
    };
    const lease = card("TO-7", "Shed lease", "Todo", {
      address: "127.0.0.1:54322",
    });
    const shownOn = regionOf({
      ...value,
      items: [...value.items, lease],
    }).container;
    const linked = shownOn.querySelector<HTMLElement>('[data-card="TO-1"]')!;
    const press = within(linked).getByRole("button", { name: "Shed job 1" });
    expect([
      (linked.textContent ?? "").includes("https://"),
      press.querySelector("svg") !== null,
      shownOn
        .querySelector<HTMLElement>('[data-card="TO-7"]')!
        .textContent?.includes("127.0.0.1:54322"),
    ]).toEqual([false, true, true]);
  });

  test("the head says where the rows come from once, leaving out what the region's title already says, beside Again", () => {
    const value = tickets({
      Todo: 1,
      "In progress": 0,
      "In review": 0,
      Done: 0,
    }) as {
      readonly from: string;
      readonly groups: Json;
      readonly items: readonly Json[];
    };
    const region = drawnLive(
      REGIONS,
      titledColumns(
        { ...value, from: "Shed tickets · Team Shed · Anyone" },
        "Shed tickets",
      ),
    ).view.container.querySelector<HTMLElement>(
      '[data-component="bound-columns"]',
    )!;
    const head =
      region.querySelector<HTMLElement>("h3")!.parentElement!.parentElement!;
    expect([
      head.textContent,
      (region.textContent ?? "").split("Shed tickets").length - 1,
    ]).toEqual(["Shed ticketsfrom Team Shed · AnyoneAgain", 1]);
  });

  test("rows given with no groups keep their status word on each card", () => {
    const shownOn = regionOf({
      from: "Shed",
      groups: [],
      items: [card("SHD-1", "Shed job 1", "", { word: "Todo", group: null })],
    }).container;
    expect(
      shownOn
        .querySelector<HTMLElement>('[data-card="SHD-1"]')!
        .textContent?.includes("Todo"),
    ).toBe(true);
  });

  test("a column shows its first 12 cards and folds the rest behind a press with its glyph and whole words; opened, it holds every card", () => {
    const view = regionOf(
      tickets({ Todo: 130, "In progress": 3, "In review": 0, Done: 12 }),
    );
    const todo = columnNamed(view.container, "Todo");
    const folded = cardsIn(todo).length;
    const press = within(todo).getByRole("button", { name: "118 more" });
    const doneHasPress =
      columnNamed(view.container, "Done").querySelector(
        '[data-fold-when="wide"]',
      ) !== null;
    fireEvent.click(press);
    expect([
      folded,
      press.querySelector("svg") !== null,
      doneHasPress,
      cardsIn(todo).length,
      todo.querySelectorAll("[data-fold-when]").length,
    ]).toEqual([12, true, false, 130, 0]);
  });

  test("a column grows with its cards and never scrolls them up and down, as a Board's column does", () => {
    const view = regionOf(
      tickets({ Todo: 3, "In progress": 1, "In review": 0, Done: 1 }),
    );
    const todo = columnNamed(view.container, "Todo");
    expect(
      [...todo.querySelectorAll<HTMLElement>("*")]
        .filter((one) => /overflow-y-|max-h-/.test(one.className))
        .map((one) => one.className),
    ).toEqual([]);
  });

  test("stacked, a column folds at 5: the cards past 5 hide when the columns stack, and its own press says how many it holds back there", () => {
    const view = regionOf(
      tickets({ Todo: 8, "In progress": 20, "In review": 0, Done: 0 }),
    );
    const todo = columnNamed(view.container, "Todo");
    const inProgress = columnNamed(view.container, "In progress");
    const stackedHidden = (column: HTMLElement) =>
      [...column.querySelectorAll<HTMLElement>("[data-card]")].map(
        (one) => one.closest("[data-past-stacked-fold]") !== null,
      );
    const pressWords = (column: HTMLElement) =>
      [...column.querySelectorAll<HTMLElement>("[data-fold-when]")].map(
        (one) => [one.getAttribute("data-fold-when"), one.textContent],
      );
    expect([
      stackedHidden(todo),
      pressWords(todo),
      pressWords(inProgress),
    ]).toEqual([
      [false, false, false, false, false, true, true, true],
      [["stacked", "3 more"]],
      [
        ["wide", "8 more"],
        ["stacked", "15 more"],
      ],
    ]);
  });

  test("a source with no rows says so in words on the region, and draws no empty columns", () => {
    const shownOn = regionOf(
      tickets({ Todo: 0, "In progress": 0, "In review": 0, Done: 0 }),
    ).container;
    expect([
      (shownOn.textContent ?? "").includes("Nothing is listed here yet."),
      shownOn.querySelectorAll("[data-group]").length,
    ]).toEqual([true, 0]);
  });

  test("on a garden's canvas the columns ask for the width their columns need, each at its reading width, but not on a phone, and the region's card fits them with no 720 pixel cap and no width that undoes it", () => {
    const four = tickets({
      Todo: 1,
      "In progress": 1,
      "In review": 1,
      Done: 1,
    });
    const onCanvas = drawnLive(
      'root = Stack("stack", [Conversation("Talk", [Regions()])])',
      titledColumns(four, "Shed tickets"),
    ).view.container;
    const card = onCanvas.querySelector<HTMLElement>(
      '[data-component="bound-columns"]',
    )!;
    const columns = card.querySelector<HTMLElement>("[data-wants]")!;
    const classes = (element: HTMLElement) => element.className.split(" ");
    expect([
      card.hasAttribute("data-wide"),
      classes(card).filter(
        (one) =>
          one.startsWith("w-") ||
          one.startsWith("min-w-") ||
          one.startsWith("max-w-"),
      ),
      columns.style.getPropertyValue("--wants"),
      classes(columns).filter(
        (one) => one.includes("min-w-") || one.includes("max-w-"),
      ),
    ]).toEqual([
      true,
      ["w-fit", "min-w-[calc(100%-26px)]"],
      "calc(4 * var(--container-column) + 3 * 0.625rem)",
      ["min-w-(--wants)", "phone:min-w-0", "phone:max-w-full"],
    ]);
  });

  test("placed on a garden's canvas, the region's card keeps the width it has in the column: it fits its columns, and nothing caps or stretches it", () => {
    const columns = titledColumns(
      tickets({ Todo: 1, "In progress": 1, "In review": 1, Done: 1 }),
      "Shed tickets",
    );
    const placed = {
      ...columns,
      tendies: columns.tendies.map((tendy) =>
        tendy.id === JUNIPER
          ? {
              ...tendy,
              board: {
                ...tendy.board,
                places: [
                  {
                    card: {
                      kind: "region" as const,
                      region: RegionId.spelled("databases"),
                    },
                    x: 40,
                    y: 0,
                  },
                ],
              },
            }
          : tendy,
      ),
    };
    const card = drawnLive(
      'root = Stack("stack", [Conversation("Talk", [Regions()])])',
      placed,
    ).view.container.querySelector<HTMLElement>(
      '[data-component="bound-columns"]',
    )!;
    expect([
      card.closest("[data-placed-layer]") !== null,
      card.className
        .split(" ")
        .filter(
          (one) =>
            /^(w|min-w|max-w|has-\[\[data-wide\]\]:\w+)-/.test(one) ||
            one.endsWith("!"),
        ),
    ]).toEqual([true, ["w-fit", "min-w-[calc(100%-26px)]"]]);
  });

  test("off a canvas the columns ask for no width of their own, so they stack when narrow", () => {
    const shownOn = regionOf(
      tickets({ Todo: 1, "In progress": 1, "In review": 1, Done: 1 }),
    ).container;
    expect(shownOn.querySelector("[data-wants]")).toBeNull();
  });
});

test("on a phone the frame around its columns takes the board's width, as columns have none of their own to fit", () => {
  expect(FRAMES["its columns"].look).toContain("phone:w-[calc(100%-26px)]");
});

describe("GardenColumns", () => {
  const WILLOW = "t-dusk-otter";
  const GARDENS = 'root = Stack("stack", [GardenColumns("databases")])';
  const NEW_PRESS = {
    label: "New ticket",
    tool: "build-and-land.newTicket",
    input: {},
    open: [],
    glyph: null,
  };
  const value: Json = {
    from: "Tickets",
    groups: ["New", "Done"].map((name) => ({ name, waits: false })),
    items: [
      card("new", "New ticket", "New", { press: NEW_PRESS }),
      card("waits/jars", "Put the jars up", "New", {
        word: "Waiting for Willow to land",
      }),
      card(WILLOW, "Willow", "New", { opens: WILLOW }),
      card("t-gone", "Label the drawers", "Done", {
        opens: "t-gone",
        reference: "Pull request 38",
        address: "https://github.com/acme/shelf/pull/38",
        tone: "ok",
      }),
    ],
  };

  const replyOn = (
    reply: Script["boards.press"],
    data: Json = value,
    text = GARDENS,
  ) => {
    const client = fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: { "boards.press": reply },
    });
    const shown = drawnLiveCalling(text, homeReading(data), client.call);
    return { ...shown, client };
  };
  const openable = (secondary: boolean, id = "shelf"): Json => ({
    from: "Shelves",
    groups: [{ name: "New", waits: false }],
    items: [
      card(
        "shelf",
        "Count the jars",
        "New",
        secondary
          ? {
              press: opening("start"),
              also: opening(id),
              asks: {
                question: "Start now?",
                says: "This will start the work.",
              },
            }
          : { press: opening(id) },
      ),
    ],
  });
  const pressButton = (name: string) =>
    within(document.body).getByRole("button", { name });
  const created = () =>
    answered({ kind: "done", done: { started: sprout.id } });

  const twins = () => ({
    from: "Shelves",
    groups: [{ name: "New", waits: false }],
    items: [
      card("new", "New ticket", "New", { press: NEW_PRESS }),
      ...[1, 2].map((i) =>
        card(`jar-${i}`, "Count jars", "New", {
          end: `SH-${i}`,
          reference: null,
          address: `https://example.org/tickets/${i}`,
          press: { ...opening(String(i)), label: "Open" },
        }),
      ),
    ],
  });

  test("equally named cards distinguish their Open buttons without changing the visible label or the press sent", async () => {
    const { view, seen } = replyOn(created, twins());
    const buttons = [1, 2].map((n) =>
      view.getByRole("button", {
        name: new RegExp(`Open.*Count jars.*SH-${n}`),
      }),
    );
    expect(buttons.map((button) => button.textContent)).toEqual([
      "Open",
      "Open",
    ]);
    await act(async () => fireEvent.click(buttons[1]!));
    expect(seen.acts.find((one) => one.kind === "pressBoard")).toMatchObject({
      press: { label: "Open" },
      input: { id: "2" },
    });
  });

  test("a paired phone keeps real garden and file links without counting a creator or offering unsupported actions", () => {
    const { items, groups, from } = twins();
    const data = homeReading({
      from,
      groups,
      items: [
        ...items,
        card("new-explicit", "New ticket", "New", {
          reference: null,
          press: NEW_PRESS,
        }),
        card("two-actions", "New ticket", "New", {
          press: NEW_PRESS,
          also: opening("backup"),
        }),
        card("information", "New ticket", "New", {
          end: "Waiting on review",
          press: NEW_PRESS,
        }),
        card(WILLOW, "Willow", "New", { opens: WILLOW }),
        card("gone", "Old garden", "New", {
          opens: "t-gone",
          press: opening("again"),
          also: opening("backup"),
        }),
        card("text", "No link", "New", {
          address: "javascript:void(0)",
          press: opening("hidden"),
        }),
      ],
    });
    const relay = relayReach({
      name: "phone",
      relay: "relay",
      words: phoneWordsFor("phone"),
      versions: { here: "0.0.1", computer: null, outdated: false },
      forget: async () => {},
    });
    const { presses, seen } = recordedPresses(
      fakeClient({ live: [], reachable: true, stream: [], script: {} }).call,
    );
    const ports = portsFor(
      { data, now: FIXTURE_NOW, here: JUNIPER, inView: GARDEN_IN_VIEW },
      presses,
      () => {},
    );
    const opened: string[] = [];
    const view = drawnWith(GARDENS, {
      ...ports,
      window: {
        ...ports.window,
        granted: relay,
        words: {
          ...ports.window.words,
          open: (href) => void opened.push(href),
        },
      },
    });
    expect(
      columnNamed(view.container, "New").querySelector("h4")?.textContent,
    ).toBe("New6");
    expect(view.container.querySelector('[data-card="new"]')).toBeNull();
    expect(
      view.container.querySelector('[data-card="new-explicit"]'),
    ).toBeNull();
    expect(view.getByText("Waiting on review")).toBeTruthy();
    expect(view.getByText("New ticket")).toBeTruthy();
    expect(
      view.queryAllByRole("button", {
        name: /^Open|^New ticket|^Old garden|^Show what/,
      }),
    ).toHaveLength(0);
    expect(
      view.getByText("Create cards and read full details on the computer."),
    ).toBeTruthy();
    expect(view.queryByText("This is done on the computer.")).toBeNull();
    fireEvent.click(view.getAllByRole("button", { name: /example.org/ })[1]!);
    expect(opened).toEqual(["https://example.org/tickets/2"]);
    fireEvent.click(view.getByRole("button", { name: "Willow" }));
    expect(seen).toContainEqual({
      kind: "open",
      subject: { kind: "tendy", tendy: TendyId.spelled(WILLOW) },
    });
    expect(seen.some((one) => one.kind === "pressBoard")).toBe(false);
  });

  test("search matches the title written in a live garden, not a title sent from elsewhere", () => {
    const data = draftsIn(homeReading(value));
    const { view } = drawnLive(GARDENS, {
      ...data,
      descriptions: data.descriptions.map((one) =>
        one.tendy === WILLOW
          ? {
              ...one,
              text: [
                'root = Stack("stack", [ticket, from-lilac])',
                'ticket = Card([Title("Ticket"), Writing("Repair the sundial", "Title", [["Why", "Who?", "Visitors"]])])',
                'from-lilac = Card([Title("Note"), Writing("Rebuild the greenhouse", "Title", [["Why", "Who?", "Guests"]])])',
              ].join("\n"),
            }
          : one,
      ),
    });
    expect(view.getByText("Repair the sundial")).toBeTruthy();
    const search = view.getByRole("searchbox");
    fireEvent.change(search, { target: { value: "sundial" } });
    expect(cardsIn(columnNamed(view.container, "New"))).toEqual([WILLOW]);
    fireEvent.change(search, { target: { value: "greenhouse" } });
    expect(view.getByText("No matches")).toBeTruthy();
  });

  test("a resting garden keeps what its action runs behind a labelled glyph", () => {
    const { view } = drawnLive(GARDENS, homeReading(openable(false)));
    const details = pressButton("Show what this runs");
    expect(details.textContent).toBe("");
    expect(view.container.textContent).not.toContain("quill.open");
    fireEvent.click(details);
    expect(view.container.textContent).toContain("quill.open");
    fireEvent.click(pressButton("Hide what this runs"));
    expect(view.container.textContent).not.toContain("quill.open");
  });

  test("the last line distinguishes equally named cards with and without a live garden", () => {
    const { view } = drawnLive(
      GARDENS,
      draftsIn(
        homeReading({
          from: "Shelves",
          groups: [{ name: "New", waits: false }],
          items: [
            card("a", "Willow", "New", {
              opens: WILLOW,
              end: "SH-1 · Top shelf",
            }),
            card("b", "Willow", "New", { end: "SH-2 · Bottom shelf" }),
          ],
        }),
      ),
    );
    expect(view.getAllByText("Willow")).toHaveLength(2);
    expect(view.getByText("SH-1 · Top shelf")).toBeTruthy();
    expect(view.getByText("SH-2 · Bottom shelf")).toBeTruthy();
  });

  test("replacing a card while its detail loads cannot open the old text", async () => {
    const { client, showing } = replyOn(
      () =>
        answered({
          kind: "done",
          done: { detail: { title: "Old", text: "Old words" } },
        }),
      openable(false),
    );
    const release = client.holds();
    fireEvent.click(pressButton("Open shelf"));
    showing(GARDENS, homeReading(openable(false, "cupboard")));
    await act(async () => release());
    expect(
      within(document.body).queryByRole("dialog", { name: "Old" }),
    ).toBeNull();
    expect(pressButton("Open cupboard").hasAttribute("disabled")).toBe(false);
  });

  test("one press opens a new garden even when the roster arrives after the answer", async () => {
    const before = homeColumns(value, "GardenColumns");
    const { client } = pageOn(before, { "boards.press": created });
    const make = await waitFor(() => pressButton("New ticket"));
    await act(async () => fireEvent.click(make));
    act(() =>
      client.show(
        planted(before, [
          {
            ...sprout,
            parent: JUNIPER,
            state: { kind: "waits", forStep: TO_BEGIN },
          },
        ]),
      ),
    );
    await waitFor(() => expect(selected()).toBe(sprout.name));
  });

  test("only a garden press opens a started garden, and not from malformed or stale answers", async () => {
    const opened = {
      kind: "open",
      subject: { kind: "tendy", tendy: sprout.id },
    } as const;
    for (const [text, reply, navigates] of [
      [GARDENS, created, true],
      [COLUMNS, created, false],
      [
        GARDENS,
        () => answered({ kind: "done", done: { started: "bad id" } }),
        false,
      ],
    ] as const) {
      const { view, seen } = replyOn(reply, openable(false), text);
      await act(async () => fireEvent.click(pressButton("Open shelf")));
      expect(seen.acts.filter((one) => one.kind === "open")).toEqual(
        navigates ? [opened] : [],
      );
      view.unmount();
    }
    const { client, seen, showing } = replyOn(created, openable(false));
    const release = client.holds();
    fireEvent.click(pressButton("Open shelf"));
    showing(GARDENS, homeReading(openable(false, "cupboard")));
    await act(async () => release());
    expect(seen.acts.filter((one) => one.kind === "open")).toEqual([]);
    expect(pressButton("Open cupboard").hasAttribute("disabled")).toBe(false);
  });

  test("a refusal stays on the card without moving the person", async () => {
    const { seen } = replyOn(
      () => failed(400, "invalid", "No garden here"),
      openable(false),
    );
    await act(async () => fireEvent.click(pressButton("Open shelf")));
    expect(within(document.body).getByRole("alert").textContent).toContain(
      "No garden here",
    );
    expect(seen.acts.filter((one) => one.kind === "open")).toEqual([]);
  });

  for (const secondary of [false, true])
    test(`the ${secondary ? "secondary" : "primary"} garden press shows long literal text and Escape returns focus`, async () => {
      const detail = {
        title: "Count the jars",
        text: `<button>Not an action</button>\n${"A shelf. ".repeat(2200)}\nThe end`,
      };
      const { seen } = replyOn(
        () => answered({ kind: "done", done: { detail } }),
        openable(secondary),
      );
      const open = pressButton("Open shelf");
      open.focus();
      await act(async () => fireEvent.click(open));
      const dialog = within(document.body).getByRole("dialog", {
        name: detail.title,
      });
      expect(dialog.textContent).toContain(detail.text);
      expect(
        within(dialog).queryByRole("button", { name: "Not an action" }),
      ).toBeNull();
      expect(document.activeElement).toBe(
        within(dialog).getByRole("button", { name: "Close" }),
      );
      fireEvent.keyDown(document.activeElement!, { key: "Escape" });
      expect(dialog.isConnected).toBe(false);
      expect(document.activeElement).toBe(open);
      expect(seen.acts.filter((one) => one.kind === "open")).toEqual([]);
      if (secondary) {
        fireEvent.click(pressButton("Open start"));
        expect(
          within(document.body).getByRole("alertdialog", {
            name: "Start now?",
          }),
        ).toBeTruthy();
      }
    });

  test("search reaches past the fold, follows a moving card, and leaves creation available even with no matches", async () => {
    const groups = ["New", "Ongoing", "In review", "Done", "Cancelled"].map(
      (name) => ({ name, waits: false }),
    );
    const board = (group: string) =>
      homeColumns(
        {
          from: "Tickets",
          groups,
          items: [
            card("new", "New ticket", "New", { press: NEW_PRESS }),
            ...Array.from({ length: 128 }, (_, n) =>
              card(
                `jar-${n}`,
                `Fill jar ${n}`,
                groups[n % groups.length]!.name,
                {},
              ),
            ),
            card("last", "Label shelves", group, {
              reference: "OR-130",
              word: "Waiting for ink",
              end: "Warehouse",
              press: opening("last"),
            }),
          ],
        },
        "GardenColumns",
      );
    const { client, view } = pageOn(board("New"), {});
    await waitFor(() =>
      expect(columnNamed(view.container, "New")).toBeTruthy(),
    );
    const search = view.getByRole("searchbox", { name: "Search Databases" });
    const find = (value: string) =>
      fireEvent.change(search, { target: { value } });
    const headings = () =>
      groups.map(
        ({ name }) =>
          within(columnNamed(view.container, name)).getByRole("heading")
            .textContent,
      );
    const all = ["New27", "Ongoing26", "In review26", "Done25", "Cancelled25"];
    expect(headings()).toEqual(all);
    expect(view.queryByText("Label shelves")).toBeNull();
    find("WAREHOUSE ink shelves OR-130");
    expect(headings()).toEqual([
      "New1",
      "Ongoing0",
      "In review0",
      "Done0",
      "Cancelled0",
    ]);
    expect(
      within(columnNamed(view.container, "New")).getByRole("button", {
        name: "Open last",
      }),
    ).toBeTruthy();
    expect(columnNamed(view.container, "New").textContent).not.toContain(
      "quill.open",
    );
    await act(async () => {
      client.show(board("In review"));
    });
    await waitFor(() =>
      expect(cardsIn(columnNamed(view.container, "In review"))).toEqual([
        "last",
      ]),
    );
    expect(cardsIn(columnNamed(view.container, "New"))).toEqual([]);
    find("quill.open");
    expect(view.getByText("No matches")).toBeTruthy();
    expect(
      view.getByRole("button", { name: "New ticket" }).closest("[data-group]"),
    ).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Clear search" }));
    expect(headings()).toEqual([
      "New26",
      "Ongoing26",
      "In review27",
      "Done25",
      "Cancelled25",
    ]);
    expect(view.queryByText("No matches")).toBeNull();
  });

  test("search finds the current garden name and Escape brings the other cards back", () => {
    const { view } = drawnLive(
      GARDENS,
      draftsIn(
        homeReading({
          from: "Gardens",
          groups: [{ name: "New", waits: false }],
          items: [
            card(WILLOW, "Old label", "New", { opens: WILLOW }),
            card("other", "Other garden", "New", {}),
          ],
        }),
      ),
    );
    const search = view.getByRole("searchbox");
    fireEvent.change(search, { target: { value: "Willow" } });
    expect(cardsIn(columnNamed(view.container, "New"))).toEqual([WILLOW]);
    fireEvent.keyDown(search, { key: "Escape" });
    expect(cardsIn(columnNamed(view.container, "New"))).toEqual([
      WILLOW,
      "other",
    ]);
  });

  test("draws each row as its garden: a draft with its Begin, one that waits and one that ended at rest, and a press that makes one above them, which is not counted", () => {
    const { view, seen } = drawnLive(GARDENS, draftsIn(homeReading(value)));
    const column = (name: string) => within(columnNamed(view.container, name));
    const news = column("New");
    fireEvent.click(
      column("Done").getByRole("button", { name: "Label the drawers" }),
    );
    expect([
      cardsIn(columnNamed(view.container, "New")),
      columnNamed(view.container, "New").textContent?.startsWith("New2"),
      view.queryAllByRole("button", { name: "New ticket" }).length,
      news.queryAllByRole("button", { name: "Begin Willow" }).length,
      news.queryAllByText("Waiting for Willow to land").length,
      news.queryAllByRole("button", { name: "Put the jars up" }).length,
      column("Done").queryAllByText("Pull request 38").length,
      seen.acts.some((one) => "kind" in one && one.kind === "readEnded"),
    ]).toEqual([["waits/jars", WILLOW], true, 1, 1, 1, 0, 1, true]);
  });
});
