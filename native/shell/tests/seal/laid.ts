import { createElement } from "react";
import { createRoot } from "react-dom/client";

import {
  answered,
  failed,
  fakeClient,
  type Script,
} from "../../../../packages/client/src/fake";
import {
  CallId,
  RegionId,
  TendyId,
  ThreadId,
  type LiveLine,
  type Thread,
  type TranscriptRow,
} from "../../../../packages/protocol/src/index";
import type { Data } from "../../../../packages/view/src/index";
import {
  FIXTURE_NOW,
  fixture,
  fixtureBodies,
  type FixtureBody,
} from "../../../../packages/view/src/fake";
import { phoneWordsFor } from "../../../../packages/view/src/phone-line";
import { manualClock } from "../../../../packages/world/src/manual-clock";
import { seqIds } from "../../../../packages/world/src/seq-ids";
import { GardenApp, HOME_OPENING } from "../../../../apps/app/src/garden-app";
import { openingOf, type Opening } from "../../../../apps/app/src/shell/tabs";
import { workspaceOf } from "../../../../apps/app/src/shell/layout";
import {
  QUIET_NOTIFIER,
  type Alerts,
} from "../../../../apps/app/src/asks/alerts";
import { browserScroll } from "../../../../apps/app/src/browser-window";
import type { Visibility } from "../../../../apps/app/src/transcript/visibility";
import { seenKey } from "../../../../apps/app/src/descriptions/seen-key";
import { revealInBrowser } from "../../../../apps/app/src/files/downloads";
import {
  relayReach,
  WINDOW_REACH,
  type GardenReach,
} from "../../../../apps/app/src/kit/offered";
import {
  NO_LIGHTS,
  screensOf,
  type ScreenWindow,
} from "../../../../apps/app/src/screen/screen";
import type { Face } from "../../../../apps/app/src/settings/appearance";
import { fakeStored } from "../../../../apps/app/src/stored/fake";
import { pickingNothing } from "../../../../apps/app/test-support/files";
import { answersBodies } from "../../../../apps/app/test-support/pages";
import { memoryNotes } from "../../../../apps/app/test-support/starts";
import { foldedIfBubble } from "../../../../apps/app/test-support/bubbles";

export type Sized = (width: number, height: number) => Promise<unknown>;

export type Noted = (line: string) => void;

export type Checked = {
  readonly rule: string;
  readonly seen: string;
  readonly found: readonly string[];
  readonly measured: number;
};

type Named = {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly touch: boolean;
  readonly reach: GardenReach;
  readonly opens: "garden" | "list";
};

const THROUGH_A_RELAY = relayReach({
  name: "Fern's phone",
  relay: "https://relay.invalid",
  words: phoneWordsFor("phone"),
  versions: { here: "0.0.1", computer: null, outdated: false },
  forget: async () => {},
});

const SIZES: readonly Named[] = [
  {
    name: "a 1440 by 900 window",
    width: 1440,
    height: 900,
    touch: false,
    reach: WINDOW_REACH,
    opens: "garden",
  },
  {
    name: "a 900 by 700 window",
    width: 900,
    height: 700,
    touch: false,
    reach: WINDOW_REACH,
    opens: "garden",
  },
  {
    name: "a 380 by 820 phone",
    width: 380,
    height: 820,
    touch: true,
    reach: THROUGH_A_RELAY,
    opens: "list",
  },
];

const FACES: readonly Face[] = ["light", "dark"];

const WAIT_MS = 4_000;

const QUIET_MS = 80;

const RESIZED_MS = 400;

const UPDATES_STILL = 2;

const STEPS = 6;

const SEEN_AFTER_MS = 1_000;

const SHOWN: Visibility = {
  watch: (changed) => {
    changed("shown");
    return () => {};
  },
  box: (_element, changed) => {
    changed("shown");
    return () => {};
  },
};

const OUTLINE_PX = 4;

const MARGIN_PX = 44;

const LEEWAY_PX = 1;

const CUT_PX = 60;

const PRESS_PX = 44;

const HEAD_PX = 56;

const NEAR_PX = 20;

const CORNER_ACROSS = 0.92;

const CORNER_DOWN = 0.06;

const CUT_OFF_PX = 30;

const MOSS = TendyId.spelled("t-moss");

const RULES = {
  inside:
    "the Tendy and every bubble step fit in the pane; on a phone the board opens in one column with its head and foot clear and closes back to the talk",
  steps: "every press of the bubble's step changes its size",
  head: "the head and composer stay in view at every bubble step and on the phone conversation, where a status of a hundred lines leaves the head a name and one line and a new question's notice stands between the head and the talk",
  ask: "an ask's card, alone on a canvas and with other cards, is as wide as the column's measure and never narrower than its words need",
  apart:
    "the zoom corner, the arrows, the Tendy and the open bubble do not overlap one another",
  outline: "a changed card's outline is its card's box",
  home: "Home's bubble stands below Home's head strip at every step",
  arrow:
    "a press on an arrow to a changed drawing or to a question lands its card inside the open part with the margin",
  send: "nothing a press brings in lies under the Send line, unless it is taller than the room above that line and starts inside it",
  bar: "a selected card's bar covers no words, unless its card is taller than the open part and the bar keeps the card's top-right corner, and is not drawn while its card is wholly out of the pane",
  reopen:
    "reopening restores the canvas zoom or the phone board’s scroll position",
  still:
    "the drawing's box in its card is the same before, during and after asking for a spot",
  spotBox:
    "an open comment's box lies wholly inside the open part, and is not drawn while its card or its pin is out of it",
  pins: "two pins drawn at the phone's size do not overlap what is seen, each takes a press within its 44 px, and a press where their finger room overlaps opens the pin whose middle is nearer",
  asking: "the line asking for a spot ends inside the pane on the phone",
  fixer:
    "a Fixer's garden is a canvas with its Tendy, and no line names a region",
  tapped:
    "a pin placed by a tap on the phone has its middle within the seen pin's size of the tap",
  headBar:
    "a selected card with only its head in the pane has its bar inside the open part",
  row: "a comment letter’s line in the conversation has no cut text",
  seen: "a changed card showing at least half of what the open part can show as its garden opens loses its outline a second later, with no zoom",
  ring: "the new garden composer's Name field in a window keeps the solid outline its focus ring draws with",
  boxBar: "a spot's comment box never covers its own card's bar",
  askingOver:
    "on the phone the line asking for a spot stands in the visible card bar",
  wholeStill:
    "Esc while a spot is asked for leaves the comment on the page as a whole open with the drawing where it lay in its card",
  shows:
    "a press in a window on an ask's Show for the page it names lands that page's card inside the open part",
  showsWhole:
    "a press in a window on an ask's Show in the bubble at its largest step lands that page's card inside the open part as it is after the bubble has stepped down",
  askingOff:
    "on the phone the line asking for a spot lies on no part of the drawing it asks about",
  scrolledBox:
    "on a scrolled phone board the comment box covers neither its pin nor its card’s bar",
  tallBar:
    "a tall thread leaves its card’s bar clear, and on the phone scrolls within the drawing clear of the bar’s row",
  clear:
    "on the phone Home, Find and Settings keep their navigation clear; in a window a pane with no tab strip gives its arrows no row of their own: a point beside them in their row reaches the page, the page starts at the pane's top, the head's left edge reaches the page, no arrow meets the head and where they float their middle is on the middle of the head's name, and in a window they stand as far from the pane's left as they do leading a strip",
  selectedRing:
    "a selected card's ring sits on the card it draws, and its bar stands clear of the ring",
  wordsSelect:
    "in a window a mouse drag that starts on a card's words leaves the canvas where it was, the words can be selected, a press on them with words selected keeps the selection and selects the card, and the words of a press in a card cannot be selected",
  groundPans:
    "in a window a mouse drag that starts on the canvas's ground moves the canvas by the drag",
} as const;

type Rule = keyof typeof RULES;

type Box = {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
};

type Finding = { readonly rule: Rule; readonly said: string };

type Into =
  | { readonly kind: "home" }
  | { readonly kind: "settings" }
  | { readonly kind: "garden"; readonly tendy: TendyId }
  | { readonly kind: "home with a tab"; readonly tendy: TendyId };

type Scene = {
  readonly name: string;
  readonly into: Into;
  readonly data: Data;
  readonly bodies: readonly FixtureBody[];
  readonly seen: readonly TendyId[];
  readonly handled: boolean;
};

const TALKED: readonly TranscriptRow[] = Array.from(
  { length: 40 },
  (_, n): TranscriptRow =>
    n % 2 === 0
      ? {
          kind: "person",
          words: `Message ${n}: water the bed by the pond and say what you moved.`,
          id: null,
          files: [],
          pointed: [],
          how: { kind: "typed", from: "here" },
        }
      : {
          kind: "agent",
          words: `I moved the seedlings in row ${n} to the shade, watered the bed and put the labels back in their order.`,
          ended: { kind: "whole" },
        },
);

const COMMENTED: TranscriptRow = {
  kind: "mail",
  from: { kind: "tend" },
  words: "The person left a comment.",
  about: {
    kind: "comments",
    threads: [
      {
        id: ThreadId.spelled("th-row"),
        about: {
          kind: "page",
          page: fixtureBodies().find((one) => one.tendy === MOSS)!.page,
          on: { kind: "page" },
        },
        body: "Is the east end of the pond deeper now than it was in the spring, before the reeds along the bank were cut back?",
      },
    ],
  },
};

const SAID: readonly TranscriptRow[] = [...TALKED, COMMENTED];

const TALKING: LiveLine = {
  kind: "stand",
  epoch: "e-laid",
  n: SAID.length,
  page: {
    rows: SAID.map((row, n) => ({ n, at: "2026-11-11T11:30:00.000Z", row })),
    older: null,
    newer: null,
  },
  open: [],
  queued: [],
};

const WILLOW = TendyId.spelled("t-dusk-otter");

const FIXERS: Scene = {
  name: "Willow's garden, a Fixer's",
  into: { kind: "garden", tendy: WILLOW },
  data: fixture(),
  bodies: fixtureBodies(),
  seen: [WILLOW],
  handled: false,
};

const POND_TABLE = [
  "| Bed by the pond as the map names it | Water it wants in each week of the dry season | What to do when the reeds along its bank grow over it |",
  "|---|---|---|",
  "| the long bed under the willow on the east bank | two cans every morning before noon, more in a heat wave | Cut them back to a hand's height and leave the cuttings to dry |",
].join("\n");

const POND_NOTES = `# Pond notes\n\n${Array.from({ length: 60 }, (_, n) => `Bed ${n} by the pond wants water before noon, and the reeds along its east bank want cutting back before the frost comes in.`).join("\n\n")}\n\n${POND_TABLE}`;

const bodiesWithTallNotes = (): readonly FixtureBody[] =>
  fixtureBodies().map((one) =>
    one.tendy === MOSS
      ? { ...one, body: { kind: "markdown", markdown: POND_NOTES } }
      : one,
  );

const mossWithCards = (): Data => {
  const given = fixture();
  const notes = fixtureBodies().find((one) => one.tendy === MOSS)!;
  return {
    ...given,
    asks: [
      ...given.asks,
      { ...given.asks[0]!, id: CallId.spelled("ask-moss"), from: MOSS },
    ],
    drawn: [
      ...given.drawn,
      {
        by: MOSS,
        region: RegionId.spelled("canvas"),
        view: { kind: "page", tendy: MOSS, page: notes.page },
        made: { kind: "tendy", tendy: MOSS },
        at: "2026-11-11T11:19:00.000Z",
      },
    ],
  };
};

const mossAskingAlone = (): Data => {
  const given = fixture();
  return {
    ...given,
    asks: [{ ...given.asks[0]!, id: CallId.spelled("ask-moss"), from: MOSS }],
    drawn: given.drawn.filter((one) => one.by !== MOSS),
  };
};

const WAITED_FOR = Array.from(
  { length: 100 },
  (_, n) => `Pond bed ${n} to land (your yes, the reeds were cut and measured)`,
).join("\n");

const ALERTS: Alerts = {
  kind: "main",
  notifier: QUIET_NOTIFIER,
  pairing: QUIET_NOTIFIER,
  focus: { focused: () => true },
};

const EMBER = TendyId.spelled("t-ember");

const emberAsking = (given: Data): Data => ({
  ...given,
  asks: [
    ...given.asks,
    { ...fixture().asks[0]!, id: CallId.spelled("ask-ember"), from: EMBER },
  ],
});

const mossWaiting = (given: Data): Data => ({
  ...given,
  asks: given.asks.filter((one) => one.from !== MOSS),
  tendies: given.tendies.map((one) =>
    one.id === MOSS
      ? { ...one, state: { kind: "waits", forStep: WAITED_FOR } }
      : one,
  ),
});

const SHOWING: Scene = {
  name: "Moss's garden, an ask naming its tall page, the canvas moved away",
  into: { kind: "garden", tendy: MOSS },
  data: {
    ...mossWithCards(),
    asks: mossWithCards().asks.map((one) =>
      one.from === MOSS && one.wants.kind === "answer"
        ? {
            ...one,
            wants: {
              ...one.wants,
              argument: { kind: "page", region: RegionId.spelled("canvas") },
            },
          }
        : one,
    ),
  },
  bodies: bodiesWithTallNotes(),
  seen: [MOSS],
  handled: false,
};

const POND_MAP = `<h1>Pond map</h1><p>${Array.from({ length: 12 }, (_, n) => `Stone ${n} sits by the reeds on the east bank.`).join(" ")}</p>`;

const spotThread = (id: string, page: Thread["about"]): Thread => ({
  id: ThreadId.spelled(id),
  tendy: MOSS,
  from: { kind: "person" },
  about: page,
  body: `Is stone ${id} the one to move?`,
  at: "2026-11-11T11:20:00.000Z",
  replies: [],
  resolved: null,
});

const mossWithAWordsPage = (): Data => {
  const given = mossWithCards();
  const notes = fixtureBodies().find((one) => one.tendy === MOSS)!;
  const at = (x: number): Thread["about"] => ({
    kind: "page",
    page: notes.page,
    on: { kind: "spot", x, y: 30, words: "", heading: "" },
  });
  return {
    ...given,
    pages: given.pages.map((one) =>
      one.tendy === MOSS && one.page === notes.page
        ? { ...one, format: "html" }
        : one,
    ),
    threads: [
      ...given.threads,
      spotThread("one", at(40)),
      spotThread("two", at(44)),
    ],
  };
};

const bodiesWithAWordsPage = (html: string): readonly FixtureBody[] =>
  fixtureBodies().map((one) =>
    one.tendy === MOSS ? { ...one, body: { kind: "html", html } } : one,
  );

const TALL_REPLIES = 14;

const tallThread = (page: Thread["about"], replies: number): Thread => ({
  ...spotThread("tall", page),
  at: "2026-11-11T11:21:00.000Z",
  replies: Array.from({ length: replies }, (_, n) => ({
    from: { kind: "person" as const },
    body: `Reply ${n}: the reeds by this stone grow thicker every spring, and the stone has slipped again since the frost.`,
    at: "2026-11-11T11:22:00.000Z",
  })),
});

const mossWithATallThread = (y: number, replies: number): Data => {
  const given = mossWithAWordsPage();
  const notes = fixtureBodies().find((one) => one.tendy === MOSS)!;
  return {
    ...given,
    threads: [
      ...given.threads,
      tallThread(
        {
          kind: "page",
          page: notes.page,
          on: { kind: "spot", x: 50, y, words: "", heading: "" },
        },
        replies,
      ),
    ],
  };
};

const SPOTS: Scene = {
  name: "Moss's garden, a words page with two comments close together",
  into: { kind: "garden", tendy: MOSS },
  data: mossWithAWordsPage(),
  bodies: bodiesWithAWordsPage(POND_MAP),
  seen: [MOSS],
  handled: false,
};

