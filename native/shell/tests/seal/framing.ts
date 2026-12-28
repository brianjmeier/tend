import { createElement, type ReactNode } from "react";
import { NO_NAMING } from "../../../../apps/app/src/comments/naming";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

import { KIT } from "../../../../packages/kit/src/index";
import type { Call } from "../../../../packages/client/src/index";
import {
  formatOf,
  PAGE_CONTRACT,
} from "../../../../packages/protocol/src/index";
import { frameFor } from "../../../../apps/app/src/shipped/frame";
import {
  FIXTURE_NOW,
  HOME_DESCRIPTION,
  linkDownFixture,
} from "../../../../packages/view/src/fake";
import { answersOn } from "../../../../apps/app/src/answers";
import { pressesOf } from "../../../../apps/app/src/descriptions/acts";
import { NOTHING_COVERED } from "../../../../apps/app/src/descriptions/covered";
import {
  NO_SETTINGS,
  Surface,
  type Ports,
  type Pressed,
} from "../../../../apps/app/src/descriptions/description";
import {
  GARDEN_IN_VIEW,
  type Moment,
} from "../../../../apps/app/src/descriptions/live";
import type { Listing } from "../../../../apps/app/src/descriptions/listing";
import {
  IN_THE_WINDOW,
  type Place,
} from "../../../../apps/app/src/descriptions/place";
import { startNotes } from "../../../../apps/app/src/descriptions/starts";
import {
  windowOf,
  WindowGiven,
} from "../../../../apps/app/src/descriptions/window";
import type { Drafting } from "../../../../apps/app/src/comments/book";
import {
  KIT_HERE,
  KIT_SEATS,
} from "../../../../apps/app/src/kit-page/kit-page";
import { IN_THE_BOX } from "../../../../apps/app/src/kit-page/box";
import { WINDOW_REACH } from "../../../../apps/app/src/kit/offered";
import { pageBook, WHOLE_PAGES } from "../../../../apps/app/src/pages/book";
import {
  fileFraming,
  scriptedFraming,
  windowNonce,
  wordsFraming,
} from "../../../../apps/app/src/descriptions/region-kinds/framing";
import { browserClock } from "../../../../apps/app/src/browser-clock";
import {
  browserScroll,
  browserVisibility,
  roomOnScreen,
} from "../../../../apps/app/src/browser-window";
import { answered, fakeClient } from "../../../../packages/client/src/fake";
import type { FramedBody } from "../../../../apps/app/src/descriptions/region-kinds/page-frame";
import {
  CanvasShown,
  RENDERS,
} from "../../../../apps/app/src/descriptions/region-kinds/regions";
import { PressesIn } from "../../../../apps/app/src/descriptions/presses";
import {
  CallId,
  PageId,
  ProgramName as Program,
  RegionId,
  RoleId,
  TendyId,
  type LiveLine,
  type Subject,
  type ProgramWidget,
  type TendyHosting,
  type TranscriptRow,
} from "../../../../packages/protocol/src/index";
import { fixture } from "../../../../packages/view/src/fake";
import { seqIds } from "../../../../packages/world/src/seq-ids";
import {
  split,
  steppedFrom,
  type Leaf,
} from "../../../../apps/app/src/shell/layout";
import {
  Composer,
  FORKS_CLOSED,
  NO_CARRY_ON,
  type Route,
} from "../../../../apps/app/src/composer/composer";
import {
  NOT_FALLEN,
  type Fallen,
} from "../../../../apps/app/src/composer/fallen";
import {
  NO_PRINT_LINE,
  type PrintLine,
} from "../../../../apps/app/src/composer/print-line";
import {
  KEEPS_NO_SENDS,
  type FilePorts,
} from "../../../../apps/app/src/composer/attachments";
import { outboxOf } from "../../../../apps/app/src/conversation/outbox";
import type { VineLayer } from "../../../../apps/app/src/kit/usage-vine";
import {
  NOT_POINTING,
  NOTHING_HELD,
  Talk,
} from "../../../../apps/app/src/conversation/conversation";
import { stopsOf } from "../../../../apps/app/src/conversation/stop";
import { showsOf } from "../../../../apps/app/src/descriptions/shows";
import { ReachContext } from "../../../../apps/app/src/kit/offered";
import { TimersContext } from "../../../../apps/app/src/kit/timers";
import { NOWHERE } from "../../../../apps/app/src/shell/tabs";
import { WordsContext } from "../../../../apps/app/src/transcript/markdown";
import { ScrollContext } from "../../../../apps/app/src/transcript/scroll";
import { NO_TENDY_REFS } from "../../../../apps/app/src/transcript/tendy-refs";
import { VisibilityContext } from "../../../../apps/app/src/transcript/visibility";
import { CANVAS_IN_PX } from "../../../../apps/app/src/descriptions/parts/conversation/camera";
import { GardenShell } from "../../../../apps/app/src/shell/shell";
import { openingOf, useTabs } from "../../../../apps/app/src/shell/tabs";
import { fakeStored } from "../../../../apps/app/src/stored/fake";
import { IN_THE_GARDEN } from "../../../../apps/app/src/descriptions/place";
import type { Shown } from "../../../../apps/app/src/descriptions/seats";
import type { Face } from "../../../../apps/app/src/settings/appearance";
import { measureLaidOut } from "./laid";
import { foldedIfBubble } from "../../../../apps/app/test-support/bubbles";

const FILES: FilePorts = {
  pick: async () => [],
  read: async (file) => new Uint8Array(await file.arrayBuffer()),
  kept: KEEPS_NO_SENDS,
};

const timers = browserClock;

const NO_DAEMON = "The seal bed has no daemon.";

const noDaemon: Call = () => Promise.reject(new Error(NO_DAEMON));

const NO_DRAFTS: Drafting = {
  replies: new Map(),
  reply: () => {},
  book: { drafts: [], unsent: new Map(), sends: new Map() },
  add: () => {},
  reword: () => {},
  remove: () => {},
  keepUnsent: () => {},
  keepAsDraft: () => {},
  send: () => {},
  sendDraft: () => {},
  sendThese: () => {},
  sendOn: () => {},
  retry: () => {},
};

const kept = new Map<string, string>();

const WINDOW = windowOf({
  platform: "mac",
  granted: WINDOW_REACH,
  timers,
  outside: {
    open: () => {},
    copy: () => Promise.reject(new Error(NO_DAEMON)),
    file: async () => ({ kind: "refused", why: NO_DAEMON }),
  },
  notice: () => {},
  comments: {
    drafting: NO_DRAFTS,
    threads: [],
    waiting: [],
    whoOf: (hand) => hand.kind,
    naming: NO_NAMING,
    now: FIXTURE_NOW,
  },
  viewer: { timeZone: "UTC", locale: "en-US" },
  aims: { kind: "none" },
  downloads: null,
  scroll: browserScroll,
  visibility: browserVisibility,
  pages: pageBook(noDaemon, WHOLE_PAGES),
  startNotes: startNotes((key) => ({
    read: () => kept.get(key) ?? null,
    write: (text) => (kept.set(key, text), { kind: "written" }),
    clear: () => void kept.delete(key),
  })),
  stashes: (key) => ({
    read: () => kept.get(key) ?? foldedIfBubble(key),
    write: (text) => void kept.set(key, text),
  }),
  stored: fakeStored(),
  face: "light",
  stops: stopsOf(),
  shows: showsOf(),
});

const NO_FOLDS: Listing = { current: null, folds: new Map(), fold: () => {} };

const HOME: Moment = {
  data: linkDownFixture(),
  now: FIXTURE_NOW,
  here: KIT_HERE,
  inView: GARDEN_IN_VIEW,
};

const PRESSES = pressesOf(() => {}, answersOn(noDaemon), seqIds());

const portsIn = (place: Place, toTendy: (pressed: Pressed) => void): Ports => ({
  writer: "tend",
  window: WINDOW,
  live: HOME,
  presses: PRESSES,
  toTendy,
  seats: KIT_SEATS,
  place,
  covered: NOTHING_COVERED,
  frame: { kind: "own", screen: "touch" },
  listing: NO_FOLDS,
  renaming: null,
  settings: NO_SETTINGS,
});

const drawKit = (text: string) => {
  const holder = document.createElement("div");
  document.body.append(holder);
  const pressed: string[] = [];
  const root = createRoot(holder);
  flushSync(() =>
    root.render(
      createElement(Surface, {
        text,
        ports: portsIn(IN_THE_WINDOW, (one) => void pressed.push(one.what)),
      }),
    ),
  );
  holder.querySelector("button")?.click();
  return { holder, pressed };
};

const CONTROLS =
  'button, [role="menuitem"], [role="option"], [role="tab"], [role="radio"], [role="switch"], [role="checkbox"]';

const SQUEEZES = [360, 200] as const;

const PHONES = [380, 360, 200] as const;

const LONG = `${"Read every migration under db/migrations before you touch the charges table, and say which ones still read the legacy columns, ".repeat(5)}then run the one that drops them.`;

const ROUNDS = 400;

const nextTask = () =>
  new Promise<void>((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => resolve();
    channel.port2.postMessage(null);
  });

const drawnInto = (holder: HTMLElement, drawing: ReactNode) => {
  const root = createRoot(holder);
  flushSync(() => root.render(drawing));
  return root;
};

const saidBy = (element: HTMLElement): string =>
  JSON.stringify(
    (element.getAttribute("aria-label") ?? element.textContent ?? "").trim(),
  );

