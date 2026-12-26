import {
  memo,
  useCallback,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  KIT,
  KIT_DESCRIBER,
  KIT_VERSION,
  type Part,
} from "../../../../packages/kit/src/index";
import { pressFoundIn } from "../../../../packages/tend/src/describe";
import { replyWords } from "../../../../packages/view/src/asks";
import {
  archivedFixture,
  BACKYARD,
  fallbacksFixture,
  FIXTURE_NOW,
  backyardsIn,
  fixtureBodies,
  linkDownFixture,
  pacedIn,
  settingsFixture,
  snoozedIn,
  standInName,
} from "../../../../packages/view/src/fake";
import { seqIds } from "../../../../packages/world/src/seq-ids";
import type { Data } from "../../../../packages/view/src/index";
import type { Act } from "../../../../packages/view/src/index";
import type { Drafting } from "../comments/book";
import type { Commenting } from "../comments/context";
import { NO_NAMING } from "../comments/naming";
import type { Stashes } from "../composer/stash";
import { pressesOf, type Answering, type Presses } from "../descriptions/acts";
import { NOTHING_COVERED } from "../descriptions/covered";
import {
  NO_SETTINGS,
  Surface,
  type Ports,
  type Pressed,
} from "../descriptions/description";
import { useFolds } from "../descriptions/listing";
import { useWindowPorts, type WindowPorts } from "../descriptions/window";
import { GARDEN_IN_VIEW } from "../descriptions/live";
import { NOTHING_BESIDE, type Seat, type Seats } from "../descriptions/seats";
import { PressButton } from "../kit/press-button";
import {
  CallId,
  BuildId,
  LadderName,
  type Call,
  type Json,
  type Question,
  PageId,
  ProgramName,
  SettingId,
  TendyId,
  ToolkitId,
  type DaemonReport,
  type MachineResources,
  type FoundWord,
  type WordsFound,
  type MoveWaiting,
  type Subject,
} from "../../../../packages/protocol/src/index";
import type { PageBook, PageShown } from "../pages/book";
import { PaneSteps, UNKEYED_STEPS } from "../shell/shell";
import { fakeStored } from "../stored/fake";
import type { Words } from "../transcript/markdown";
import { NO_TENDY_REFS } from "../transcript/tendy-refs";
import { IN_THE_BOX } from "./box";
import type { FoldersOn } from "../kit/folder-picker";
import type { RoutesOffered } from "../descriptions/parts/routefield/routefield";

const SAMPLE_BOX =
  "relative isolate flex min-h-[120px] max-h-[min(calc(var(--screen-height,100dvh)-160px),880px)] min-w-0 flex-col overflow-auto [&>div]:flex-1 [&>div>div]:flex-1";

const keptApart = (window: WindowPorts, sample: string): WindowPorts => ({
  ...window,
  stashes: (key) => window.stashes(`kit.${sample}.${key}`),
});

const INITIAL_SHOWN = 4;
const OVERSCAN_PX = 800;

type HeldHeight = {
  readonly wide: number | null;
  readonly narrow: number | null;
};

const NO_HEIGHT: HeldHeight = { wide: null, narrow: null };

const heldStyleOf = (
  shown: boolean,
  height: number | null,
): { readonly minHeight: string } | undefined =>
  shown || height === null ? undefined : { minHeight: `${height}px` };