const TALL: Scene = {
  name: "Moss's garden, a words page with a tall thread",
  into: { kind: "garden", tendy: MOSS },
  data: mossWithATallThread(8, TALL_REPLIES),
  bodies: bodiesWithAWordsPage(POND_MAP),
  seen: [MOSS],
  handled: false,
};

const SEEING: Scene = {
  name: "Moss's garden, an ask above a short page and a plan, both changed",
  into: { kind: "garden", tendy: MOSS },
  data: mossWithCards(),
  bodies: fixtureBodies(),
  seen: [MOSS],
  handled: false,
};

const SCENES: readonly Scene[] = [
  {
    name: "Moss's garden, an ask beside a tall page and a plan",
    into: { kind: "garden", tendy: MOSS },
    data: mossWithCards(),
    bodies: bodiesWithTallNotes(),
    seen: [MOSS],
    handled: true,
  },
  {
    name: "Moss's garden, an ask alone on the canvas",
    into: { kind: "garden", tendy: MOSS },
    data: mossAskingAlone(),
    bodies: fixtureBodies(),
    seen: [],
    handled: false,
  },
  {
    name: "Home",
    into: { kind: "home" },
    data: fixture(),
    bodies: fixtureBodies(),
    seen: [],
    handled: false,
  },
];

const task = (): Promise<void> =>
  new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => resolve();
    channel.port2.postMessage(null);
  });

const PLACED =
  "[data-bubble], [data-tendy-press], [data-compass], [data-card], [data-ask], [data-board-column], [data-conversation], [data-garden-strip], [role=tabpanel], iframe";

const placedOn = (holder: HTMLElement): string =>
  [...holder.querySelectorAll<HTMLElement>(PLACED)]
    .map((one) => JSON.stringify(boxOf(one)))
    .join();

const loaded = new WeakSet<EventTarget>();

const frameLoaded = (event: Event): void => {
  if (event.target !== null) loaded.add(event.target);
};

const updated = (holder: HTMLElement, ends: number): Promise<void> =>
  new Promise((resolve) => {
    const told = (): void => {
      observer.disconnect();
      clearTimeout(late);
      resolve();
    };
    const observer = new ResizeObserver(told);
    const late = setTimeout(told, Math.max(0, ends - performance.now()));
    observer.observe(holder);
  });

const still = async (
  holder: HTMLElement,
  last: string,
  updates: number,
  ends: number,
): Promise<void> => {
  if (updates === UPDATES_STILL || performance.now() > ends) return;
  await updated(holder, ends);
  await task();
  const next = placedOn(holder);
  const framed = [...holder.querySelectorAll("iframe")].every((frame) =>
    loaded.has(frame),
  );
  return still(holder, next, framed && next === last ? updates + 1 : 0, ends);
};

const rendered = (holder: HTMLElement): Promise<void> =>
  still(holder, placedOn(holder), 0, performance.now() + WAIT_MS);

const pause = (ms: number): Promise<void> => {
  const internals = (
    window as unknown as {
      readonly __TAURI_INTERNALS__?: {
        readonly invoke: (
          cmd: string,
          args: { readonly name: string; readonly body: string },
        ) => Promise<unknown>;
      };
    }
  ).__TAURI_INTERNALS__;
  if (internals !== undefined)
    return internals
      .invoke("daemon_call", { name: "seal.wait", body: String(ms) })
      .then(() => undefined);
  return new Promise((resolve) => setTimeout(resolve, ms));
};

const tick = (): Promise<void> => pause(16);

const resized = async (wasWidth: number, wasHeight: number): Promise<void> => {
  const ends = performance.now() + RESIZED_MS;
  while (
    innerWidth === wasWidth &&
    innerHeight === wasHeight &&
    performance.now() < ends
  )
    await tick();
  if (innerWidth !== wasWidth || innerHeight !== wasHeight) await pause(40);
};

const until = async (done: () => boolean, ends: number): Promise<boolean> => {
  if (done()) return true;
  if (performance.now() > ends) return false;
  await task();
  return until(done, ends);
};

const quiet = async (
  read: () => string,
  last: string,
  since: number,
  ends: number,
): Promise<void> => {
  const now = performance.now();
  if (now - since >= QUIET_MS || now > ends) return;
  await tick();
  const next = read();
  return quiet(read, next, next === last ? since : performance.now(), ends);
};

const settledOn = (holder: HTMLElement): Promise<void> => {
  const read = (): string =>
    [
      ...holder.querySelectorAll<HTMLElement>(
        "[data-bubble], [data-tendy-press], [data-compass], [data-card], [data-ask], [data-board-column]",
      ),
    ]
      .map((one) => JSON.stringify(boxOf(one)))
      .join();
  return quiet(read, read(), performance.now(), performance.now() + WAIT_MS);
};

const boxOf = (element: Element): Box => {
  const rect = element.getBoundingClientRect();
  return {
    left: rect.left,
    top: rect.top,
    right: rect.right,
    bottom: rect.bottom,
  };
};

const said = (box: Box): string =>
  `${Math.round(box.left)},${Math.round(box.top)} to ${Math.round(box.right)},${Math.round(box.bottom)}`;

const sizeOf = (box: Box): string =>
  `${Math.round(box.right - box.left)}x${Math.round(box.bottom - box.top)}`;

const within = (box: Box, edge: Box): boolean =>
  box.left >= edge.left - LEEWAY_PX &&
  box.top >= edge.top - LEEWAY_PX &&
  box.right <= edge.right + LEEWAY_PX &&
  box.bottom <= edge.bottom + LEEWAY_PX;

const crossing = (one: Box, other: Box): boolean =>
  Math.min(one.right, other.right) - Math.max(one.left, other.left) >
    LEEWAY_PX &&
  Math.min(one.bottom, other.bottom) - Math.max(one.top, other.top) > LEEWAY_PX;

const areaOf = (box: Box): number =>
  Math.max(0, box.right - box.left) * Math.max(0, box.bottom - box.top);

const screenOf = (named: Named): ScreenWindow => ({
  measure: () => ({
    lights: NO_LIGHTS,
    width: innerWidth,
    height: innerHeight,
    touch: named.touch,
    settled: true,
    seen: { height: innerHeight, top: 0 },
  }),
  onChange: (changed) => {
    addEventListener("resize", changed);
    return () => removeEventListener("resize", changed);
  },
  reveal: () => {},
});

const openingInto = (into: Into): Opening => {
  if (into.kind === "garden")
    return openingOf([{ kind: "tendy", tendy: into.tendy }], {
      kind: "tendy",
      tendy: into.tendy,
    });
  if (into.kind === "home with a tab")
    return openingOf([{ kind: "tendy", tendy: into.tendy }], { kind: "home" });
  if (into.kind === "settings")
    return {
      ...HOME_OPENING,
      start: workspaceOf([{ kind: "settings" }], { kind: "settings" }),
    };
  return HOME_OPENING;
};

const drawnOn = (
  scene: Scene,
  named: Named,
  face: Face,
  stashed: Map<string, string>,
) => {
  document.documentElement.dataset.appearance = face;
  if (named.opens === "list")
    document.documentElement.style.setProperty("--duration-sheet", "0ms");
  const holder = document.createElement("div");
  holder.id = "root";
  document.body.append(holder);
  const screens = screensOf(screenOf(named), document.documentElement);
  const stored = fakeStored();
  const clock = manualClock(FIXTURE_NOW);
  scene.seen.forEach((tendy) => void stored.write(seenKey(tendy), {}));
  const script: Script = {
    "tendies.transcript": () =>
      answered({ rows: [], older: null, newer: null }),
    "boards.page": answersBodies(scene.bodies),
    "boards.phonePage": (asked) => {
      const held = scene.bodies.find(
        (one) => one.tendy === asked.tendy && one.page === asked.page,
      );
      if (!held) return failed(404, "unknown", `no page ${asked.page}`);
      const { body, revision } = held;
      return answered(
        body.kind === "scripted"
          ? { kind: "notCrossed", revision }
          : { kind: "crossed", body, revision },
      );
    },
    "tendies.picks": () => answered({ entries: [], ladders: ["agents"] }),
  };
  const client = fakeClient({
    live: [TALKING],
    reachable: true,
    stream: [scene.data],
    script,
  });
  const thrown: string[] = [];
  const root = createRoot(holder, {
    onUncaughtError: (error) => void thrown.push(String(error)),
    onCaughtError: (error) => void thrown.push(String(error)),
  });
  root.render(
    createElement(GardenApp, {
      practice: null,
      stashes: (key) => ({
        read: () => stashed.get(key) ?? foldedIfBubble(key),
        write: (text) => void stashed.set(key, text),
      }),
      stored,
      starts: memoryNotes().notes,
      client,
      clock,
      every: () => () => {},
      opening: named.opens === "list" ? HOME_OPENING : openingInto(scene.into),
      viewer: { timeZone: "UTC", locale: "en-US" },
      outside: {
        open: () => {},
        copy: async () => {},
        file: async () => ({ kind: "opened" as const }),
      },
      leaves: { random: () => 0, still: () => true },
      turn: (change: () => void) => Promise.resolve(change()),
      appearance: {
        chosen: () => face,
        face: () => face,
        choose: async () => null,
        watch: () => () => {},
      },
      ids: seqIds(),
      scroll: browserScroll,
      visibility: SHOWN,
      files: pickingNothing,
      reveal: revealInBrowser,
      alerts: ALERTS,
      updates: null,
      overlay: null,
      screens,
      reach: named.reach,
      platform: "mac",
    }),
  );
  return {
    holder,
    thrown,
    clock,
    show: client.show,
    remove: () => {
      root.unmount();
      screens.stop();
      holder.remove();
      if (named.opens === "list")
        document.documentElement.style.removeProperty("--duration-sheet");
      delete document.documentElement.dataset.appearance;
    },
  };
};

const paneOf = (holder: HTMLElement): HTMLElement | null =>
  holder
    .querySelector<HTMLElement>("[data-tendy-press]")
    ?.closest<HTMLElement>('[role="tabpanel"]') ?? null;

const openPartOf = (
  pane: Box,
  covered: Box | null,
  foot: readonly Box[],
): Box => {
  const under =
    covered === null
      ? null
      : {
          left: Math.max(pane.left, covered.left),
          top: Math.max(pane.top, covered.top),
          right: Math.min(pane.right, covered.right),
          bottom: Math.min(pane.bottom, covered.bottom),
        };
  const around: readonly Box[] =
    under === null || areaOf(under) === 0
      ? [pane]
      : [
          { ...pane, right: under.left },
          { ...pane, left: under.right },
          { ...pane, bottom: under.top },
          { ...pane, top: under.bottom },
        ];
  const open = around.reduce((best, one) =>
    areaOf(one) > areaOf(best) ? one : best,
  );
  const bottom = foot
    .filter((box) => crossing(box, open))
    .reduce((least, box) => Math.min(least, box.top), open.bottom);
  return { ...open, bottom };
};

const brokenWords = (box: HTMLElement): readonly string[] => {
  const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  const broken: string[] = [];
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const shown =
      node.parentElement !== null &&
      node.parentElement.getBoundingClientRect().width > 1;
    const text = node.textContent ?? "";
    for (const word of shown ? text.matchAll(/\S+/g) : []) {
      const range = document.createRange();
      range.setStart(node, word.index);
      range.setEnd(node, word.index + word[0].length);
      const lines = new Set(
        [...range.getClientRects()]
          .filter((rect) => rect.width > 0)
          .map((rect) => Math.round(rect.top)),
      ).size;
      if (lines > 1) broken.push(word[0]);
    }
  }
  return broken;
};

const outermostIn = (column: HTMLElement, inner: HTMLElement): HTMLElement => {
  const above = inner.parentElement;
  if (
    above === null ||
    above === column ||
    getComputedStyle(above).display === "contents"
  )
    return inner;
  return outermostIn(column, above);
};

const askFound = (
  holder: HTMLElement,
  where: string,
): { readonly asks: number; readonly found: readonly Finding[] } => {
  const column = holder.querySelector<HTMLElement>("[data-board-column]");
  const asks =
    column === null
      ? []
      : [
          ...column.querySelectorAll<HTMLElement>(
            "[data-ask], [data-call-line]",
          ),
        ];
  if (column === null || asks.length === 0)
    return {
      asks: 0,
      found: [
        { rule: "ask", said: `${where}: no ask's card stood on the canvas` },
      ],
    };
  const found = asks.flatMap((ask) => {
    const part = outermostIn(column, ask);
    const allowed = parseFloat(getComputedStyle(part).maxWidth);
    const style = getComputedStyle(column);
    const room =
      column.clientWidth -
      parseFloat(style.paddingLeft) -
      parseFloat(style.paddingRight);
    const measure = Number.isNaN(allowed) ? room : Math.min(allowed, room);
    const wide = part.offsetWidth;
    const narrow =
      Math.abs(wide - measure) > LEEWAY_PX
        ? [
            {
              rule: "ask" as const,
              said: `${where}: the ask's card is ${wide} px wide where the column's measure is ${Math.round(measure)} px`,
            },
          ]
        : [];
    const broken = brokenWords(ask);
    const cut =
      broken.length === 0
        ? []
        : [
            {
              rule: "ask" as const,
              said: `${where}: the ask's card is ${wide} px wide and breaks ${broken.length} words over lines, first ${JSON.stringify(broken.slice(0, 3))}`,
            },
          ];
    return [...narrow, ...cut];
  });
  return { asks: asks.length, found };
};

const outlineFound = (
  holder: HTMLElement,
  where: string,
): { readonly outlined: number; readonly found: readonly Finding[] } => {
  const column = holder.querySelector<HTMLElement>("[data-board-column]");
  const outlined =
    column === null
      ? []
      : [...column.querySelectorAll<HTMLElement>("*")].filter(
          (one) =>
            getComputedStyle(one).outlineStyle !== "none" &&
            parseFloat(getComputedStyle(one).outlineWidth) > 0,
        );
  const found = outlined.flatMap((one) => {
    const box = boxOf(one);
    const inside = [...one.children]
      .map(boxOf)
      .filter((child) => areaOf(child) > 0);
    if (inside.length === 0) return [];
    const hugged = {
      left: Math.min(...inside.map((child) => child.left)),
      top: Math.min(...inside.map((child) => child.top)),
      right: Math.max(...inside.map((child) => child.right)),
      bottom: Math.max(...inside.map((child) => child.bottom)),
    };
    return within(box, hugged)
      ? []
      : [
          {
            rule: "outline" as const,
            said: `${where}: an outline runs round ${sizeOf(box)} at ${said(box)} while its card is ${sizeOf(hugged)} at ${said(hugged)}`,
          },
        ];
  });
  return { outlined: outlined.length, found };
};

const apartFound = (holder: HTMLElement, where: string): readonly Finding[] => {
  const named = [
    ...[...holder.querySelectorAll<HTMLElement>("[data-zoom]")].map((one) => ({
      name: "the zoom corner",
      box: boxOf(one),
    })),
    ...[...holder.querySelectorAll<HTMLElement>("[data-compass]")].map(
      (one) => ({ name: `the ${one.dataset.compass} arrow`, box: boxOf(one) }),
    ),
    ...[...holder.querySelectorAll<HTMLElement>("[data-tendy-press]")].map(
      (one) => ({ name: "the Tendy", box: boxOf(one) }),
    ),
    ...[...holder.querySelectorAll<HTMLElement>("[data-bubble]")].map(
      (one) => ({ name: "the bubble", box: boxOf(one) }),
    ),
  ];
  return named.flatMap((one, at) =>
    named
      .slice(at + 1)
      .filter((other) => crossing(one.box, other.box))
      .map((other) => ({
        rule: "apart" as const,
        said: `${where}: ${one.name} at ${said(one.box)} overlaps ${other.name} at ${said(other.box)}`,
      })),
  );
};