const cutControls = (box: HTMLElement, where: string): readonly string[] => {
  const edge = box.getBoundingClientRect();
  return [...box.querySelectorAll<HTMLElement>(CONTROLS)].flatMap((control) => {
    const rect = control.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return [];
    const text = document.createRange();
    text.selectNodeContents(control);
    const words = text.getBoundingClientRect();
    const worded = text.getClientRects().length > 0;
    const wider =
      control.scrollWidth > control.clientWidth + 1 ||
      (worded && (words.left < rect.left - 1 || words.right > rect.right + 1));
    const outside =
      worded && (words.left < edge.left - 1 || words.right > edge.right + 1);
    if (wider) return [`${where}: ${saidBy(control)} is wider than its box`];
    return outside
      ? [`${where}: ${saidBy(control)} reaches past its part's box`]
      : [];
  });
};

/** How many lines a preview in the list of conversations may stop after: what was said last, and what is asked. */
const PREVIEW_LINES = [2, 3] as const;

const wholePreview = (element: HTMLElement, clamp: number): boolean => {
  if (!element.matches("[data-talks] button [data-preview]")) return false;
  if (!PREVIEW_LINES.some((lines) => lines === clamp)) return false;
  const words = document.createRange();
  words.selectNodeContents(element);
  const lines = [...words.getClientRects()].reduce<readonly DOMRect[]>(
    (found, rect) =>
      rect.top >= (found.at(-1)?.bottom ?? -Infinity) - 1
        ? [...found, rect]
        : found,
    [],
  );
  const last = lines[clamp - 1];
  return (
    last !== undefined &&
    last.bottom <= element.getBoundingClientRect().bottom + 1
  );
};

const passesSides = (rect: DOMRect, edge: DOMRect): boolean =>
  rect.width > 1 && (rect.left < edge.left - 1 || rect.right > edge.right + 1);

const drawnPast = (holder: HTMLElement, edge: DOMRect): boolean =>
  [...holder.childNodes].some((node) => {
    if (node instanceof HTMLElement)
      return (
        (!node.matches("[data-placed-layer]") &&
          passesSides(node.getBoundingClientRect(), edge)) ||
        (getComputedStyle(node).overflowX === "visible" &&
          drawnPast(node, edge))
      );
    const drawn = document.createRange();
    drawn.selectNode(node);
    return [...drawn.getClientRects()].some((rect) => passesSides(rect, edge));
  });

/** A board's column is as wide as its pane wherever the camera stands, so its pane is judged by what the column holds. */
const cutAcross = (element: HTMLElement): boolean => {
  const column = element.querySelector<HTMLElement>(
    ":scope > [data-board-column]",
  );
  return column === null
    ? element.scrollWidth > element.clientWidth + 1
    : drawnPast(column, element.getBoundingClientRect());
};

const cutShort = (box: HTMLElement, where: string): readonly string[] =>
  [...box.querySelectorAll<HTMLElement>("*")].flatMap((element) => {
    const style = getComputedStyle(element);
    const ellipsis =
      style.textOverflow === "ellipsis" &&
      element.scrollWidth > element.clientWidth + 1;
    const clamp =
      style.webkitLineClamp !== "none" &&
      style.webkitLineClamp !== "" &&
      element.scrollHeight > element.clientHeight + 1 &&
      !wholePreview(element, Number(style.webkitLineClamp));
    const clipped =
      (style.overflowX === "hidden" || style.overflowX === "clip") &&
      cutAcross(element) &&
      (element.textContent ?? "").trim() !== "";
    if (!(ellipsis || clamp || clipped)) return [];
    const unseen = element.getBoundingClientRect().width <= 1;
    return !unseen ? [`${where}: ${saidBy(element)} is cut short`] : [];
  });

const previewChecks = (holder: HTMLElement): readonly string[] => {
  const talks = document.createElement("div");
  talks.dataset.talks = "";
  const button = document.createElement("button");
  const preview = document.createElement("span");
  preview.dataset.preview = "";
  preview.style.width = "180px";
  button.append(preview);
  talks.append(button);
  holder.append(talks);
  const found: string[] = [];
  for (const lines of PREVIEW_LINES)
    for (const said of ["Draft", "mixed direction"]) {
      const kind = `${said}, ${lines} lines`;
      preview.className = `text-ui ${lines === 2 ? "line-clamp-2" : "line-clamp-3"}`;
      const draft = document.createElement("span");
      draft.textContent = "Draft: ";
      preview.replaceChildren(
        said === "Draft" ? draft : "bed שלום pond ",
        LONG,
      );
      const cut = () => cutShort(button, kind).length > 0;
      if (cut()) found.push(`${kind}: a whole preview was reported cut`);
      preview.style.maxHeight = `${lines - 1}lh`;
      if (!cut()) found.push(`${kind}: a preview short of a line passed`);
      preview.style.maxHeight = "";
      preview.style.whiteSpace = "nowrap";
      if (!cut()) found.push(`${kind}: horizontal overflow passed`);
      preview.style.whiteSpace = "";
    }
  return found;
};

const settled = async (left: number, done: () => boolean): Promise<boolean> => {
  if (done()) return true;
  if (left === 0) return false;
  await nextTask();
  return settled(left - 1, done);
};

const tipWhole = async (): Promise<string | null> => {
  const holder = document.createElement("div");
  holder.style.cssText = "position: fixed; right: 0; bottom: 0";
  document.body.append(holder);
  drawnInto(
    holder,
    createElement(Surface, {
      text: `root = Stack("row", [Press("Run it", "play", @Do("${LONG}"))])`,
      ports: portsIn(IN_THE_WINDOW, () => {}),
    }),
  );
  holder.querySelector("button")?.focus();
  const tipOf = (): HTMLElement | null => {
    const tip = document.querySelector<HTMLElement>('[role="tooltip"]');
    return tip !== null && tip.getBoundingClientRect().width > 0 ? tip : null;
  };
  if (!(await settled(ROUNDS, () => tipOf() !== null)))
    return "focusing a press with a long sentence showed no tooltip";
  const tip = tipOf()!;
  await nextTask();
  const rect = tip.getBoundingClientRect();
  const onScreen =
    rect.left >= 0 &&
    rect.top >= 0 &&
    rect.right <= innerWidth &&
    rect.bottom <= innerHeight;
  const whole =
    tip.textContent === LONG &&
    tip.scrollWidth <= tip.clientWidth + 1 &&
    tip.scrollHeight <= tip.clientHeight + 1;
  return onScreen && whole
    ? null
    : `the tooltip of a ${LONG.length}-character sentence sat at ${Math.round(rect.left)},${Math.round(rect.top)} to ${Math.round(rect.right)},${Math.round(rect.bottom)} in a ${innerWidth}x${innerHeight} window${whole ? "" : ", and its words were cut"}`;
};

const boardChecks = (holder: HTMLElement): readonly string[] => {
  const box = document.createElement("div");
  const pane = document.createElement("div");
  pane.style.cssText =
    "position: relative; width: 300px; height: 100px; overflow: clip";
  const column = document.createElement("div");
  column.dataset.boardColumn = "";
  column.style.cssText = "position: absolute; left: 0; top: 0; width: 300px";
  const layer = document.createElement("div");
  layer.dataset.placedLayer = "";
  layer.style.cssText = "position: absolute; left: 0; right: 0; top: 0";
  const room = document.createElement("div");
  room.style.width = "100px";
  const line = document.createElement("div");
  line.style.whiteSpace = "nowrap";
  room.append(line);
  column.append(room, layer);
  pane.append(column);
  box.append(pane);
  holder.append(box);
  const cutAt = (x: number, said: string, overflow: string): boolean => {
    column.style.transform = `translate(${x}px, 0)`;
    line.textContent = said;
    room.style.overflowX = overflow;
    return cutShort(box, "a board").length > 0;
  };
  const found = [
    ...(cutAt(100, "Moss", "visible")
      ? ["a centred board with every line in sight was reported cut"]
      : []),
    ...(cutAt(100, LONG, "auto")
      ? ["a line that scrolls in its own card was reported cut by the board"]
      : []),
    ...(cutAt(100, LONG, "visible")
      ? []
      : ["a line cut by the board's right side passed"]),
    ...(cutAt(-20, "Moss", "visible")
      ? []
      : ["a line cut by the board's left side passed"]),
  ];
  box.remove();
  return found;
};

const HOME_WIDTHS = [
  { window: 1440, body: 1186 },
  { window: 380, body: 380 },
] as const;

const spilled = (box: HTMLElement, where: string): readonly string[] =>
  [...box.querySelectorAll<HTMLElement>('[role="tree"]')].flatMap((tree) => {
    const lines = [...tree.querySelectorAll<HTMLElement>('[role="treeitem"]')];
    const outside = lines.flatMap((line) => {
      const edge = line.getBoundingClientRect();
      return [...line.querySelectorAll<HTMLElement>("[data-said]")]
        .filter((words) => {
          const rect = words.getBoundingClientRect();
          return rect.top < edge.top - 0.5 || rect.bottom > edge.bottom + 0.5;
        })
        .map(
          (words) =>
            `${where}: the words ${saidBy(words)} spill out of their line`,
        );
    });
    const over = lines
      .slice(1)
      .flatMap((line, at) =>
        lines[at]!.getBoundingClientRect().bottom >
        line.getBoundingClientRect().top + 0.5
          ? [`${where}: ${saidBy(lines[at]!)} overlaps ${saidBy(line)}`]
          : [],
      );
    return [...outside, ...over];
  });

const LONGEST_ROUTE: Route = {
  program: "claude-code",
  credential: { kind: "home", name: "team-seat" },
  model: "litellm/anthropic/us/Claude Opus 5 us-east-1 (bedrock)",
  modelShown: "Claude Opus 5 us-east-1 (bedrock)",
  effort: "high",
  ran: null,
  kind: "claude-code",
};

const FELL_BACK: Fallen = {
  waiting: { program: "Claude Code", account: "team-seat", back: "16:30" },
  stuck: null,
  moved: { kind: "still" },
};

