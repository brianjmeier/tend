import { answered } from "../../../packages/client/src/fake";
import {
  ThreadId,
  type Reply,
  type Thread,
  type WorkState,
} from "../../../packages/protocol/src/index";
import {
  FIXTURE_NOW,
  GARDEN_DESCRIPTION,
  LEAD_DESCRIPTION,
} from "../../../packages/view/src/fake";
import type { Data } from "../../../packages/view/src/index";
import { stampOf, type Clock } from "../../../packages/world/src/index";
import { CLOSED as BUBBLE_CLOSED } from "../src/descriptions/drawn";
import { openingOf } from "../src/shell/tabs";
import {
  agent,
  dataOf,
  FERN,
  FERN_READS,
  heardFrom,
  merging,
  person,
  PLOTMATE,
  PLOTMATE_NAME,
  SPRIG,
  type Said,
} from "./decide";
import { drawnOn } from "./hero";
import { noted, TAKES_NOTHING } from "./note";
import { broughtIn, openedFirst, zoomedOutTo, type Scene } from "./timeline";

const WHAT_BLOCKS = "What blocks the release";

const GRAPH = [
  `Graph("Rate limits"`,
  '[["retry", "Retry ladder", "", ["done", "good"], "", ""], ["limit", "Limit each key", "#41", ["in review", "warn"], "", ""], ["tendy", "t-sprig", "", "adding the 429 tests"], ["copy", "429 page copy", "waits on #41", "", "", ""], ["release", "Release", "", ["blocked", "waits"], "", ""]]',
  '[["retry", "limit", ""], ["t-sprig", "limit", "builds"], ["limit", "release", ""], ["copy", "release", ""]])',
].join(", ");

const PLOTMATE_DRAWS = noted(
  LEAD_DESCRIPTION,
  { kind: "note", name: "release", title: WHAT_BLOCKS, statements: GRAPH },
  TAKES_NOTHING,
);

const SPRIG_DRAWS = noted(
  GARDEN_DESCRIPTION,
  {
    kind: "note",
    name: "limit",
    title: "Limit each key",
    statements: `Markdown(${JSON.stringify("- One limit per key: done\n- 429 with a retry time: done\n- **Tests for the 429 path**: now")})`,
  },
  TAKES_NOTHING,
);

const SPRIG_AT: WorkState = {
  kind: "working",
  verb: "adding the 429 tests",
  silentFor: null,
};

const CHECKING: WorkState = {
  kind: "working",
  verb: "checking #41",
  silentFor: null,
};

const ago = (minutes: number): string =>
  stampOf(FIXTURE_NOW - minutes * 60_000);

export const RELEASE_THREAD: Thread = {
  id: ThreadId.spelled("th-release"),
  tendy: PLOTMATE,
  from: { kind: "person" },
  about: { kind: "part", name: "release", on: { kind: "page" } },
  body: "Why is the release blocked?",
  at: ago(9),
  replies: [
    {
      from: { kind: "tendy", tendy: PLOTMATE },
      body: "Sprig’s change limits requests per key. Moss is writing the 429 message. The release needs both.",
      at: ago(8),
    },
  ],
  resolved: null,
};

const seen = (threads: readonly Thread[]): Data => {
  const drawn = drawnOn(
    dataOf(CHECKING, []),
    new Map([
      [PLOTMATE, PLOTMATE_DRAWS],
      [SPRIG, SPRIG_DRAWS],
    ]),
  );
  return {
    ...drawn,
    tendies: drawn.tendies.map((tendy) =>
      tendy.id === SPRIG
        ? {
            ...tendy,
            state: SPRIG_AT,
            line: "Adding the tests for the 429 path.",
          }
        : tendy,
    ),
    threads,
  };
};

const SAID: Said = new Map([
  [
    PLOTMATE,
    [
      person("What blocks the release?"),
      agent("It's on the board. Comment on it to ask me more."),
    ],
  ],
  [
    SPRIG,
    [
      person("How far is Limit each key?"),
      agent("Two of three done. Adding the tests for the 429 path now."),
    ],
  ],
  [FERN, [agent(FERN_READS)]],
]);

export const ANSWER_AFTER_MS = 1200;

const answerTo = (body: string): string =>
  /block|why|wait|when|go|release|41/i.test(body)
    ? "The release needs both the rate limit and the 429 message. Without the message, people won’t know when to try again."
    : "Noted, thanks.";

export const SEE: Scene = {
  title: "See what matters. Go deeper when you need to.",
  opening: openingOf([{ kind: "tendy", tendy: PLOTMATE }], {
    kind: "tendy",
    tendy: PLOTMATE,
  }),
  bubbles: [
    { tendy: PLOTMATE, kept: BUBBLE_CLOSED, keptOnPhone: BUBBLE_CLOSED },
  ],
  read: [RELEASE_THREAD],
  first: seen([RELEASE_THREAD]),
  heard: heardFrom(SAID),
  steps: [
    zoomedOutTo([75]),
    openedFirst(PLOTMATE_NAME),
    broughtIn(WHAT_BLOCKS, [], 800),
  ],
  script: (stage, clock: Clock) => {
    const at = (): string => stampOf(clock.now());
    let threads: readonly Thread[] = [RELEASE_THREAD];
    let made = 0;
    const shown = (next: readonly Thread[]): void => {
      threads = next;
      stage.show(seen(threads));
    };
    const replied = (thread: ThreadId, reply: Reply): void =>
      shown(
        threads.map((one) =>
          one.id === thread
            ? { ...one, replies: [...one.replies, reply] }
            : one,
        ),
      );
    const answerLater = (thread: ThreadId, body: string): void =>
      void clock.setTimeout(
        () =>
          replied(thread, {
            from: { kind: "tendy", tendy: PLOTMATE },
            body: answerTo(body),
            at: at(),
          }),
        ANSWER_AFTER_MS,
      );
    return {
      ...merging(() => seen(threads), SAID)(stage, clock),
      "comments.send": ({ letter }) => {
        const added = letter.comments.map((comment): Thread => {
          made += 1;
          return {
            id: ThreadId.spelled(`th-new-${made}`),
            tendy: letter.to,
            from: { kind: "person" },
            about: comment.about,
            body: comment.body,
            at: at(),
            replies: [],
            resolved: null,
          };
        });
        shown([...threads, ...added]);
        added.forEach((thread) => answerLater(thread.id, thread.body));
        return answered({ sent: added.length });
      },
      "comments.reply": ({ thread, body }) => {
        replied(thread, { from: { kind: "person" }, body, at: at() });
        answerLater(thread, body);
        return answered({ replied: 1 });
      },
      "comments.resolve": ({ thread, resolved }) => {
        shown(
          threads.map((one) =>
            one.id === thread
              ? {
                  ...one,
                  resolved: resolved
                    ? { by: { kind: "person" }, at: at() }
                    : null,
                }
              : one,
          ),
        );
        return answered({ resolved: 1 });
      },
      "comments.delete": ({ thread }) => {
        shown(threads.filter((one) => one.id !== thread));
        return answered({ deleted: 1 });
      },
    };
  },
};