const Sample = memo(function Sample({
  part,
  ports,
  shown,
  held,
  register,
}: {
  readonly part: Part;
  readonly ports: Ports;
  readonly shown: boolean;
  readonly held: HeldHeight;
  readonly register: (name: string, element: HTMLElement | null) => void;
}) {
  const id = useId();
  const narrowId = useId();
  const ref = useCallback(
    (element: HTMLElement | null) => register(part.name, element),
    [register, part.name],
  );
  const widePorts = useMemo(
    () => ({ ...ports, window: keptApart(ports.window, part.name) }),
    [ports, part.name],
  );
  const narrowPorts = useMemo(
    () => ({
      ...ports,
      window: keptApart(ports.window, `${part.name} in 360px`),
    }),
    [ports, part.name],
  );
  return (
    <section
      ref={ref}
      data-kit-part={part.name}
      aria-labelledby={id}
      className="flex min-w-0 flex-col gap-2 border-t border-line pt-4"
    >
      <h2 id={id} className="m-0 text-pane-title font-semibold text-ink">
        {part.name}
      </h2>
      <p className="m-0 text-ui text-muted">{part.description}</p>
      <div className="flex min-w-0 flex-col gap-3">
        <pre className="m-0 min-w-0 whitespace-pre-wrap break-words rounded-card bg-turn p-3 font-mono text-meta text-ink">
          {part.sample.text}
        </pre>
        <div className="flex min-w-0 flex-col gap-4">
          <div
            data-kit-box="wide"
            role="group"
            aria-label={`${part.name}, drawn`}
            className={SAMPLE_BOX}
            style={heldStyleOf(shown, held.wide)}
          >
            {shown ? (
              <Surface text={part.sample.text} ports={widePorts} />
            ) : null}
          </div>
          {part.sample.narrow ? (
            <div className="flex w-full max-w-[360px] flex-col gap-1.5">
              <p id={narrowId} className="m-0 text-meta text-muted">
                The same {part.name} in 360px
              </p>
              <div
                data-kit-box="narrow"
                role="group"
                aria-labelledby={narrowId}
                className={SAMPLE_BOX}
                style={heldStyleOf(shown, held.narrow)}
              >
                {shown ? (
                  <Surface text={part.sample.text} ports={narrowPorts} />
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
});

const actWords = (act: Act): string => {
  if (act.kind === "open" && act.subject.kind === "tendy")
    return `open ${act.subject.tendy}`;
  if (act.kind === "readEnded") return `read ${act.name}`;
  if (act.kind === "answer")
    return `answer ${act.ask}: ${act.replies.map(replyWords).join("; ")}`;
  return act.kind;
};

const toldWords = (part: Part, pressed: Pressed): string => {
  const found = pressFoundIn(
    KIT_DESCRIBER,
    part.name,
    { kind: "described", text: part.sample.text, kit: KIT_VERSION },
    pressed,
  );
  if (found.kind === "told") return `Its Tendy is told: ${found.words}`;
  return found.answer.kind === "refused"
    ? `Its Tendy is told nothing: ${found.answer.refusal.why}`
    : "Its Tendy is told nothing.";
};

export const KIT_HERE = TendyId.spelled("t-juniper");

const KIT_MOSS = TendyId.spelled("t-moss");
const KIT_LINDEN = TendyId.spelled("t-tidal-wren");
const KIT_WILLOW = TendyId.spelled("t-dusk-otter");
const KIT_STEP = (delta: -1 | 1): Subject | null =>
  delta < 0 ? { kind: "home" } : null;

const KIT_TALK: Seat = (tendy) => (
  <p className="m-0 text-meta text-muted">
    In the app, what was said with {standInName(tendy)} and the field to say
    more sit here.
  </p>
);

const pageKey = (tendy: TendyId, page: PageId): string =>
  JSON.stringify([tendy, page]);

const KIT_PAGE_BODIES: ReadonlyMap<string, PageShown> = new Map(
  fixtureBodies().flatMap(({ tendy, page, body }) =>
    body.kind === "file"
      ? []
      : [[pageKey(tendy, page), { kind: "shown", body, refused: null }]],
  ),
);

const NOT_IN_THE_KIT: PageShown = {
  kind: "refused",
  why: "That page is not in the kit page's stand-in gardens.",
};

const kitPageShown = (tendy: TendyId, page: PageId): PageShown =>
  KIT_PAGE_BODIES.get(pageKey(tendy, page)) ?? NOT_IN_THE_KIT;

const KIT_PAGES: PageBook = {
  shown: kitPageShown,
  want: () => {},
  retry: () => {},
  keep: () => {},
  subscribe: () => () => {},
};

export const KIT_SEATS: Seats = {
  update: null,
  beside: { ...NOTHING_BESIDE, talk: KIT_TALK },
  outlet: () => (
    <div className="rounded-card border border-line bg-card px-4 py-3">
      <p className="m-0 text-meta text-muted">
        In the app, the gardens in their tabs and panes, and Tend's own pages,
        sit here.
      </p>
    </div>
  ),
  toast: () => null,
  theme: () => (
    <PressButton
      look="plain"
      glyph="moon"
      word="Dark"
      disabled={true}
      onPress={() => {}}
    />
  ),
  steps: () => (
    <PaneSteps
      stepTo={KIT_STEP}
      labelOf={(tab) => (tab.kind === "home" ? "Home" : "The kit")}
      onStep={() => {}}
      printed={UNKEYED_STEPS}
    />
  ),
};

const KIT_FOLDERS: FoldersOn = {
  kind: "on",
  where: "the kit page",
  browse: async (at) => ({
    kind: "read",
    listing: {
      at: at ?? "/Users/reed",
      folders: ["notes", "shop", "work"],
      known: ["/Users/reed/work/shop"],
    },
  }),
};

const KIT_ROUTES: RoutesOffered = {
  picks: {
    kind: "read",
    readFor: new Map(),
    pickable: {
      entries: [
        {
          name: ProgramName.spelled("pi"),
          kind: "pi",
          shown: "Pi",
          on: true,
          models: null,
          accounts: [],
        },
      ],
      ladders: [LadderName.spelled("cheap"), LadderName.spelled("strong")],
      maps: [],
      banned: [],
    },
  },
  ladders: "each",
  host: {
    recents: { read: async () => [], note: () => {} },
    askAgain: async () => ({
      picks: {
        kind: "refused",
        why: "this page asks no program for its models",
      },
      notice: null,
    }),
  },
  onSettings: () => {},
};

const HOLDING = TendyId.spelled("t-fern");

const yesOrNo = (
  question: string,
  yes: string,
  consequence: string,
  no: string,
  stays: string,
): Question => ({
  question,
  options: [
    { label: yes, consequence, lean: false, whole: null },
    { label: no, consequence: stays, lean: false, whole: null },
  ],
  several: false,
  ownWords: "each option",
  settings: null,
});

const modelCard = (id: string, model: string, y: number): Json => ({
  id,
  target: { kind: "model", model },
  effort: null,
  at: { x: 0, y },
});

const KIT_PROPOSED_MAPS: Json = [
  {
    kind: "models",
    name: "Builder",
    applies: { kind: "roles", roles: ["builder"] },
    start: "model-1",
    cards: [
      modelCard("model-1", "lamp-small", 0),
      modelCard("model-2", "lamp-large", 160),
    ],
    lines: [{ from: "model-1", on: "security-blocker", to: "model-2" }],
  },
];

const KIT_PROPOSES: Call = {
  id: CallId.spelled("ask-kit-proposals"),
  from: KIT_HERE,
  askedBy: "proposal",
  key: "proposals",
  version: 1,
  changes: [],
  context: "",
  wants: {
    kind: "answer",
    questions: [
      {
        ...yesOrNo(
          "Change 1 setting in Moss\nSafety: Reviews each call → Lets every call through",
          "Save",
          "Each is written as its row stands.",
          "Drop",
          "Nothing is written.",
        ),
        settings: {
          kind: "garden",
          garden: KIT_MOSS,
          rows: [
            {
              kind: "setting",
              id: SettingId.spelled("gate.safety"),
              value: "yolo",
              now: "Reviews each call",
              says: null,
            },
          ],
        },
      },
      {
        ...yesOrNo(
          "Change 2 settings in Moss\nSound: Off → On\nBuilder's models: Lamp large · default effort → Lamp small · default effort",
          "Save",
          "Each is written as its row stands.",
          "Drop",
          "Nothing is written.",
        ),
        settings: {
          kind: "garden",
          garden: KIT_MOSS,
          rows: [
            {
              kind: "setting",
              id: SettingId.spelled("agents.sound"),
              value: true,
              now: "Off",
              says: null,
            },
            {
              kind: "setting",
              id: SettingId.spelled("models.ladders"),
              value: KIT_PROPOSED_MAPS,
              now: "none",
              says: null,
            },
          ],
        },
      },
      yesOrNo(
        "Add “Weekly” to Shed reviews's board?\nUnder “Notes”.",
        "Add",
        "“Weekly” stays on the board.",
        "Drop",
        "“Weekly” goes from the board.",
      ),
    ],
    wait: { kind: "nothing" },
    holdsUp: null,
    answerBy: "2026-11-12T11:30:00Z",
    overdue: false,
    argument: { kind: "none" },
  },
  raisedAt: "2026-11-11T11:30:00Z",
};

const KIT_ENDED_WORDS: readonly (readonly [string, string])[] = [
  [
    "Clover shelf",
    "Why it ended: the shelf is counted\nIts result, done: Ten jars, two of them cracked.",
  ],
  ["Sorrel shelf", "Why it ended: its branch was merged"],
  [
    "Yarrow shelf",
    "Why it ended: it was started twice by mistake\nIts commits were never pushed to a branch.",
  ],
];

const forAll = (question: Question, count: number): Question => ({
  ...question,
  ownWords: "none",
  options: question.options.map((option) => ({
    ...option,
    whole: {
      label: `${option.label} all ${count}`,
      consequence: `${option.label} all ${count} of them.`,
    },
  })),
});

const KIT_ENDED: Call = {
  ...KIT_PROPOSES,
  id: CallId.spelled("ask-kit-ended"),
  askedBy: "reminder",
  key: "ended-tendies",
  wants: {
    kind: "answer",
    questions: KIT_ENDED_WORDS.map(([name, words]) =>
      forAll(
        yesOrNo(
          `Delete ${name} for good?\n${words}`,
          "Delete",
          "Nothing of it stays.",
          "Keep",
          `${name} stays in the archive.`,
        ),
        KIT_ENDED_WORDS.length,
      ),
    ),
    wait: { kind: "nothing" },
    holdsUp: null,
    answerBy: "2026-11-12T11:30:00Z",
    overdue: false,
    argument: { kind: "none" },
  },
};

const KIT_MOVE: MoveWaiting = {
  id: "move-kit-willow",
  by: { kind: "person" },
  asker: "the person",
  tendy: KIT_WILLOW,
  name: "Willow",
  from: KIT_MOSS,
  to: HOLDING,
  about: "from Moss's garden into Fern's garden",
  why: "the billing work lives in Fern now",
  at: "2026-11-11T11:30:00Z",
  changes: [],
  above: { from: [], to: [] },
  due: "2026-11-12T11:30:00Z",
  waiting: [KIT_MOSS, HOLDING],
};

const KIT_LANDS: Call = {
  ...KIT_PROPOSES,
  id: CallId.spelled("ask-kit-lands"),
  key: "lands",
  context: "#479 waits on CI red at its head; #482 is ready once it lands.",
  wants: {
    kind: "answer",
    questions: [
      yesOrNo(
        "Merge #479 without its CI?",
        "Merge",
        "It lands as it stands.",
        "Wait",
        "It waits for CI.",
      ),
    ],
    wait: { kind: "nothing" },
    holdsUp: null,
    answerBy: "2026-11-12T11:30:00Z",
    overdue: false,
    argument: { kind: "none" },
  },
};

const withReference = (value: Json): Json => {
  const listed = value as { readonly items: readonly Record<string, Json>[] };
  return {
    ...listed,
    items: listed.items.map((item, at) =>
      at === 0 ? { ...item, reference: "#482", opens: null } : item,
    ),
  } as Json;
};

const UNREVIVED = TendyId.spelled("t-ember");
const UNREVIVED_IN = TendyId.spelled("t-fern");

const holdingMore = (data: Data): Data => ({
  ...data,
  automations: data.automations.map((one) =>
    one.garden === UNREVIVED_IN ? { ...one, automations: "on" } : one,
  ),
  moves: [KIT_MOVE],
  asks: [...data.asks, KIT_PROPOSES, KIT_ENDED, KIT_LANDS],
  tendies: data.tendies.map((tendy) => {
    const read = {
      ...tendy,
      readings:
        tendy.readings?.map((reading) =>
          reading.read.kind === "read" &&
          reading.source.name === "databases.leases"
            ? {
                ...reading,
                read: {
                  ...reading.read,
                  value: withReference(reading.read.value),
                },
              }
            : reading,
        ) ?? null,
    };
    if (tendy.id === UNREVIVED)
      return {
        ...read,
        state: {
          kind: "stoppedByDaemon",
          revival: {
            kind: "refused",
            why: `${standInName(UNREVIVED)} could not be launched again: the program pi is not listed: list it under Programs in the garden's settings`,
          },
        },
      };
    return tendy.id === HOLDING
      ? {
          ...read,
          holds: {
            toolkits: [
              {
                toolkit: ToolkitId.spelled("follow-ups"),
                name: "Follow-ups",
                from: [{ kind: "garden", at: KIT_HERE }],
              },
            ],
            listeners: [],
            looking: { kind: "looks" },
          },
        }
      : read;
  }),
});

const kitData = (): Data => holdingMore(snoozedIn(linkDownFixture()));

const pacedBackyards = (): Data =>
  holdingMore(pacedIn(backyardsIn(linkDownFixture())));

const KIT_DATA: ReadonlyMap<string, () => Data> = new Map([
  ["Gardens", () => ({ ...pacedBackyards(), moves: [] })],
  ["Plot", pacedBackyards],
]);

export const kitDataOf = (part: string): (() => Data) =>
  KIT_DATA.get(part) ?? kitData;

const KIT_REPORT: DaemonReport = {
  build: BuildId.spelled("tend-2026.11.11-b4"),
  startedAt: "2026-11-11T09:15:00.000Z",
  phases: [
    { name: "the folder", ms: 3 },
    { name: "the socket", ms: 9 },
  ],
  groups: [
    {
      kind: "error",
      reason: "failed",
      subject: "carrying mail",
      words: "carrying mail: the link to devbox is down",
      count: 2,
      firstSeen: "2026-11-11T10:40:00.000Z",
      lastSeen: "2026-11-11T11:20:00.000Z",
      giveUp: null,
    },
    {
      kind: "worktree",
      reason: "unknown",
      subject: "/work/tendies/t-moss",
      words: "No Tendy here owns this worktree.",
      count: 1,
      firstSeen: "2026-11-11T10:50:00.000Z",
      lastSeen: "2026-11-11T10:50:00.000Z",
      giveUp: { owner: KIT_MOSS, holds: [], whole: true },
    },
  ],
};

const KIT_RESOURCES: MachineResources = {
  load: { average: 23, cores: 8 },
  memory: { total: 32 * 2 ** 30, free: 5 * 2 ** 30 },
  disk: { total: 500e9, free: 19e9 },
  kinds: [],
};

const KIT_PULL = /(?<![\w/#])#\d+\b/g;

const kitCard = (said: string, checks: string, waits: string): string =>
  `root = Stack("stack", [Text(${JSON.stringify(`o/r${said} · fern/rounding at 4e1c2a9 · read just now`)}), Title("Currency rounding audit"), Stack("row", [Badge("out of draft", "good"), ${checks}]), Records("What it waits on", [Item(${JSON.stringify(waits)}, "Read at 4e1c2a9; Tend reads it again on the next push", [])])])`;

const KIT_PULLS: Readonly<Record<string, Omit<FoundWord, "said">>> = {
  "#482": {
    chip: { words: "ready to merge", tone: "waits" },
    card: kitCard(
      "#482",
      'Badge("checks pass", "good"), Badge("reviewed", "good"), Badge("queue: ready to merge", "waits")',
      "your merge",
    ),
    url: null,
  },
};

const kitWords = (texts: readonly string[]): WordsFound => ({
  found: [
    ...new Set(
      texts.flatMap((text) =>
        [...text.matchAll(KIT_PULL)].map((match) => match[0]),
      ),
    ),
  ].map((said) => ({
    said,
    ...(KIT_PULLS[said] ?? {
      chip: { words: "CI red", tone: "warn" },
      card: kitCard(
        said,
        'Badge("checks: CI red", "warn"), Badge("reviews next", "plain"), Badge("queue next", "plain")',
        "CI red",
      ),
      url: null,
    }),
  })),
  plain: [],
});

const kitAnswers = (did: (words: string) => void): Answering => ({
  pressBoard: async ({ press }) => (
    did(`press "${press.label}"`),
    { kind: "ran" }
  ),
  readFields: async () => ({ kind: "fields", fields: [] }),
  readAgain: async () => (did("read a source again"), { kind: "read" }),
  openWord: async () => ({ kind: "original" }),
  pressWord: async () => ({ kind: "refused", words: "This is a preview." }),
  findWords: async ({ texts }) => kitWords(texts),
  tellBoard: async ({ words }) => (
    did(`tell its Tendy: ${words}`),
    { kind: "sent", words }
  ),
  setRepository: async ({ garden, value }) => (
    did(
      value === null
        ? `use the default repository for ${garden}`
        : `set the repository for ${garden} to ${value}`,
    ),
    { kind: "set" }
  ),
  browseFolders: ({ at }) => KIT_FOLDERS.browse(at),
  replyComment: async () => (did("reply to a comment"), { kind: "done" }),
  resolveComment: async ({ resolved }) => (
    did(resolved ? "resolve a comment" : "reopen a comment"),
    { kind: "done" }
  ),
  deleteComment: async () => (did("delete a comment"), { kind: "done" }),
  clearComments: async () => (
    did("clear the resolved comments"),
    { kind: "done" }
  ),
  sayTo: async ({ words }) => (
    did(`say to a Tendy: ${words}`),
    { kind: "sent" }
  ),
  readLinks: async () => ({ kind: "read", links: [] }),
  readReport: async () => ({ kind: "read", report: KIT_REPORT }),
  readResources: async () => ({ kind: "read", resources: KIT_RESOURCES }),
  pressResource: async ({ label }) => (
    did(`press "${label}"`),
    { kind: "ran" }
  ),
  giveUpWorktree: async ({ owner }) => (
    did(`give up the worktree of ${owner}`),
    { kind: "done" }
  ),
  boardLayout: async () => ({ kind: "current", component: "board.garden" }),
  viewBoard: async () => ({ kind: "done" }),
  readArchive: async () => ({ kind: "read", lines: archivedFixture() }),
  restoreTendy: async ({ tendy }) => (
    did(`restore ${tendy}`),
    { kind: "done" }
  ),
  forgetTendy: async ({ tendy }) => (
    did(`delete ${tendy} forever`),
    { kind: "done" }
  ),
  readSettings: async ({ garden }) => ({
    kind: "read",
    listed: [...settingsFixture(garden), fallbacksFixture([])],
  }),
  changeSettings: async ({ garden, changes }) => (
    did(`change ${changes.map((one) => one.id).join(", ")} in ${garden}`),
    { kind: "done" }
  ),
});

const kitPresses = (did: (words: string) => void): Presses =>
  pressesOf((act) => did(actWords(act)), kitAnswers(did), seqIds());

const KIT_GARDENS: ReadonlyMap<string, TendyId> = new Map([
  ["Out", KIT_LINDEN],
  ["Path", KIT_LINDEN],
  ["Bar", KIT_LINDEN],
  ["Decision", KIT_LINDEN],
  ["Need", KIT_LINDEN],
  ["Page", KIT_WILLOW],
  ["Conversation", KIT_WILLOW],
  ["Proposals", TendyId.spelled("t-reed")],
  ["Asks", BACKYARD],
]);

export const kitHere = (part: string): TendyId =>
  KIT_GARDENS.get(part) ?? KIT_HERE;

const KIT_FRAME = { kind: "own", screen: "touch" } as const;

const KIT_OFFERS = { folders: KIT_FOLDERS, routes: KIT_ROUTES } as const;

const NOOP = (): void => {};

const KIT_DRAFTING: Drafting = {
  replies: new Map(),
  reply: NOOP,
  book: { drafts: [], unsent: new Map(), sends: new Map() },
  add: NOOP,
  reword: NOOP,
  remove: NOOP,
  keepUnsent: NOOP,
  keepAsDraft: NOOP,
  send: NOOP,
  sendDraft: NOOP,
  sendThese: NOOP,
  sendOn: NOOP,
  retry: NOOP,
};

const memoryStashes = (readFrom: () => Stashes): Stashes => {
  const held = new Map<string, string>();
  return (key) => ({
    read: () => (held.has(key) ? held.get(key)! : readFrom()(key).read()),
    write: (text) => void held.set(key, text),
  });
};

const initialShown = (): ReadonlySet<string> =>
  new Set(KIT.slice(0, INITIAL_SHOWN).map((part) => part.name));

const Samples = memo(function Samples({
  portsByPart,
  shown,
  heights,
  register,
}: {
  readonly portsByPart: ReadonlyMap<string, Ports>;
  readonly shown: ReadonlySet<string>;
  readonly heights: ReadonlyMap<string, HeldHeight>;
  readonly register: (name: string, element: HTMLElement | null) => void;
}) {
  return KIT.map((part) => (
    <Sample
      key={part.name}
      part={part}
      ports={portsByPart.get(part.name)!}
      shown={shown.has(part.name)}
      held={heights.get(part.name) ?? NO_HEIGHT}
      register={register}
    />
  ));
});

export function KitPage() {
  const [pressed, setPressed] = useState<string | null>(null);
  const dataOf = useMemo(() => {
    const made = new Map<() => Data, Data>();
    return (part: string): Data => {
      const make = kitDataOf(part);
      const known = made.get(make) ?? make();
      made.set(make, known);
      return known;
    };
  }, []);
  const presses = useMemo(
    () =>
      kitPresses((words) =>
        setPressed(`The last press did ${JSON.stringify(words)}.`),
      ),
    [],
  );
  const given = useWindowPorts();
  const wordsRef = useRef(given.words);
  wordsRef.current = given.words;
  const words = useMemo<Words>(
    () => ({
      open: (href) => wordsRef.current.open(href),
      copy: (text) => wordsRef.current.copy(text),
      file: (path) => wordsRef.current.file(path),
      notice: (notice) => wordsRef.current.notice(notice),
      tendies: NO_TENDY_REFS,
      machine: null,
    }),
    [],
  );
  const stored = useMemo(fakeStored, []);
  const stashesRef = useRef(given.stashes);
  stashesRef.current = given.stashes;
  const stashes = useMemo(() => memoryStashes(() => stashesRef.current), []);
  const comments = useMemo<Commenting>(
    () => ({
      drafting: KIT_DRAFTING,
      threads: [],
      waiting: [],
      whoOf: () => "",
      naming: NO_NAMING,
      now: FIXTURE_NOW,
      viewer: given.viewer,
      aim: null,
      aimAt: NOOP,
      spend: NOOP,
    }),
    [given.viewer],
  );
  const window = useMemo<WindowPorts>(
    () => ({
      platform: given.platform,
      granted: given.granted,
      timers: given.timers,
      words,
      comments,
      downloads: null,
      scroll: given.scroll,
      visibility: given.visibility,
      pages: KIT_PAGES,
      startNotes: given.startNotes,
      viewer: given.viewer,
      stashes,
      stored,
      face: given.face,
      stops: given.stops,
      shows: given.shows,
    }),
    [
      given.granted,
      given.timers,
      words,
      comments,
      given.scroll,
      given.visibility,
      given.startNotes,
      given.viewer,
      stashes,
      stored,
      given.face,
      given.stops,
      given.shows,
    ],
  );
  const listing = useFolds(null);
  const portsByPart = useMemo<ReadonlyMap<string, Ports>>(
    () =>
      new Map(
        KIT.map((part) => [
          part.name,
          {
            writer: "tend",
            window,
            live: {
              data: dataOf(part.name),
              now: FIXTURE_NOW,
              here: kitHere(part.name),
              inView: GARDEN_IN_VIEW,
            },
            presses,
            toTendy: (one) => setPressed(toldWords(part, one)),
            seats: KIT_SEATS,
            place: IN_THE_BOX,
            covered: NOTHING_COVERED,
            frame: KIT_FRAME,
            offers: KIT_OFFERS,
            listing,
            renaming: null,
            settings: NO_SETTINGS,
          },
        ]),
      ),
    [dataOf, window, presses, listing],
  );

  const scroller = useRef<HTMLDivElement | null>(null);
  const sections = useRef(new Map<string, HTMLElement>());
  const heights = useRef(new Map<string, HeldHeight>());
  const [shown, setShown] = useState<ReadonlySet<string>>(initialShown);
  const shownRef = useRef<ReadonlySet<string>>(shown);

  const register = useCallback((name: string, element: HTMLElement | null) => {
    if (element === null) sections.current.delete(name);
    else sections.current.set(name, element);
  }, []);

  useLayoutEffect(() => {
    const root = scroller.current;
    if (root === null) return;
    const { scroll } = window;
    const boxHeight = (
      section: Element,
      kind: "wide" | "narrow",
    ): number | null => {
      const box = section.querySelector<HTMLElement>(
        `[data-kit-box="${kind}"]`,
      );
      if (box === null) return null;
      const height = scroll.place(box).height;
      return height > 0 ? height : null;
    };
    const elements = KIT.flatMap((part) => {
      const element = sections.current.get(part.name);
      return element === undefined ? [] : [element];
    });
    return scroll.nearView(root, elements, OVERSCAN_PX, (entries) => {
      const next = new Set(shownRef.current);
      let changed = false;
      for (const entry of entries) {
        const name = (entry.element as HTMLElement).dataset.kitPart;
        if (name !== undefined && next.has(name) !== entry.shown) {
          if (!entry.shown) {
            const wide = boxHeight(entry.element, "wide");
            const narrow = boxHeight(entry.element, "narrow");
            const was = heights.current.get(name) ?? NO_HEIGHT;
            heights.current.set(name, {
              wide: wide ?? was.wide,
              narrow: narrow ?? was.narrow,
            });
          }
          if (entry.shown) next.add(name);
          else next.delete(name);
          changed = true;
        }
      }
      if (changed) {
        shownRef.current = next;
        setShown(next);
      }
    });
  }, [window.scroll]);

  return (
    <div
      ref={scroller}
      className="flex min-h-0 flex-1 flex-col overflow-y-auto"
    >
      <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-5 px-4 py-6">
        <header className="flex flex-col gap-1">
          <h1 className="m-0 text-page-heading font-semibold text-ink">
            The kit
          </h1>
          <p role="status" className="m-0 text-meta text-muted">
            {pressed ?? "Nothing pressed yet."}
          </p>
        </header>
        <Samples
          portsByPart={portsByPart}
          shown={shown}
          heights={heights.current}
          register={register}
        />
      </div>
    </div>
  );
}