const CONTEXT_USED: VineLayer = {
  label: "Context",
  short: "Context",
  share: 0.04,
  value: "4%",
  tone: "calm",
  note: "8.1k of 200k tokens",
};

const WEEK_LEFT: VineLayer = {
  label: "Weekly limit",
  short: "Week",
  share: 0.18,
  value: "18% left",
  tone: "near",
  note: "resets Sat 8:00",
};

const PRINTED: PrintLine = {
  facts: [
    { words: "$0.04", whenNarrow: "stays" },
    { words: "125 tok/s", whenNarrow: "hides" },
  ],
  vines: [
    {
      kind: "context",
      title: null,
      lead: CONTEXT_USED,
      layers: [CONTEXT_USED],
    },
    {
      kind: "usage",
      title: "Claude Code · team-seat",
      lead: WEEK_LEFT,
      layers: [
        WEEK_LEFT,
        {
          label: "5h limit",
          short: "5h",
          share: 0.7,
          value: "70% left",
          tone: "calm",
          note: "resets 16:30",
        },
      ],
    },
  ],
};

const composing = (route: Route, fallen: Fallen, printLine: PrintLine) =>
  createElement(
    ScrollContext.Provider,
    { value: browserScroll },
    createElement(
      TimersContext.Provider,
      { value: timers },
      createElement(Composer, {
        shared: null,
        platform: "mac",
        placeholder: "Message…",
        to: null,
        draft: "",
        onDraft: () => {},
        working: false,
        route: { kind: "chosen", route },
        fallen,
        routing: { open: false, drops: (press) => press, pick: () => {} },
        routeRefusal: null,
        stop: { kind: "none" },
        carryOn: NO_CARRY_ON,
        commands: { tend: [], program: [], foot: null },
        tendies: [],
        own: "t-own",
        onSend: () => {},
        onBox: () => false,
        stash: [],
        onRestore: () => {},
        onDiscard: () => {},
        onStop: null,
        files: [],
        onAttach: () => {},
        onFiles: () => {},
        onRemove: () => {},
        cards: [],
        onPutBack: () => {},
        printLine,
        forks: FORKS_CLOSED,
        garden: { name: "Moss", escStops: true },
        talk: null,
      }),
    ),
  );

const STAND_IN_ROUTE: Route = {
  program: "pi-stand-in",
  credential: null,
  model: "plain",
  modelShown: "plain",
  effort: null,
  ran: null,
  kind: "pi",
};

const NARROW_COMPOSERS = [348, 240] as const;

const narrowComposer = (width: number): string =>
  `the composer at ${width} px, running on pi-stand-in · plain`;

const TALKED: readonly TranscriptRow[] = Array.from(
  { length: 40 },
  (_, n): TranscriptRow =>
    n % 2 === 0
      ? {
          kind: "person",
          words: `Message ${n}: tidy the shelf and say what you moved.`,
          id: null,
          files: [],
          pointed: [],
          how: { kind: "typed", from: "here" },
        }
      : {
          kind: "agent",
          words: `I moved the jars on row ${n} to the left, dusted the shelf and put the labels back in their order.`,
          ended: { kind: "whole" },
        },
);

type Crowd = "nothing" | "three asks" | "three asks, review notes and widgets";

const TALKS: readonly { readonly window: number; readonly above: Crowd }[] = [
  { window: 600, above: "nothing" },
  { window: 720, above: "nothing" },
  { window: 900, above: "nothing" },
  { window: 600, above: "three asks" },
  { window: 600, above: "three asks, review notes and widgets" },
];

const PANEL_TALLEST = 640;

const NOTED = Array.from({ length: 6 }, (_, n) => ({
  on: { kind: "line" as const, file: `shelf/row-${n}.ts`, anchor: null },
  quote: `const jars = ${n}`,
  note: `Say why row ${n} keeps its jars on the left.`,
}));

const WIDGETED: readonly ProgramWidget[] = Array.from(
  { length: 3 },
  (_, n) => ({
    key: `w-${n}`,
    placement: "above",
    lines: Array.from(
      { length: 6 },
      (_, line) => `Shelf ${n}, line ${line}: dusted and labelled.`,
    ),
  }),
);

const talking = (key: string, above: Crowd, transcript: "shown" | "hidden") => {
  const given = fixture();
  const tendy = given.tendies[0]!;
  const data =
    above === "nothing"
      ? given
      : {
          ...given,
          asks: [0, 1, 2].map((n) => ({
            ...given.asks[0]!,
            id: CallId.spelled(`ask-seal-${n}`),
            from: tendy.id,
          })),
        };
  const crowded = above === "three asks, review notes and widgets";
  const stand: LiveLine = {
    kind: "stand",
    epoch: "e-seal",
    n: TALKED.length,
    page: {
      rows: TALKED.map((row, n) => ({
        n,
        at: "2026-11-11T11:30:00.000Z",
        row,
      })),
      older: null,
      newer: null,
    },
    open: [],
    queued: [],
  };
  const hosting: TendyHosting = {
    displayName: tendy.name,
    alive: true,
    role: RoleId.spelled("builder"),
    pinned: null,
    ladders: [],
    steps: [],
    worktree: false,
    facts: [],
    limit: null,
    usage: [],
    runsOn: {
      program: Program.spelled(LONGEST_ROUTE.program),
      credential: null,
      model: LONGEST_ROUTE.model,
      modelShown: LONGEST_ROUTE.model,
      effort: LONGEST_ROUTE.effort,
    },
    programs: [
      {
        name: Program.spelled(LONGEST_ROUTE.program),
        kind: "claude-code",
        shown: "Claude Code",
      },
    ],
    can: { steer: false, compact: true },
    commands: [],
    widgets: crowded ? WIDGETED : [],
    continues: false,
  };
  const client = fakeClient({
    live: [stand],
    reachable: true,
    script: { "tendies.hosting": () => answered(hosting) },
    stream: [],
  });
  const talk = createElement(Talk, {
    key,
    sighting: null,
    lostKeyboard: false,
    pointing: NOT_POINTING,
    platform: "mac",
    asked: "shown",
    transcript,
    client,
    ids: seqIds(),
    data,
    tendy,
    now: FIXTURE_NOW,
    viewer: { timeZone: "UTC", locale: "en-US" },
    outside: {
      open: () => {},
      copy: async () => {},
      file: async () => ({ kind: "opened" as const }),
    },
    leaves: { random: () => 0, still: () => true },
    notice: () => {},
    held: crowded ? { ...NOTHING_HELD, notes: NOTED } : NOTHING_HELD,
    onHeld: () => {},
    onSettings: () => {},
    stashAt: NOWHERE,
    outbox: outboxOf({
      call: client.call,
      timers: browserClock,
      stashes: () => NOWHERE,
      from: "window",
      files: FILES,
      phone: null,
    }),
    readingAt: NOWHERE,
    boxes: { hold: () => () => {} },
    stops: stopsOf(),
    onAct: () => {},
    files: FILES,
  });
  return createElement(
    WordsContext.Provider,
    {
      value: {
        open: () => {},
        copy: async () => {},
        file: async () => ({ kind: "opened" as const }),
        notice: () => {},
        tendies: NO_TENDY_REFS,
        machine: null,
      },
    },
    createElement(
      ReachContext.Provider,
      { value: WINDOW_REACH },
      createElement(
        TimersContext.Provider,
        { value: timers },
        createElement(
          ScrollContext.Provider,
          { value: browserScroll },
          createElement(
            VisibilityContext.Provider,
            { value: browserVisibility },
            talk,
          ),
        ),
      ),
    ),
  );
};

const talksWhole = async (): Promise<readonly string[]> => {
  const holder = document.createElement("div");
  holder.style.cssText =
    "position: absolute; left: 0; top: 0; display: flex; flex-direction: column; gap: 24px";
  document.body.append(holder);
  drawnInto(
    holder,
    TALKS.map(({ window, above }) =>
      createElement(
        "div",
        {
          key: `${window} ${above}`,
          "data-talk-box": `the bubble in a ${window} px tall window with ${above} above the composer`,
          "data-crowd": above,
          style: {
            display: "flex",
            flexDirection: "column",
            width: "640px",
            maxHeight: `${Math.min(window * 0.7, PANEL_TALLEST)}px`,
          },
        },
        createElement(
          "div",
          {
            style: {
              display: "flex",
              flexDirection: "column",
              flex: "1 1 0%",
              minHeight: 0,
              overflow: "hidden",
            },
          },
          talking(`${window} ${above}`, above, "shown"),
        ),
      ),
    ),
  );
  const boxes = [...holder.querySelectorAll<HTMLElement>("[data-talk-box]")];
  const drawn = await settled(ROUNDS, () =>
    boxes.every(
      (box) =>
        box.querySelector("[data-composer]") !== null &&
        box.querySelectorAll("[data-entry-key]").length === TALKED.length &&
        (box.dataset.crowd !== "three asks, review notes and widgets" ||
          box.querySelector('[data-widget-placement="above"]') !== null),
    ),
  );
  const found = drawn
    ? boxes.flatMap((box) => {
        const edge = box.getBoundingClientRect();
        const composer = box
          .querySelector<HTMLElement>("[data-composer]")!
          .getBoundingClientRect();
        const log = box
          .querySelector<HTMLElement>('[role="log"]')!
          .getBoundingClientRect();
        const whole =
          composer.top >= edge.top - 0.5 && composer.bottom <= edge.bottom + 0.5
            ? []
            : [
                `${box.dataset.talkBox}: the composer runs from ${Math.round(composer.top - edge.top)} to ${Math.round(composer.bottom - edge.top)} px in a bubble ${Math.round(edge.height)} px tall`,
              ];
        const above = composer.top - log.bottom;
        return above <= edge.height / 2 + 0.5
          ? whole
          : [
              ...whole,
              `${box.dataset.talkBox}: what sits above the composer takes ${Math.round(above)} px of a bubble ${Math.round(edge.height)} px tall, and the conversation ${Math.round(log.height)} px`,
            ];
      })
    : ["the bubbles never drew their conversation"];
  holder.remove();
  return found;
};

