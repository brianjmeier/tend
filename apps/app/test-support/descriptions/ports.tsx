import { render } from "@testing-library/react";
import { NO_NAMING } from "../../src/comments/naming";
import type { ReactNode } from "react";

import type { TendyId } from "../../../../packages/protocol/src/index";
import { manualClock, seqIds } from "../../../../packages/world/src/fake";
import { NOTHING_COVERED } from "../../src/descriptions/covered";
import {
  NO_SETTINGS,
  Surface,
  type Ports,
  type Pressed,
} from "../../src/descriptions/description";
import type { DrawnPage } from "../../../../packages/view/src/index";
import { FIXTURE_NOW } from "../../../../packages/view/src/fake";
import type { Drafting } from "../../src/comments/book";
import type { Listing } from "../../src/descriptions/listing";
import {
  windowOf,
  type WindowFacts,
  type WindowPorts,
} from "../../src/descriptions/window";
import { pageBook, WHOLE_PAGES } from "../../src/pages/book";
import { fakeScroll } from "../scroll";
import { fakeVisibility } from "../visibility";
import { memoryNotes } from "../starts";
import type { Call } from "../../../../packages/client/src/index";
import { fakeClient } from "../../../../packages/client/src/fake";
import { answersOn } from "../../src/answers";
import {
  pressesOf,
  type Presses,
  type Send,
} from "../../src/descriptions/acts";
import type { Moment } from "../../src/descriptions/live";
import { IN_THE_WINDOW } from "../../src/descriptions/place";
import { NOTHING_BESIDE, type Seats } from "../../src/descriptions/seats";
import { WINDOW_REACH } from "../../src/kit/offered";
import { fakeStored } from "../../src/stored/fake";
import { stopsOf } from "../../src/conversation/stop";
import { showsOf } from "../../src/descriptions/shows";
import { bubblesFolded, FOLDED_BUBBLE } from "../bubbles";

export { bubblesFolded, FOLDED_BUBBLE };

export const talkShownFor = (tendy: TendyId): ReactNode => (
  <p data-talk-seat={tendy}>Talk with {tendy}</p>
);

export const SEEN_SEATS: Seats = {
  update: null,
  beside: { ...NOTHING_BESIDE, talk: talkShownFor },
  outlet: () => <p>The page's own</p>,
  theme: () => <p>The page's theme</p>,
  steps: () => <p>The pane's steps</p>,
  toast: () => null,
};

export const UNSCRIPTED: Call = fakeClient({
  live: [],
  reachable: true,
  stream: [],
  script: {},
}).call;

export const pressPort = ({
  sent,
  answers,
}: {
  readonly sent: Send;
  readonly answers: Call;
}): Presses => pressesOf(sent, answersOn(answers), seqIds());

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

export const NO_FOLDS: Listing = {
  current: null,
  folds: new Map(),
  fold: () => {},
};

export const windowFactsOn = (
  call: Call,
  named: readonly DrawnPage[],
): WindowFacts => {
  const pages = pageBook(call, WHOLE_PAGES);
  pages.keep(named);
  return {
    platform: "mac",
    granted: WINDOW_REACH,
    timers: manualClock(0),
    outside: {
      open: () => {},
      copy: async () => {},
      file: async () => ({ kind: "opened" }),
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
    scroll: fakeScroll(),
    visibility: fakeVisibility(),
    pages,
    startNotes: memoryNotes().notes,
    stashes: bubblesFolded,
    stored: fakeStored(),
    face: "light",
    stops: stopsOf(),
    shows: showsOf(),
  };
};

export const windowOn = (
  call: Call,
  named: readonly DrawnPage[],
): WindowPorts => windowOf(windowFactsOn(call, named));

export const portsFor = (
  live: Moment,
  presses: Presses,
  toTendy: (pressed: Pressed) => void,
): Ports => ({
  writer: "garden",
  window: windowOn(UNSCRIPTED, []),
  live,
  presses,
  toTendy,
  seats: SEEN_SEATS,
  place: IN_THE_WINDOW,
  covered: NOTHING_COVERED,
  frame: { kind: "own", screen: "touch" },
  offers: { folders: null, routes: null },
  listing: NO_FOLDS,
  renaming: null,
  settings: NO_SETTINGS,
});

export const drawnWith = (text: string, ports: Ports) => {
  const view = render(<Surface text={text} ports={ports} />);
  return {
    ...view,
    redraw: (next: string, again: Ports) =>
      view.rerender(<Surface text={next} ports={again} />),
  };
};