const placedFound = (
  holder: HTMLElement,
  where: string,
  pane: Box,
): readonly Finding[] => {
  const tendy = holder.querySelector<HTMLElement>("[data-tendy-press]");
  const bubble = holder.querySelector<HTMLElement>("[data-bubble]");
  const outside = [
    tendy === null ? null : { name: "the Tendy", box: boxOf(tendy) },
    bubble === null ? null : { name: "the bubble", box: boxOf(bubble) },
  ].flatMap((one) =>
    one === null || within(one.box, pane)
      ? []
      : [
          {
            rule: "inside" as const,
            said: `${where}: ${one.name} lies at ${said(one.box)}, outside its pane at ${said(pane)}`,
          },
        ],
  );
  const view = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
  const head = bubble?.firstElementChild ?? null;
  const composer =
    bubble?.querySelector<HTMLElement>("[data-composer]") ?? null;
  const shown =
    bubble === null
      ? []
      : [
          { name: "the bubble's head", part: head },
          { name: "the composer", part: composer },
        ].flatMap(({ name, part }) => {
          if (part === null)
            return [
              {
                rule: "head" as const,
                said: `${where}: ${name} was not drawn`,
              },
            ];
          const box = boxOf(part);
          return within(box, view) && within(box, boxOf(bubble))
            ? []
            : [
                {
                  rule: "head" as const,
                  said: `${where}: ${name} lies at ${said(box)}, not wholly in view in a ${innerWidth} by ${innerHeight} window inside the bubble at ${said(boxOf(bubble))}`,
                },
              ];
        });
  return [...outside, ...shown];
};

const homeFound = (holder: HTMLElement, where: string): readonly Finding[] => {
  const bubble = holder.querySelector<HTMLElement>("[data-bubble]");
  const strip = holder.querySelector<HTMLElement>("[data-garden-strip]");
  if (bubble === null || strip === null)
    return [
      {
        rule: "home",
        said: `${where}: Home drew ${bubble === null ? "no bubble" : "a bubble"} and ${strip === null ? "no head strip" : "a head strip"}`,
      },
    ];
  const top = boxOf(bubble).top;
  const foot = boxOf(strip).bottom;
  return top >= foot - LEEWAY_PX
    ? []
    : [
        {
          rule: "home",
          said: `${where}: the bubble's top is at y ${Math.round(top)}, above the foot of Home's head strip at y ${Math.round(foot)}`,
        },
      ];
};

const cardsIn = (
  holder: HTMLElement,
): readonly { readonly key: string; readonly box: Box }[] =>
  [
    ...holder.querySelectorAll<HTMLElement>("[data-board-column] [data-card]"),
  ].map((one) => ({ key: one.dataset.card ?? "", box: boxOf(one) }));

const openAround = (holder: HTMLElement): Box | null => {
  if (holder.matches("[data-board-sheet]")) {
    const page = holder.querySelector("[data-board-page]");
    return page === null ? null : boxOf(page);
  }
  const ground = holder.querySelector<HTMLElement>("[data-conversation]");
  if (ground === null) return null;
  const bubble = holder.querySelector<HTMLElement>("[data-bubble]");
  const foot = [
    ...holder.querySelectorAll<HTMLElement>("[data-zoom], [data-tendy-press]"),
  ].map(boxOf);
  return openPartOf(
    boxOf(ground),
    bubble === null ? null : boxOf(bubble),
    foot,
  );
};

const openOn = (holder: HTMLElement): Box | null => {
  const open = openAround(holder);
  if (open === null) return null;
  const send = holder.querySelector<HTMLElement>("[data-canvas-send]");
  const strip = send === null ? null : boxOf(send);
  if (strip === null || !crossing(strip, open)) return open;
  return strip.top - open.top < open.bottom - strip.bottom
    ? { ...open, top: Math.max(open.top, strip.bottom) }
    : { ...open, bottom: Math.min(open.bottom, strip.top) };
};

const AIMED =
  /changed drawings? (above|below|to the left|to the right)|asks: go to the question|questions (above|below|to the left|to the right) wait on you/;

const landsOn = (
  start: number,
  end: number,
  from: number,
  to: number,
): boolean => {
  const room = to - from;
  const margin = Math.max(
    OUTLINE_PX,
    Math.min(MARGIN_PX, (room - (end - start)) / 2),
  );
  const nearest = from + margin;
  const farthest = to - margin - (end - start);
  return (
    start >= Math.min(nearest, farthest) - LEEWAY_PX &&
    start <= Math.max(nearest, farthest) + LEEWAY_PX
  );
};

const landed = (box: Box, open: Box): boolean =>
  landsOn(box.left, box.right, open.left, open.right) &&
  landsOn(box.top, box.bottom, open.top, open.bottom);

const openSaid = (open: Box | null): string =>
  open === null
    ? ", for the canvas was not drawn"
    : ` at ${said(open)} with the margin`;

const leftSaid = (
  left: { readonly key: string; readonly box: Box } | undefined,
): string =>
  left === undefined
    ? "no card was left to bring in"
    : `${left.key} lies at ${said(left.box)}`;

const arrowsFound = async (
  holder: HTMLElement,
  where: string,
): Promise<{
  readonly pressed: number;
  readonly found: readonly Finding[];
}> => {
  const found: Finding[] = [];
  const words = [...holder.querySelectorAll<HTMLElement>("[data-compass]")]
    .map((one) => one.getAttribute("aria-label") ?? "")
    .filter((aim) => AIMED.test(aim));
  for (const aim of words) {
    const arrow = [
      ...holder.querySelectorAll<HTMLElement>("[data-compass]"),
    ].find((one) => one.getAttribute("aria-label") === aim);
    const before = openOn(holder);
    const was = cardsIn(holder)
      .filter((card) => before === null || !landed(card.box, before))
      .map((card) => card.key);
    arrow?.click();
    await settledOn(holder);
    const open = openOn(holder);
    const came = cardsIn(holder).filter(
      (card) =>
        was.includes(card.key) && open !== null && landed(card.box, open),
    );
    const left = cardsIn(holder).find((card) => was.includes(card.key));
    if (arrow !== undefined && (open === null || came.length === 0))
      found.push({
        rule: "arrow",
        said: `${where}: a press on the arrow "${aim}" landed no card inside the open part${openSaid(open)}; ${leftSaid(left)}`,
      });
  }
  return { pressed: words.length, found };
};

const stepPress = (holder: HTMLElement): HTMLElement | undefined =>
  [
    ...holder.querySelectorAll<HTMLElement>(
      "[data-bubble] button, [data-talk-head] button",
    ),
  ].find((one) =>
    /^Make it (bigger|smaller)$/.test(one.getAttribute("aria-label") ?? ""),
  );

const zoomOn = (holder: HTMLElement): string =>
  holder.querySelector<HTMLElement>(
    '[data-zoom] button[aria-label="Back to 100 %"]',
  )?.textContent ?? "no zoom";

const zoomedOut = (holder: HTMLElement): void =>
  holder
    .querySelector<HTMLElement>(`[data-zoom] button[aria-label^="Zoom out"]`)
    ?.click();

const typedInto = (
  box: HTMLInputElement | HTMLTextAreaElement,
  words: string,
): void => {
  Object.getOwnPropertyDescriptor(
    Object.getPrototypeOf(box),
    "value",
  )?.set?.call(box, words);
  box.dispatchEvent(new Event("input", { bubbles: true }));
  box.dispatchEvent(
    new KeyboardEvent("keydown", {
      key: "Enter",
      metaKey: true,
      bubbles: true,
    }),
  );
};

const wordBoxes = (
  holder: HTMLElement,
): readonly { readonly word: string; readonly box: Box }[] => {
  const column = holder.querySelector<HTMLElement>("[data-board-column]");
  if (column === null) return [];
  const walker = document.createTreeWalker(column, NodeFilter.SHOW_TEXT);
  const boxes: { readonly word: string; readonly box: Box }[] = [];
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const text = node.textContent ?? "";
    const outside =
      node.parentElement !== null &&
      node.parentElement.closest("[data-card-bar]") === null;
    for (const word of outside ? text.matchAll(/\S+/g) : []) {
      const range = document.createRange();
      range.setStart(node, word.index);
      range.setEnd(node, word.index + word[0].length);
      boxes.push(
        ...[...range.getClientRects()]
          .filter((rect) => rect.width > 0)
          .map((rect) => ({
            word: word[0],
            box: {
              left: rect.left,
              top: rect.top,
              right: rect.right,
              bottom: rect.bottom,
            },
          })),
      );
    }
  }
  return [
    ...boxes,
    ...[...column.querySelectorAll("iframe")].map((frame) => ({
      word: "a page's words",
      box: boxOf(frame),
    })),
  ];
};

const coveredWords = (
  holder: HTMLElement,
  where: string,
  words: "counted" | "taller than the open part",
): readonly Finding[] => {
  const bar = holder.querySelector<HTMLElement>("[data-card-bar]");
  if (bar === null) return [];
  const box = boxOf(bar);
  const under =
    words === "counted"
      ? wordBoxes(holder).filter((one) => crossing(one.box, box))
      : [];
  const others = cardsIn(holder).filter(
    (one) =>
      one.key !==
        holder.querySelector<HTMLElement>("[data-card][data-selected]")?.dataset
          .card && crossing(one.box, box),
  );
  return [
    ...(under.length === 0
      ? []
      : [
          {
            rule: "bar" as const,
            said: `${where}: the bar at ${said(box)} covers ${under.length} words, first ${JSON.stringify(under.slice(0, 3).map((one) => one.word))}`,
          },
        ]),
    ...others.map((one) => ({
      rule: "bar" as const,
      said: `${where}: the bar at ${said(box)} lies over ${one.key} at ${said(one.box)}`,
    })),
  ];
};

const ringFound = (
  holder: HTMLElement,
  card: HTMLElement,
  where: string,
): readonly Finding[] => {
  const marked = boxOf(card);
  const style = getComputedStyle(card);
  const scale =
    card.offsetWidth === 0
      ? 1
      : (marked.right - marked.left) / card.offsetWidth;
  const out =
    (Number.parseFloat(style.outlineOffset) +
      Number.parseFloat(style.outlineWidth)) *
    scale;
  const ring = {
    left: marked.left - out,
    top: marked.top - out,
    right: marked.right + out,
    bottom: marked.bottom + out,
  };
  const sticking = [
    ...card.querySelectorAll<HTMLElement>("[data-drawing-card]"),
  ].filter((one) => !within(boxOf(one), marked));
  const bar = holder.querySelector<HTMLElement>(
    "[data-card-bar] [role=toolbar]",
  );
  const onRing = bar !== null && crossing(boxOf(bar), ring);
  return [
    ...sticking.map((one) => ({
      rule: "selectedRing" as const,
      said: `${where}: the ring marks ${said(marked)} but the card it draws lies at ${said(boxOf(one))}`,
    })),
    ...(onRing
      ? [
          {
            rule: "selectedRing" as const,
            said: `${where}: the bar at ${said(boxOf(bar!))} lies on the ring at ${said(ring)}`,
          },
        ]
      : []),
  ];
};

const panned = async (holder: HTMLElement, down: number): Promise<void> => {
  holder.querySelector<HTMLElement>("[data-conversation]")?.dispatchEvent(
    new WheelEvent("wheel", {
      deltaY: down,
      bubbles: true,
      cancelable: true,
    }),
  );
  await settledOn(holder);
};

const inOpen = (holder: HTMLElement, card: HTMLElement): boolean => {
  const open = openAround(holder);
  return open !== null && crossing(boxOf(card), open);
};

type Handled = {
  readonly found: readonly Finding[];
  readonly bars: number;
  readonly sends: number;
  readonly reopens: number;
  readonly spots: number;
  readonly phones: number;
  readonly headBars: number;
};

const NOTHING_HANDLED: Handled = {
  found: [],
  bars: 0,
  sends: 0,
  reopens: 0,
  spots: 0,
  phones: 0,
  headBars: 0,
};

const rowsFound = (
  holder: HTMLElement,
  where: string,
): { readonly rows: number; readonly found: readonly Finding[] } => {
  const lines = [
    ...holder.querySelectorAll<HTMLElement>(
      ':is([data-bubble], [data-talk-page]) [data-trace="message"] > [role="button"]',
    ),
  ].filter(
    (one) =>
      /comments? on/.test(one.textContent ?? "") && areaOf(boxOf(one)) > 0,
  );
  const found = lines.flatMap((line) =>
    [line, ...line.querySelectorAll<HTMLElement>("*")]
      .filter(
        (one) =>
          one.scrollWidth > one.clientWidth + LEEWAY_PX ||
          getComputedStyle(one).textOverflow === "ellipsis",
      )
      .map((one) => ({
        rule: "row" as const,
        said: `${where}: "${(one.textContent ?? "").slice(0, 60)}" in the line "${(line.textContent ?? "").slice(0, 60)}" is cut, ${one.clientWidth} px shown of ${one.scrollWidth}`,
      })),
  );
  return { rows: lines.length, found };
};

const fixerOn = async (
  named: Named,
): Promise<{ readonly fixers: number; readonly found: readonly Finding[] }> => {
  const where = `${FIXERS.name}, ${named.name}, light`;
  const drawn = drawnOn(FIXERS, named, "light", new Map());
  const holder = drawn.holder;
  await until(
    () =>
      holder.querySelector("[data-tendy-press]") !== null &&
      holder.querySelector("[data-garden-strip], [data-conversation]") !== null,
    performance.now() + WAIT_MS,
  );
  await rendered(holder);
  await settledOn(holder);
  const pane = paneOf(holder);
  const words = pane?.textContent ?? "";
  const found: Finding[] = [];
  if (pane === null)
    found.push({
      rule: "fixer",
      said: `${where}: no pane holding a Tendy was drawn`,
    });
  if (
    pane !== null &&
    pane.querySelector("[data-conversation] [data-tendy-press]") === null
  )
    found.push({
      rule: "fixer",
      said: `${where}: the garden drew no canvas with its Tendy, only ${pane.querySelector("[data-board-column]") !== null ? "a column" : "something else"}`,
    });
  if (/no region by that name/.test(words) || /\blandable\b/.test(words))
    found.push({
      rule: "fixer",
      said: `${where}: a line names a region: ${JSON.stringify(words.match(/[^.]*no region by that name[^.]*\.?\s*\S*/)?.[0] ?? "landable")}`,
    });
  drawn.remove();
  return { fixers: pane === null ? 0 : 1, found };
};