const FONTS_MS = 5_000;

const FACES = ["Geist", "Caveat"] as const;

const fontsLoaded = async (): Promise<readonly string[]> => {
  const late = await Promise.race([
    Promise.all(
      FACES.map((face) => document.fonts.load(`16px "${face}"`)),
    ).then(() => null),
    new Promise<"late">((resolve) =>
      timers.setTimeout(() => resolve("late"), FONTS_MS),
    ),
  ]);
  const unloaded = [...document.fonts]
    .filter((face) => face.status !== "loaded")
    .map((face) => face.family);
  return late === null && unloaded.length === 0
    ? []
    : [
        `the app's fonts had not loaded after ${FONTS_MS / 1000} s: ${unloaded.join(", ") || "every face reads loaded, yet the load had not answered"}`,
      ];
};

const fontsSettled = async (where: string): Promise<readonly string[]> => {
  const settledIn = await Promise.race([
    document.fonts.ready.then(() => "ready" as const),
    new Promise<"late">((resolve) =>
      timers.setTimeout(() => resolve("late"), FONTS_MS),
    ),
  ]);
  return settledIn === "ready"
    ? []
    : [
        `${where}: the page's fonts were still loading after ${FONTS_MS / 1000} s, so it was measured before them`,
      ];
};

const measureKit = async () => {
  const holder = document.createElement("div");
  holder.style.cssText =
    "position: absolute; left: 0; top: 0; display: flex; flex-direction: column; gap: 24px";
  document.body.append(holder);
  const boxes = [
    ...KIT.flatMap((part) =>
      SQUEEZES.map((width) => ({
        where: `${part.name} at ${width} px`,
        width,
        height: "auto",
        text: part.sample.text,
      })),
    ),
    ...PHONES.map((width) => ({
      where: `the frame at ${width} px`,
      width,
      height: "820px",
      text: frameFor(WINDOW_REACH.offered, true),
    })),
  ];
  const boxed = portsIn(IN_THE_BOX, () => {});
  const home: Ports = { ...boxed, writer: "garden" };
  drawnInto(holder, [
    ...boxes.map((box) =>
      createElement(
        "div",
        {
          key: box.where,
          "data-box": box.where,
          style: { width: `${box.width}px`, height: box.height },
        },
        createElement(Surface, { text: box.text, ports: boxed }),
      ),
    ),
    createElement(
      "div",
      {
        key: "composer",
        "data-box":
          "the composer at 320 px, running on the longest program the fixtures name",
        style: { width: "320px" },
      },
      composing(LONGEST_ROUTE, FELL_BACK, PRINTED),
    ),
    ...NARROW_COMPOSERS.map((width) =>
      createElement(
        "div",
        {
          key: `narrow composer ${width}`,
          "data-box": narrowComposer(width),
          style: { width: `${width}px` },
        },
        composing(STAND_IN_ROUTE, NOT_FALLEN, NO_PRINT_LINE),
      ),
    ),
    ...HOME_WIDTHS.map(({ window, body }) =>
      createElement(
        "div",
        {
          key: window,
          "data-box": `Home's description in a ${window} px window`,
          style: { width: `${body}px` },
        },
        createElement(Surface, { text: HOME_DESCRIPTION, ports: home }),
      ),
    ),
  ]);
  const late = await fontsSettled("the kit's samples");
  await nextTask();
  const drawn = [...holder.querySelectorAll<HTMLElement>("[data-box]")];
  const cut = drawn.flatMap((box) => [
    ...cutControls(box, box.dataset.box ?? ""),
    ...cutShort(box, box.dataset.box ?? ""),
    ...spilled(box, box.dataset.box ?? ""),
  ]);
  const controls = drawn.reduce(
    (count, box) => count + box.querySelectorAll(CONTROLS).length,
    0,
  );
  cut.push(...previewChecks(holder), ...boardChecks(holder));
  const problems = holder.querySelectorAll("[data-problems]").length;
  holder.remove();
  return {
    samples: drawn.length,
    controls,
    problems,
    late,
    cut: [...cut, ...(await talksWhole())],
    tip: await tipWhole(),
  };
};

const SAID_IN: Readonly<Record<Subject["kind"], string | null>> = {
  settings: "What can be set",
  archive: "What ended",
  health: "How each machine is",
  kit: "Every part of the kit",
  terminal: null,
  home: null,
  tendy: null,
};

const ONE_PANE = openingOf([{ kind: "settings" }, { kind: "kit" }], {
  kind: "kit",
});

const SPLIT_OPEN = split(ONE_PANE.start, "right", {
  width: 1600,
  height: 1000,
});

const PANE_OPENING = {
  ...ONE_PANE,
  start: SPLIT_OPEN.kind === "split" ? SPLIT_OPEN.workspace : ONE_PANE.start,
};

const SEALED_STEP = (leaf: Leaf, delta: -1 | 1): Subject | null =>
  steppedFrom(leaf, delta, () => true, "nothing")?.entry ?? null;

function PanedShell() {
  const held = useTabs(
    PANE_OPENING,
    () => null,
    KIT_HERE,
    true,
    "panes",
    WINDOW_REACH.offered,
  );
  return createElement(GardenShell, {
    layout: "panes",
    held,
    drawnOf: (tab) => SAID_IN[tab.kind],
    presses: PRESSES,
    ended: (_tendy, gone) => gone,
    onWindow: () => {},
    onNotice: () => {},
    stepOf: SEALED_STEP,
    onCommand: () => {},
    steps: "in each pane",
  });
}

const inside = (rect: DOMRect, edge: DOMRect): boolean =>
  rect.left >= edge.left - 1 &&
  rect.right <= edge.right + 1 &&
  rect.top >= edge.top - 1 &&
  rect.bottom <= edge.bottom + 1;

const stripsIn = (holder: HTMLElement, where: string): readonly string[] =>
  [...holder.querySelectorAll<HTMLElement>("[data-pane]")].flatMap((pane) => {
    const strip = pane.querySelector<HTMLElement>("[data-pane-strip]");
    const tablist = strip?.querySelector<HTMLElement>('[role="tablist"]');
    if (
      strip === null ||
      strip === undefined ||
      tablist === null ||
      tablist === undefined
    )
      return [`${where}: a pane drew no strip of tabs`];
    const paneBox = pane.getBoundingClientRect();
    const listBox = tablist.getBoundingClientRect();
    const scrolls = tablist.scrollWidth > tablist.clientWidth + 1;
    const tabs = [...tablist.querySelectorAll<HTMLElement>('[role="tab"]')];
    const shownWhole = scrolls
      ? tabs.filter((tab) => tab.getAttribute("aria-selected") === "true")
      : tabs;
    const presses = [...strip.querySelectorAll<HTMLElement>("button")].filter(
      (press) => !tablist.contains(press),
    );
    const beside = presses.filter(
      (press) => press.closest("[data-pane-more]") === null,
    );
    const outside = [tablist, ...presses]
      .filter((one) => !inside(one.getBoundingClientRect(), paneBox))
      .map(
        (one) =>
          `${where}: ${saidBy(one)} lies at ${roundedBox(one.getBoundingClientRect())}, outside its pane at ${roundedBox(paneBox)}`,
      );
    const cut = shownWhole
      .filter((tab) => !inside(tab.getBoundingClientRect(), listBox))
      .map(
        (tab) =>
          `${where}: the ${scrolls ? "selected tab" : "tab"} ${saidBy(tab)} at ${roundedBox(tab.getBoundingClientRect())} is cut by the tabs' edge at ${roundedBox(listBox)}`,
      );
    const above = presses
      .filter(
        (press) => press.getBoundingClientRect().bottom <= listBox.top + 1,
      )
      .map((press) => `${where}: ${saidBy(press)} sits above the tabs`);
    const crowded =
      scrolls &&
      beside.some(
        (press) => press.getBoundingClientRect().top < listBox.bottom - 1,
      )
        ? [
            `${where}: the tabs scroll while the pane's presses still stand on their row`,
          ]
        : [];
    return [...outside, ...cut, ...above, ...crowded];
  });

const resizeReported = (element: HTMLElement): Promise<void> =>
  new Promise((resolve) => {
    const observer = new ResizeObserver(() => {
      observer.disconnect();
      resolve();
    });
    observer.observe(element);
  });

const measurePanes = async () => {
  const holder = document.createElement("div");
  holder.style.cssText =
    "position: absolute; left: 0; top: 0; width: 1440px; height: 600px; display: flex";
  document.body.append(holder);
  const root = drawnInto(
    holder,
    createElement(WindowGiven, {
      window: WINDOW,
      children: createElement(PanedShell),
    }),
  );
  const late = await fontsSettled("two panes");
  await nextTask();
  const panes = holder.querySelectorAll("[data-pane]").length;
  const wide = stripsIn(holder, "two panes in a 1440 px window");
  holder.style.width = "840px";
  await resizeReported(holder);
  await nextTask();
  const narrow = stripsIn(holder, "two 420 px panes");
  root.unmount();
  holder.remove();
  return {
    panes,
    late,
    cut:
      panes === 2
        ? [...wide, ...narrow]
        : [`the split opening drew ${panes} panes, not two`],
  };
};

const FAR_PRESS = "Water the far bed";

const FAR_DOWN = `root = Stack("stack", [Conversation("Talk", [${Array.from({ length: 60 }, (_, n) => `Title("Bed ${n}")`).join(", ")}, Press("${FAR_PRESS}", "play", @Do("water"))])])`;

