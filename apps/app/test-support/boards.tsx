import { render } from "@testing-library/react";
import type { ReactNode } from "react";

import {
  bindsSource,
  callKindsOf,
  callPlaceOf,
  own,
  RoleId,
  TendyId,
  type Region,
  type Template,
} from "../../../packages/protocol/src/index";
import type {
  Board,
  BoardRegion,
  Choice,
  FaceState,
  GardenChoice,
  Palette,
  SourceView,
  TendyRowView,
  TroubleView,
} from "../../../packages/view/src/index";
import { FAKE_START, manualClock } from "../../../packages/world/src/fake";
import { Naming } from "../src/descriptions/name-in-place";
import { TimersContext } from "../src/kit/timers";
import { ScrollContext } from "../src/transcript/scroll";
import { FaceContext } from "../src/kit/face";
import { OnTheMac } from "./reach";
import { fakeScroll } from "./scroll";

export const drawnWith = (ui: ReactNode) => {
  const clock = manualClock(FAKE_START);
  const scroll = fakeScroll();
  const wrapper = ({ children }: { readonly children: ReactNode }) => (
    <OnTheMac>
      <TimersContext.Provider value={clock}>
        <ScrollContext.Provider value={scroll}>
          <FaceContext.Provider value="light">
            <Naming.Provider value={{ renaming: null }}>
              {children}
            </Naming.Provider>
          </FaceContext.Provider>
        </ScrollContext.Provider>
      </TimersContext.Provider>
    </OnTheMac>
  );
  return { clock, scroll, view: render(ui, { wrapper }) };
};

export const HOME = TendyId.spelled("juniper");
export const BILLING = TendyId.spelled("billing");
export const TIDAL_WREN = TendyId.spelled("tidal-wren");
export const QUIET_HERON = TendyId.spelled("quiet-heron");
export const CALM_MOTH = TendyId.spelled("calm-moth");
export const DUSK_OTTER = TendyId.spelled("dusk-otter");
export const PAIRING = TendyId.spelled("pairing");

type Role = {
  readonly id: RoleId;
  readonly name: string;
  readonly palette: Palette;
};

const LEADS: Role = {
  id: RoleId.spelled("leads"),
  name: "Leads",
  palette: "role-1",
};
const WORKERS: Role = {
  id: RoleId.spelled("workers"),
  name: "Workers",
  palette: "role-2",
};
const PLANNERS: Role = {
  id: RoleId.spelled("planners"),
  name: "Planners",
  palette: "role-3",
};

const ROLES: readonly Choice<RoleId>[] = [LEADS, WORKERS, PLANNERS].map(
  (role) => ({ value: role.id, label: role.name }),
);

const PARENTS: readonly GardenChoice[] = [
  { value: HOME, label: "Home", depth: 0 },
  { value: BILLING, label: "Billing rewrite", depth: 1 },
  { value: PAIRING, label: "Phone pairing", depth: 1 },
];

type Seed = {
  readonly id: TendyId;
  readonly name: string;
  readonly role: Role;
  readonly parent: TendyId;
  readonly place: string;
  readonly line: string;
  readonly age: string;
  readonly state: FaceState;
};

const SEEDS: readonly Seed[] = [
  {
    id: BILLING,
    name: "Billing rewrite",
    role: LEADS,
    parent: HOME,
    place: "Home",
    line: "2 of 6 shipped",
    age: "20m",
    state: "idle",
  },
  {
    id: TIDAL_WREN,
    name: "Linden",
    role: WORKERS,
    parent: BILLING,
    place: "Billing rewrite",
    line: "Cap per endpoint, or per plan?",
    age: "41m",
    state: "needs",
  },
  {
    id: QUIET_HERON,
    name: "Rowan",
    role: WORKERS,
    parent: BILLING,
    place: "Billing rewrite",
    line: "Waiting on one Tendy it started.",
    age: "2h",
    state: "idle",
  },
  {
    id: CALM_MOTH,
    name: "Maple",
    role: PLANNERS,
    parent: QUIET_HERON,
    place: "Rowan",
    line: "Listing the rounding cases.",
    age: "14m",
    state: "working",
  },
  {
    id: DUSK_OTTER,
    name: "Willow",
    role: WORKERS,
    parent: BILLING,
    place: "Billing rewrite",
    line: "Done for today.",
    age: "5h",
    state: "idle",
  },
  {
    id: PAIRING,
    name: "Phone pairing",
    role: LEADS,
    parent: HOME,
    place: "Home",
    line: "1 of 4 shipped",
    age: "50m",
    state: "idle",
  },
];

export type Scene = { readonly gone: readonly TendyId[] };

export const SAMPLE_SCENE: Scene = { gone: [] };

