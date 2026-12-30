import { useSyncExternalStore, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { answered } from "../../../packages/client/src/fake";
import type { Client } from "../../../packages/client/src/index";
import { KIT_VERSION } from "../../../packages/kit/src/index";
import { CallId, TendyId } from "../../../packages/protocol/src/index";
import {
  FIXTURE_AT,
  FIXTURE_NOW,
  fixture,
} from "../../../packages/view/src/fake";
import type { Data } from "../../../packages/view/src/index";
import { phoneWordsFor } from "../../../packages/view/src/phone-line";
import { manualClock } from "../../../packages/world/src/manual-clock";
import { HOME_TEMPLATE } from "../../../toolkits/board/index";
import { sceneClient } from "../scenes/client";
import { agent, heardFrom, person } from "../scenes/decide";
import { HERO } from "../scenes/hero";
import { SceneApp } from "../scenes/scene-app";
import type { Scene } from "../scenes/timeline";
import { browserScroll, browserVisibility } from "../src/browser-window";
import { QUIET_NOTIFIER, type Alerts } from "../src/asks/alerts";
import { HOME_OPENING } from "../src/garden-app";
import { NO_ARRIVALS } from "../src/kit/offered";
import { LineWordGiven, type LineHeld } from "../src/phone/line-word";
import { RESTING_APPEARANCE } from "./appearance";
import { pickingNothing } from "./files";
import { screensOf } from "../src/screen/screen";
import { UNLIT, windowScreenOf } from "../src/screen/window-screen";
import { memoryNotes } from "./starts";

const moss = TendyId.spelled("t-moss");
const juniper = TendyId.spelled("t-juniper");
const ember = TendyId.spelled("t-ember");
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
const wide = "Constellation".repeat(15);
const HARBOUR = "Walk the harbour first.";
const scene: Scene = {
  ...HERO,
  script: (stage, clock) => ({
    ...HERO.script(stage, clock),
    "tendies.goBack": () =>
      answered({ kind: "done", done: { wentBack: HARBOUR } }),
  }),
  opening: HOME_OPENING,
  first: data(0),
  heard: heardFrom(
    new Map([
      [
        juniper,
        Array.from({ length: 12 }, (_, n) =>
          agent(
            `Reply ${n + 1}. ${"The path along the cliff is open again. ".repeat(8)}`,
          ),
        ),
      ],
      [
        moss,
        [
          agent("The tide is turning. ".repeat(130)),
          agent(
            [
              "```ts",
              wide,
              wide,
              wide,
              "```",
              "",
              "| Harbour | Beach | Tide |",
              "|---|---|---|",
              `| ${wide} | ${wide} | ${wide} |`,
            ].join("\n"),
          ),
          person(HARBOUR),
        ],
      ],
    ]),
  ),
};
const scened = sceneClient(scene, clock, document, () => document);
const { stage } = scened;
const drops = new Set<(why: string) => void>();
const client: Client = {
  ...scened.client,
  data: (signal, seen) =>
    new Promise((resolve, reject) => {
      const held = new AbortController();
      const drop = (why: string) => {
        held.abort();
        reject(new Error(why));
      };
      drops.add(drop);
      scened.client
        .data(AbortSignal.any([signal, held.signal]), seen)
        .then(resolve, reject)
        .finally(() => drops.delete(drop));
    }),
};
const breaks = (why: string) => drops.forEach((drop) => drop(why));

const words = phoneWordsFor("phone");
let line: LineHeld | null = null;
const lineWatchers = new Set<() => void>();
const offline = () => {
  const said = words.line(
    { kind: "waiting", down: { kind: "no-relay" }, attempt: 3, again: 0 },
    false,
    clock.now(),
  );
  if (said?.kind !== "word") throw new Error("a waiting line has a word");
  line = { shown: said.shown, open: () => {} };
  for (const changed of lineWatchers) changed();
  breaks("the line dropped");
};
const changed = (id: string, change: Partial<Data["tendies"][number]>) =>
  stage.show({
    ...data(0),
    tendies: data(0).tendies.map((one) =>
      one.id === id ? { ...one, ...change } : one,
    ),
  });
const renamed = (id: string, name: string) => changed(id, { name });
const waits = (id: string, forStep: string) =>
  changed(id, {
    state: { kind: "waits", forStep },
    standing: { kind: "none" },
  });
const asked = (subject: string, own: number) => {
  const ask = fixture().asks[0]!;
  stage.show({
    ...data(0),
    asks: [
      ...data(0).asks,
      ...Array.from({ length: own }, (_, n) => ({
        ...ask,
        id: CallId.spelled(`ask-own-${n}`),
        from: moss,
        subject: `Which jar goes on shelf ${n + 1}?`,
      })),
      { ...ask, id: CallId.spelled("ask-new"), from: ember, subject },
    ],
  });
};
const wrote = (words: string) => {
  const field = document.querySelector<HTMLTextAreaElement>(
    "[data-composer] textarea",
  )!;
  field.focus({ preventScroll: true });
  field.select();
  document.execCommand("insertText", false, words);
};
const STARTS = { startTendies: true };
const ALERTS: Alerts = {
  kind: "main",
  notifier: QUIET_NOTIFIER,
  pairing: QUIET_NOTIFIER,
  focus: { focused: () => true },
};
const starting = async () => {
  const label = "New Tendy";
  const opens = () =>
    [...document.querySelectorAll<HTMLElement>("button")].find(
      (one) =>
        one.offsetWidth > 0 &&
        (one.ariaLabel ?? one.textContent)?.trim() === label,
    );
  await until(() => opens() !== undefined);
  opens()!.click();
  await ready("[data-new-garden] textarea");
};
const bubble = async () => {
  await press('[role="treeitem"][aria-label^="Moss"]');
  await ready("[data-tendy-press]");
  if (document.querySelector("[data-bubble]") === null)
    await press("[data-tendy-press]");
  await ready("[data-bubble] [data-composer]");
};
function Lined({ children }: { readonly children: ReactNode }) {
  const held = useSyncExternalStore(
    (changed) => {
      lineWatchers.add(changed);
      return () => lineWatchers.delete(changed);
    },
    () => line,
  );
  return <LineWordGiven held={held}>{children}</LineWordGiven>;
}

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

const ready = async (selector: string) => {
  await find(selector);
  await frame();
  await frame();
};
const talk = async () => {
  await press('[data-talk="t-moss"]');
  await ready('[data-page-of="t-moss"] [data-transcript]');
};
const columns = (updated = false) => {
  const initial = data(0);
  const value = {
    from: "Work",
    groups: ["Needs you", "Ready", "Review", "Done"].map((name) => ({
      name,
      waits: name === "Needs you",
    })),
    items: ["Needs you", "Ready", "Review", "Done"].map((group) => ({
      id: group,
      group,
      title:
        group === "Review"
          ? updated
            ? "Rechecked"
            : "Check this"
          : "Read this",
      word: null,
      end: "",
      tags: [],
      progress: null,
      tone: "plain",
      opens: group === "Review" ? moss : null,
    })),
  };
  stage.show({
    ...initial,
    tendies: initial.tendies.map((one) =>
      one.id !== juniper
        ? one
        : {
            ...one,
            readings:
              one.readings?.map((reading) => ({
                ...reading,
                read: { kind: "read", value, at: FIXTURE_AT },
              })) ?? null,
          },
    ),
    descriptions: [
      ...initial.descriptions,
      {
        tendy: juniper,
        kit: KIT_VERSION,
        text: `root = Stack("stack", [Conversation("Talk", [Columns("databases"), Card([Text("${"Below the board. ".repeat(120)}")])])])`,
      },
    ],
  });
};
const homeBoard = async () => {
  const initial = data(0);
  stage.show({
    ...initial,
    tendies: initial.tendies.map((one) => ({ ...one, readings: [] })),
    descriptions: [
      ...initial.descriptions,
      { tendy: juniper, text: HOME_TEMPLATE, kit: KIT_VERSION },
    ],
  });
  await press("[data-home-bar]");
  await press("[data-board-line]");
  await ready("[data-board-sheet] [role=radio]");
  const tendies = [
    ...document.querySelectorAll<HTMLElement>("[role=radio]"),
  ].find((one) => one.textContent?.startsWith("Tendies"));
  if (tendies === undefined) throw new Error("Home has no Tendies tab");
  tendies.click();
  await ready("[data-board-sheet] [data-plots]");
};
const picker = async () => {
  await talk();
  await press('button[aria-label^="Choose the program"]');
  await ready('[role="dialog"][aria-label="What Moss runs on"]');
};
const finding = async () => {
  await press("[data-find] button");
  await ready("[data-finding] input");
  (await find("[data-finding] input")).focus();
};
const hintFits = async () => {
  const input = document.querySelector<HTMLInputElement>(
    "[data-finding] input",
  )!;
  const ctx = document.createElement("canvas").getContext("2d")!;
  await document.fonts.ready;
  ctx.font = getComputedStyle(input).font;
  return ctx.measureText(input.placeholder).width <= input.clientWidth;
};
const point = (selector: string) => {
  for (const element of document.querySelectorAll<HTMLElement>(selector)) {
    const rect = element.getBoundingClientRect();
    if (!rect.width || !rect.height) continue;
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    if (element.contains(document.elementFromPoint(x, y))) return { x, y };
  }
  return null;
};
const state = () => ({
  page:
    document.querySelector<HTMLElement>("[data-talk-page]")?.dataset.talkPage ??
    null,
  picker:
    document.querySelector(
      '[role="dialog"][aria-label="What Moss runs on"]',
    ) !== null,
  find: document.querySelector("[data-finding]") !== null,
});
Object.assign(window, {
  phone: {
    until,
    point,
    boardPlaces,
    columns,
    talk,
    homeBoard,
    picker,
    finding,
    hintFits,
    ready,
    state,
    press,
    frame,
    offline,
    renamed,
    waits,
    asked,
    wrote,
    starting,
    bubble,
  },
});

createRoot(document.getElementById("root")!).render(
  <Lined>
    <SceneApp
      offered={STARTS}
      alerts={ALERTS}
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
        screens: screensOf(
          windowScreenOf(window, UNLIT),
          document.documentElement,
        ),
        platform: "other",
      }}
    />
  </Lined>,
);