const measureBoardSettles = async (): Promise<readonly string[]> => {
  const below = window.screen.availHeight * 2;
  const holder = document.createElement("div");
  holder.style.cssText =
    "position: absolute; left: 0; top: 0; width: 640px; display: flex; flex-direction: column";
  const scroller = document.createElement("div");
  scroller.style.cssText = "flex: 1 1 0%; overflow-y: auto";
  holder.append(scroller);
  document.body.append(holder);
  const sample = KIT.find((part) => part.name === "Conversation")!.sample.text;
  const root = drawnInto(scroller, [
    createElement(Surface, {
      key: "sample",
      text: sample,
      ports: portsIn(IN_THE_WINDOW, () => {}),
    }),
    createElement("div", { key: "below", style: { height: `${below}px` } }),
  ]);
  const measured = await settled(
    ROUNDS,
    () =>
      (scroller.querySelector<HTMLElement>("[data-conversation]")?.style
        .height ?? "") !== "",
  );
  const board = scroller.querySelector<HTMLElement>("[data-conversation]");
  const height = Math.round(board?.getBoundingClientRect().height ?? 0);
  root.unmount();
  holder.remove();
  if (board === null || !measured)
    return [
      "the Conversation sample drew no board that took its height from the room under it",
    ];
  return height <= window.screen.availHeight
    ? []
    : [
        `with ${below} px drawn below it, the board in a parent with no height is ${height} px tall, taller than the screen's ${window.screen.availHeight} px`,
      ];
};

const IN_LINE =
  'root = Stack("stack", [Conversation("Talk", [Card([Title("Rate limiter")]), Tendies("Working here"), Region("asks"), Region("plan")])])';

const IN_LINE_PX = [1440, 900] as const;

const cardsOutOfLine = async (wide: number): Promise<readonly string[]> => {
  const holder = document.createElement("div");
  holder.style.cssText = `position: absolute; left: 0; top: 0; width: ${wide}px; height: 1000px; display: flex; flex-direction: column`;
  document.body.append(holder);
  const root = drawnInto(
    holder,
    createElement(Surface, {
      text: IN_LINE,
      ports: portsIn(IN_THE_WINDOW, () => {}),
    }),
  );
  await fontsSettled("the cards in line with the Tendies");
  await settled(
    ROUNDS,
    () => holder.querySelector("[data-board-column] [data-tendies]") !== null,
  );
  await nextTask();
  const column = holder.querySelector<HTMLElement>("[data-board-column]");
  const parts = [
    ...(column?.querySelectorAll<HTMLElement>(
      "[data-card], [data-drawing-card], [data-tendies], [data-tendies-more]",
    ) ?? []),
  ].filter(
    (part) =>
      part.parentElement?.closest(
        "[data-card], [data-drawing-card], [data-tendies], [data-tendies-more]",
      ) === null,
  );
  const found = ((): readonly string[] => {
    if (
      column === null ||
      !parts.some((part) => part.hasAttribute("data-tendies"))
    )
      return [`in a ${wide} px pane the board drew no column with Tendies`];
    const edge = column.getBoundingClientRect();
    const boxes = parts
      .map((part) => ({
        said: saidBy(part).slice(0, 40),
        box: part.getBoundingClientRect(),
      }))
      .sort((one, other) => one.box.top - other.box.top);
    const aside = boxes
      .filter((one) => one.box.left > edge.left + 0.5)
      .map(
        (one) =>
          `in a ${wide} px pane ${one.said} starts ${Math.round(one.box.left - edge.left)} px in from the column's left edge`,
      );
    const beside = boxes
      .slice(1)
      .flatMap((one, at) =>
        one.box.top < boxes[at]!.box.bottom - 0.5
          ? [
              `in a ${wide} px pane ${one.said} stands beside ${boxes[at]!.said} rather than below it`,
            ]
          : [],
      );
    return [...aside, ...beside];
  })();
  root.unmount();
  holder.remove();
  return found;
};

const measureCardsInLine = async (): Promise<readonly string[]> => {
  const found: string[] = [];
  for (const wide of IN_LINE_PX) found.push(...(await cardsOutOfLine(wide)));
  return found;
};

const HEADS = [
  'root = Stack("stack", [Head([Strips()])])',
  'root = Stack("stack", [Head([Open("Settings", "settings", "settings")])])',
] as const;

const HEAD_WIDTHS = [360, 320] as const;

type Placed = { readonly element: HTMLElement; readonly rect: DOMRect };

const rowsOf = (placed: readonly Placed[]): readonly (readonly Placed[])[] =>
  [...placed]
    .sort((one, other) => one.rect.top - other.rect.top)
    .reduce<Placed[][]>((rows, one) => {
      const last = rows.at(-1);
      if (
        last !== undefined &&
        one.rect.top < Math.max(...last.map((each) => each.rect.bottom)) - 2
      )
        last.push(one);
      else rows.push([one]);
      return rows;
    }, []);

const headRows = (box: HTMLElement, where: string): readonly string[] => {
  const strip = box.querySelector<HTMLElement>("[data-garden-strip]");
  if (strip === null) return [`${where}: the head drew no strip`];
  const edge = strip.getBoundingClientRect();
  const placed = [...strip.querySelectorAll<HTMLElement>("*")]
    .filter(
      (element) =>
        element.tagName === "H1" ||
        element.tagName === "BUTTON" ||
        (element.childElementCount === 0 &&
          (element.textContent ?? "").trim() !== ""),
    )
    .map((element) => ({ element, rect: element.getBoundingClientRect() }))
    .filter((one) => one.rect.width > 1 && one.rect.height > 1);
  const rows = rowsOf(placed);
  const many =
    rows.length <= 2
      ? []
      : [
          `${where}: the head lies on ${rows.length} rows: ${rows.map((row) => row.map((one) => saidBy(one.element)).join(" ")).join(" / ")}`,
        ];
  const name = rows[0]?.some((one) => one.element.tagName === "H1")
    ? []
    : [`${where}: the garden's name is not on the head's first row`];
  const pushed = rows
    .slice(1)
    .filter(
      (row) => Math.min(...row.map((one) => one.rect.left)) > edge.left + 8,
    )
    .map(
      (row) =>
        `${where}: the row ${row.map((one) => saidBy(one.element)).join(" ")} starts ${Math.round(Math.min(...row.map((one) => one.rect.left)) - edge.left)} px from the head's left edge`,
    );
  return [...many, ...name, ...pushed];
};

const measureHeadNarrow = async (): Promise<readonly string[]> => {
  const holder = document.createElement("div");
  holder.style.cssText =
    "position: absolute; left: 0; top: 0; display: flex; flex-direction: column; gap: 24px";
  document.body.append(holder);
  const boxes = HEADS.flatMap((text) =>
    HEAD_WIDTHS.map((width) => ({
      text,
      width,
      where: `${text} at ${width} px`,
    })),
  );
  const root = drawnInto(
    holder,
    boxes.map((box) =>
      createElement(
        "div",
        {
          key: box.where,
          "data-box": box.where,
          style: { width: `${box.width}px` },
        },
        createElement(Surface, {
          text: box.text,
          ports: portsIn(IN_THE_BOX, () => {}),
        }),
      ),
    ),
  );
  await fontsSettled("the narrow heads");
  await nextTask();
  const found = [...holder.querySelectorAll<HTMLElement>("[data-box]")].flatMap(
    (box) => headRows(box, box.dataset.box ?? ""),
  );
  root.unmount();
  holder.remove();
  return found;
};

const FITTING_PX = 80;

const WORD_FONT = document.createElement("canvas").getContext("2d");

const widthOf = (word: string, element: HTMLElement): number => {
  if (WORD_FONT === null) return 0;
  WORD_FONT.font = getComputedStyle(element).font;
  return WORD_FONT.measureText(word).width;
};

const textsIn = (box: HTMLElement): readonly Text[] => {
  const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  const found: Text[] = [];
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode())
    found.push(node as Text);
  return found.filter(
    (node) =>
      node.parentElement !== null &&
      node.textContent?.trim() !== "" &&
      node.parentElement.getBoundingClientRect().width > 1 &&
      getComputedStyle(node.parentElement).position !== "absolute",
  );
};

const linesOf = (node: Text, from: number, to: number): number => {
  const range = document.createRange();
  range.setStart(node, from);
  range.setEnd(node, to);
  return new Set(
    [...range.getClientRects()]
      .filter((rect) => rect.width > 0)
      .map((rect) => Math.round(rect.top)),
  ).size;
};

const brokenFitting = (box: HTMLElement, where: string): readonly string[] =>
  textsIn(box).flatMap((node) =>
    [...(node.textContent ?? "").matchAll(/[^\s-]{2,}/g)]
      .filter(
        (word) =>
          widthOf(word[0], node.parentElement!) <= FITTING_PX &&
          linesOf(node, word.index, word.index + word[0].length) > 1,
      )
      .map(
        (word) =>
          `${where}: ${JSON.stringify(word[0])} is broken over lines though it is ${Math.round(widthOf(word[0], node.parentElement!))} px wide`,
      ),
  );

const covers = (element: HTMLElement): boolean => {
  const style = getComputedStyle(element);
  const ground = style.backgroundColor.match(/[\d.]+/g)?.map(Number) ?? [];
  return (
    ["absolute", "fixed", "sticky"].includes(style.position) &&
    style.zIndex !== "auto" &&
    ground.length >= 3 &&
    (ground[3] ?? 1) === 1
  );
};

const layerOf = (
  element: HTMLElement | null,
  box: HTMLElement,
): HTMLElement => {
  if (element === null || element === box) return box;
  if (covers(element)) return element;
  return layerOf(element.parentElement, box);
};

