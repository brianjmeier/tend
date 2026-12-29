import { useMemo, useState } from "react";

import type { Client } from "../../../packages/client/src/index";
import type { Offer, Offered } from "../../../packages/view/src/offered";
import { seqIds } from "../../../packages/world/src/seq-ids";
import type { Alerts } from "../src/asks/alerts";
import { revealInBrowser } from "../src/files/downloads";
import { GardenApp, type GardenAppProps } from "../src/garden-app";
import {
  WINDOW_REACH,
  type Arrivals,
  type GardenReach,
} from "../src/kit/offered";
import { fakeStored } from "../src/stored/fake";
import { sceneStashes } from "./stashes";
import type { Scene } from "./timeline";

const NOT_IN_A_SCENE: readonly Offer[] = [
  "boardLayout",
  "tendTendies",
  "startTendies",
  "readArchive",
  "readHealth",
  "keepAppearance",
  "openTerminals",
  "readKit",
];

export const SCENE_REACH: GardenReach = {
  ...WINDOW_REACH,
  offered: {
    ...WINDOW_REACH.offered,
    ...Object.fromEntries(NOT_IN_A_SCENE.map((offer) => [offer, false])),
  },
};

export const NOTHING_MORE: Partial<Offered> = {};

export type ScenePorts = Pick<
  GardenAppProps,
  | "starts"
  | "clock"
  | "every"
  | "outside"
  | "leaves"
  | "appearance"
  | "scroll"
  | "visibility"
  | "files"
  | "screens"
  | "platform"
>;

export function SceneApp({
  scene,
  client,
  ports,
  alerts,
  offered,
  arrivals,
}: {
  readonly offered: Partial<Offered>;
  readonly alerts: Alerts;
  readonly arrivals: Arrivals;
  readonly scene: Pick<Scene, "bubbles" | "read" | "opening">;
  readonly client: Client;
  readonly ports: ScenePorts;
}) {
  const reach = useMemo(
    () => ({
      ...SCENE_REACH,
      offered: { ...SCENE_REACH.offered, ...offered },
      arrivals,
    }),
    [arrivals, offered],
  );
  const [held] = useState(() => ({
    stashes: sceneStashes(scene, ports.screens.now()?.kind ?? null),
    stored: fakeStored(),
    ids: seqIds(),
  }));
  return (
    <GardenApp
      practice={null}
      {...ports}
      {...held}
      client={client}
      turn={(change) => Promise.resolve(change())}
      opening={scene.opening}
      viewer={{ timeZone: "UTC", locale: "en-US" }}
      reveal={revealInBrowser}
      alerts={alerts}
      updates={null}
      overlay={null}
      reach={reach}
    />
  );
}
