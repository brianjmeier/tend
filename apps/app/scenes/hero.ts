import { KIT_DESCRIBER } from "../../../packages/kit/src/describer";
import {
  questionsOf,
  shippedBoard,
  withQuestions,
  type Call,
  type TendyId,
  type WorkState,
} from "../../../packages/protocol/src/index";
import { noted, TAKES_NOTHING } from "./note";
import { LEAD_DESCRIPTION } from "../../../packages/view/src/fake";
import type { Data } from "../../../packages/view/src/index";
import { CLOSED } from "../src/descriptions/drawn";
import { openingOf } from "../src/shell/tabs";
import {
  agent,
  dataOf,
  FERN,
  FERN_READS,
  heardFrom,
  MERGE,
  merging,
  person,
  PLOTMATE,
  PLOTMATE_NAME,
  reviewingOf,
  waitingOf,
  type Look,
  type Said,
} from "./decide";
import { broughtIn, openedFirst, zoomedOutTo, type Scene } from "./timeline";

const RELEASE_GRAPH = [
  'Graph("What blocks the release"',
  '[["retry", "Retry ladder", "", ["done", "good"], "", ""], ["limit", "Limit each key", "#41", ["in review", "warn"], "", ""], ["copy", "429 page copy", "waits on #41", "", "", ""], ["release", "Release", "", ["blocked", "waits"], "", ""]]',
  '[["retry", "limit", ""], ["limit", "release", ""], ["copy", "release", ""]])',
].join(", ");

export const drawnOn = (
  look: Data,
  texts: ReadonlyMap<TendyId, string>,
): Data => ({
  ...look,
  tendies: look.tendies.map((tendy) =>
    tendy.id === PLOTMATE ? { ...tendy, board: shippedBoard("lead") } : tendy,
  ),
  drawn: [],
  descriptions: [...texts].map(([tendy, text]) => ({
    tendy,
    text,
    kit: KIT_DESCRIBER.kit,
  })),
});

const NOTE = "Rate limits";

const NOTED = noted(
  LEAD_DESCRIPTION,
  { kind: "note", name: "release", title: NOTE, statements: RELEASE_GRAPH },
  TAKES_NOTHING,
);

const ONE_QUESTION: Call = {
  ...MERGE,
  wants: withQuestions(MERGE.wants, questionsOf(MERGE).slice(0, 1)),
};

const sketched: Look = (fern: WorkState, asks: readonly Call[]) =>
  drawnOn(
    dataOf(
      fern,
      asks.map((ask) => (ask.id === MERGE.id ? ONE_QUESTION : ask)),
    ),
    new Map([[PLOTMATE, NOTED]]),
  );

const SAID: Said = new Map([
  [
    PLOTMATE,
    [
      person("What blocks the release?"),
      agent(
        "The release needs #41. Checks passed and one reviewer approved it. Fern is waiting for you.",
      ),
    ],
  ],
  [FERN, [agent(FERN_READS)]],
]);

export const HERO: Scene = {
  title: "Your coding agents draw it. You decide.",
  opening: openingOf([{ kind: "tendy", tendy: PLOTMATE }], {
    kind: "tendy",
    tendy: PLOTMATE,
  }),
  bubbles: [
    {
      tendy: PLOTMATE,
      kept: { open: true, width: 0.28, height: 0.7 },
      keptOnPhone: CLOSED,
    },
  ],
  read: [],
  first: drawnOn(reviewingOf(dataOf), new Map([[PLOTMATE, LEAD_DESCRIPTION]])),
  heard: heardFrom(SAID),
  steps: [
    { at: 700, play: (stage) => stage.show(reviewingOf(sketched)) },
    { at: 1600, play: (stage) => stage.show(waitingOf(sketched)) },
    openedFirst(PLOTMATE_NAME),
    zoomedOutTo([75]),
    broughtIn(NOTE, [], 2000),
  ],
  script: merging(sketched, SAID),
};

export const practice = (waiting: boolean): Scene => ({
  ...HERO,
  first: waiting ? waitingOf(sketched) : reviewingOf(sketched),
  steps: [],
});