const overlapping = (box: HTMLElement, where: string): readonly string[] => {
  const lines = textsIn(box).flatMap((node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    const layer = layerOf(node.parentElement, box);
    return [...range.getClientRects()]
      .filter((rect) => rect.width > 2 && rect.height > 2)
      .map((rect) => ({ node, rect, layer }));
  });
  return lines.flatMap((one, at) =>
    lines
      .slice(at + 1)
      .filter(
        (other) =>
          other.node !== one.node &&
          other.layer === one.layer &&
          Math.min(one.rect.right, other.rect.right) -
            Math.max(one.rect.left, other.rect.left) >
            3 &&
          Math.min(one.rect.bottom, other.rect.bottom) -
            Math.max(one.rect.top, other.rect.top) >
            Math.min(one.rect.height, other.rect.height) * 0.35,
      )
      .map(
        (other) =>
          `${where}: ${JSON.stringify(one.node.textContent?.trim())} is drawn over ${JSON.stringify(other.node.textContent?.trim())}`,
      ),
  );
};

const WORDS_WIDE = 360;

const measureWordsWhole = async (): Promise<readonly string[]> => {
  const holder = document.createElement("div");
  holder.style.cssText =
    "position: absolute; left: 0; top: 0; display: flex; flex-direction: column; gap: 24px";
  document.body.append(holder);
  const root = drawnInto(
    holder,
    KIT.map((part) =>
      createElement(
        "div",
        {
          key: part.name,
          "data-box": `${part.name} at ${WORDS_WIDE} px`,
          style: { width: `${WORDS_WIDE}px` },
        },
        createElement(Surface, {
          text: part.sample.text,
          ports: portsIn(IN_THE_BOX, () => {}),
        }),
      ),
    ),
  );
  await fontsSettled("the samples' words");
  await nextTask();
  const found = [...holder.querySelectorAll<HTMLElement>("[data-box]")].flatMap(
    (box) => [
      ...brokenFitting(box, box.dataset.box ?? ""),
      ...overlapping(box, box.dataset.box ?? ""),
    ],
  );
  root.unmount();
  holder.remove();
  return found;
};

const measureCanvasStill = async (): Promise<readonly string[]> => {
  const holder = document.createElement("div");
  holder.style.cssText = "position: absolute; left: 0; top: 0; width: 900px";
  document.body.append(holder);
  const root = drawnInto(
    holder,
    createElement(Surface, {
      text: FAR_DOWN,
      ports: portsIn(IN_THE_WINDOW, () => {}),
    }),
  );
  await nextTask();
  const ground = holder.querySelector<HTMLElement>("[data-conversation]");
  const press = [...holder.querySelectorAll<HTMLElement>("button")].find(
    (one) => one.textContent?.includes(FAR_PRESS),
  );
  const found = ((): readonly string[] => {
    if (ground === null || press === undefined)
      return ["the canvas with a press far below its edge was not drawn"];
    if (
      press.getBoundingClientRect().top < ground.getBoundingClientRect().bottom
    )
      return [
        "the press meant to sit below the canvas's edge is in view, so moving focus to it proves nothing",
      ];
    press.focus();
    press.scrollIntoView({ block: "nearest", inline: "nearest" });
    return ground.scrollTop === 0 && ground.scrollLeft === 0
      ? []
      : [
          `focus on a press below the canvas's edge scrolled the canvas by itself to ${ground.scrollLeft},${ground.scrollTop}`,
        ];
  })();
  root.unmount();
  holder.remove();
  return found;
};

const PAGED_ON = {
  board: { kind: "tendy", tendy: TendyId.spelled("t-seal-reed") },
  region: RegionId.spelled("canvas"),
} as const;

const drawPage = (body: FramedBody, page: string) =>
  drawPageOn(body, page, "light");

const drawPageOn = async (body: FramedBody, page: string, face: Face) => {
  const holder = document.createElement("div");
  holder.style.cssText =
    "position: fixed; left: 0; top: 0; width: 1000px; z-index: 10";
  document.body.append(holder);
  const tendy = PAGED_ON.board.tendy;
  const opened: string[] = [];
  const window = {
    ...WINDOW,
    face,
    words: { ...WINDOW.words, open: (href: string) => void opened.push(href) },
    pages: pageBook(
      fakeClient({
        live: [],
        reachable: true,
        script: { "boards.page": () => answered({ revision: 1, body }) },
        stream: [],
      }).call,
      WHOLE_PAGES,
    ),
  };
  const drawing = {
    kind: "page",
    tendy,
    page: PageId.spelled(page),
    format: formatOf(body),
    revision: 1,
    on: PAGED_ON,
  } as const;
  const root = drawnInto(
    holder,
    createElement(WindowGiven, {
      window,
      children: createElement(PressesIn, {
        presses: PRESSES,
        children: createElement(CanvasShown, {
          title: null,
          view: {
            tendy,
            drawn: {
              by: "Reed",
              maker: "Reed",
              line: "Reed drew this",
              drawing,
            },
            emptyLine: "",
          },
        }),
      }),
    }),
  );
  await settled(ROUNDS, () => holder.querySelector("iframe") !== null);
  const frame = holder.querySelector("iframe");
  return {
    frame,
    card: frame?.closest("[data-drawing-card]") ?? null,
    opened,
    remove: () => {
      root.unmount();
      holder.remove();
    },
  };
};

const HOME_OPENING = openingOf([], { kind: "home" });

const panePorts = (height: number): Ports => ({
  ...portsIn(IN_THE_GARDEN, () => {}),
  window: {
    ...WINDOW,
    scroll: { ...browserScroll, under: roomOnScreen(() => height) },
  },
});

const HOME_PANES = [
  { width: 1440, height: 900 },
  { width: 380, height: 820 },
] as const;

const STEPS_SEEN = 6;

function HomeShell({ pane }: { readonly pane: Ports }) {
  const held = useTabs(
    HOME_OPENING,
    () => null,
    KIT_HERE,
    true,
    "panes",
    WINDOW_REACH.offered,
  );
  const ports: Ports = {
    ...pane,
    seats: {
      ...KIT_SEATS,
      beside: {
        ...KIT_SEATS.beside,
        talk: (tendy: TendyId, shown: Shown) =>
          createElement(
            "div",
            {
              "data-seal-talk": tendy,
              style: {
                display: "flex",
                flexDirection: "column",
                flex: "1 1 0%",
                minHeight: 0,
              },
            },
            talking(`home ${shown.transcript}`, "nothing", shown.transcript),
          ),
        drawn: () => () => {},
      },
    },
  };
  return createElement(GardenShell, {
    layout: "panes",
    held,
    drawnOf: (tab) =>
      tab.kind === "home"
        ? [
            createElement(Surface, {
              key: "home",
              text: HOME_DESCRIPTION,
              ports,
            }),
          ]
        : null,
    presses: PRESSES,
    ended: (_tendy, gone) => gone,
    onWindow: () => {},
    onNotice: () => {},
    stepOf: SEALED_STEP,
    onCommand: () => {},
    steps: "in each pane",
  });
}

const roundedBox = (rect: DOMRect): string =>
  `${Math.round(rect.left)},${Math.round(rect.top)} to ${Math.round(rect.right)},${Math.round(rect.bottom)}`;

const reachesPanelBottom = (holder: HTMLElement): boolean => {
  const ground = holder
    .querySelector<HTMLElement>("[data-conversation]")
    ?.getBoundingClientRect();
  const panel = holder
    .querySelector<HTMLElement>('[role="tabpanel"]')
    ?.getBoundingClientRect();
  return (
    ground !== undefined &&
    panel !== undefined &&
    Math.abs(ground.bottom - panel.bottom) <= 1
  );
};

const measureHomeTendy = async (): Promise<readonly string[]> => {
  const found: string[] = [];
  for (const { width, height } of HOME_PANES) {
    const where = `Home in a ${width} by ${height} window`;
    kept.delete(`tend.bubble.${KIT_HERE}`);
    const holder = document.createElement("div");
    holder.style.cssText = `position: fixed; right: 0; bottom: 0; width: ${width}px; height: ${height}px; display: flex; z-index: 20; background: white`;
    document.body.append(holder);
    const pane = panePorts(height);
    const root = drawnInto(
      holder,
      createElement(WindowGiven, {
        window: pane.window,
        children: createElement(HomeShell, { pane }),
      }),
    );
    await settled(
      ROUNDS,
      () => holder.querySelector("[data-tendy-press]") !== null,
    );
    await resizeReported(holder);
    await nextTask();
    if (!(await settled(ROUNDS, () => reachesPanelBottom(holder))))
      found.push(
        `${where}: the conversation did not reach the bottom of the pane`,
      );
    const panel = holder.querySelector<HTMLElement>('[role="tabpanel"]');
    const press = holder.querySelector<HTMLElement>("[data-tendy-press]");
    if (panel === null || press === null)
      found.push(`${where}: no Tendy stood on Home's pane`);
    if (panel !== null && press !== null) {
      const edge = panel.getBoundingClientRect();
      const tendy = press.getBoundingClientRect();
      const centre = document.elementFromPoint(
        tendy.left + tendy.width / 2,
        tendy.top + tendy.height / 2,
      );
      if (!inside(tendy, edge))
        found.push(
          `${where}: the Tendy lies at ${roundedBox(tendy)}, outside Home's pane at ${roundedBox(edge)}`,
        );
      if (edge.right - tendy.right > 40 || edge.bottom - tendy.bottom > 40)
        found.push(
          `${where}: the Tendy lies at ${roundedBox(tendy)}, not in the bottom-right corner of Home's pane at ${roundedBox(edge)}`,
        );
      if (centre === null || !press.contains(centre))
        found.push(
          `${where}: a press where the Tendy is drawn lands on ${centre === null ? "nothing" : saidBy(centre as HTMLElement)}`,
        );
      flushSync(() => press.click());
      await settled(
        ROUNDS,
        () => holder.querySelector("[data-bubble] [data-composer]") !== null,
      );
      const sizes: string[] = [];
      for (let step = 0; step < STEPS_SEEN; step += 1) {
        await nextTask();
        const bubble = holder.querySelector<HTMLElement>("[data-bubble]");
        if (bubble === null) found.push(`${where}: the bubble did not open`);
        if (bubble !== null) {
          const shown = bubble.getBoundingClientRect();
          sizes.push(`${Math.round(shown.width)}x${Math.round(shown.height)}`);
          const head = bubble.firstElementChild!.getBoundingClientRect();
          const composer = bubble.querySelector<HTMLElement>("[data-composer]");
          if (!inside(shown, edge))
            found.push(
              `${where}, step ${step}: the bubble lies at ${roundedBox(shown)}, outside Home's pane at ${roundedBox(edge)}`,
            );
          if (!inside(head, shown))
            found.push(
              `${where}, step ${step}: the bubble's head lies at ${roundedBox(head)}, outside the bubble at ${roundedBox(shown)}`,
            );
          if (
            composer === null ||
            !inside(composer.getBoundingClientRect(), shown)
          )
            found.push(
              `${where}, step ${step}: the composer is not whole inside the bubble at ${roundedBox(shown)}`,
            );
          const stepPress = [
            ...bubble.querySelectorAll<HTMLElement>("button"),
          ].find((one) =>
            /^Make it (bigger|smaller)$/.test(
              one.getAttribute("aria-label") ?? "",
            ),
          );
          if (stepPress !== undefined) flushSync(() => stepPress.click());
        }
      }
      const repeated = sizes.filter(
        (size, at) => at > 0 && size === sizes[at - 1],
      );
      if (repeated.length > 0)
        found.push(
          `${where}: a step press left the bubble at the size it had, through ${sizes.join(", ")}`,
        );
    }
    root.unmount();
    holder.remove();
  }
  return found;
};

