import { answered } from "../../../packages/client/src/fake";
import type {
  LiveLine,
  SayId,
  TendyId,
  TranscriptRow,
  WorkState,
} from "../../../packages/protocol/src/index";
import { LEAD_DESCRIPTION } from "../../../packages/view/src/fake";
import type { Data } from "../../../packages/view/src/index";
import { stampOf } from "../../../packages/world/src/index";
import { openingOf } from "../src/shell/tabs";
import {
  agent,
  CLOVER,
  dataOf,
  FERN,
  FERN_READS,
  heardFrom,
  merging,
  person,
  PLOTMATE,
  REVIEWER,
  tendyOf,
  type Said,
} from "./decide";
import { drawnOn } from "./hero";
import { described } from "./note";
import type { Scene } from "./timeline";

export const YOURS_PREVIEW = "yours";

export const REQUEST = "Show every review as a table from now on.";

const KANBAN = [
  'talk = Conversation("Talk", [asks, waiting, plan, regions, work])',
  'plan = Board("Rate limits", [todo, doing, done])',
  'todo = Column("To do", [Card([Badge("Ticket", "plain"), Title("429 page copy"), Markdown("t-moss")]), Card([Badge("Ticket", "plain"), Title("Release"), Markdown("waits on #41")])], "plain")',
  'doing = Column("Doing", [Card([Badge("Pull request", "plain"), Title("Limit each key"), Markdown("#41 · t-sprig")])], "plain")',
  'done = Column("Done", [Card([Badge("Pull request", "plain"), Title("Retry ladder"), Markdown("#39 · t-sprig")])], "plain")',
].join("\n");

const REVIEWS = [
  'talk = Conversation("Talk", [asks, waiting, reviews, next, regions, work])',
  'reviews = Table("Reviews", ["Pull request", "Held by", "By", "Review"], [["#41 Limit each key", "Clover", "Sprig", ["approved", "good"]], ["#38 Retry jitter", "Clover", "Moss", ["changes asked", "warn"]], ["#36 Session expiry", "Clover", "Sprig", ["approved", "good"]]], false)',
  'next = Press("Review the next one", "play", @Do("Review the next pull request."))',
].join("\n");

const AS_COLUMNS = described(LEAD_DESCRIPTION, KANBAN);

const AS_TABLE = described(AS_COLUMNS, REVIEWS);

const REVIEWING: WorkState = {
  kind: "working",
  verb: "checking #41",
  silentFor: null,
};

const REDRAWING: WorkState = {
  kind: "working",
  verb: "drawing this screen again",
  silentFor: null,
};

const IDLE: WorkState = { kind: "idle" };

const look = (text: string, plotmate: WorkState): Data => {
  const drawn = drawnOn(dataOf(REVIEWING, []), new Map([[PLOTMATE, text]]));
  return {
    ...drawn,
    tendies: [
      ...drawn.tendies,
      tendyOf(CLOVER, "Clover", REVIEWER, PLOTMATE, IDLE, ""),
    ].map((tendy) =>
      tendy.id === PLOTMATE ? { ...tendy, state: plotmate } : tendy,
    ),
  };
};

const SAID: Said = new Map([
  [
    PLOTMATE,
    [
      person("How far is the rate limit work?"),
      agent("One of four done. The board has the rest."),
    ],
  ],
  [FERN, [agent(FERN_READS)]],
]);

export const REDRAWN_AFTER_MS = 1500;

type Redraw = { readonly text: string; readonly done: string };

const redrawOf = (words: string): Redraw | null => {
  if (/table|review/i.test(words))
    return {
      text: AS_TABLE,
      done: "Done. Reviews are a table now, and they stay that way.",
    };
  if (/column|board|kanban|back|before/i.test(words))
    return { text: AS_COLUMNS, done: "Done. The work is back in columns." };
  return null;
};

const yours = (): Scene => {
  let asked: (words: string) => void = () => {};
  return {
    title: "Your Tend. Drawn the way you work.",
    opening: openingOf([{ kind: "tendy", tendy: PLOTMATE }], {
      kind: "tendy",
      tendy: PLOTMATE,
    }),
    bubbles: [],
    read: [],
    first: look(AS_COLUMNS, IDLE),
    heard: heardFrom(SAID),
    steps: [{ at: 1400, play: () => asked(REQUEST) }],
    script: (stage, clock) => {
      const rows = new Map<TendyId, number>();
      const tell = (tendy: TendyId, row: TranscriptRow): void => {
        const n = (rows.get(tendy) ?? SAID.get(tendy)?.length ?? 0) + 1;
        rows.set(tendy, n);
        const line: LiveLine = {
          kind: "change",
          n,
          change: {
            kind: "row",
            row: { n: n - 1, at: stampOf(clock.now()), row },
          },
        };
        stage.tell(tendy, line);
      };
      let shown = AS_COLUMNS;
      let drawing: unknown = null;
      const redrawn = (redraw: Redraw): void => {
        drawing = null;
        shown = redraw.text;
        stage.show(look(shown, IDLE));
        tell(PLOTMATE, agent(redraw.done));
      };
      const heardBy = (
        tendy: TendyId,
        words: string,
        id: SayId | null,
      ): void => {
        tell(tendy, {
          kind: "person",
          words,
          id,
          files: [],
          pointed: [],
          how: { kind: "typed", from: "here" },
        });
        if (tendy !== PLOTMATE) return tell(tendy, agent("Noted."));
        const redraw = redrawOf(words);
        if (redraw === null)
          return tell(
            PLOTMATE,
            agent(
              "Say how you want this screen drawn, a table or columns, and I'll draw it again.",
            ),
          );
        if (drawing !== null) clock.clearTimeout(drawing);
        stage.show(look(shown, REDRAWING));
        drawing = clock.setTimeout(() => redrawn(redraw), REDRAWN_AFTER_MS);
      };
      asked = (words) => heardBy(PLOTMATE, words, null);
      return {
        ...merging(() => look(shown, IDLE), SAID)(stage, clock),
        "tendies.say": (input) => {
          heardBy(input.tendy, input.words, input.id);
          return answered({ kind: "done", done: { said: true } });
        },
        "gardens.press": () => {
          tell(PLOTMATE, agent("Clover takes #38 Retry jitter next."));
          return answered({ kind: "done", done: { pressed: true } });
        },
      };
    },
  };
};

export const YOURS = yours();
