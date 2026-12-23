import {
  ALL_CALLS_SOURCE,
  CALL_KINDS,
  CALL_REGIONS,
  CALLS_SOURCE,
  SHARED_CALLS,
  type CallPlace,
  type WantsKind,
} from "./call-regions";
import { declaredIn } from "./decode";
import { lockedBoard, type GardenBoard } from "./garden-board";
import type {
  BoundRegion,
  Region,
  SourceBinding,
  SourceCatalogue,
} from "./garden-template";

export const own = (name: string): SourceBinding => ({ name, params: {} });

export const CORE_SOURCES: SourceCatalogue = {
  "garden.tendy": { shape: "tendy", params: [] },
  "garden.tendies": { shape: "tendies", params: [] },
  [ALL_CALLS_SOURCE]: { shape: "asks", params: [] },
  [CALLS_SOURCE]: { shape: "asks", params: ["kinds"] },
  "garden.running": { shape: "running", params: [] },
  "garden.drawing": { shape: "drawing", params: ["drawing"] },
  "garden.conversation": { shape: "conversation", params: [] },
  "garden.canvas": { shape: "canvas", params: [] },
  "garden.holds": { shape: "holds", params: [] },
  "garden.resources": { shape: "resources", params: [] },
};

export const coreSourceOf = (name: string): SourceCatalogue[string] | null =>
  declaredIn(CORE_SOURCES, name);

const drawing = (name: string): SourceBinding => ({
  name: "garden.drawing",
  params: { drawing: name },
});

export type BoardComponentName =
  "home" | "garden" | "blank" | "agent" | "code-tendy" | "lead" | "snoozed";

const callsRegion = (
  place: CallPlace,
  kinds: readonly WantsKind[],
): BoundRegion => ({
  id: place.id,
  title: place.title,
  component: "needs-you",
  source: { name: CALLS_SOURCE, params: { kinds: kinds.join(" ") } },
});

export const BOARD_CALL_REGIONS: readonly BoundRegion[] = [
  callsRegion(
    SHARED_CALLS,
    CALL_KINDS.filter((kind) => CALL_REGIONS[kind].kind === "shared"),
  ),
  ...CALL_KINDS.flatMap((kind) => {
    const region = CALL_REGIONS[kind];
    return region.kind === "own" ? [callsRegion(region, [kind])] : [];
  }),
];

const HOME_REGIONS: readonly Region[] = [
  {
    id: "gardens",
    title: "Gardens",
    component: "gardens",
    source: own("garden.tendies"),
  },
  ...BOARD_CALL_REGIONS,
];

export const RESOURCES_REGION: BoundRegion = {
  id: "resources",
  title: "Resources",
  component: "resources",
  source: own("garden.resources"),
};

export const CANVAS_REGION: Region = {
  id: "canvas",
  title: null,
  component: "canvas",
  source: own("garden.canvas"),
};

export const BOARD_COMPONENTS: Readonly<
  Record<BoardComponentName, readonly Region[]>
> = {
  home: [...HOME_REGIONS, RESOURCES_REGION],
  garden: [
    CANVAS_REGION,
    ...BOARD_CALL_REGIONS,
    {
      id: "conversation",
      title: null,
      component: "conversation",
      source: own("garden.conversation"),
    },
  ],
  blank: [],
  agent: [
    {
      id: "header",
      title: null,
      component: "tendy-header",
      source: own("garden.tendy"),
    },
    ...BOARD_CALL_REGIONS,
    {
      id: "chat",
      title: null,
      component: "conversation",
      source: own("garden.conversation"),
    },
    { id: "card", title: null, component: "drawn", source: drawing("card") },
    {
      id: "helpers",
      title: "Helpers",
      component: "tendies-started",
      source: own("garden.tendies"),
    },
  ],
  "code-tendy": [
    {
      id: "state",
      title: null,
      component: "tendy-header",
      source: own("garden.tendy"),
    },
    {
      id: "running",
      title: "Always running",
      component: "always-running",
      source: own("garden.running"),
    },
    {
      id: "decisions",
      title: "Decisions",
      component: "drawn",
      source: drawing("decisions"),
    },
  ],
  lead: [...HOME_REGIONS, CANVAS_REGION],
  snoozed: [
    ...BOARD_CALL_REGIONS,
    {
      id: "gardens",
      title: "Snoozed here",
      component: "tendies-started",
      source: own("garden.tendies"),
    },
    {
      id: "conversation",
      title: null,
      component: "conversation",
      source: own("garden.conversation"),
    },
  ],
};

export const shippedBoard = (name: BoardComponentName): GardenBoard =>
  lockedBoard(
    structuredClone({
      id: `board.${name}`,
      regions: [...BOARD_COMPONENTS[name]],
    }),
  );
