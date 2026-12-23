import { answered } from "../../../packages/client/src/fake";
import type { TendyId, WorkState } from "../../../packages/protocol/src/index";
import { LEAD_DESCRIPTION } from "../../../packages/view/src/fake";
import type { Data } from "../../../packages/view/src/index";
import { CLOSED as BUBBLE_CLOSED } from "../src/descriptions/drawn";
import { openingOf } from "../src/shell/tabs";
import {
  agent,
  CLOVER,
  dataOf,
  FERN,
  heardFrom,
  HOME,
  merging,
  MOSS,
  person,
  PLOTMATE,
  PLOTMATE_NAME,
  REVIEWER,
  talked,
  tendyOf,
  type Said,
} from "./decide";
import { drawnOn } from "./hero";
import { noted, TAKES_NOTHING } from "./note";
import {
  broughtIn,
  openedFirst,
  zoomedOutTo,
  type Kept,
  type Scene,
} from "./timeline";

export const FIXER_PREVIEW = "fixer";

export const REQUEST = "Fix the flaky login test.";

const NOTE = "Fix the flaky login test";

export const STARTED = "Started Moss (Builder) for the login test.";

type Stand = "asked" | "building" | "reviewing" | "posted";

const STANDS: readonly Stand[] = ["asked", "building", "reviewing", "posted"];

const reached = (now: Stand, step: Stand): boolean =>
  STANDS.indexOf(now) >= STANDS.indexOf(step);

const IDLE: WorkState = { kind: "idle" };

const mossAt = (stand: Stand): WorkState =>
  stand === "building"
    ? { kind: "working", verb: "fixing the login test", silentFor: null }
    : IDLE;

const cloverAt = (stand: Stand): WorkState =>
  stand === "reviewing"
    ? { kind: "working", verb: "reviewing #42", silentFor: null }
    : IDLE;

const GITHUB_STATE = (stand: Stand, fixer: boolean): string =>
  stand !== "posted"
    ? '""'
    : fixer
      ? '["changes asked", "warn"]'
      : '["reviewed", "good"]';

const graphOf = (stand: Stand, fixer: boolean): string => {
  const nodes = [
    `["tendy", "${PLOTMATE}", "", "starts a Tendy for each job"]`,
    `["tendy", "${MOSS}", "", "fixes the login test"]`,
    ...(reached(stand, "reviewing")
      ? [
          `["tendy", "${CLOVER}", "", "reviews #42 cold"]`,
          `["github", "GitHub", "#42", ${GITHUB_STATE(stand, fixer)}, "", ""]`,
        ]
      : []),
    ...(fixer && reached(stand, "posted")
      ? [`["tendy", "${FERN}", "", "fixes what the review asks"]`]
      : []),
  ];
  const edges = [
    `["${PLOTMATE}", "${MOSS}", "brief"]`,
    ...(reached(stand, "reviewing")
      ? [
          `["${MOSS}", "github", "opens #42"]`,
          `["${PLOTMATE}", "${CLOVER}", "starts a Reviewer"]`,
          `["${CLOVER}", "github", "review {verdict, words}"]`,
        ]
      : []),
    ...(fixer && reached(stand, "posted")
      ? [`["${CLOVER}", "${FERN}", "changes asked"]`]
      : []),
  ];
  return `Graph("Who does what", [${nodes.join(", ")}], [${edges.join(", ")}])`;
};

const present = (stand: Stand, fixer: boolean): readonly TendyId[] => [
  HOME,
  PLOTMATE,
  ...(reached(stand, "building") ? [MOSS] : []),
  ...(reached(stand, "reviewing")
    ? [CLOVER, ...(fixer && reached(stand, "posted") ? [FERN] : [])]
    : []),
];

const FERN_FIXES = "Fixing what Clover asked on #42.";

const lineOf = (
  tendy: TendyId,
  stand: Stand,
  fixer: boolean,
): string | null => {
  if (tendy === PLOTMATE) return "The login test: Moss builds, Clover reviews.";
  if (tendy === MOSS)
    return stand === "building"
      ? "Fixing the flaky login test."
      : "Opened #42.";
  if (tendy === CLOVER)
    return stand === "posted"
      ? "Posted my review of #42 on GitHub."
      : "Reviewing #42.";
  if (tendy === FERN)
    return fixer ? FERN_FIXES : "Fixes what a review asks for.";
  return null;
};