const rowsUnder = (scene: Scene, parent: TendyId): readonly TendyRowView[] =>
  SEEDS.filter(
    (seed) => seed.parent === parent && !scene.gone.includes(seed.id),
  ).map((seed) => ({
    id: seed.id,
    name: seed.name,
    role: seed.role.name,
    palette: seed.role.palette,
    place: seed.place,
    line: seed.line,
    age: seed.age,
    state: seed.state,
    machine: null,
    heard: null,
    callsHeld: [],
    unrevived: null,
    wake: null,
    snooze: { kind: "snoozable", backyard: null },
    moves: {
      role: seed.role.id,
      roles: ROLES,
      parent: seed.parent,
      parents: PARENTS,
      up: null,
      down: null,
      beside: [],
      moving: null,
      asked: [],
    },
    started: rowsUnder(scene, seed.id),
  }));

export const rowsOf = (
  scene: Scene,
  parent: TendyId,
): readonly TendyRowView[] => rowsUnder(scene, parent);

export const SAMPLE_HOME: Template = {
  id: "home",
  regions: [
    {
      id: "tendy",
      title: null,
      component: "tendy-header",
      source: own("garden.tendy"),
    },
    {
      id: "asks",
      title: "Needs you",
      component: "needs-you",
      source: own("garden.asks"),
    },
    {
      id: "tendies",
      title: "Tendies",
      component: "tendies",
      source: own("garden.tendies"),
    },
    {
      id: "running",
      title: "Always running",
      component: "always-running",
      source: own("garden.running"),
    },
  ],
};

export const SAMPLE_GARDEN: Template = {
  id: "garden",
  regions: [
    {
      id: "tendy",
      title: null,
      component: "tendy-header",
      source: own("garden.tendy"),
    },
    {
      id: "asks",
      title: "Needs you",
      component: "needs-you",
      source: own("garden.asks"),
    },
    {
      id: "tendies",
      title: "Tendies",
      component: "tendies",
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

const TROUBLES: readonly TroubleView[] = [
  {
    key: "trouble-pantry-stalled",
    wants: {
      kind: "trouble",
      shown: { kind: "state", who: "Pantry", words: "disk 94%", acts: [] },
    },
  },
];

const viewOf = (
  scene: Scene,
  of: TendyId,
  region: Region,
  header: SourceView,
): SourceView | null => {
  const rows = rowsOf(scene, of);
  if (!bindsSource(region)) return null;
  if (region.source.name === "garden.tendy") return header;
  if (region.source.name === "garden.tendies")
    return { shape: "tendies", view: { tendies: rows } };
  if (
    region.source.name === "garden.asks" ||
    region.source.name === "garden.calls"
  ) {
    const kinds = callKindsOf(region.source);
    return {
      shape: "asks",
      view: {
        calls: of === HOME && kinds.includes("trouble") ? TROUBLES : [],
        waiting: [],
        none: callPlaceOf(kinds).none,
      },
    };
  }
  if (region.source.name === "garden.running")
    return {
      shape: "running",
      view: {
        items: [
          { name: "Leads", line: "2 Tendies", tone: "plain" },
          { name: "Pantry", line: "disk 94%", tone: "warn" },
        ],
      },
    };
  if (region.source.name === "garden.conversation")
    return { shape: "conversation", view: { tendy: of } };
  if (region.source.name === "garden.canvas")
    return { shape: "canvas", view: { tendy: of, drawn: null, emptyLine: "" } };
  return null;
};

const regionsOf = (
  scene: Scene,
  of: TendyId,
  template: Template,
  header: SourceView,
): readonly BoardRegion[] =>
  template.regions.map((region) => ({
    region,
    view: viewOf(scene, of, region, header),
    trouble: null,
    proposals: [],
  }));

export const homeBoard = (scene: Scene, template: Template): Board => {
  const regions = regionsOf(scene, HOME, template, {
    shape: "tendy",
    view: {
      tendy: HOME,
      name: "Home",
      palette: "home",
      role: null,
      facts: ["6 Tendies"],
      heard: null,
    },
  });
  return {
    of: HOME,
    id: template.id,
    regions,
    layout: { kind: "locked" },
    repository: null,
  };
};

export const gardenBoard = (
  scene: Scene,
  of: TendyId,
  template: Template,
): Board => {
  const seed = SEEDS.find((each) => each.id === of)!;
  const facts = [
    "idle",
    `in ${seed.place}`,
    ...(of === BILLING ? ["4 Tendies"] : []),
  ];
  const regions = regionsOf(scene, of, template, {
    shape: "tendy",
    view: {
      tendy: of,
      name: seed.name,
      palette: seed.role.palette,
      role: seed.role.name,
      facts,
      heard: null,
    },
  });
  return {
    of,
    id: template.id,
    regions,
    layout: { kind: "locked" },
    repository: null,
  };
};
