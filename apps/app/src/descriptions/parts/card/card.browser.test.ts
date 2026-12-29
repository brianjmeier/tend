import { beforeAll, expect } from "bun:test";

import { Board } from "../../../../../../packages/kit/src/parts/board/board";
import {
  browserTest,
  hasBrowser,
} from "../../../../../../packages/renderer/src/boards/test-support/browser";
import {
  builtPage,
  onPage,
  WINDOW,
  type AppPage,
} from "../../../../test-support/app-page";

let page: AppPage;
beforeAll(async () => {
  if (hasBrowser) page = await builtPage("./board-page.tsx");
});

const LONG = "The path along the cliff is closed at high tide. "
  .repeat(16)
  .trim();

const STEPS = [2, 3, 4, 5, 6, 7, 8];
const ROUTE = `Diagram("The whole route", "flow", [Node("n1", "Start", [], "", "same"), ${STEPS.map(
  (n) =>
    `Node("n${n}", "Step number ${n}", ["does one thing"], "", "same"), Edge("n1", "n${n}", "then", "solid", "", "same")`,
).join(", ")}])`;
const SMALL = 'Graph("Route", [["a", "Walk", "", "", "", ""]], [])';
const SAID = `Text("${LONG}")`;
const SIDES = `Split("equal", [${SAID}, ${SAID}])`;
const TABS = STEPS.map(
  (n) => `Branch("Reading number ${n}", "", "", [${SAID}, ${SAID}])`,
).join(", ");
const VERSIONS = `Branches("How it changed", "versions", [${TABS}])`;
const COMPARED = `Compare("Two ways", [Side("Before", "plain", [${SAID}]), Side("After", "good", [${SAID}])])`;

const CODE = `Code("Reading", "code", ["${"tide(3) ".repeat(17).trim()}"], [])`;
const TABLE = `Table("Walks", ["Walk", "What happens", "Who", "When"], [["Cliff", "${LONG.split(" ").slice(0, 12).join(" ")}", "Fern", "On the first dry Monday"]], false)`;

const boardOf = (cards: Readonly<Record<string, string>>): string => {
  const names = Object.keys(cards);
  return [
    `root = Stack("stack", [Conversation("Talk", [${names.join(", ")}])])`,
    ...names.map((name) => `${name} = Card([${cards[name]}])`),
  ].join("\n");
};

type Seen = {
  readonly card: number;
  readonly words: number;
  readonly drawing: number;
  readonly head: number;
};

const SEEN = `Object.fromEntries([...document.querySelectorAll("[data-note]")].map((card) => {
  const widest = (parts) => Math.max(0, ...[...card.querySelectorAll(parts)].map((one) => one.offsetWidth));
  return [card.dataset.note, { card: card.offsetWidth, words: widest("p, h2, h3, h4, [role=tablist]"), drawing: widest("[data-drawing-room], table, [data-code-line]"), head: widest("[data-wide] [data-spans]") }];
}))`;

const seenOn = (cards: Readonly<Record<string, string>>) =>
  onPage(page, boardOf(cards), WINDOW, async (view) => {
    await view.evaluate("board.ready('[data-note]')");
    return (await view.evaluate(SEEN)) as Readonly<Record<string, Seen>>;
  });

const CARD = 720;
const FRAME = 30;
const WORDS = CARD - FRAME;
const BESIDE = 12;

browserTest(
  "long words wrap beside whatever is wide on a card, and never make the card wider",
  async () => {
    const seen = await seenOn({
      plain: `Title("${LONG}"), ${SAID}`,
      versions: `Title("${LONG}"), ${SAID}, ${VERSIONS}`,
      small: `${SAID}, ${SMALL}`,
      asked: `${SAID}, ${VERSIONS}, Decision("ask-cap", [])`,
    });
    expect(Object.values(seen).map(({ card, words }) => [card, words])).toEqual(
      [
        [CARD, WORDS],
        [CARD, WORDS],
        [CARD, WORDS],
        [CARD, WORDS],
      ],
    );
  },
);

browserTest(
  "a card is as wide as the drawing in it, however deep that stands and however long the words beside it are",
  async () => {
    const seen = await seenOn({
      alone: ROUTE,
      beside: `Title("${LONG}"), ${SAID}, ${ROUTE}`,
      stacked: `Stack("stack", [${SAID}, ${ROUTE}])`,
      branched: `Branches("Ways", "options", [Branch("One", "", "", [${SAID}, ${ROUTE}]), Branch("Two", "", "", [${SAID}])])`,
    });
    const { drawing } = seen["alone"]!;
    expect(drawing).toBeGreaterThan(CARD);
    expect(
      Object.values(seen).map((one) => [
        one.card - FRAME,
        one.drawing,
        one.head,
        one.words <= WORDS,
      ]),
    ).toEqual(
      Array.from({ length: 4 }, () => [drawing, drawing, drawing, true]),
    );
  },
);

browserTest(
  "code and a table's columns keep the width they have, side by side with long words",
  async () => {
    const seen = await seenOn({
      code: `Split("wide-left", [${CODE}, ${SAID}])`,
      table: `Split("equal", [${TABLE}, ${SAID}])`,
    });
    for (const { drawing, words } of Object.values(seen)) {
      expect(drawing).toBeGreaterThan(WORDS);
      expect(words).toBe(WORDS);
    }
  },
);