const handledFound = async (
  holder: HTMLElement,
  where: string,
): Promise<Handled> => {
  const found: Finding[] = [];
  const titled = () =>
    [
      ...holder.querySelectorAll<HTMLElement>(
        "[data-board-column] [data-card]",
      ),
    ].filter(
      (one) =>
        one.closest("[data-ask]") === null &&
        one.querySelector("[data-ask]") === null &&
        one.querySelector("h1, h2, h3, h4, h5, h6") !== null,
    );
  const open = openOn(holder);
  const candidates = titled();
  const first = candidates[0];
  if (
    open !== null &&
    first !== undefined &&
    !candidates.some((one) => inOpen(holder, one))
  ) {
    await panned(holder, boxOf(first).top - open.top - CUT_PX);
  }
  const cards = titled()
    .filter((one) => inOpen(holder, one))
    .sort((one, other) => boxOf(other).top - boxOf(one).top);
  const card = cards[cards.length - 1];
  if (card === undefined)
    return {
      ...NOTHING_HANDLED,
      found: [
        {
          rule: "bar",
          said: `${where}: no card with a head stood on the canvas to select`,
        },
      ],
    };
  let bars = 0;
  for (const one of cards) {
    one.querySelector<HTMLElement>("h1, h2, h3, h4, h5, h6")?.click();
    await settledOn(holder);
    const drawn = holder.querySelector("[data-card-bar]") !== null;
    if (!drawn)
      found.push({
        rule: "bar",
        said: `${where}: selecting ${one.dataset.card} drew no bar`,
      });
    found.push(
      ...coveredWords(
        holder,
        `${where}, ${one.dataset.card} selected`,
        "counted",
      ),
      ...ringFound(holder, one, `${where}, ${one.dataset.card} selected`),
    );
    bars += drawn ? 1 : 0;
  }
  const stacked = cardsIn(holder).filter((one) =>
    cardsIn(holder).some(
      (other) =>
        other.key !== one.key &&
        one.box.top - other.box.bottom >= 0 &&
        one.box.top - other.box.bottom < CUT_PX,
    ),
  );
  const lower = [
    ...holder.querySelectorAll<HTMLElement>("[data-board-column] [data-card]"),
  ].find(
    (one) =>
      stacked.some((close) => close.key === one.dataset.card) &&
      one.closest("[data-ask]") === null &&
      one.querySelector("h1, h2, h3, h4, h5, h6") !== null,
  );
  const room = openOn(holder);
  if (lower !== undefined && room !== null) {
    await panned(holder, boxOf(lower).top - room.top - CUT_PX * 3);
    lower.querySelector<HTMLElement>("h1, h2, h3, h4, h5, h6")?.click();
    await settledOn(holder);
    const drawn = holder.querySelector("[data-card-bar]") !== null;
    if (!drawn)
      found.push({
        rule: "bar",
        said: `${where}: ${lower.dataset.card}, just below another card at ${said(boxOf(lower))}, drew no bar`,
      });
    found.push(
      ...coveredWords(
        holder,
        `${where}, ${lower.dataset.card} selected just below another card`,
        "counted",
      ),
    );
    bars += drawn ? 1 : 0;
    card.querySelector<HTMLElement>("h1, h2, h3, h4, h5, h6")?.click();
    await settledOn(holder);
  }
  const before = openOn(holder);
  await panned(
    holder,
    before === null ? 0 : boxOf(card).top - before.top + CUT_PX,
  );
  const cut = holder.querySelector("[data-card-bar]") !== null;
  if (!cut)
    found.push({
      rule: "bar",
      said: `${where}: ${card.dataset.card}, cut by the open part's top at ${said(boxOf(card))}, drew no bar`,
    });
  const taller =
    room !== null &&
    boxOf(card).bottom - boxOf(card).top > room.bottom - room.top;
  found.push(
    ...coveredWords(
      holder,
      `${where}, ${card.dataset.card} cut by the open part's top`,
      taller ? "taller than the open part" : "counted",
    ),
  );
  bars += cut ? 1 : 0;
  const bar = holder.querySelector<HTMLElement>("[data-card-bar]");
  bar?.querySelector<HTMLElement>('button[aria-label^="Comment on"]')?.click();
  await settledOn(holder);
  const box = holder.querySelector<HTMLInputElement | HTMLTextAreaElement>(
    '[data-card-bar] [aria-label="Comment"]',
  );
  if (box !== null) typedInto(box, "Water the bed by the pond first.");
  await settledOn(holder);
  const line = holder.querySelector<HTMLElement>("[data-canvas-send]");
  if (line === null)
    found.push({
      rule: "send",
      said: `${where}: a comment on ${card.dataset.card} drew no Send line`,
    });
  await panned(holder, 6_000);
  const ground = holder.querySelector<HTMLElement>("[data-conversation]");
  const out =
    ground !== null &&
    areaOf(boxOf(card)) > 0 &&
    !crossing(boxOf(card), boxOf(ground));
  const drawnOut = out && holder.querySelector("[data-card-bar]") !== null;
  if (drawnOut)
    found.push({
      rule: "bar",
      said: `${where}: ${card.dataset.card} lies at ${said(boxOf(card))}, wholly out of the pane at ${said(boxOf(ground))}, and its bar is still drawn at ${said(boxOf(holder.querySelector("[data-card-bar]")!))}`,
    });
  const aims = [...holder.querySelectorAll<HTMLElement>("[data-compass]")]
    .map((one) => one.getAttribute("aria-label") ?? "")
    .filter((aim) => AIMED.test(aim));
  for (const aim of aims) {
    [...holder.querySelectorAll<HTMLElement>("[data-compass]")]
      .find((one) => one.getAttribute("aria-label") === aim)
      ?.click();
    await settledOn(holder);
    const send = holder.querySelector<HTMLElement>("[data-canvas-send]");
    const after = openOn(holder);
    const strip = send === null ? null : boxOf(send);
    const under =
      strip === null || after === null
        ? []
        : cardsIn(holder).filter(
            (one) =>
              crossing(one.box, after) &&
              crossing(one.box, strip) &&
              !(
                one.box.bottom - one.box.top > strip.top - after.top &&
                one.box.top >= after.top &&
                one.box.top < strip.top
              ),
          );
    found.push(
      ...under.map((one) => ({
        rule: "send" as const,
        said: `${where}: after the arrow "${aim}" ${one.key} lies at ${said(one.box)}, under the Send line at ${said(strip!)}`,
      })),
    );
  }
  const headed = await headBarFound(holder, card, where);
  return {
    ...NOTHING_HANDLED,
    found: [...found, ...headed.found],
    bars: bars + (out ? 1 : 0),
    sends: line === null ? 0 : aims.length,
    headBars: headed.headBars,
  };
};

const headBarFound = async (
  holder: HTMLElement,
  card: HTMLElement,
  where: string,
): Promise<Handled> => {
  const ground = holder.querySelector<HTMLElement>("[data-conversation]");
  const first = openOn(holder);
  if (ground === null || first === null)
    return {
      ...NOTHING_HANDLED,
      found: [{ rule: "headBar", said: `${where}: the canvas was not drawn` }],
    };
  await panned(holder, boxOf(card).top - first.top - CUT_PX);
  card.querySelector<HTMLElement>("h1, h2, h3, h4, h5, h6")?.click();
  await settledOn(holder);
  const pane = boxOf(ground);
  await panned(holder, boxOf(card).top - (pane.bottom - CUT_PX / 3));
  const open = openOn(holder);
  const box = boxOf(card);
  const headOnly =
    open !== null &&
    box.top < pane.bottom &&
    box.top >= open.bottom - LEEWAY_PX;
  if (!headOnly || open === null)
    return {
      ...NOTHING_HANDLED,
      found: [
        {
          rule: "headBar",
          said: `${where}: ${card.dataset.card} could not be panned to stand with only its head in the pane, below the open part: it lies at ${said(box)}, the open part at ${open === null ? "nothing" : said(open)}, the pane at ${said(pane)}`,
        },
      ],
    };
  const bar = holder.querySelector<HTMLElement>("[data-card-bar]");
  if (bar === null)
    return {
      ...NOTHING_HANDLED,
      headBars: 1,
      found: [
        {
          rule: "headBar",
          said: `${where}: ${card.dataset.card} is selected with its head in the pane at ${said(box)}, below the open part at ${said(open)}, and draws no bar`,
        },
      ],
    };
  const inside = within(boxOf(bar), open);
  return {
    ...NOTHING_HANDLED,
    headBars: 1,
    found: inside
      ? []
      : [
          {
            rule: "headBar",
            said: `${where}: ${card.dataset.card}'s bar lies at ${said(boxOf(bar))}, not inside the open part at ${said(open)}`,
          },
        ],
  };
};

const pointerClick = (element: Element, x: number, y: number): void =>
  void element.dispatchEvent(
    new MouseEvent("click", {
      bubbles: true,
      cancelable: true,
      detail: 1,
      clientX: x,
      clientY: y,
    }),
  );

const inCard = (card: HTMLElement, drawing: HTMLElement): string => {
  const outer = boxOf(card);
  const inner = boxOf(drawing);
  return `${Math.round(inner.left - outer.left)},${Math.round(inner.top - outer.top)} ${sizeOf(inner)}`;
};

const pinsFound = (card: HTMLElement, where: string): readonly Finding[] => {
  const pins = [...card.querySelectorAll<HTMLElement>("[data-spot-pin]")];
  if (pins.length < 2)
    return [
      {
        rule: "pins",
        said: `${where}: ${pins.length} pins were drawn where two were placed`,
      },
    ];
  const seen = pins.map((pin) => ({
    name: pin.textContent ?? "",
    box: boxOf(pin.firstElementChild ?? pin),
  }));
  const overlaps = seen.flatMap((one, at) =>
    seen
      .slice(at + 1)
      .filter((other) => crossing(one.box, other.box))
      .map((other) => ({
        rule: "pins" as const,
        said: `${where}: pin ${one.name} at ${said(one.box)} overlaps pin ${other.name} at ${said(other.box)}`,
      })),
  );
  const small = pins.flatMap((pin) => {
    const wide = boxOf(pin).right - boxOf(pin).left;
    return Math.abs(wide - PRESS_PX) > LEEWAY_PX
      ? [
          {
            rule: "pins" as const,
            said: `${where}: pin ${pin.textContent} takes a press in ${Math.round(wide)} px, not ${PRESS_PX}`,
          },
        ]
      : [];
  });
  return [...overlaps, ...small];
};

const middleOf = (
  pin: HTMLElement,
): { readonly x: number; readonly y: number } => {
  const box = boxOf(pin.firstElementChild ?? pin);
  return { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 };
};

const nearestTo = (
  pins: readonly HTMLElement[],
  x: number,
  y: number,
): HTMLElement | undefined =>
  [...pins].sort(
    (one, other) =>
      Math.hypot(middleOf(one).x - x, middleOf(one).y - y) -
      Math.hypot(middleOf(other).x - x, middleOf(other).y - y),
  )[0];

const tapAtFoot = async (
  holder: HTMLElement,
  page: HTMLElement,
  pin: HTMLElement,
): Promise<void> => {
  page.scrollTop += boxOf(pin).bottom - boxOf(page).bottom + PRESS_PX;
  await settledOn(holder);
  const { x, y } = middleOf(pin);
  const target = document.elementFromPoint(x, y);
  if (target) pointerClick(target, x, y);
  await settledOn(holder);
};

const pressesFound = async (
  holder: HTMLElement,
  page: HTMLElement,
  card: HTMLElement,
  where: string,
): Promise<readonly Finding[]> => {
  const found: Finding[] = [];
  for (const pin of [
    ...card.querySelectorAll<HTMLElement>("[data-spot-pin]"),
  ]) {
    for (const [dx, dy] of [
      [-NEAR_PX, 0],
      [NEAR_PX, 0],
      [0, -NEAR_PX],
      [0, NEAR_PX],
    ] as const) {
      const pins = [...card.querySelectorAll<HTMLElement>("[data-spot-pin]")];
      const x = middleOf(pin).x + dx;
      const y = middleOf(pin).y + dy;
      const near = nearestTo(pins, x, y);
      const target = document.elementFromPoint(x, y);
      if (target !== null) pointerClick(target, x, y);
      await settledOn(holder);
      const opened = pins.find(
        (one) => one.getAttribute("aria-expanded") === "true",
      );
      if (opened !== near)
        found.push({
          rule: "pins",
          said: `${where}: a press ${NEAR_PX} px from pin ${pin.textContent}'s middle at ${Math.round(x)},${Math.round(y)} opened ${opened === undefined ? `nothing, landing on ${target?.tagName ?? "nothing"}` : `pin ${opened.textContent}`}, where pin ${near?.textContent ?? "none"}'s middle is nearer`,
        });
      if (opened !== undefined)
        pointerClick(opened, middleOf(opened).x, middleOf(opened).y);
      await settledOn(holder);
    }
  }
  const [first, second] = card.querySelectorAll<HTMLElement>("[data-spot-pin]");
  if (first && second) {
    const before = page.scrollTop;
    for (const pin of [first, second]) {
      await tapAtFoot(holder, page, pin);
      const box = card.querySelector("[data-spot-box]");
      if (
        pin.getAttribute("aria-expanded") !== "true" ||
        !box ||
        !within(boxOf(box), boxOf(page))
      )
        found.push({
          rule: "pins",
          said: `${where}: tapping pin ${pin.textContent} left its comment ${box ? said(boxOf(box)) : "undrawn"}, board ${said(boxOf(page))}`,
        });
    }
    second.click();
    page.scrollTop = before;
    await settledOn(holder);
  }
  return found;
};

const besidePins = (
  card: HTMLElement,
): { readonly x: number; readonly y: number } | null => {
  const seen = [...card.querySelectorAll<HTMLElement>("[data-spot-pin]")].map(
    (pin) => boxOf(pin.firstElementChild ?? pin),
  );
  const right = [...seen].sort((one, other) => other.left - one.left)[0];
  return right === undefined
    ? null
    : { x: right.left + (right.right - right.left) * 1.25, y: right.bottom };
};

