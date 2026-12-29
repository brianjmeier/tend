import { beforeAll, expect } from "bun:test";

import {
  KIT,
  TENDS_OWN,
  type Part,
} from "../../../../../../packages/kit/src/index";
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

// The parts of the window itself, which stand on no card.
const OF_THE_WINDOW: ReadonlySet<string> = new Set([
  ...TENDS_OWN.map((part) => part.name),
  "Bar",
  "Comments",
  "Conversation",
  "Head",
  "Jump",
  "More",
  "Outlet",
  "Overlay",
  "Path",
  "SettingsPage",
  "Sheet",
  "Shell",
  "Sidebar",
  "Steps",
  "Strips",
  "TalkPage",
  "Talks",
  "Theme",
]);
const PARTS = KIT.filter((part) => !OF_THE_WINDOW.has(part.name));

const WIDE = `Diagram("The whole route", "flow", [Node("n1", "Start", [], "", "same"), ${[
  2, 3, 4, 5, 6,
]
  .map(
    (n) =>
      `Node("n${n}", "Step number ${n}", ["does one thing"], "", "same"), Edge("n1", "n${n}", "then", "solid", "", "same")`,
  )
  .join(", ")}])`;
const SHORT = 'Text("Short.")';

const HELD = {
  "beside a wide drawing": (sample: string) => `${sample}, ${WIDE}`,
  "inside a branch": (sample: string) =>
    `Branches("Ways", "options", [Branch("One", "", "", [${sample}]), Branch("Two", "", "", [])])`,
  "inside a side": (sample: string) =>
    `Compare("Ways", [Side("One", "plain", [${sample}]), Side("Two", "plain", [${SHORT}])])`,
  "inside a split": (sample: string) =>
    `Split("equal", [Stack("stack", [${sample}]), ${SHORT}])`,
};

const STRINGS = /("(?:[^"\\]|\\.)*")/;

/** What a sample draws and the statements it names, under names no other sample has. */
const sampleOf = ({ sample }: Part, at: number) => {
  const text = sample.text.replace(
    'Conversation("Talk", [Page("canvas")])',
    'Page("canvas")',
  );
  const named = new Set(
    [...text.matchAll(/^(\w+) = /gm)].map(([, name]) => name),
  );
  const [root = "", ...statements] = text
    .split(STRINGS)
    .map((piece, n) =>
      n % 2 === 1
        ? piece
        : piece.replace(/\w+/g, (word) =>
            named.has(word) && word !== "root" ? `${word}Of${at}` : word,
          ),
    )
    .join("")
    .split("\n");
  const stacked = /^root = Stack\("stack", \[(.*)\]\)$/.exec(root);
  return { drawn: stacked?.[1] ?? root.replace("root = ", ""), statements };
};

type Fit = {
  readonly width: number;
  readonly out: number;
  readonly hidden: number;
};

let page: AppPage;
let alone: Readonly<Record<string, Fit>>;

const fitsOf = (held: (sample: string) => string) => {
  const samples = PARTS.map(sampleOf);
  const board = [
    `root = Stack("stack", [Conversation("Talk", [${PARTS.map(({ name }) => `card${name}`).join(", ")}])])`,
    ...samples.flatMap(({ drawn, statements }, at) => [
      `card${PARTS[at]!.name} = Card([${held(drawn)}])`,
      ...statements,
    ]),
  ].join("\n");
  return onPage(
    page,
    board,
    WINDOW,
    async (view) =>
      (await view.evaluate("board.settled()")) as Readonly<Record<string, Fit>>,
  );
};

beforeAll(async () => {
  if (!hasBrowser) return;
  page = await builtPage("./board-page.tsx");
  alone = await fitsOf((sample) => sample);
});

const SLACK_PX = 2;

for (const [where, held] of Object.entries(HELD))
  browserTest(
    `every part of the kit fits ${where} on a card as well as it does alone`,
    async () => {
      const seen = await fitsOf(held);
      expect(Object.keys(seen)).toHaveLength(PARTS.length);
      expect(
        Object.entries(seen).filter(
          ([name, { out, hidden }]) =>
            out > alone[name]!.out + SLACK_PX ||
            hidden > alone[name]!.hidden + SLACK_PX,
        ),
      ).toEqual([]);
    },
  );
