import { createRoot } from "react-dom/client";

import { KIT_VERSION } from "../../../packages/kit/src/index";
import {
  CallId,
  PageId,
  questionsOf,
  RegionId,
  TendyId,
  withQuestions,
} from "../../../packages/protocol/src/index";
import { FIXTURE_NOW, fixture } from "../../../packages/view/src/fake";
import { answered } from "../../../packages/client/src/fake";
import { manualClock } from "../../../packages/world/src/manual-clock";
import { sceneClient } from "../scenes/client";
import { HERO } from "../scenes/hero";
import { NO_ALERTS } from "../src/asks/alerts";
import { NOTHING_MORE, SceneApp } from "../scenes/scene-app";
import { browserScroll, browserVisibility } from "../src/browser-window";
import { CLOSED } from "../src/descriptions/parts/tendy/sizes";
import { NO_ARRIVALS } from "../src/kit/offered";
import { screensOf } from "../src/screen/screen";
import { UNLIT, windowScreenOf } from "../src/screen/window-screen";
import { openingOf } from "../src/shell/tabs";
import { RESTING_APPEARANCE } from "./appearance";
import { pickingNothing } from "./files";
import { memoryNotes } from "./starts";

const moss = TendyId.spelled("t-moss");
const text = document.getElementById("board")!.textContent;
const garden = { kind: "tendy", tendy: moss } as const;
const clock = manualClock(FIXTURE_NOW);
const { asks: kept, ...rest } = fixture();
const home = rest.tendies.find((one) => one.parent === null)!;
const databases = home.board.template.regions.find(
  (region) => region.id === "databases",
)!;
const [cap] = kept;
const one = questionsOf(cap!)[0]!;
const asks = [
  ...kept,
  {
    ...cap!,
    id: CallId.spelled("ask-two"),
    key: "two-questions",
    wants: withQuestions(cap!.wants, [
      one,
      {
        ...one,
        question: "And for the free tier?",
        options: ["The same", "Lower"].map((label) => ({
          label,
          consequence: "",
          lean: false,
          whole: null,
        })),
      },
    ]),
  },
];
const poster = PageId.spelled("poster");
const scene = {
  ...HERO,
  script: () => ({
    "boards.page": () =>
      answered({
        revision: 1,
        body: {
          kind: "html",
          html: '<!doctype html><body style="margin:0"><div style="width:1100px;height:90px;background:#cde">A poster</div></body>',
        },
      }),
  }),
  opening: openingOf([garden], garden),
  bubbles: [{ tendy: moss, kept: CLOSED, keptOnPhone: CLOSED }],
  first: {
    ...rest,
    tendies: rest.tendies.map((one) =>
      one.id !== moss
        ? one
        : {
            ...one,
            readings: home.readings,
            board: {
              ...one.board,
              template: {
                ...one.board.template,
                regions: [...one.board.template.regions, databases],
              },
            },
          },
    ),
    drawn: [
      ...rest.drawn,
      {
        by: moss,
        region: RegionId.spelled("canvas"),
        view: { kind: "page" as const, tendy: moss, page: poster },
        made: { kind: "tendy" as const, tendy: moss },
        at: null,
      },
    ],
    pages: [
      ...rest.pages,
      { tendy: moss, page: poster, format: "html" as const, revision: 1 },
    ],
    asks: asks
      .filter((ask) => text.includes(ask.id))
      .map((ask) => ({ ...ask, from: moss })),
    descriptions: [{ tendy: moss, text, kit: KIT_VERSION }],
  },
};
const { client } = sceneClient(scene, clock, document, () => document);

const frame = () => new Promise(requestAnimationFrame);
const ready = async (selector: string) => {
  for (let n = 0; n < 60 && document.querySelector(selector) === null; n++)
    await frame();
  await document.fonts.ready;
  await frame();
  await frame();
};
const press = async (selector: string) => {
  const found = document.querySelector<HTMLElement>(selector);
  if (found === null) throw new Error(`No ${selector} on the board`);
  found.click();
  await ready(selector);
};
const frames = async (count: number) => {
  for (let n = 0; n < count; n++) await frame();
};
const HOLDERS =
  "[data-note], [data-kit-card], [data-side], [data-split] > div > *";
const SPOKEN_ONLY_PX = 2;
/** For each card: how wide it is, how far anything in it stands out of what holds it, and how much of it is cut off or scrolls across. */
const fits = () =>
  Object.fromEntries(
    [
      ...document.querySelectorAll<HTMLElement>(
        "[data-note]:not([data-note] *)",
      ),
    ].map((card) => {
      const zoom = card.getBoundingClientRect().width / card.offsetWidth;
      let out = 0;
      let hidden = 0;
      for (const part of card.querySelectorAll<HTMLElement>("*")) {
        const { right, width, height } = part.getBoundingClientRect();
        if (width <= SPOKEN_ONLY_PX || height === 0) continue;
        if (part instanceof SVGElement) continue;
        if (getComputedStyle(part).overflowX !== "visible")
          hidden += Math.max(0, part.scrollWidth - part.clientWidth - 1);
        for (let at = part.parentElement!; card.contains(at);) {
          if (at.matches(HOLDERS))
            out = Math.max(
              out,
              (right - at.getBoundingClientRect().right) / zoom,
            );
          if (getComputedStyle(at).overflowX !== "visible") break;
          at = at.parentElement!;
        }
      }
      return [
        card.dataset.note!,
        { width: card.offsetWidth, out: Math.round(out), hidden },
      ];
    }),
  );
/** The cards once their drawings are laid out: the same through a few frames. */
const settled = async () => {
  await ready("[data-note]");
  let last = "";
  for (let same = 0, n = 0; same < 3 && n < 90; n++) {
    await frame();
    const next = [
      ...document.querySelectorAll<HTMLElement>(
        "[data-note], [data-note] iframe",
      ),
    ]
      .map((one) => `${one.offsetWidth}x${one.offsetHeight}`)
      .join();
    same = next === last ? same + 1 : 0;
    last = next;
  }
  return fits();
};
let following: { readonly part: Element; readonly tops: number[] } | null =
  null;
const follow = (part: Element) => {
  const one = { part, tops: [part.getBoundingClientRect().top] };
  following = one;
  const read = () => {
    if (following !== one) return;
    one.tops.push(part.getBoundingClientRect().top);
    requestAnimationFrame(read);
  };
  requestAnimationFrame(read);
};
const followed = async () => {
  await frames(4);
  const { part, tops } = following!;
  following = null;
  if (!part.isConnected) throw new Error("The part followed is gone");
  return Math.max(...tops.map((top) => Math.abs(top - tops[0]!)));
};
Object.assign(window, {
  board: { ready, press, frames, settled, follow, followed },
});

createRoot(document.getElementById("root")!).render(
  <SceneApp
    offered={NOTHING_MORE}
    alerts={NO_ALERTS}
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
  />,
);