const lookOf = (stand: Stand, fixer: boolean): Data => {
  const shown = present(stand, fixer);
  const drawn = drawnOn(
    dataOf(IDLE, []),
    new Map([
      [
        PLOTMATE,
        reached(stand, "building")
          ? noted(
              LEAD_DESCRIPTION,
              {
                kind: "note",
                name: "flow",
                title: NOTE,
                statements: graphOf(stand, fixer),
              },
              TAKES_NOTHING,
            )
          : LEAD_DESCRIPTION,
      ],
    ]),
  );
  const stateOf = (tendy: TendyId): WorkState =>
    tendy === MOSS ? mossAt(stand) : tendy === CLOVER ? cloverAt(stand) : IDLE;
  return {
    ...drawn,
    tendies: [
      ...drawn.tendies,
      tendyOf(CLOVER, "Clover", REVIEWER, PLOTMATE, IDLE, ""),
    ]
      .filter((tendy) => shown.includes(tendy.id))
      .map((tendy) => ({
        ...tendy,
        state: stateOf(tendy.id),
        line: lineOf(tendy.id, stand, fixer) ?? tendy.line,
      })),
  };
};

const SAID: Said = new Map([
  [
    PLOTMATE,
    [
      person("What is the login test waiting on?"),
      agent("Nothing yet. Say the word and a Builder takes it."),
    ],
  ],
]);

const TALKING: Kept = { open: true, width: 0.5, height: 1 };

export const FOLD = "Fold Plotmate's bubble";

export const PLAYED_AT_MS = {
  asked: 1200,
  building: 2600,
  reviewing: 6500,
  posted: 8800,
} as const;

export const partsScene = (features: ReadonlySet<string>): Scene => {
  const fixer = features.has(FIXER_PREVIEW);
  let moved: (stand: Stand) => void = () => {};
  return {
    title: "One job for each Tendy.",
    opening: openingOf([{ kind: "tendy", tendy: PLOTMATE }], {
      kind: "tendy",
      tendy: PLOTMATE,
    }),
    bubbles: [{ tendy: PLOTMATE, kept: TALKING, keptOnPhone: BUBBLE_CLOSED }],
    read: [],
    first: lookOf("asked", fixer),
    heard: heardFrom(SAID),
    steps: [
      zoomedOutTo([75, 67]),
      openedFirst(PLOTMATE_NAME),
      ...STANDS.map((stand) => ({
        at: PLAYED_AT_MS[stand],
        play: () => moved(stand),
      })),
      broughtIn(NOTE, [75], PLAYED_AT_MS.reviewing + 400),
    ],
    script: (stage, clock) => {
      const tell = talked(SAID, stage, clock);
      let now: Stand | null = null;
      moved = (stand) => {
        if (now !== null && reached(now, stand)) return;
        now = stand;
        stage.show(lookOf(stand, fixer));
        if (stand === "asked") tell(PLOTMATE, person(REQUEST));
        if (stand === "building") tell(PLOTMATE, agent(STARTED));
        if (stand === "reviewing") stage.press([FOLD]);
        if (stand === "reviewing")
          tell(
            MOSS,
            agent(
              "Opened #42. The login test waits on the session now, not a timer.",
            ),
          );
        if (stand === "posted" && fixer) tell(FERN, agent(FERN_FIXES));
        if (stand === "posted")
          tell(
            CLOVER,
            agent(
              fixer
                ? "Posted my review of #42: the wait holds, but the test still times out once in fifty runs."
                : "Posted my review of #42: the wait holds, and the test passes fifty runs in a row.",
            ),
          );
      };
      return {
        ...merging(() => lookOf(now ?? "asked", fixer), SAID)(stage, clock),
        "tendies.say": (input) => {
          tell(input.tendy, {
            kind: "person",
            words: input.words,
            id: input.id,
            files: [],
            pointed: [],
            how: { kind: "typed", from: "here" },
          });
          tell(
            input.tendy,
            agent(
              input.tendy === PLOTMATE
                ? "Moss has the login test. Once #42 opens I start Clover to review it, and its review reaches GitHub without me."
                : "Noted.",
            ),
          );
          return answered({ kind: "done", done: { said: true } });
        },
      };
    },
  };
};