const spotsFound = async (
  holder: HTMLElement,
  where: string,
  touch: boolean,
): Promise<Handled> => {
  const found: Finding[] = [];
  const pane = touch
    ? holder.querySelector<HTMLElement>("[data-board-page]")
    : paneOf(holder);
  const drawing = holder.querySelector<HTMLElement>(
    "[data-board-column] [data-card] [data-drawing]",
  );
  const card = drawing?.closest<HTMLElement>("[data-card]") ?? null;
  if (drawing === null || card === null || pane === null)
    return {
      ...NOTHING_HANDLED,
      found: [
        {
          rule: "still",
          said: `${where}: no words page with a drawing stood on the canvas`,
        },
      ],
    };
  if (touch) {
    card.scrollIntoView({ block: "start" });
    await settledOn(holder);
  }
  // The card stays put while the comment bar changes in a React effect.
  // Quiet geometry alone cannot say which control is ready to take Escape.
  const shown = async (selector: string): Promise<HTMLElement | null> => {
    const find = () => holder.querySelector<HTMLElement>(selector);
    await until(() => find() !== null, performance.now() + WAIT_MS);
    return find();
  };
  const pressComment = async (): Promise<HTMLElement | null> => {
    const press = await shown(
      '[data-card-bar] button[aria-label^="Comment on"]',
    );
    if (press === null) return null;
    pointerClick(press, 0, 0);
    const layer = await shown("[data-spot-layer]");
    await settledOn(holder);
    return layer;
  };
  pointerClick(card, boxOf(card).left + 8, boxOf(card).top + 8);
  await settledOn(holder);
  const unasked = inCard(card, drawing);
  const aiming = await pressComment();
  if (aiming === null)
    return {
      ...NOTHING_HANDLED,
      found: [
        {
          rule: "wholeStill",
          said: `${where}: Comment by pointer did not ask for a spot before Escape`,
        },
      ],
    };
  const escape = (target: HTMLElement): void =>
    void target.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
  escape(aiming);
  const field = '[aria-label="Comment"]';
  const comment = await shown(field);
  await settledOn(holder);
  const escaped = inCard(card, drawing);
  if (comment === null || !holder.contains(comment))
    found.push({
      rule: "wholeStill",
      said: `${where}: Esc while a spot was asked for opened no comment on the page as a whole`,
    });
  if (escaped !== unasked)
    found.push({
      rule: "wholeStill",
      said: `${where}: the drawing lay in its card at ${unasked} before asking for a spot and at ${escaped} with the comment on the page as a whole open after Esc`,
    });
  if (comment !== null) {
    escape(comment);
    await until(
      () => holder.querySelector(field) === null,
      performance.now() + WAIT_MS,
    );
  }
  await settledOn(holder);
  if (!holder.isConnected || holder.querySelector(field) !== null)
    return {
      ...NOTHING_HANDLED,
      found: [
        ...found,
        {
          rule: "wholeStill",
          said: `${where}: Escape did not return from the whole-page comment to the board`,
        },
      ],
    };
  if (touch)
    found.push(
      ...pinsFound(card, where),
      ...(await pressesFound(holder, pane, card, where)),
    );
  const keys = [...card.querySelectorAll<HTMLElement>("[data-spot-pin]")].map(
    (pin) => pin.dataset.spotPin,
  );
  const beside = touch ? besidePins(card) : null;
  const before = inCard(card, drawing);
  const layer = await pressComment();
  const during = inCard(card, drawing);
  const asking = holder.querySelector<HTMLElement>("[data-asking]");
  const paneBox = boxOf(pane);
  if (
    touch &&
    (asking === null ||
      boxOf(asking).right > paneBox.right + LEEWAY_PX ||
      boxOf(asking).left < paneBox.left - LEEWAY_PX)
  )
    found.push({
      rule: "asking",
      said:
        asking === null
          ? `${where}: no line asked for a spot`
          : `${where}: the line asking for a spot lies at ${said(boxOf(asking))}, past the pane at ${said(paneBox)}`,
    });
  if (
    touch &&
    asking !== null &&
    (!asking.closest("[data-card-bar]") || !within(boxOf(asking), paneBox))
  )
    found.push({
      rule: "askingOver",
      said: `${where}: the line asking for a spot lies at ${said(boxOf(asking))}, not in the visible bar of the card`,
    });
  if (touch) found.push(...askingOffFound(holder, drawing, where));
  if (layer === null)
    return {
      ...NOTHING_HANDLED,
      found: [
        ...found,
        {
          rule: "still",
          said: `${where}: Comment by pointer did not ask for a spot`,
        },
      ],
    };
  const room = touch ? null : openOn(holder);
  if (room !== null)
    await panned(holder, boxOf(drawing).top - room.top - CUT_OFF_PX);
  const spot = boxOf(drawing);
  const tap = beside ?? {
    x: spot.left + (spot.right - spot.left) * CORNER_ACROSS,
    y: spot.top + (spot.bottom - spot.top) * CORNER_DOWN,
  };
  pointerClick(layer, tap.x, tap.y);
  await settledOn(holder);
  const placed = [
    ...card.querySelectorAll<HTMLElement>("[data-spot-pin]"),
  ].find((pin) => !keys.includes(pin.dataset.spotPin));
  const seenPx =
    placed === undefined
      ? 0
      : boxOf(placed.firstElementChild ?? placed).right -
        boxOf(placed.firstElementChild ?? placed).left;
  if (touch && beside === null)
    found.push({
      rule: "tapped",
      said: `${where}: no pin stood to tap beside`,
    });
  if (touch && placed === undefined)
    found.push({
      rule: "tapped",
      said: `${where}: a tap at ${Math.round(tap.x)},${Math.round(tap.y)} placed no pin`,
    });
  if (
    touch &&
    placed !== undefined &&
    Math.hypot(middleOf(placed).x - tap.x, middleOf(placed).y - tap.y) >
      seenPx + LEEWAY_PX
  )
    found.push({
      rule: "tapped",
      said: `${where}: a tap at ${Math.round(tap.x)},${Math.round(tap.y)} placed pin ${placed.textContent} with its middle at ${Math.round(middleOf(placed).x)},${Math.round(middleOf(placed).y)}, more than its seen ${Math.round(seenPx)} px away`,
    });
  const after = inCard(card, drawing);
  if (during !== before || after !== before)
    found.push({
      rule: "still",
      said: `${where}: the drawing lay in its card at ${before} before asking for a spot, ${during} while asking and ${after} after`,
    });
  const boxed = async (at: string): Promise<number> => {
    const box = holder.querySelector<HTMLElement>("[data-spot-box]");
    const open = openOn(holder);
    const pinOut =
      placed !== undefined &&
      open !== null &&
      !crossing(boxOf(placed.firstElementChild ?? placed), open);
    if (
      box === null &&
      open !== null &&
      (!crossing(boxOf(card), open) || pinOut)
    )
      return 1;
    if (box === null || open === null) {
      const bubble = holder.querySelector("[data-bubble]");
      found.push({
        rule: "spotBox",
        said: `${where}, ${at}: ${box === null ? `no comment's box was drawn, with the bubble at ${bubble === null ? "nothing" : said(boxOf(bubble))} and the open part at ${open === null ? "nothing" : said(open)}` : "the canvas was not drawn"}`,
      });
      return 0;
    }
    if (!within(boxOf(box), open))
      found.push({
        rule: "spotBox",
        said: `${where}, ${at}: the comment's box lies at ${said(boxOf(box))}, not wholly inside the open part at ${said(open)}`,
      });
    const bar = holder.querySelector<HTMLElement>("[data-card-bar]");
    if (bar !== null && crossing(boxOf(box), boxOf(bar)))
      found.push({
        rule: "boxBar",
        said: `${where}, ${at}: the comment's box at ${said(boxOf(box))} covers its card's bar at ${said(boxOf(bar))}`,
      });
    return 1;
  };
  if (touch) {
    const spots = await boxed("on the board");
    pane.scrollTop = 0;
    await settledOn(holder);
    const box = holder.querySelector("[data-spot-box]");
    if (
      !placed ||
      crossing(boxOf(placed), paneBox) ||
      (box !== null &&
        (!within(boxOf(box), boxOf(drawing)) || crossing(boxOf(box), paneBox)))
    )
      found.push({
        rule: "spotBox",
        said: `${where}: the comment did not scroll away with its pin`,
      });
    return { ...NOTHING_HANDLED, found, spots, phones: 1 };
  }
  const folded = await boxed("the bubble folded");
  holder.querySelector<HTMLElement>("[data-tendy-press]")?.click();
  await settledOn(holder);
  const opened =
    holder.querySelector("[data-bubble]") === null
      ? 0
      : await boxed("the bubble open");
  holder.querySelector<HTMLElement>("[data-tendy-press]")?.click();
  await settledOn(holder);
  await panned(holder, 6_000);
  const open = openOn(holder);
  const out = open !== null && !crossing(boxOf(card), open);
  if (out && holder.querySelector("[data-spot-box]") !== null)
    found.push({
      rule: "spotBox",
      said: `${where}: the card lies at ${said(boxOf(card))}, out of the open part at ${said(open!)}, and its comment's box is still drawn at ${said(boxOf(holder.querySelector("[data-spot-box]")!))}`,
    });
  return {
    ...NOTHING_HANDLED,
    found,
    spots: folded + opened + (out ? 1 : 0),
  };
};

type Opened = {
  readonly drawn: ReturnType<typeof drawnOn>;
  readonly board: HTMLElement;
  readonly panel: HTMLElement | null;
  readonly ready: boolean;
};

const pressOn = (
  find: () => HTMLElement | null | undefined,
): Promise<boolean> =>
  until(() => {
    const press = find();
    if (!press) return false;
    const { left, top, width, height } = press.getBoundingClientRect();
    if (
      !press.contains(
        document.elementFromPoint(left + width / 2, top + height / 2),
      )
    )
      return false;
    press.click();
    return true;
  }, performance.now() + WAIT_MS);

const openedOn = async (
  scene: Scene,
  named: Named,
  face: Face,
  stashed: Map<string, string>,
): Promise<Opened> => {
  const drawn = drawnOn(scene, named, face, stashed);
  const holder = drawn.holder;
  const garden = scene.into.kind === "garden";
  if (named.opens === "list") {
    const row =
      scene.into.kind === "garden"
        ? `[data-talk="${scene.into.tendy}"]`
        : "[data-home-bar]";
    const ready =
      (await pressOn(() => holder.querySelector<HTMLElement>(row))) &&
      (await pressOn(() =>
        holder.querySelector<HTMLElement>("[data-talk-page] [data-board-line]"),
      )) &&
      (await until(
        () =>
          document.querySelector(
            garden
              ? "[data-board-sheet] [data-board-column] [data-call-line]"
              : "[data-board-sheet] [data-garden-strip]",
          ) !== null,
        performance.now() + WAIT_MS,
      ));
    const sheet = document.querySelector<HTMLElement>("[data-board-sheet]");
    if (sheet !== null) {
      await rendered(sheet);
      await settledOn(sheet);
    }
    return { drawn, board: sheet ?? holder, panel: sheet, ready };
  }
  const ready = await until(
    () =>
      holder.querySelector("[data-tendy-press]") !== null &&
      (!garden ||
        holder.querySelector("[data-board-column] [data-ask]") !== null),
    performance.now() + WAIT_MS,
  );
  await rendered(holder);
  await settledOn(holder);
  return { drawn, board: holder, panel: paneOf(holder), ready };
};

const reopenFound = async (
  scene: Scene,
  named: Named,
  face: Face,
  where: string,
): Promise<Handled> => {
  const stashed = new Map<string, string>();
  const first = await openedOn(scene, named, face, stashed);
  const onPhone = named.opens === "list";
  const pageOf = (opened: Opened) =>
    opened.board.querySelector<HTMLElement>("[data-board-page]");
  const placeOf = (opened: Opened) =>
    onPhone ? pageOf(opened)?.scrollTop : zoomOn(opened.drawn.holder);
  if (onPhone) {
    const page = pageOf(first);
    if (page) page.scrollTop = page.clientHeight;
  } else {
    zoomedOut(first.drawn.holder);
    await settledOn(first.drawn.holder);
    zoomedOut(first.drawn.holder);
  }
  await settledOn(first.board);
  const left = placeOf(first);
  first.drawn.remove();
  if (!first.ready || !left || left === "no zoom")
    return {
      ...NOTHING_HANDLED,
      found: [
        {
          rule: "reopen",
          said: `${where}: no ${onPhone ? "scroll position" : "zoom"} to restore`,
        },
      ],
    };
  const reads: string[] = [];
  for (const _ of [1, 2]) {
    const again = await openedOn(scene, named, face, stashed);
    reads.push(again.ready ? String(placeOf(again)) : "missing");
    again.drawn.remove();
  }
  const drifted = reads.filter((read) => read !== String(left));
  return {
    ...NOTHING_HANDLED,
    reopens: reads.length,
    found:
      drifted.length === 0
        ? []
        : [
            {
              rule: "reopen",
              said: `${where}: the ${onPhone ? "scroll position" : "zoom"} was left at ${left} and read ${reads.join(", then ")} on reopening`,
            },
          ],
  };
};

const halfIn = (card: Box, open: Box): boolean => {
  const shown = {
    left: Math.max(card.left, open.left),
    top: Math.max(card.top, open.top),
    right: Math.min(card.right, open.right),
    bottom: Math.min(card.bottom, open.bottom),
  };
  const least =
    Math.min(card.right - card.left, open.right - open.left) *
    Math.min(card.bottom - card.top, open.bottom - open.top);
  return least > 0 && areaOf(shown) * 2 >= least;
};

const seenAtOpeningOn = async (
  scene: Scene,
  named: Named,
  face: Face,
  where: string,
): Promise<{ readonly seens: number; readonly found: readonly Finding[] }> => {
  const {
    drawn,
    ready,
    board: holder,
  } = await openedOn(scene, named, face, new Map());
  const open = openOn(holder);
  const changed =
    open === null
      ? []
      : [
          ...holder.querySelectorAll<HTMLElement>(
            "[data-board-column] [data-card].outline-accent",
          ),
        ].filter((card) => halfIn(boxOf(card), open));
  drawn.clock.advance(SEEN_AFTER_MS);
  await rendered(holder);
  const zoom = zoomOn(holder);
  const kept = changed
    .filter((card) => card.classList.contains("outline-accent"))
    .map((card) => ({
      rule: "seen" as const,
      said: `${where}: at ${zoom} the changed card ${card.dataset.card} shows at least half of what the open part can show at ${said(boxOf(card))} and keeps its outline a second after the garden opened`,
    }));
  drawn.remove();
  if (!ready || (named.opens === "list" && changed.length === 0))
    return {
      seens: 0,
      found: [
        { rule: "seen", said: `${where}: no changed card was drawn in view` },
      ],
    };
  return { seens: changed.length, found: kept };
};

type Seen = {
  readonly found: readonly Finding[];
  readonly outlined: number;
  readonly pressed: number;
  readonly steps: number;
  readonly sheets: number;
  readonly asks: number;
  readonly homes: number;
  readonly bars: number;
  readonly sends: number;
  readonly reopens: number;
  readonly spots: number;
  readonly phones: number;
  readonly headBars: number;
  readonly rows: number;
  readonly fixers: number;
  readonly seens: number;
};

const phoneStack = (
  holder: HTMLElement,
  selectors: readonly string[],
  where: string,
  rule: Rule,
): Finding[] => {
  const view = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
  let bottom = 0;
  const found: Finding[] = [];
  for (const selector of selectors) {
    const part = holder.querySelector<HTMLElement>(selector);
    if (!part) {
      found.push({ rule, said: `${where}: no ${selector} was drawn` });
      continue;
    }
    const box = boxOf(part);
    if (
      !within(box, view) ||
      areaOf(box) === 0 ||
      box.top < bottom - LEEWAY_PX ||
      part.scrollWidth > part.clientWidth + LEEWAY_PX
    )
      found.push({
        rule,
        said: `${where}: ${selector} at ${said(box)} does not fit below ${Math.round(bottom)} px in the phone`,
      });
    bottom = box.bottom;
  }
  return found;
};

const busyTalkFound = async (
  drawn: ReturnType<typeof drawnOn>,
  scene: Scene,
  where: string,
): Promise<readonly Finding[]> => {
  const { holder } = drawn;
  drawn.show(mossWaiting(scene.data));
  const said = (): HTMLElement | null =>
    holder.querySelector<HTMLElement>("[data-faces]");
  const shown = await until(
    () => said()?.textContent.includes("Waits for Pond bed 0") === true,
    performance.now() + WAIT_MS,
  );
  await rendered(holder);
  const high = said()?.offsetHeight ?? 0;
  drawn.show(emberAsking(mossWaiting(scene.data)));
  await until(
    () => holder.querySelector("[data-ask-notice]") !== null,
    performance.now() + WAIT_MS,
  );
  await rendered(holder);
  return [
    ...(shown
      ? []
      : [{ rule: "head" as const, said: `${where}: the head says no status` }]),
    ...(high > HEAD_PX
      ? [
          {
            rule: "head" as const,
            said: `${where}: the head is ${high} px high, more than a name and one line`,
          },
        ]
      : []),
    ...phoneStack(
      holder,
      [
        "[data-faces]",
        "[data-ask-notice]",
        "[data-board-line]",
        '[role="log"]',
        "[data-composer]",
      ],
      where,
      "head",
    ),
  ];
};

