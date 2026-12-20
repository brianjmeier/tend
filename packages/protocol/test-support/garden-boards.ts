import { own, shippedBoard } from "../src/garden-starter-boards";
import {
  editTemplate,
  type Catalogue,
  type ComponentCatalogue,
  type Edited,
  type Parsed,
  type Region,
  type SourceCatalogue,
  type Template,
} from "../src/garden-template";

export const SOURCES: SourceCatalogue = {
  "garden.tendy": { shape: "tendy", params: ["garden"] },
  "garden.asks": { shape: "asks", params: ["garden"] },
  "garden.running": { shape: "running", params: ["garden"] },
  "garden.tendies": { shape: "tendies", params: ["garden"] },
  "tendy.drawing": { shape: "drawing", params: ["tendy", "drawing"] },
  "github.pulls": { shape: "list", params: ["repo", "which"] },
};

export const declaring = (
  components: Readonly<Record<string, readonly Region[]>>,
): ComponentCatalogue =>
  Object.fromEntries(
    Object.keys(components).map((id) => [
      id,
      { params: [], regions: components[id]! },
    ]),
  );

export const sourcesOnly = (sources: SourceCatalogue): Catalogue => ({
  sources,
  components: {},
});

export const CATALOGUE: Catalogue = sourcesOnly(SOURCES);

export const HOME_TEMPLATE: Template = {
  id: "home",
  regions: [
    {
      id: "tendy",
      title: null,
      component: "tendy-header",
      source: { name: "garden.tendy", params: { garden: "home" } },
    },
    {
      id: "tendies",
      title: "Tendies",
      component: "tendies",
      source: { name: "garden.tendies", params: { garden: "home" } },
    },
    {
      id: "asks",
      title: "Needs you",
      component: "needs-you",
      source: { name: "garden.asks", params: { garden: "home" } },
    },
    {
      id: "running",
      title: "Always running",
      component: "always-running",
      source: { name: "garden.running", params: { garden: "home" } },
    },
  ],
};

export const SAMPLE_BOARDS: {
  readonly home: Template;
  readonly garden: Template;
} = {
  home: {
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
  },
  garden: {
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
  },
};

export const taken = (outcome: Parsed | Edited): Template => {
  if (outcome.kind === "refused") throw new Error(outcome.reasons.join("\n"));
  return outcome.template;
};

export const addedOneByOne = (
  template: { readonly id: string; readonly regions: readonly unknown[] },
  catalogue: Catalogue,
): Parsed =>
  template.regions.reduce<Parsed>(
    (built, region) => {
      if (built.kind === "refused") return built;
      const outcome = editTemplate(
        built.template,
        { kind: "add", region },
        catalogue,
      );
      return outcome.kind === "refused"
        ? outcome
        : { kind: "template", template: outcome.template };
    },
    { kind: "template", template: { id: template.id, regions: [] } },
  );

const CALLS = [
  {
    id: "asks",
    title: "Needs you",
    component: "needs-you",
    source: {
      name: "garden.calls",
      params: { kinds: "answer secret signIn trouble" },
    },
  },
  {
    id: "looks",
    title: "To look at",
    component: "needs-you",
    source: { name: "garden.calls", params: { kinds: "look" } },
  },
] as const;

export const MAIN_REGIONS = {
  home: [
    {
      id: "gardens",
      title: "Gardens",
      component: "gardens",
      source: own("garden.tendies"),
    },
    ...CALLS,
  ],
  garden: [
    {
      id: "canvas",
      title: null,
      component: "canvas",
      source: own("garden.canvas"),
    },
    ...CALLS,
    {
      id: "conversation",
      title: null,
      component: "conversation",
      source: own("garden.conversation"),
    },
  ],
  "pull-request": [
    {
      id: "canvas",
      title: null,
      component: "canvas",
      source: own("garden.canvas"),
    },
    ...CALLS,
    {
      id: "conversation",
      title: null,
      component: "conversation",
      source: own("garden.conversation"),
    },
    {
      id: "pipeline",
      title: "Pull requests",
      component: "bound-columns",
      source: own("pr.pipeline"),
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
    ...CALLS,
    {
      id: "chat",
      title: null,
      component: "conversation",
      source: own("garden.conversation"),
    },
    {
      id: "card",
      title: null,
      component: "drawn",
      source: { name: "garden.drawing", params: { drawing: "card" } },
    },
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
      source: { name: "garden.drawing", params: { drawing: "decisions" } },
    },
  ],
} as const satisfies Readonly<Record<string, readonly Region[]>>;

export const startingBoard = shippedBoard;