browserTest(
  "two things side by side each get the width words are read at, and a comparison opened in a card widens it for as long as it is open",
  async () => {
    const both = 2 * WORDS + BESIDE + FRAME;
    const sides = await seenOn({
      split: `${SAID}, ${SIDES}`,
      compare: `${SAID}, ${COMPARED}`,
    });
    expect(
      Object.values(sides).map(({ card, words }) => [card, words]),
    ).toEqual([
      [both, WORDS],
      [both, WORDS],
    ]);
    const turned = await onPage(
      page,
      boardOf({ versions: VERSIONS }),
      WINDOW,
      async (view) => {
        await view.evaluate("board.ready('[data-note]')");
        const widths = [];
        for (const press of ["Compare two", "Show one"]) {
          await view.evaluate(
            `board.press('[data-note] button[aria-label^="${press}"]')`,
          );
          widths.push(
            await view.evaluate(
              "document.querySelector('[data-note]').offsetWidth",
            ),
          );
        }
        return widths;
      },
    );
    expect(turned).toEqual([both, CARD]);
  },
);

type Fit = {
  readonly width: number;
  readonly out: number;
  readonly hidden: number;
};

const fitsOn = (cards: Readonly<Record<string, string>>) =>
  onPage(
    page,
    boardOf(cards),
    WINDOW,
    async (view) =>
      (await view.evaluate("board.settled()")) as Readonly<Record<string, Fit>>,
  );

browserTest(
  "the lanes of a Board use the width a drawing beside it gives the card",
  async () => {
    const [drawn = "", ...lanes] = Board.sample.text.split("\n");
    const board = drawn.replace(/^root = Stack\("stack", \[(.*)\]\)$/, "$1");
    const seen = await onPage(
      page,
      [boardOf({ alone: board, beside: `${board}, ${ROUTE}` }), ...lanes].join(
        "\n",
      ),
      WINDOW,
      async (view) =>
        (await view.evaluate("board.settled()")) as Readonly<
          Record<string, Fit>
        >,
    );
    expect([seen["alone"]!.hidden > 0, seen["beside"]!.hidden]).toEqual([
      true,
      0,
    ]);
  },
);

browserTest(
  "a word or an address longer than a card breaks inside it, beside a drawing and without one",
  async () => {
    const word = "Q".repeat(200);
    const address = `https://tides.example/${"path/".repeat(36)}`;
    const long = {
      title: `Title("${word}")`,
      text: `Text("See ${address} or ${word}")`,
      label: `Label("${word}")`,
      banner: `Banner("${word}", "${address}", "reach", [])`,
      meter: `Meter("${word}", 1, 2)`,
      chart: `Chart("${word}", "line", "Tides", ["Day", "Height"], [["Monday", 4], ["Tuesday", 3]])`,
      graph: `Graph("${word}", [["a", "Walk", "", "", "", ""]], [])`,
      table: `Table("${word}", ["Walk", "Where"], [["Cliff", "${address}"]], false)`,
      empty: `Empty("${word}", "${address}")`,
    };
    const seen = await fitsOn(
      Object.fromEntries(
        Object.entries(long).flatMap(([name, part]) => [
          [name, part],
          [`${name}Beside`, `${part}, ${ROUTE}`],
        ]),
      ),
    );
    expect(Object.keys(seen)).toHaveLength(2 * Object.keys(long).length);
    expect(
      Object.entries(seen).filter(([, { out, hidden }]) => out + hidden > 0),
    ).toEqual([]);
  },
);

browserTest(
  "the head of a part reaches across it, however wide a drawing makes it",
  async () => {
    const parts = [
      "code",
      "branches",
      "branch",
      "compare",
      "side",
      "diagram",
    ] as const;
    const short = await onPage(
      page,
      boardOf({
        one: `${CODE}, ${ROUTE}`,
        two: `Branches("Ways", "options", [Branch("One", "", "", [${ROUTE}]), Branch("Two", "", "", [])])`,
        three: `Compare("Ways", [Side("One", "plain", [${ROUTE}]), Side("Two", "plain", [])])`,
      }),
      WINDOW,
      async (view) => {
        await view.evaluate("board.settled()");
        return view.evaluate(`${JSON.stringify(parts)}.filter((name) => {
          const part = document.querySelector("[data-note] [data-" + name + "]");
          return part.clientWidth <= ${CARD} || part.firstElementChild.offsetWidth < part.clientWidth;
        })`);
      },
    );
    expect(short).toEqual([]);
  },
);

browserTest(
  "wide drawings in a cards section get a whole row, even after a short card",
  async () => {
    const seen = await fitsOn({
      route: ROUTE,
      section: `${SAID}, Section("Routes", "cards", [Card([Text("Start")]), Card([${ROUTE}]), Card([Text("End")])])`,
      both: `Section("Routes", "cards", [${ROUTE}, ${ROUTE}])`,
    });
    expect(seen["route"]!.width).toBeGreaterThan(CARD);
    expect([seen["section"]!.out, seen["both"]!.out]).toEqual([0, 0]);
  },
);

browserTest(
  "a drawing and a region's columns share the width of a stack",
  async () => {
    await onPage(
      page,
      boardOf({ together: `Stack("stack", [Columns("databases"), ${ROUTE}])` }),
      WINDOW,
      async (view) => {
        await view.evaluate("board.settled()");
        const widths = (await view.evaluate(`(() => {
      const card = document.querySelector('[data-note=together]');
      return [card.querySelector('[data-wants]').offsetWidth, card.querySelector('[data-drawing-room]').offsetWidth];
    })()`)) as number[];
        expect(widths[0]).toBeGreaterThan(CARD);
        expect(widths[0]).toBe(widths[1]);
      },
    );
  },
);
