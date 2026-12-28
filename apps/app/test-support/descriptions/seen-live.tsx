import { render } from "@testing-library/react";

import {
  RoleId,
  TendyId,
  ToolkitId,
} from "../../../../packages/protocol/src/index";
import { FIXTURE_NOW } from "../../../../packages/view/src/fake";
import type { Call } from "../../../../packages/client/src/index";
import { manualClock, seqIds } from "../../../../packages/world/src/fake";
import {
  homeOf,
  type Act,
  type Data,
} from "../../../../packages/view/src/index";
import {
  pressesOf,
  type Answering,
  type AnyQuestion,
  type Presses,
} from "../../src/descriptions/acts";
import { answersOn } from "../../src/answers";
import {
  Surface,
  type Ports,
  type Writer,
} from "../../src/descriptions/description";
import { GARDEN_IN_VIEW } from "../../src/descriptions/live";
import {
  NO_SETTINGS,
  type SettingsPort,
} from "../../src/descriptions/settings-port";
import { windowOf } from "../../src/descriptions/window";
import { fakeStored } from "../../src/stored/fake";
import type { Stored } from "../../src/stored/stored";
import { fakeScroll } from "../scroll";
import { fakeVisibility } from "../visibility";
import { portsFor, UNSCRIPTED, windowFactsOn } from "./ports";

export type Pressed = Act | AnyQuestion;

export type Seen = {
  readonly acts: Pressed[];
  readonly said: string[];
  readonly opened: string[];
};

const HOMELESS = "the fixture has a Home";

const homeIn = (data: Data): TendyId => {
  const home = homeOf(data);
  if (home === null) throw new Error(HOMELESS);
  return home.id;
};

const noted = (answering: Answering, seen: Pressed[]): Answering => ({
  pressBoard: (question) => (
    seen.push(question),
    answering.pressBoard(question)
  ),
  readFields: (question) => (
    seen.push(question),
    answering.readFields(question)
  ),
  tellBoard: (question) => (seen.push(question), answering.tellBoard(question)),
  setRepository: (question) => (
    seen.push(question),
    answering.setRepository(question)
  ),
  browseFolders: (question) => (
    seen.push(question),
    answering.browseFolders(question)
  ),
  replyComment: (question) => (
    seen.push(question),
    answering.replyComment(question)
  ),
  resolveComment: (question) => (
    seen.push(question),
    answering.resolveComment(question)
  ),
  deleteComment: (question) => (
    seen.push(question),
    answering.deleteComment(question)
  ),
  clearComments: (question) => (
    seen.push(question),
    answering.clearComments(question)
  ),
  sayTo: (question) => (seen.push(question), answering.sayTo(question)),
  beginTendy: (question) => (
    seen.push(question),
    answering.beginTendy(question)
  ),
  writeCard: (question) => (seen.push(question), answering.writeCard(question)),
  openWord: (question) => (seen.push(question), answering.openWord(question)),
  pressWord: (question) => (seen.push(question), answering.pressWord(question)),
  findWords: (question) => answering.findWords(question),
  readLinks: (question) => (seen.push(question), answering.readLinks(question)),
  readReport: (question) => (
    seen.push(question),
    answering.readReport(question)
  ),
  readResources: (question) => (
    seen.push(question),
    answering.readResources(question)
  ),
  pressResource: (question) => (
    seen.push(question),
    answering.pressResource(question)
  ),
  giveUpWorktree: (question) => (
    seen.push(question),
    answering.giveUpWorktree(question)
  ),
  boardLayout: (question) => (
    seen.push(question),
    answering.boardLayout(question)
  ),
  viewBoard: (question) => (seen.push(question), answering.viewBoard(question)),
  readArchive: (question) => (
    seen.push(question),
    answering.readArchive(question)
  ),
  restoreTendy: (question) => (
    seen.push(question),
    answering.restoreTendy(question)
  ),
  forgetTendy: (question) => (
    seen.push(question),
    answering.forgetTendy(question)
  ),
  readAgain: (question) => (seen.push(question), answering.readAgain(question)),
  readSettings: (question) => (
    seen.push(question),
    answering.readSettings(question)
  ),
  changeSettings: (question) => (
    seen.push(question),
    answering.changeSettings(question)
  ),
});

