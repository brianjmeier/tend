import { createRoot } from "react-dom/client";

import { KIT_VERSION } from "../../../packages/kit/src/index";
import { TendyId } from "../../../packages/protocol/src/index";
import { FIXTURE_NOW, fixture } from "../../../packages/view/src/fake";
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
const { asks, ...rest } = fixture();
const scene = {
  ...HERO,
  opening: openingOf([garden], garden),
  bubbles: [{ tendy: moss, kept: CLOSED, keptOnPhone: CLOSED }],
  first: {
    ...rest,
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
Object.assign(window, { board: { ready, press } });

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