const MOSS_TAB = { kind: "tendy", tendy: TendyId.spelled("t-moss") } as const;

const EDGED =
  'root = Stack("stack", [Head([]), Conversation("Talk", [Title("The plan")])])';

const HOME_SAYS = "Growing here";

const HOME_IN_PX = 32;

const EDGES = [
  { width: 1440, height: 900 },
  { width: 380, height: 820 },
] as const;

function EdgedShell({
  tab,
  pane,
}: {
  readonly tab: "home" | "garden";
  readonly pane: Ports;
}) {
  const held = useTabs(
    openingOf(
      tab === "home" ? [] : [MOSS_TAB],
      tab === "home" ? { kind: "home" } : MOSS_TAB,
    ),
    () => null,
    KIT_HERE,
    true,
    "panes",
    WINDOW_REACH.offered,
  );
  return createElement(GardenShell, {
    layout: "panes",
    held,
    drawnOf: (shown) =>
      shown.kind === "home"
        ? createElement("p", { "data-home-says": "" }, HOME_SAYS)
        : createElement(Surface, { text: EDGED, ports: pane }),
    presses: PRESSES,
    ended: (_tendy, gone) => gone,
    onWindow: () => {},
    onNotice: () => {},
    stepOf: SEALED_STEP,
    onCommand: () => {},
    steps: "in each pane",
  });
}

const measureGardenEdges = async (): Promise<readonly string[]> => {
  const found: string[] = [];
  for (const { width, height } of EDGES) {
    for (const tab of ["home", "garden"] as const) {
      const where = `${tab === "home" ? "Home" : "a garden"} in a ${width} by ${height} window`;
      const holder = document.createElement("div");
      holder.style.cssText = `position: fixed; right: 0; bottom: 0; width: ${width}px; height: ${height}px; display: flex; z-index: 20; background: white`;
      document.body.append(holder);
      const pane = panePorts(height);
      const root = drawnInto(
        holder,
        createElement(WindowGiven, {
          window: pane.window,
          children: createElement(EdgedShell, { tab, pane }),
        }),
      );
      await settled(
        ROUNDS,
        () =>
          holder.querySelector(
            tab === "home" ? "[data-home-says]" : "[data-conversation]",
          ) !== null,
      );
      if (tab === "garden")
        await settled(ROUNDS, () => reachesPanelBottom(holder));
      const panel = holder.querySelector<HTMLElement>('[role="tabpanel"]');
      const edge = panel?.getBoundingClientRect();
      if (edge === undefined) found.push(`${where}: no pane was drawn`);
      const home = holder
        .querySelector<HTMLElement>("[data-home-says]")
        ?.getBoundingClientRect();
      const ground = holder
        .querySelector<HTMLElement>("[data-conversation]")
        ?.getBoundingClientRect();
      const strip = holder
        .querySelector<HTMLElement>("[data-garden-strip]")
        ?.getBoundingClientRect();
      if (
        edge !== undefined &&
        tab === "home" &&
        (home === undefined || Math.round(home.left - edge.left) !== HOME_IN_PX)
      )
        found.push(
          `${where}: Home's column starts ${home === undefined ? "nowhere" : Math.round(home.left - edge.left)} px in, not ${HOME_IN_PX}`,
        );
      if (
        edge !== undefined &&
        tab === "garden" &&
        (ground === undefined ||
          Math.abs(ground.left - edge.left) > 1 ||
          Math.abs(ground.right - edge.right) > 1 ||
          Math.abs(ground.bottom - edge.bottom) > 1)
      )
        found.push(
          `${where}: the canvas lies at ${ground === undefined ? "nowhere" : roundedBox(ground)}, not at the sides and foot of its pane at ${roundedBox(edge)}`,
        );
      if (
        edge !== undefined &&
        tab === "garden" &&
        (strip === undefined ||
          Math.round(strip.left - edge.left) !== CANVAS_IN_PX ||
          Math.round(edge.right - strip.right) !== CANVAS_IN_PX)
      )
        found.push(
          `${where}: the head strip lies at ${strip === undefined ? "nowhere" : roundedBox(strip)}, not the canvas's ${CANVAS_IN_PX} px in from its pane at ${roundedBox(edge)}`,
        );
      root.unmount();
      holder.remove();
    }
  }
  return found;
};

const brightness = (color: string): number => {
  const [r, g, b] = (color.match(/[\d.]+/g) ?? []).map(Number);
  return ((r ?? 0) + (g ?? 0) + (b ?? 0)) / 3;
};

const OWN_COLOURS =
  '<body style="color: rgb(17, 34, 51); background: rgb(250, 240, 220)"><p>Painted by the page</p></body>';

const measureWordsScheme = async (): Promise<readonly string[]> => {
  const was = document.documentElement.dataset.appearance;
  const found: string[] = [];
  for (const face of ["light", "dark"] as const) {
    document.documentElement.dataset.appearance = face;
    for (const [html, own] of [
      ["<p>The beds want water.</p>", false],
      [OWN_COLOURS, true],
    ] as const) {
      const drawn = await drawPageOn(
        { kind: "html", html },
        own ? "own-colours" : "plain",
        face,
      );
      await settled(
        ROUNDS,
        () =>
          drawn.frame?.contentDocument?.body?.textContent?.trim() !== "" &&
          drawn.frame?.contentDocument?.body !== undefined,
      );
      const inner = drawn.frame?.contentDocument;
      const where = `a words page ${own ? "that sets its own colours" : "with no colours of its own"} in the ${face} app`;
      if (inner === null || inner === undefined || inner.body === null)
        found.push(`${where}: its document was not readable`);
      if (inner !== null && inner !== undefined && inner.body !== null) {
        const text = brightness(getComputedStyle(inner.body).color);
        const ground = getComputedStyle(inner.body).backgroundColor;
        const scheme = getComputedStyle(inner.documentElement).colorScheme;
        const owner = getComputedStyle(drawn.frame!).colorScheme;
        if (
          own &&
          (getComputedStyle(inner.body).color !== "rgb(17, 34, 51)" ||
            ground !== "rgb(250, 240, 220)")
        )
          found.push(
            `${where}: its colours became ${getComputedStyle(inner.body).color} on ${ground}`,
          );
        if (!own && face === "dark" && text < 160)
          found.push(
            `${where}: its words are ${getComputedStyle(inner.body).color} in a ${scheme} document framed by a ${owner} frame, so the page is a white slab with dark words`,
          );
        if (!own && face === "light" && text > 100)
          found.push(
            `${where}: its words are ${getComputedStyle(inner.body).color}, unreadable on the light card`,
          );
        if (!own && ground !== "rgba(0, 0, 0, 0)")
          found.push(
            `${where}: its body paints ${ground} over the card's ground`,
          );
      }
      drawn.remove();
    }
  }
  if (was === undefined) delete document.documentElement.dataset.appearance;
  if (was !== undefined) document.documentElement.dataset.appearance = was;
  return found;
};

type DragCase = "region" | "page";

const DRAGGED: Readonly<Record<DragCase, string>> = {
  region: 'root = Stack("stack", [Conversation("Talk", [Region("plan")])])',
  page: 'root = Stack("stack", [Conversation("Talk", [Page("canvas")])])',
};

const DRAGGED_CARD: Readonly<Record<DragCase, string>> = {
  region: "plan",
  page: "canvas",
};

const DRAGGED_PAGE = {
  kind: "markdown",
  markdown: "# Rounding\n\nRound half to even on every invoice line.",
} as const;

const DRAG_PX = 60;

const GROUND_MS = 2_000;

const GROUND_STEP_MS = 20;

const DRAGGED_BY = TendyId.spelled("t-moss");