const walked = async (
  scene: Scene,
  named: Named,
  face: Face,
): Promise<Seen> => {
  const where = `${scene.name}, ${named.name}, ${face}`;
  const { drawn, panel, ready } = await openedOn(scene, named, face, new Map());
  const holder = drawn.holder;
  const found: Finding[] = [];
  const garden = scene.into.kind === "garden";
  if (!ready || panel === null) {
    drawn.remove();
    const threw =
      drawn.thrown.length === 0
        ? ""
        : `, and it threw ${drawn.thrown.slice(0, 2).join("; ")}`;
    return {
      ...NOTHING_HANDLED,
      found: [
        {
          rule: "inside",
          said:
            named.opens === "list"
              ? `${where}: could not reach the board from the conversation list${threw}`
              : `${where}: the page drew ${panel === null ? "no pane holding a Tendy" : "no ask's card on its canvas"}${threw}`,
        },
      ],
      outlined: 0,
      pressed: 0,
      steps: 0,
      sheets: 0,
      asks: 0,
      homes: 0,
      rows: 0,
      fixers: 0,
      seens: 0,
    };
  }
  if (named.opens === "list") {
    const outline = outlineFound(panel, where);
    const asked = garden ? askFound(panel, where) : { asks: 0, found: [] };
    const cards = cardsIn(panel);
    const board = panel.querySelector("[data-board-page]");
    found.push(
      ...outline.found,
      ...asked.found,
      ...phoneStack(
        panel,
        [
          "[data-sheet-head]",
          "[data-board-page]",
          ...(panel.querySelector("[data-board-foot]")
            ? ["[data-board-foot]"]
            : []),
        ],
        where,
        "inside",
      ),
    );
    if (
      garden &&
      (!board ||
        !cards.length ||
        (scene.handled &&
          (!panel.querySelector('[data-card="canvas"] [data-page]') ||
            !panel.querySelector('[data-card="plan"]'))) ||
        cards.some(
          ({ box }, i) =>
            areaOf(box) === 0 ||
            box.left < boxOf(board).left ||
            box.right > boxOf(board).right ||
            (i > 0 && box.top < cards[i - 1]!.box.bottom - LEEWAY_PX),
        ))
    )
      found.push({
        rule: "inside",
        said: `${where}: the cards did not stand in one column inside the board`,
      });
    if (
      !(await pressOn(() =>
        panel.querySelector<HTMLButtonElement>("[data-board-close] button"),
      )) ||
      !(await until(() => !panel.isConnected, performance.now() + WAIT_MS))
    )
      found.push({
        rule: "inside",
        said: `${where}: the board did not close back to the conversation`,
      });
    const lined = rowsFound(holder, where);
    found.push(
      ...lined.found,
      ...phoneStack(
        holder,
        [
          "[data-faces]",
          "[data-board-line]",
          '[role="log"]',
          ...(garden ? ["[data-ask-line]"] : []),
          "[data-composer]",
        ],
        where,
        "head",
      ),
      ...(garden
        ? await busyTalkFound(
            drawn,
            scene,
            `${where}, a long status and a notice`,
          )
        : []),
    );
    if (
      !holder.querySelector("[data-talk-page] [data-entry-key]") ||
      lined.rows === 0
    )
      found.push({
        rule: "row",
        said: `${where}: no conversation with a comment was drawn`,
      });
    drawn.remove();
    return {
      ...NOTHING_HANDLED,
      fixers: 0,
      seens: 0,
      sheets: 1,
      found,
      outlined: outline.outlined,
      pressed: 0,
      steps: 0,
      asks: asked.asks,
      homes: 0,
      rows: lined.rows,
    };
  }
  const pane = boxOf(panel);
  found.push(
    ...placedFound(holder, `${where}, folded`, pane),
    ...apartFound(holder, `${where}, folded`),
  );
  const outline = garden
    ? outlineFound(holder, where)
    : { outlined: 0, found: [] };
  found.push(...outline.found);
  const asked = garden ? askFound(holder, where) : { asks: 0, found: [] };
  found.push(...asked.found);
  const folded = garden
    ? await arrowsFound(holder, `${where}, folded`)
    : { pressed: 0, found: [] };
  found.push(...folded.found);
  holder.querySelector<HTMLElement>("[data-tendy-press]")?.click();
  await until(
    () => holder.querySelector("[data-bubble] [data-composer]") !== null,
    performance.now() + WAIT_MS,
  );
  await settledOn(holder);
  const sizes: string[] = [];
  const talked = holder.querySelectorAll(
    "[data-bubble] [data-entry-key]",
  ).length;
  if (talked === 0)
    found.push({
      rule: "inside",
      said: `${where}: the open bubble drew no conversation, so its size proves nothing`,
    });
  let pressed = folded.pressed;
  let rows = 0;
  for (let step = 0; step < STEPS; step += 1) {
    const at = `${where}, step ${step}`;
    const bubble = holder.querySelector<HTMLElement>("[data-bubble]");
    if (bubble === null)
      found.push({ rule: "inside", said: `${at}: the bubble did not open` });
    const lined = rowsFound(holder, at);
    rows += lined.rows;
    found.push(...lined.found);
    sizes.push(bubble === null ? "none" : sizeOf(boxOf(bubble)));
    found.push(
      ...placedFound(holder, at, pane),
      ...apartFound(holder, at),
      ...(garden ? [] : homeFound(holder, at)),
    );
    const arrows = garden
      ? await arrowsFound(holder, at)
      : { pressed: 0, found: [] };
    pressed += arrows.pressed;
    found.push(...arrows.found);
    stepPress(holder)?.click();
    // A full-screen phone turn hides the strip and resizes the board. A
    // quiet task queue alone can sample the old layout before WebKit paints.
    await rendered(holder);
    await settledOn(holder);
  }
  const repeated = sizes.filter((size, at) => at > 0 && size === sizes[at - 1]);
  if (repeated.length > 0)
    found.push({
      rule: "steps",
      said: `${where}: a step press left the bubble at the size it had, through ${sizes.join(", ")}`,
    });
  drawn.remove();
  return {
    ...NOTHING_HANDLED,
    found,
    outlined: outline.outlined,
    pressed,
    steps: sizes.length,
    sheets: 0,
    asks: asked.asks,
    homes: garden ? 0 : sizes.length,
    rows,
    fixers: 0,
    seens: 0,
  };
};

const RINGS: Scene = SCENES.find((one) => one.into.kind === "home")!;

const SETTINGS_ALONE: Scene = {
  name: "Settings in a pane with no tab strip",
  into: { kind: "settings" },
  data: fixture(),
  bodies: fixtureBodies(),
  seen: [],
  handled: false,
};

const HOME_ALONE: Scene = {
  name: "Home in a pane with no tab strip",
  into: { kind: "home" },
  data: fixture(),
  bodies: fixtureBodies(),
  seen: [],
  handled: false,
};

const HOME_TABBED: Scene = {
  name: "Home in a pane with a tab strip",
  into: { kind: "home with a tab", tendy: MOSS },
  data: fixture(),
  bodies: fixtureBodies(),
  seen: [],
  handled: false,
};

const BESIDE_PX = 48;

type Placed = {
  readonly found: readonly Finding[];
  readonly at: string | null;
};

const HEAD_ROWS = "[data-garden-strip], [data-page-header]";

const HEAD_EDGE_PX = 4;

const ON_THE_LINE_PX = 2;

const HEAD_NAMES = "h1, [data-page-title]";

const nameOf = (page: HTMLElement): HTMLElement | null =>
  page.querySelector<HTMLElement>(HEAD_NAMES);

const headOf = (page: HTMLElement): HTMLElement | null => {
  const name = nameOf(page);
  return name === null
    ? null
    : (name.closest<HTMLElement>(HEAD_ROWS) ?? name.parentElement);
};

const lineFound = (
  steps: HTMLElement,
  page: HTMLElement,
  where: string,
): readonly Finding[] => {
  const name = nameOf(page);
  if (name === null)
    return [{ rule: "clear", said: `${where}: its head drew no name` }];
  const nameBox = boxOf(name);
  const stepsBox = boxOf(steps);
  const off = Math.round(
    (stepsBox.top + stepsBox.bottom) / 2 - (nameBox.top + nameBox.bottom) / 2,
  );
  return Math.abs(off) > ON_THE_LINE_PX
    ? [
        {
          rule: "clear",
          said: `${where}: the arrows' middle stands ${Math.abs(off)} px ${off < 0 ? "above" : "below"} the middle of the head's name at ${said(nameBox)}`,
        },
      ]
    : [];
};

const tagOf = (hit: Element | null): string =>
  hit === null
    ? "nothing"
    : `<${hit.tagName.toLowerCase()}${[...hit.attributes].map((one) => ` ${one.name}`).join("")}>`;

const headFound = (
  pane: HTMLElement,
  steps: HTMLElement,
  page: HTMLElement,
  where: string,
): readonly Finding[] => {
  const head = headOf(page);
  if (head === null)
    return [{ rule: "clear", said: `${where}: drew no head on its page` }];
  const headBox = boxOf(head);
  const x = headBox.left + HEAD_EDGE_PX;
  const y = headBox.top + HEAD_EDGE_PX;
  const hit = document.elementFromPoint(x, y);
  const reached = hit !== null && page.contains(hit);
  const met = [...steps.querySelectorAll<HTMLElement>("button")].filter(
    (arrow) => crossing(boxOf(arrow), headBox),
  );
  return [
    ...(reached
      ? []
      : [
          {
            rule: "clear" as const,
            said: `${where}: a point at the head's left edge, ${Math.round(x)},${Math.round(y)}, reaches ${tagOf(hit)}, not the page`,
          },
        ]),
    ...met.map((arrow) => ({
      rule: "clear" as const,
      said: `${where}: "${arrow.getAttribute("aria-label")}" at ${said(boxOf(arrow))} meets the head at ${said(headBox)}`,
    })),
  ];
};

const stepsPlaced = (
  holder: HTMLElement,
  where: string,
  strip: boolean,
): Placed => {
  const pane = holder.querySelector<HTMLElement>(
    '[data-pane], [data-layout="one"]',
  );
  const steps = holder.querySelector<HTMLElement>("[data-pane-steps]");
  const page = pane?.querySelector<HTMLElement>('[role="tabpanel"]') ?? null;
  const stripped = pane?.querySelector("[data-pane-strip]") !== null;
  if (pane === null || steps === null || page === null || stripped !== strip)
    return {
      found: [
        {
          rule: "clear",
          said: `${where}: drew ${pane === null ? "no pane" : "a pane"}, ${steps === null ? "no arrows" : "its arrows"}, ${page === null ? "no page" : "its page"} and ${stripped ? "a tab strip" : "no tab strip"}`,
        },
      ],
      at: null,
    };
  const paneBox = boxOf(pane);
  const stepsBox = boxOf(steps);
  const at = `${Math.round(stepsBox.left - paneBox.left)}`;
  if (strip) return { found: [], at };
  const head = headFound(pane, steps, page, where);
  if (!pane.contains(steps)) return { found: head, at };
  const x = stepsBox.right + BESIDE_PX;
  const y = (stepsBox.top + stepsBox.bottom) / 2;
  const hit = document.elementFromPoint(x, y);
  const reached = hit !== null && page.contains(hit);
  const below = Math.round(boxOf(page).top - paneBox.top);
  return {
    at,
    found: [
      ...(reached
        ? []
        : [
            {
              rule: "clear" as const,
              said: `${where}: a point at ${Math.round(x)},${Math.round(y)}, ${BESIDE_PX} px beside the arrows in their row, reaches ${tagOf(hit)}, not the page`,
            },
          ]),
      ...(below > LEEWAY_PX
        ? [
            {
              rule: "clear" as const,
              said: `${where}: the page starts ${below} px below its pane's top, under the arrows' row`,
            },
          ]
        : []),
      ...head,
      ...lineFound(steps, page, where),
    ],
  };
};

const clearOn = async (
  named: Named,
  face: Face,
): Promise<{ readonly clears: number; readonly found: readonly Finding[] }> => {
  if (named.opens === "list") {
    const where = `Home and Settings, ${named.name}, ${face}`;
    const { holder, remove } = drawnOn(HOME_ALONE, named, face, new Map());
    await rendered(holder);
    const found = phoneStack(
      holder,
      ['button[aria-label="Find"]', "[data-talks-scroll]", "[data-home-bar]"],
      where,
      "clear",
    );
    if (
      !(await pressOn(() =>
        holder.querySelector<HTMLButtonElement>('button[aria-label="Find"]'),
      )) ||
      !(await pressOn(() =>
        [
          ...holder.querySelectorAll<HTMLButtonElement>(
            "[data-finding] button",
          ),
        ].find((one) => one.textContent.trim() === "Settings"),
      ))
    ) {
      remove();
      return {
        clears: 1,
        found: [
          ...found,
          {
            rule: "clear",
            said: `${where}: Settings could not be reached through Find`,
          },
        ],
      };
    }
    await rendered(holder);
    found.push(
      ...phoneStack(
        holder,
        ["[data-pane-steps]", "[data-settings] h1"],
        where,
        "clear",
      ),
    );
    if (
      !(await pressOn(() =>
        holder.querySelector<HTMLButtonElement>(
          '[data-pane-steps] button[aria-label="Back to Home"]',
        ),
      )) ||
      !(await until(
        () => holder.querySelector("[data-talks]") !== null,
        performance.now() + WAIT_MS,
      ))
    )
      found.push({ rule: "clear", said: `${where}: Back did not reach Home` });
    remove();
    return { clears: 2, found };
  }
  const alone = await openedOn(HOME_ALONE, named, face, new Map());
  const lone = alone.ready
    ? stepsPlaced(
        alone.drawn.holder,
        `${HOME_ALONE.name}, ${named.name}, ${face}`,
        false,
      )
    : {
        found: [
          {
            rule: "clear" as const,
            said: `${HOME_ALONE.name}, ${named.name}, ${face}: Home was not drawn`,
          },
        ],
        at: null,
      };
  alone.drawn.remove();
  const settings = drawnOn(SETTINGS_ALONE, named, face, new Map());
  const shown = await until(
    () => settings.holder.querySelector('[role="tabpanel"] h1') !== null,
    performance.now() + WAIT_MS,
  );
  await rendered(settings.holder);
  await settledOn(settings.holder);
  const set = shown
    ? stepsPlaced(
        settings.holder,
        `${SETTINGS_ALONE.name}, ${named.name}, ${face}`,
        false,
      )
    : {
        found: [
          {
            rule: "clear" as const,
            said: `${SETTINGS_ALONE.name}, ${named.name}, ${face}: Settings was not drawn`,
          },
        ],
        at: null,
      };
  settings.remove();
  const tabbed = await openedOn(HOME_TABBED, named, face, new Map());
  const led = tabbed.ready
    ? stepsPlaced(
        tabbed.drawn.holder,
        `${HOME_TABBED.name}, ${named.name}, ${face}`,
        true,
      )
    : {
        found: [
          {
            rule: "clear" as const,
            said: `${HOME_TABBED.name}, ${named.name}, ${face}: Home was not drawn`,
          },
        ],
        at: null,
      };
  tabbed.drawn.remove();
  const moved =
    lone.at !== null && led.at !== null && lone.at !== led.at
      ? [
          {
            rule: "clear" as const,
            said: `Home, ${named.name}, ${face}: the arrows stand ${lone.at} px from the pane's left in a pane with no tab strip and ${led.at} px leading a strip`,
          },
        ]
      : [];
  return {
    clears: [lone, set].filter((one) => one.at !== null).length,
    found: [...lone.found, ...set.found, ...led.found, ...moved],
  };
};

const ringOn = async (
  named: Named,
  face: Face,
): Promise<{ readonly rings: number; readonly found: readonly Finding[] }> => {
  const where = `the new garden composer in Home, ${named.name}, ${face}`;
  const { drawn } = await openedOn(RINGS, named, face, new Map());
  const holder = drawn.holder;
  await until(
    () => holder.querySelector("[data-shell]") !== null,
    performance.now() + WAIT_MS,
  );
  const started = document.body.dispatchEvent(
    new KeyboardEvent("keydown", {
      key: "n",
      metaKey: true,
      bubbles: true,
      cancelable: true,
    }),
  );
  const field = () =>
    document.querySelector<HTMLInputElement>(
      '[data-new-garden] input[type="text"]',
    );
  await until(() => field() !== null, performance.now() + WAIT_MS);
  const name = field();
  const drawsWith =
    name === null
      ? null
      : getComputedStyle(name).getPropertyValue("--tw-outline-style").trim();
  const read =
    drawsWith === null
      ? `no Name field was drawn, after ⌘N was ${started ? "left to the page" : "taken by the page"}`
      : `the outline its focus ring draws with is ${drawsWith}`;
  const ringed = drawsWith === "solid";
  drawn.remove();
  return {
    rings: name === null ? 0 : 1,
    found: ringed ? [] : [{ rule: "ring", said: `${where}: ${read}` }],
  };
};

const AWAY_PX = 20_000;

