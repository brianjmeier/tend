import { createRoot } from "react-dom/client";
import { KIT_VERSION } from "../../../packages/kit/src/index";
import { TendyId } from "../../../packages/protocol/src/index";
import { FIXTURE_NOW, fixture } from "../../../packages/view/src/fake";
import { manualClock } from "../../../packages/world/src/manual-clock";
import { sceneClient } from "../scenes/client";
import { HERO } from "../scenes/hero";
import { SceneApp } from "../scenes/scene-app";
import { browserScroll, browserVisibility } from "../src/browser-window";
import { HOME_OPENING } from "../src/garden-app";
import { NO_ARRIVALS } from "../src/kit/offered";
import { RESTING_APPEARANCE } from "./appearance";
import { pickingNothing } from "./files";
import { heldScreens } from "./screens";
import { memoryNotes } from "./starts";

const moss = TendyId.spelled("t-moss");
const drawings = [1, 2, 3, 4, 5, 6];
const route = (lines: number) =>
  [
    'root = Stack("stack", [talk])',
    `talk = Conversation("Talk", [${drawings.map((n) => `note${n}, card${n}`).join(", ")}])`,
    ...drawings.flatMap((n) => [
      `note${n} = Card([Title("Walk ${n}"), Text("${"Check the tide before setting out. ".repeat(6 + n + (n === 1 ? lines : 0))}")])`,
      `card${n} = Card([Title("Steps ${n}"), graph${n}])`,
      `graph${n} = Graph("Route ${n}", [["a", "Walk the stretch", "", "", "", ""], ["b", "Write the page", "", "", "", ""], ["c", "Draw the map", "", "", "", ""], ["d", "Pick the photos", "", "", "", ""], ["e", "Print the sheet", "", "", "", ""]], [["a", "b", ""], ["a", "c", ""], ["a", "d", ""], ["b", "e", ""], ["c", "e", ""], ["d", "e", ""]])`,
    ]),
  ].join("\n");
const clock = manualClock(FIXTURE_NOW);
const data = (lines: number) => ({
  ...fixture(),
  descriptions: [{ tendy: moss, text: route(lines), kit: KIT_VERSION }],
});
const scene = { ...HERO, opening: HOME_OPENING, first: data(0) };
const { client, stage } = sceneClient(scene, clock, document, () => document);

const frame = () => new Promise(requestAnimationFrame);
const until = async (ready: () => boolean) => {
  for (let n = 0; n < 60; n++) {
    if (ready()) return;
    await frame();
  }
  throw new Error(`Phone did not settle: ${ready}`);
};
const find = async (selector: string) => {
  await until(() => document.querySelector(selector) !== null);
  return document.querySelector<HTMLElement>(selector)!;
};
const press = async (selector: string) => (await find(selector)).click();
const openBoard = async () => {
  await press("[data-board-line]");
  const column = await find("[data-board-column]");
  await find("[data-drawing-scale]");
  await frame();
  await frame();
  return column.closest<HTMLElement>("[data-board-page]")!;
};

const boardPlaces = async () => {
  await press('[data-talk="t-moss"]');
  let board = await openBoard();
  const places = [];
  board.scrollTop = 900;
  for (let n = 1; n <= 5; n++) {
    if (n === 5) board.scrollTop = 360;
    await frame();
    await frame();
    await press("[data-board-close] button");
    await until(() => !document.querySelector("[data-board-sheet]"));
    board = await openBoard();
    const height = board.scrollHeight;
    stage.show(data(n * 6));
    await until(() => board.scrollHeight !== height);
    await frame();
    await frame();
    places.push(board.scrollTop);
  }
  return places;
};

Object.assign(window, { boardPlaces });

createRoot(document.getElementById("root")!).render(
  <SceneApp
    scene={scene}
    client={client}
    arrivals={NO_ARRIVALS}
    ports={{
      starts: memoryNotes().notes,
      clock,
      every: () => () => {},
      outside: {
        open: () => {},
        copy: async () => {},
        file: async () => ({ kind: "opened" }),
      },
      leaves: { random: () => 0.5, still: () => true },
      appearance: RESTING_APPEARANCE,
      scroll: browserScroll,
      visibility: browserVisibility,
      files: pickingNothing,
      screens: heldScreens("phone", "one"),
      platform: "other",
    }}
  />,
);