export const recordedPresses = (
  call: Call,
): { readonly presses: Presses; readonly seen: Pressed[] } => {
  const seen: Pressed[] = [];
  return {
    seen,
    presses: pressesOf(
      (act) => void seen.push(act),
      noted(answersOn(call), seen),
      seqIds(),
    ),
  };
};

const drawnBy = (
  writer: Writer,
  text: string,
  data: Data,
  here: TendyId,
  call: Call,
  settings: SettingsPort,
  stored: Stored = fakeStored(),
) => {
  const recorded = recordedPresses(call);
  const seen: Seen = { acts: recorded.seen, said: [], opened: [] };
  const clock = manualClock(0);
  const scroll = fakeScroll();
  const visibility = fakeVisibility();
  const facts = windowFactsOn(UNSCRIPTED, []);
  const window = windowOf({
    ...facts,
    outside: { ...facts.outside, open: (href) => void seen.opened.push(href) },
    timers: clock,
    stored,
    scroll,
    visibility,
  });
  const portsAt = (shown: Data, now: number, at: TendyId): Ports => ({
    ...portsFor(
      { data: shown, now, here: at, inView: GARDEN_IN_VIEW },
      recorded.presses,
      ({ what }) => void seen.said.push(what),
    ),
    window,
    writer,
    settings,
  });
  const ports = portsAt(data, FIXTURE_NOW, here);
  const view = render(<Surface text={text} ports={ports} />);
  return {
    view,
    seen,
    clock,
    scroll,
    visibility,
    redraw: (next: string) =>
      view.rerender(<Surface text={next} ports={ports} />),
    showing: (next: string, shown: Data) =>
      view.rerender(
        <Surface text={next} ports={portsAt(shown, FIXTURE_NOW, here)} />,
      ),
    movedTo: (shown: Data, now: number) =>
      view.rerender(<Surface text={text} ports={portsAt(shown, now, here)} />),
    wentTo: (to: TendyId) =>
      view.rerender(
        <Surface text={text} ports={portsAt(data, FIXTURE_NOW, to)} />,
      ),
  };
};

export const drawnLiveAt = (text: string, data: Data, here: TendyId) =>
  drawnBy("garden", text, data, here, UNSCRIPTED, NO_SETTINGS);

export const drawnLiveAsking = (
  text: string,
  data: Data,
  here: TendyId,
  call: Call,
) => drawnBy("garden", text, data, here, call, NO_SETTINGS);

export const drawnLiveCalling = (text: string, data: Data, call: Call) =>
  drawnBy("garden", text, data, homeIn(data), call, NO_SETTINGS);

export const drawnLiveStoring = (
  text: string,
  data: Data,
  call: Call,
  stored: Stored,
) => drawnBy("garden", text, data, homeIn(data), call, NO_SETTINGS, stored);

export const drawnLive = (text: string, data: Data) =>
  drawnLiveAt(text, data, homeIn(data));

export const drawnShipped = (text: string, data: Data) =>
  drawnBy("tend", text, data, homeIn(data), UNSCRIPTED, NO_SETTINGS);

export const drawnShippedCalling = (
  text: string,
  data: Data,
  call: Call,
  settings: SettingsPort,
) => drawnBy("tend", text, data, homeIn(data), call, settings);

export const drawnOnBoard = (
  text: string,
  data: Data,
  garden: TendyId,
  call: Call,
  settings: SettingsPort,
) => drawnBy("garden", text, data, garden, call, settings);

export const WREN = TendyId.spelled("t-tidal-wren");

export const MOSS_GARDEN = TendyId.spelled("t-moss");

export const wrenHelpsMoss = (data: Data): Data => ({
  ...data,
  tendies: data.tendies.map((one) =>
    one.id === WREN
      ? {
          ...one,
          role: RoleId.spelled("safety-reviewer"),
          helping: ToolkitId.spelled("safety-rules"),
        }
      : one,
  ),
});
