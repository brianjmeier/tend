import { render } from "@testing-library/react";

import type { Call } from "../../../packages/client/src/index";
import { FIXTURE_NOW } from "../../../packages/view/src/fake";
import { manualClock } from "../../../packages/world/src/fake";
import { NOT_IN_THIS_PREVIEW, sceneClient } from "../scenes/client";
import { NO_ALERTS } from "../src/asks/alerts";
import { NO_ARRIVALS } from "../src/kit/offered";
import { NOTHING_MORE, SceneApp } from "../scenes/scene-app";
import { played, type Scene } from "../scenes/timeline";
import type { Screens } from "../src/screen/screen";
import { RESTING_APPEARANCE } from "./appearance";
import { pickingNothing } from "./files";
import { fakeScroll } from "./scroll";
import { memoryNotes } from "./starts";
import { fakeVisibility } from "./visibility";

const SCENE_TALL_PX = 820;

export const playedScene = (scene: Scene, screens: Screens) => {
  const clock = manualClock(FIXTURE_NOW);
  const { client, stage } = sceneClient(scene, clock, document, () => document);
  const unscripted: string[] = [];
  const scroll = fakeScroll();
  scroll.tall = SCENE_TALL_PX;
  const call: Call = async (name, input) => {
    const called = await client.call(name, input);
    if (
      typeof called === "object" &&
      called !== null &&
      "why" in called &&
      called.why === NOT_IN_THIS_PREVIEW
    )
      unscripted.push(name);
    return called;
  };
  render(
    <SceneApp
      offered={NOTHING_MORE}
      alerts={NO_ALERTS}
      arrivals={NO_ARRIVALS}
      scene={scene}
      client={{ ...client, call }}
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
        scroll,
        visibility: fakeVisibility(),
        files: pickingNothing,
        screens,
        platform: "other",
      }}
    />,
  );
  const playing = played(scene.steps, stage, clock, false);
  return { clock, playing, unscripted };
};