const DRAGGED_ON: Readonly<Record<DragCase, Moment>> = {
  region: {
    data: fixture(),
    now: FIXTURE_NOW,
    here: DRAGGED_BY,
    inView: GARDEN_IN_VIEW,
  },
  page: {
    data: {
      ...fixture(),
      drawn: [
        ...fixture().drawn,
        {
          by: DRAGGED_BY,
          region: RegionId.spelled("canvas"),
          view: {
            kind: "page",
            tendy: DRAGGED_BY,
            page: PageId.spelled("rounding-notes"),
          },
          made: { kind: "tendy", tendy: DRAGGED_BY },
          at: new Date(FIXTURE_NOW).toISOString(),
        },
      ],
    },
    now: FIXTURE_NOW,
    here: DRAGGED_BY,
    inView: GARDEN_IN_VIEW,
  },
};

const DRAGGED_WINDOW: Readonly<Record<DragCase, typeof WINDOW>> = {
  region: WINDOW,
  page: {
    ...WINDOW,
    pages: pageBook(
      fakeClient({
        live: [],
        reachable: true,
        script: {
          "boards.page": () => answered({ revision: 1, body: DRAGGED_PAGE }),
        },
        stream: [],
      }).call,
      WHOLE_PAGES,
    ),
  },
};

type Dragged = {
  readonly words: string;
  readonly selected: string;
  readonly offered: string;
  readonly copied: string;
  readonly before: string;
  readonly after: string;
};

const pointed = (
  target: Element,
  type: string,
  x: number,
  y: number,
  buttons: number,
): boolean =>
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      composed: true,
      pointerId: 1,
      pointerType: "mouse",
      isPrimary: true,
      button: 0,
      buttons,
      clientX: x,
      clientY: y,
      view: window,
    }),
  );

const moused = (
  target: Element,
  type: string,
  x: number,
  y: number,
  buttons: number,
): boolean =>
  target.dispatchEvent(
    new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      button: 0,
      buttons,
      clientX: x,
      clientY: y,
      detail: 1,
      view: window,
    }),
  );

const firstWordsIn = (element: Element): Text | null => {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      (node.nodeValue ?? "").trim().split(/\s+/).length >= 2
        ? NodeFilter.FILTER_ACCEPT
        : NodeFilter.FILTER_SKIP,
  });
  const node = walker.nextNode();
  return node instanceof Text ? node : null;
};

const placeOf = (element: Element | null): string =>
  element === null ? "nowhere" : roundedBox(element.getBoundingClientRect());

const saidAt = (x: number, y: number): string =>
  document
    .elementsFromPoint(x, y)
    .slice(0, 6)
    .map(
      (one) =>
        `${one.tagName.toLowerCase()}${[...one.attributes]
          .filter((each) => each.name.startsWith("data-"))
          .map((each) => `[${each.name}]`)
          .join("")}`,
    )
    .join(" > ");

const measureWordsDrag = async (
  drag: DragCase,
): Promise<Dragged | { readonly failed: string }> => {
  const holder = document.createElement("div");
  holder.style.cssText =
    "position: fixed; inset: 0; overflow-y: auto; z-index: 30; background: white";
  document.body.append(holder);
  const named = `[data-card="${DRAGGED_CARD[drag]}"]`;
  const root = drawnInto(
    holder,
    createElement(Surface, {
      text: DRAGGED[drag],
      ports: {
        ...portsIn(IN_THE_WINDOW, () => {}),
        window: DRAGGED_WINDOW[drag],
        live: DRAGGED_ON[drag],
      },
    }),
  );
  await fontsSettled(`a drag across a ${drag} card's words`);
  const grounded = (): boolean =>
    holder.querySelector(`${named} p`) !== null &&
    (holder.querySelector<HTMLElement>("[data-conversation]")?.style.height ??
      "") !== "";
  for (
    const ends = timers.monotonic() + GROUND_MS;
    !grounded() && timers.monotonic() < ends;
  )
    await new Promise<void>((resolve) =>
      timers.setTimeout(() => resolve(), GROUND_STEP_MS),
    );
  const card = holder.querySelector<HTMLElement>(named);
  const camera = (): string =>
    holder.querySelector<HTMLElement>("[data-board-column]")?.style.transform ??
    "no camera";
  const text =
    card === null ? null : firstWordsIn(card.querySelector("p") ?? card);
  const finish = <T>(result: T): T => {
    document.getSelection()?.removeAllRanges();
    root.unmount();
    holder.remove();
    return result;
  };
  if (card === null || text === null)
    return finish({
      failed: `the board drew ${card === null ? `no ${drag} card` : `a ${drag} card with no run of two words`}: ${saidBy(holder).slice(0, 200)}`,
    });
  const words = (text.nodeValue ?? "")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .join(" ");
  const start = (text.nodeValue ?? "").indexOf(words);
  const span = document.createRange();
  span.setStart(text, start);
  span.setEnd(text, start + words.length);
  const box = span.getBoundingClientRect();
  const [x, y] = [box.left + 1, box.top + box.height / 2];
  const before = camera();
  const under = document.elementFromPoint(x, y) ?? text.parentElement!;
  pointed(under, "pointerdown", x, y, 1);
  moused(under, "mousedown", x, y, 1);
  document.getSelection()?.removeAllRanges();
  document.getSelection()?.addRange(span);
  pointed(under, "pointermove", x + DRAG_PX, y, 1);
  moused(under, "mousemove", x + DRAG_PX, y, 1);
  pointed(under, "pointerup", x + DRAG_PX, y, 0);
  moused(under, "mouseup", x + DRAG_PX, y, 0);
  moused(under, "click", x + DRAG_PX, y, 0);
  await settled(
    ROUNDS,
    () => holder.querySelector("[data-card-bar] button") !== null,
  );
  await nextTask();
  const selected = document.getSelection()?.toString() ?? "";
  const offered =
    holder
      .querySelector("[data-card-bar] button")
      ?.getAttribute("aria-label") ??
    `no press on the bar: the drag began at ${Math.round(x)},${Math.round(y)} on ${saidAt(x, y)}; the ground lies at ${placeOf(holder.querySelector("[data-conversation]"))}, the card at ${placeOf(card)}, the words at ${placeOf(text.parentElement)}; ${card.contains(under) ? "inside" : "outside"} the card in a ${innerWidth}x${innerHeight} window, the card is ${card.hasAttribute("data-selected") ? "selected" : "not selected"}, and ${holder.querySelectorAll("[data-card-bar]").length} bars stand`;
  const heard: string[] = [];
  const listen = (event: ClipboardEvent): void =>
    void heard.push(
      event.defaultPrevented
        ? (event.clipboardData?.getData("text/plain") ?? "")
        : (document.getSelection()?.toString() ?? ""),
    );
  window.addEventListener("copy", listen);
  under.dispatchEvent(
    new ClipboardEvent("copy", {
      bubbles: true,
      cancelable: true,
      composed: true,
      clipboardData: new DataTransfer(),
    }),
  );
  window.removeEventListener("copy", listen);
  const copied = heard[0] ?? "nothing: the copy never reached the window";
  return finish({ words, selected, offered, copied, before, after: camera() });
};

const measureCardsAligned = async (): Promise<readonly string[]> => {
  const holder = document.createElement("div");
  holder.style.cssText =
    "position: fixed; left: 0; top: 0; width: 1000px; z-index: 10; display: flex; flex-direction: column; gap: 12px";
  document.body.append(holder);
  const tendy = PAGED_ON.board.tendy;
  const window = {
    ...WINDOW,
    pages: pageBook(
      fakeClient({
        live: [],
        reachable: true,
        script: {
          "boards.page": () =>
            answered({
              revision: 1,
              body: { kind: "html", html: "<p>The beds</p>" },
            }),
        },
        stream: [],
      }).call,
      WHOLE_PAGES,
    ),
  };
  const view = {
    tendy,
    drawn: {
      by: "Reed",
      maker: "Reed",
      line: "Reed drew this",
      drawing: {
        kind: "page",
        tendy,
        page: PageId.spelled("beds"),
        format: "html",
        revision: 1,
        on: PAGED_ON,
      },
    },
    emptyLine: "",
  } as const;
  const root = drawnInto(
    holder,
    createElement(WindowGiven, {
      window,
      children: createElement(PressesIn, {
        presses: PRESSES,
        children: [
          createElement(
            "div",
            { key: "own", "data-own": "" },
            createElement(CanvasShown, { title: "The garden's own", view }),
          ),
          createElement(
            "div",
            { key: "region", "data-in-region": "" },
            createElement(RENDERS.canvas, { title: "A region", view }),
          ),
        ],
      }),
    }),
  );
  await settled(
    ROUNDS,
    () => holder.querySelectorAll("[data-drawing-card]").length === 2,
  );
  const own = holder
    .querySelector<HTMLElement>("[data-own] [data-drawing-card]")
    ?.getBoundingClientRect();
  const region = holder
    .querySelector<HTMLElement>("[data-in-region] [data-drawing-card]")
    ?.getBoundingClientRect();
  root.unmount();
  holder.remove();
  if (own === undefined || region === undefined)
    return ["the two cards were not drawn"];
  return Math.abs(own.left - region.left) <= 0.5
    ? []
    : [
        `a card in the garden's own canvas starts at x ${Math.round(own.left)} and one in a region at x ${Math.round(region.left)}`,
      ];
};

Object.defineProperty(globalThis, "tendFraming", {
  value: Object.freeze({
    clock: timers,
    fontsLoaded,
    fontsSettled,
    measureWordsScheme,
    measureCardsAligned,
    measureWordsDrag,
    fileFraming,
    scriptedFraming,
    windowNonce,
    wordsFraming,
    contractedWords: PAGE_CONTRACT.words.sandbox,
    drawKit,
    drawPage,
    measureKit,
    measurePanes,
    measureCanvasStill,
    measureWordsWhole,
    measureBoardSettles,
    measureCardsInLine,
    measureHeadNarrow,
    measureHomeTendy,
    measureGardenEdges,
    measureLaidOut,
  }),
});