const showsOn = async (
  named: Named,
  face: Face,
): Promise<{ readonly shown: number; readonly found: readonly Finding[] }> => {
  const where = `${SHOWING.name}, ${named.name}, ${face}`;
  const { drawn, ready } = await openedOn(SHOWING, named, face, new Map());
  const holder = drawn.holder;
  holder.querySelector<HTMLElement>("[data-conversation]")?.dispatchEvent(
    new WheelEvent("wheel", {
      deltaY: AWAY_PX,
      bubbles: true,
      cancelable: true,
    }),
  );
  await settledOn(holder);
  const press = [
    ...holder.querySelectorAll<HTMLElement>(
      "[data-board-column] [data-ask] button",
    ),
  ].find((one) => (one.textContent ?? "").trim().startsWith("Show "));
  press?.click();
  await settledOn(holder);
  const open = openOn(holder);
  const card = cardsIn(holder).find((one) => one.key === "canvas");
  const lands = open !== null && card !== undefined && landed(card.box, open);
  const left = card === undefined ? "undrawn" : said(card.box);
  const read =
    press === undefined
      ? "no Show press was drawn on the ask's card"
      : `the press left the page's card ${left}${openSaid(open)}`;
  drawn.remove();
  return {
    shown: ready && press !== undefined ? 1 : 0,
    found: lands ? [] : [{ rule: "shows", said: `${where}: ${read}` }],
  };
};

const showsWholeOn = async (
  named: Named,
  face: Face,
): Promise<{ readonly shown: number; readonly found: readonly Finding[] }> => {
  const where = `${SHOWING.name}, the bubble at its largest step, ${named.name}, ${face}`;
  const { drawn, ready } = await openedOn(SHOWING, named, face, new Map());
  const holder = drawn.holder;
  holder
    .querySelector<HTMLElement>('[data-tendy-press][aria-expanded="false"]')
    ?.click();
  await until(
    () => holder.querySelector("[data-bubble]") !== null,
    performance.now() + WAIT_MS,
  );
  const bigger = (): HTMLElement | null =>
    holder.querySelector<HTMLElement>(
      '[data-bubble] button[aria-label="Make it bigger"]',
    );
  const ends = performance.now() + WAIT_MS;
  for (
    let step = bigger();
    step !== null && performance.now() < ends;
    step = bigger()
  ) {
    step.click();
    await settledOn(holder);
  }
  const press = [
    ...holder.querySelectorAll<HTMLElement>("[data-bubble] button"),
  ].find((one) => (one.textContent ?? "").trim().startsWith("Show "));
  press?.click();
  await settledOn(holder);
  const open = openOn(holder);
  const card = cardsIn(holder).find((one) => one.key === "canvas");
  const lands = open !== null && card !== undefined && landed(card.box, open);
  const left = card === undefined ? "undrawn" : said(card.box);
  const read =
    press === undefined
      ? `no Show press was drawn in the bubble${bigger() === null ? "" : ", which never reached its largest step"}`
      : `the press left the page's card ${left}${openSaid(open)}`;
  drawn.remove();
  return {
    shown: ready && press !== undefined ? 1 : 0,
    found: lands ? [] : [{ rule: "showsWhole", said: `${where}: ${read}` }],
  };
};

const askingOffFound = (
  holder: HTMLElement,
  drawing: HTMLElement,
  where: string,
): readonly Finding[] => {
  const asking = holder.querySelector<HTMLElement>("[data-asking]");
  if (asking === null)
    return [{ rule: "askingOff", said: `${where}: no line asked for a spot` }];
  return crossing(boxOf(drawing), boxOf(asking))
    ? [
        {
          rule: "askingOff",
          said: `${where}: the line asking for a spot lies at ${said(boxOf(asking))}, on the drawing it asks about at ${said(boxOf(drawing))}`,
        },
      ]
    : [];
};

const overlapOf = (one: Box, other: Box): Box => ({
  left: Math.max(one.left, other.left),
  top: Math.max(one.top, other.top),
  right: Math.min(one.right, other.right),
  bottom: Math.min(one.bottom, other.bottom),
});

const scrolledFound = async (
  holder: HTMLElement,
  where: string,
): Promise<readonly Finding[]> => {
  const drawing = holder.querySelector<HTMLElement>(
    "[data-board-column] [data-card] [data-drawing]",
  );
  const card = drawing?.closest<HTMLElement>("[data-card]") ?? null;
  if (drawing === null || card === null)
    return [
      {
        rule: "scrolledBox",
        said: `${where}: no words page with a drawing stood on the canvas`,
      },
    ];
  card.scrollIntoView({ block: "start" });
  await settledOn(holder);
  const opened = openOn(holder);
  if (opened === null)
    return [
      {
        rule: "scrolledBox",
        said: `${where}: no board page was drawn`,
      },
    ];

  const tap = { x: boxOf(card).left + 8, y: boxOf(card).top + 8 };
  const met = document.elementFromPoint(tap.x, tap.y);
  if (met === null || !card.contains(met))
    return [
      {
        rule: "scrolledBox",
        said: `${where}: a tap at ${Math.round(tap.x)},${Math.round(tap.y)} on the card at ${said(boxOf(card))} met ${met === null ? "nothing" : met.tagName.toLowerCase()}, the open part lying${openSaid(openOn(holder))}`,
      },
    ];
  pointerClick(met, tap.x, tap.y);
  await settledOn(holder);
  const press = holder.querySelector<HTMLElement>(
    '[data-card-bar] button[aria-label^="Comment on"]',
  );
  if (press === null)
    return [
      {
        rule: "scrolledBox",
        said: `${where}: selecting the card drew no Comment press`,
      },
    ];
  pointerClick(press, 0, 0);
  await settledOn(holder);
  const asked = askingOffFound(holder, drawing, `${where}, on the board`);
  drawing.scrollIntoView({ block: "center" });
  await settledOn(holder);
  const keys = [...card.querySelectorAll<HTMLElement>("[data-spot-pin]")].map(
    (pin) => pin.dataset.spotPin,
  );
  const layer = holder.querySelector<HTMLElement>("[data-spot-layer]");
  const open = openOn(holder);
  const shown = open === null ? null : overlapOf(boxOf(drawing), open);
  if (layer === null || shown === null || areaOf(shown) === 0)
    return [
      ...asked,
      {
        rule: "scrolledBox",
        said: `${where}: no part of the drawing at ${said(boxOf(drawing))} stood in the open part at ${open === null ? "nothing" : said(open)} to tap`,
      },
    ];
  pointerClick(
    layer,
    (shown.left + shown.right) / 2,
    (shown.top + shown.bottom) / 2,
  );
  await settledOn(holder);
  const pin = [...card.querySelectorAll<HTMLElement>("[data-spot-pin]")].find(
    (one) => !keys.includes(one.dataset.spotPin),
  );
  const box = holder.querySelector<HTMLElement>("[data-spot-box]");
  const bar = holder.querySelector<HTMLElement>("[data-card-bar]");
  if (pin === undefined || box === null || bar === null)
    return [
      ...asked,
      {
        rule: "scrolledBox",
        said: `${where}: a tap on the drawing drew ${pin === undefined ? "no pin" : "a pin"}, ${box === null ? "no box" : "a box"} and ${bar === null ? "no bar" : "a bar"}`,
      },
    ];
  const seen = boxOf(pin.firstElementChild ?? pin);
  return [
    ...asked,
    ...(crossing(boxOf(box), seen)
      ? [
          {
            rule: "scrolledBox" as const,
            said: `${where}: the box at ${said(boxOf(box))} covers its pin at ${said(seen)}`,
          },
        ]
      : []),
    ...(crossing(boxOf(box), boxOf(bar))
      ? [
          {
            rule: "scrolledBox" as const,
            said: `${where}: the box at ${said(boxOf(box))} covers its card's bar at ${said(boxOf(bar))}`,
          },
        ]
      : []),
  ];
};

const tallFound = async (
  holder: HTMLElement,
  where: string,
  touch: boolean,
): Promise<Handled> => {
  const drawing = holder.querySelector<HTMLElement>(
    "[data-board-column] [data-card] [data-drawing]",
  );
  const card = drawing?.closest<HTMLElement>("[data-card]") ?? null;
  if (drawing === null || card === null)
    return {
      ...NOTHING_HANDLED,
      found: [
        {
          rule: "tallBar",
          said: `${where}: no words page with a drawing stood on the canvas`,
        },
      ],
    };
  if (touch) {
    card.scrollIntoView({ block: "start" });
    await settledOn(holder);
  }
  pointerClick(card, boxOf(card).left + 8, boxOf(card).top + 8);
  await settledOn(holder);
  const pin = [...card.querySelectorAll<HTMLElement>("[data-spot-pin]")].at(-1);
  if (pin === undefined)
    return {
      ...NOTHING_HANDLED,
      found: [
        { rule: "tallBar", said: `${where}: the tall thread drew no pin` },
      ],
    };
  pin.click();
  await settledOn(holder);
  const box = holder.querySelector<HTMLElement>("[data-spot-box]");
  const bar = holder.querySelector<HTMLElement>("[data-card-bar]");
  const open = openOn(holder);
  if (box === null || bar === null || open === null)
    return {
      ...NOTHING_HANDLED,
      found: [
        {
          rule: "tallBar",
          said: `${where}: pressing the tall thread's pin drew ${box === null ? "no box" : "a box"} and ${bar === null ? "no bar" : "a bar"}`,
        },
      ],
    };
  if (
    touch &&
    (!within(boxOf(box), boxOf(drawing)) ||
      !within(boxOf(box), open) ||
      box.scrollHeight <= box.clientHeight ||
      getComputedStyle(box).overflowY !== "auto")
  )
    return {
      ...NOTHING_HANDLED,
      found: [
        {
          rule: "tallBar",
          said: `${where}: the thread at ${said(boxOf(box))} does not scroll within the drawing at ${said(boxOf(drawing))} and board at ${said(open)}`,
        },
      ],
    };
  const row = {
    left: open.left,
    top: boxOf(bar).top,
    right: open.right,
    bottom: boxOf(bar).bottom,
  };
  const covered = touch ? row : boxOf(bar);
  return {
    ...NOTHING_HANDLED,
    spots: 1,
    found: crossing(boxOf(box), covered)
      ? [
          {
            rule: "tallBar",
            said: `${where}: the tall thread's box at ${said(boxOf(box))} lies over its card's ${touch ? "bar's row" : "bar"} at ${said(covered)}`,
          },
        ]
      : [],
  };
};

const switchedOn = async (
  named: Named,
  face: Face,
): Promise<readonly Finding[]> => {
  const found: Finding[] = [];
  for (const [y, replies] of [
    [60, 4],
    [60, 6],
    [30, 6],
  ] as const) {
    const scene = {
      ...TALL,
      data: mossWithATallThread(y, replies),
      bodies: bodiesWithAWordsPage(
        "<p>Stone sits by the reeds on the east bank of the pond.</p>".repeat(
          30,
        ),
      ),
    };
    const { drawn, board, ready } = await openedOn(
      scene,
      named,
      face,
      new Map(),
    );
    const where = `${named.name}, ${face}, ${replies} replies at ${y}%`;
    const page = board.querySelector<HTMLElement>("[data-board-page]");
    const first = board.querySelector<HTMLElement>('[data-comment-pin="one"]');
    const second = board.querySelector<HTMLElement>(
      '[data-comment-pin="tall"]',
    );
    if (!ready || !page || !first || !second) {
      found.push({
        rule: "pins",
        said: `${where}: the board did not draw both pins`,
      });
    } else {
      const thread = () =>
        board.querySelector<HTMLElement>(
          '[data-spot-box]:has([data-thread="tall"])',
        );
      await tapAtFoot(board, page, second);
      const direct = thread()?.getBoundingClientRect();
      second.click();
      await settledOn(board);
      await tapAtFoot(board, page, first);
      if (!board.querySelector('[data-spot-box] [data-thread="one"]'))
        found.push({
          rule: "pins",
          said: `${where}: the first pin did not open its comment`,
        });
      await tapAtFoot(board, page, second);
      const box = thread();
      const room = boxOf(page);
      if (
        !direct ||
        !box ||
        Math.abs(boxOf(box).top - direct.top) > LEEWAY_PX ||
        Math.abs(boxOf(box).bottom - direct.bottom) > LEEWAY_PX ||
        (box.clientHeight <= page.clientHeight
          ? !within(boxOf(box), room)
          : Math.abs(boxOf(box).top - room.top) > LEEWAY_PX ||
            box.scrollTop !== 0)
      )
        found.push({
          rule: "pins",
          said: `${where}: thread ${direct ? said(direct) : "undrawn"} directly, ${box ? said(boxOf(box)) : "undrawn"} after switching pins, board ${said(room)}`,
        });
    }
    drawn.remove();
  }
  return found;
};

const spotsOn = async (named: Named, face: Face): Promise<Handled> => {
  const where = `${SPOTS.name}, ${named.name}, ${face}`;
  const { drawn, ready, board } = await openedOn(SPOTS, named, face, new Map());
  const spotted = ready
    ? await spotsFound(board, where, named.touch)
    : {
        ...NOTHING_HANDLED,
        found: [
          {
            rule: "still" as const,
            said: `${where}: the page was not drawn to comment on`,
          },
        ],
      };
  drawn.remove();
  const scrolled = named.touch ? await scrolledOn(named, face) : [];
  const switched = named.touch ? await switchedOn(named, face) : [];
  const tall = await tallOn(named, face);
  return {
    ...spotted,
    found: [...spotted.found, ...scrolled, ...switched, ...tall.found],
    spots: spotted.spots + tall.spots,
  };
};

const scrolledOn = async (
  named: Named,
  face: Face,
): Promise<readonly Finding[]> => {
  const where = `${SPOTS.name}, ${named.name}, ${face}`;
  const { drawn, ready, board } = await openedOn(SPOTS, named, face, new Map());
  const found = ready
    ? await scrolledFound(board, where)
    : [
        {
          rule: "scrolledBox" as const,
          said: `${where}: the page was not drawn to comment on`,
        },
      ];
  drawn.remove();
  return found;
};

const cameraOn = (holder: HTMLElement): string =>
  holder.querySelector<HTMLElement>("[data-board-column]")?.style.transform ??
  "none";

const draggedOn = (
  target: Element,
  from: { readonly x: number; readonly y: number },
): void => {
  const at = (x: number, y: number) => ({
    pointerId: 1,
    pointerType: "mouse",
    isPrimary: true,
    button: 0,
    buttons: 1,
    clientX: x,
    clientY: y,
    bubbles: true,
    cancelable: true,
    composed: true,
  });
  target.dispatchEvent(new PointerEvent("pointerdown", at(from.x, from.y)));
  target.dispatchEvent(
    new PointerEvent("pointermove", at(from.x + 60, from.y + 20)),
  );
  target.dispatchEvent(
    new PointerEvent("pointerup", {
      ...at(from.x + 60, from.y + 20),
      buttons: 0,
    }),
  );
};

const wordsFound = async (
  holder: HTMLElement,
  where: string,
): Promise<readonly Finding[]> => {
  const line = [
    ...holder.querySelectorAll<HTMLElement>(
      "[data-board-column] [data-card] p",
    ),
  ].find(
    (one) => (one.textContent ?? "").trim().length > 12 && inOpen(holder, one),
  );
  if (line === undefined)
    return [
      {
        rule: "wordsSelect",
        said: `${where}: no line of words stood in a card in the open part`,
      },
    ];
  const card = line.closest<HTMLElement>("[data-card]")!;
  const before = cameraOn(holder);
  draggedOn(line, middleOf(line));
  await settledOn(holder);
  const after = cameraOn(holder);
  const text = [...line.childNodes].find(
    (one) =>
      one.nodeType === Node.TEXT_NODE && (one.textContent ?? "").trim() !== "",
  );
  const range = document.createRange();
  if (text !== undefined) range.selectNodeContents(text);
  document.getSelection()?.removeAllRanges();
  document.getSelection()?.addRange(range);
  const chosen = document.getSelection()?.toString() ?? "";
  line.click();
  await settledOn(holder);
  const kept = document.getSelection()?.toString() ?? "";
  const selects = getComputedStyle(line).getPropertyValue(
    "-webkit-user-select",
  );
  document.getSelection()?.removeAllRanges();
  const label = [
    ...holder.querySelectorAll<HTMLElement>(
      "[data-board-column] [data-card] button span",
    ),
  ].find((one) => (one.textContent ?? "").trim() !== "");
  const labelSelects =
    label === undefined
      ? "none"
      : getComputedStyle(label).getPropertyValue("-webkit-user-select");
  return [
    ...(before === after
      ? []
      : [
          {
            rule: "wordsSelect" as const,
            said: `${where}: a drag on the words of ${card.dataset.card} moved the canvas from ${before} to ${after}`,
          },
        ]),
    ...(selects === "none"
      ? [
          {
            rule: "wordsSelect" as const,
            said: `${where}: the words of ${card.dataset.card} take user-select ${selects}`,
          },
        ]
      : []),
    ...(chosen === "" || kept !== chosen
      ? [
          {
            rule: "wordsSelect" as const,
            said: `${where}: the words selected in ${card.dataset.card} read ${JSON.stringify(chosen.slice(0, 40))}, and after a press on them ${JSON.stringify(kept.slice(0, 40))}`,
          },
        ]
      : []),
    ...(card.hasAttribute("data-selected")
      ? []
      : [
          {
            rule: "wordsSelect" as const,
            said: `${where}: a press on words selected in ${card.dataset.card} left the card unselected`,
          },
        ]),
    ...(labelSelects === "text"
      ? [
          {
            rule: "wordsSelect" as const,
            said: `${where}: the label "${(label?.textContent ?? "").trim().slice(0, 30)}" of a press in a card takes user-select text`,
          },
        ]
      : []),
  ];
};

const groundFound = async (
  holder: HTMLElement,
  where: string,
): Promise<readonly Finding[]> => {
  const ground = holder.querySelector<HTMLElement>("[data-conversation]");
  const column = holder.querySelector<HTMLElement>("[data-board-column]");
  if (ground === null || column === null)
    return [{ rule: "groundPans", said: `${where}: the canvas was not drawn` }];
  const box = boxOf(ground);
  const from = { x: box.right - 40, y: box.top + 40 };
  const before = boxOf(column);
  draggedOn(ground, from);
  await settledOn(holder);
  const after = boxOf(column);
  const moved = {
    x: Math.round(after.left - before.left),
    y: Math.round(after.top - before.top),
  };
  return moved.x === 60 && moved.y === 20
    ? []
    : [
        {
          rule: "groundPans",
          said: `${where}: a drag of 60 across and 20 down from the ground at ${Math.round(from.x)},${Math.round(from.y)} moved the canvas ${moved.x} across and ${moved.y} down`,
        },
      ];
};

const wordsOn = async (
  named: Named,
  face: Face,
): Promise<{
  readonly dragged: number;
  readonly found: readonly Finding[];
}> => {
  const where = `${SPOTS.name}, ${named.name}, ${face}`;
  const { drawn, ready } = await openedOn(SPOTS, named, face, new Map());
  const found = ready
    ? [
        ...(await wordsFound(drawn.holder, where)),
        ...(await groundFound(drawn.holder, where)),
      ]
    : [
        {
          rule: "wordsSelect" as const,
          said: `${where}: the page was not drawn to drag on`,
        },
      ];
  drawn.remove();
  return { dragged: ready ? 1 : 0, found };
};

const tallOn = async (named: Named, face: Face): Promise<Handled> => {
  const where = `${TALL.name}, ${named.name}, ${face}`;
  const { drawn, ready, board } = await openedOn(TALL, named, face, new Map());
  const found = ready
    ? await tallFound(board, where, named.touch)
    : {
        ...NOTHING_HANDLED,
        found: [
          {
            rule: "tallBar" as const,
            said: `${where}: the page was not drawn to comment on`,
          },
        ],
      };
  drawn.remove();
  return found;
};

const handledOn = async (
  scene: Scene,
  named: Named,
  face: Face,
  where: string,
): Promise<Handled> => {
  const { drawn, ready } = await openedOn(scene, named, face, new Map());
  const handled = ready
    ? await handledFound(drawn.holder, where)
    : {
        ...NOTHING_HANDLED,
        found: [
          {
            rule: "bar" as const,
            said: `${where}: the page was not drawn to select a card on`,
          },
        ],
      };
  drawn.remove();
  return handled;
};

const handlesOnly = async (
  scene: Scene,
  named: Named,
  face: Face,
): Promise<Seen> => {
  const where = `${scene.name}, ${named.name}, ${face}`;
  const handled =
    !named.touch && named.reach.offered.commentPages
      ? await handledOn(scene, named, face, where)
      : NOTHING_HANDLED;
  const reopened = await reopenFound(scene, named, face, where);
  const spotted = await spotsOn(named, face);
  const fixed = !named.touch ? await fixerOn(named) : { fixers: 0, found: [] };
  const seenAt = await seenAtOpeningOn(
    SEEING,
    named,
    face,
    `${SEEING.name}, ${named.name}, ${face}`,
  );
  return {
    found: [
      ...handled.found,
      ...reopened.found,
      ...spotted.found,
      ...fixed.found,
      ...seenAt.found,
    ],
    outlined: 0,
    pressed: 0,
    steps: 0,
    sheets: 0,
    asks: 0,
    homes: 0,
    bars: handled.bars,
    sends: handled.sends,
    reopens: reopened.reopens,
    spots: spotted.spots,
    phones: spotted.phones,
    headBars: handled.headBars,
    rows: 0,
    fixers: fixed.fixers,
    seens: seenAt.seens,
  };
};

const sizedTo = async (sized: Sized, named: Named): Promise<boolean> => {
  if (innerWidth === named.width && innerHeight === named.height) return true;
  const wasWidth = innerWidth;
  const wasHeight = innerHeight;
  await sized(named.width, named.height);
  await resized(wasWidth, wasHeight);
  if (innerWidth === named.width && innerHeight === named.height) return true;
  await sized(named.width * 2 - innerWidth, named.height * 2 - innerHeight);
  return until(
    () => innerWidth === named.width && innerHeight === named.height,
    performance.now() + WAIT_MS,
  );
};

export type LayoutPart = "walk" | "handles" | "extras";

export const measureLaidOut = async (
  sized: Sized,
  note: Noted,
  onlySize: number | null = null,
  onlyPart: LayoutPart | null = null,
): Promise<readonly Checked[]> => {
  const sizes = onlySize === null ? SIZES : SIZES.slice(onlySize, onlySize + 1);
  const seen: Seen[] = [];
  const ringed: {
    readonly rings: number;
    readonly found: readonly Finding[];
  }[] = [];
  const showed: {
    readonly shown: number;
    readonly found: readonly Finding[];
  }[] = [];
  const showedWhole: {
    readonly shown: number;
    readonly found: readonly Finding[];
  }[] = [];
  const cleared: {
    readonly clears: number;
    readonly found: readonly Finding[];
  }[] = [];
  const draggedWords: {
    readonly dragged: number;
    readonly found: readonly Finding[];
  }[] = [];
  const unsized: string[] = [];
  document.addEventListener("load", frameLoaded, true);
  for (const named of sizes) {
    const fits = await sizedTo(sized, named);
    if (!fits)
      unsized.push(
        `asked for ${named.name}, the window stayed ${innerWidth} by ${innerHeight}`,
      );
    for (const face of fits ? FACES : []) {
      if (onlyPart !== "extras") {
        for (const scene of SCENES) {
          if (onlyPart !== "handles") {
            const began = performance.now();
            seen.push(await walked(scene, named, face));
            note(
              `${scene.name}, ${named.name}, ${face}: drawn and measured in ${((performance.now() - began) / 1000).toFixed(1)} s`,
            );
          }
          if (
            (onlyPart === "handles" || onlyPart === null) &&
            scene.handled &&
            (named.touch || face === "light")
          ) {
            const began = performance.now();
            seen.push(await handlesOnly(scene, named, face));
            note(
              `${scene.name} (handles), ${named.name}, ${face}: drawn and measured in ${((performance.now() - began) / 1000).toFixed(1)} s`,
            );
          }
        }
      }
      const runExtras =
        onlyPart === null ||
        onlyPart === "extras" ||
        (named.touch &&
          ((onlyPart === "walk" && face === "dark") ||
            (onlyPart === "handles" && face === "light")));
      if (runExtras) {
        ringed.push(
          named.touch ? { rings: 0, found: [] } : await ringOn(named, face),
        );
        showed.push(
          named.touch ? { shown: 0, found: [] } : await showsOn(named, face),
        );
        showedWhole.push(
          named.touch
            ? { shown: 0, found: [] }
            : await showsWholeOn(named, face),
        );
        cleared.push(await clearOn(named, face));
        draggedWords.push(
          named.touch ? { dragged: 0, found: [] } : await wordsOn(named, face),
        );
      }
    }
  }
  document.removeEventListener("load", frameLoaded, true);
  const found = [
    ...seen.flatMap((one) => one.found),
    ...ringed.flatMap((one) => one.found),
    ...showed.flatMap((one) => one.found),
    ...showedWhole.flatMap((one) => one.found),
    ...cleared.flatMap((one) => one.found),
    ...draggedWords.flatMap((one) => one.found),
  ];
  const shown = showed.reduce((count, one) => count + one.shown, 0);
  const shownWhole = showedWhole.reduce((count, one) => count + one.shown, 0);
  const clears = cleared.reduce((count, one) => count + one.clears, 0);
  const drags = draggedWords.reduce((count, one) => count + one.dragged, 0);
  const rings = ringed.reduce((count, one) => count + one.rings, 0);
  const outlined = seen.reduce((count, one) => count + one.outlined, 0);
  const pressed = seen.reduce((count, one) => count + one.pressed, 0);
  const steps = seen.reduce((count, one) => count + one.steps, 0);
  const asks = seen.reduce((count, one) => count + one.asks, 0);
  const homes = seen.reduce((count, one) => count + one.homes, 0);
  const bars = seen.reduce((count, one) => count + one.bars, 0);
  const sends = seen.reduce((count, one) => count + one.sends, 0);
  const reopens = seen.reduce((count, one) => count + one.reopens, 0);
  const spots = seen.reduce((count, one) => count + one.spots, 0);
  const phones = seen.reduce((count, one) => count + one.phones, 0);
  const headBars = seen.reduce((count, one) => count + one.headBars, 0);
  const rows = seen.reduce((count, one) => count + one.rows, 0);
  const fixers = seen.reduce((count, one) => count + one.fixers, 0);
  const seens = seen.reduce((count, one) => count + one.seens, 0);
  const sheets = seen.reduce((count, one) => count + one.sheets, 0);
  const measuredBy: Readonly<Record<Rule, number>> = {
    inside: steps + sheets,
    steps,
    head: steps + sheets,
    ask: asks,
    apart: steps,
    outline: outlined,
    home: homes,
    arrow: pressed,
    send: sends,
    bar: bars,
    reopen: reopens,
    still: spots,
    spotBox: spots,
    pins: phones,
    asking: phones,
    fixer: fixers,
    tapped: phones,
    headBar: headBars,
    row: rows,
    seen: seens,
    ring: rings,
    boxBar: spots,
    askingOver: phones,
    wholeStill: spots,
    shows: shown,
    showsWhole: shownWhole,
    askingOff: phones,
    scrolledBox: phones,
    tallBar: spots,
    clear: clears,
    selectedRing: bars,
    wordsSelect: drags,
    groundPans: drags,
  };
  const never: readonly Finding[] =
    onlySize !== null
      ? []
      : (Object.keys(RULES) as Rule[])
          .filter((rule) => measuredBy[rule] === 0)
          .map((rule) => ({
            rule,
            said: "nothing was there to measure at any size, so the rule was never tried",
          }));
  const all = [
    ...found,
    ...never,
    ...unsized.map((one) => ({ rule: "inside" as const, said: one })),
  ];
  const drawnIn = `${sizes.map((one) => one.name).join(", ")}, ${FACES.join(" and ")}`;
  const seenBy: Readonly<Record<Rule, string>> = {
    inside: `${steps} bubble steps and ${sheets} phone boards measured in bounds in ${drawnIn}`,
    steps: `every step press changed the bubble's size in ${drawnIn}`,
    head: `the head and the composer measured whole in view at ${steps} steps and in ${sheets} phone conversations`,
    ask: `${asks} ask cards measured as wide as the column's measure with no word broken`,
    apart: `the zoom corner, the arrows, the Tendy and the bubble measured apart at ${steps + seen.length} moments`,
    outline: `${outlined} outlines measured round their cards`,
    home: "Home's bubble measured below its head strip at every step",
    arrow: `${pressed} arrow presses each landed a card inside the open part with its margin`,
    send: `${sends} arrow presses with a comment waiting each left every card they brought in clear of the Send line, or starting above it when taller than the room`,
    bar: `${bars} times a selected card's bar was measured, beside its card over no words and gone with its card wholly out of the pane`,
    reopen: `${reopens} reopenings restored the zoom or scroll position that was left`,
    still: `the drawing measured in its card before, during and after asking for a spot at ${SIZES.length} sizes`,
    spotBox: `${spots} times an open comment's box was measured inside the open part, or gone with its card`,
    pins: `${phones} phone drawings measured two pins apart, each press ${NEAR_PX} px from a pin's middle opening the nearer pin`,
    asking: `${phones} phone drawings measured the line asking for a spot inside the pane`,
    fixer: `${fixers} Fixer's gardens drawn as a canvas with its Tendy and no line naming a region`,
    tapped: `${phones} phone drawings measured a pin tapped beside two others standing within its seen size of the tap`,
    headBar: `${headBars} times a selected card with only its head in the pane kept its bar inside the open part`,
    row: `${rows} comment letter lines in the conversation measured whole, nothing cut`,
    seen: `${seens} changed cards showing at least half of what the open part can show as their garden opened each lost its outline a second later with no zoom`,
    ring: `${rings} Name fields in the new garden composer read with a solid outline for their focus ring`,
    boxBar: `${spots} times an open comment's box, measured clear of its card's bar`,
    askingOver: `${phones} phone drawings measured the line asking for a spot in the visible card bar`,
    wholeStill: `the drawing measured in its card before asking for a spot and after Esc opened the comment on the page as a whole, at ${SIZES.length} sizes`,
    shows: `${shown} presses on an ask's Show each landed the page's card inside the open part`,
    showsWhole: `${shownWhole} presses on an ask's Show in the bubble at its largest step each landed the page's card inside the open part after the step`,
    askingOff: `${phones} phone drawings measured the line asking for a spot off the drawing it asks about`,
    scrolledBox: `${phones} phone drawings measured a box on the scrolled board clear of its pin and its card's bar`,
    tallBar: `the tall thread's box measured clear of its card's bar, and on the phone of the bar's row, at ${SIZES.length} sizes`,
    clear: `${clears} Home and Settings pages measured clear of their navigation`,
    selectedRing: `${bars} times a selected card was measured with the card it draws inside its ring and its bar clear of the ring`,
    wordsSelect: `${drags} mouse drags on a card's words left the canvas where it was, and the words selected there stayed selected through a press that selected the card`,
    groundPans: `${drags} mouse drags on the canvas's ground moved it by the drag`,
  };
  return (Object.keys(RULES) as Rule[]).map((rule) => ({
    rule: RULES[rule],
    seen: seenBy[rule],
    found: all.filter((one) => one.rule === rule).map((one) => one.said),
    measured: measuredBy[rule],
  }));
};
