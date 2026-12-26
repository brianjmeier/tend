import {
  noNoteWords,
  notARegionWords,
  type Answer,
  type BoardView,
  type Hand,
  type PageBody,
  type RegionId,
  type TendyId,
  type ViewAsked,
} from "../../../../packages/protocol/src/index";
import { pageIdsOf } from "../../../../packages/protocol/src/page-check";
import { done, refused } from "../../../../packages/tend/src/answers";
import { derivedToolkit } from "../../../../packages/tend/src/derived";
import {
  getTendy,
  reaches,
  type Roster,
} from "../../../../packages/tend/src/ports";
import {
  asItsTendy,
  type BoardRead,
  type ItsTendyWords,
} from "../../../../packages/tend/src/tend";
import type { Toolkit } from "../../../../packages/tend/src/toolkit";
import type { Ids } from "../../../../packages/world/src/index";

export type Views = {
  readonly ask: (garden: TendyId, view: BoardView, by: Hand) => Answer;
  readonly asked: () => readonly ViewAsked[];
};

export type ViewsOn = {
  readonly board: (garden: TendyId) => BoardRead;
  readonly notes: (garden: TendyId) => readonly string[];
  readonly asks: (garden: TendyId) => readonly string[];
  readonly page: (garden: TendyId, region: RegionId) => PageBody | null;
  readonly roster: () => Roster;
};

const whoseBoard = (roster: Roster, garden: TendyId, by: Hand): string =>
  by.kind === "tendy" && by.tendy === garden
    ? "your"
    : `${getTendy(roster, garden)?.name ?? garden}'s`;

const AN_ID = /^[^\s#"'\\]+$/;

const unseenElement = (
  body: PageBody | null,
  region: RegionId,
  element: string,
): string | null => {
  if (!AN_ID.test(element))
    return `element ${JSON.stringify(element)} is not an id: name one element by its id, without # and without spaces or quotes`;
  if (body === null)
    return `${region} holds no page, so it has no element ${JSON.stringify(element)}: bring the region itself`;
  if (body.kind === "scripted" || body.kind === "file")
    return `the page in ${region} runs its own scripts, so Tend cannot find an element inside it: bring the region itself`;
  if (body.kind === "markdown")
    return `the page in ${region} is markdown, whose elements have no ids: bring the region itself, or write the page as html with an id on the element`;
  const ids = [...new Set(pageIdsOf(body.html))];
  if (ids.includes(element)) return null;
  return ids.length === 0
    ? `the page in ${region} has no element with an id: bring the region itself, or give the element an id`
    : `the page in ${region} has no element with id ${JSON.stringify(element)}: its ids are ${ids.join(", ")}`;
};

const unseen = (
  on: ViewsOn,
  garden: TendyId,
  view: BoardView,
  by: Hand,
): string | null => {
  if (view.kind === "zoom" || view.kind === "fit") return null;
  const whose = whoseBoard(on.roster(), garden, by);
  if (view.kind === "note") {
    const notes = on.notes(garden);
    if (notes.includes(view.note)) return null;
    return noNoteWords(view.note, notes, "brought", whose);
  }
  if (view.kind === "ask") {
    const asks = on.asks(garden);
    if (asks.includes(view.ask)) return null;
    return asks.length === 0
      ? `${whose} board shows no question, so ${view.ask} is not brought`
      : `${view.ask} is not a question on ${whose} board: its questions are ${asks.join(", ")}`;
  }
  const read = on.board(garden);
  if (read.kind === "refused") return read.why;
  if (!read.shown.some((one) => one.id === view.region))
    return notARegionWords(read.shown, view.region, whose);
  if (view.kind === "bring") return null;
  return unseenElement(on.page(garden, view.region), view.region, view.element);
};

export const views = (ids: Ids, touched: () => void, on: ViewsOn): Views => {
  const held = new Map<TendyId, ViewAsked>();
  return {
    ask: (garden, view, by) => {
      const why = unseen(on, garden, view, by);
      if (why !== null) return refused("invalid", why);
      held.set(garden, { garden, view, id: ids.mint(), by });
      touched();
      return done("view", view.kind);
    },
    asked: () => [...held.values()],
  };
};

const UNREACHED =
  "the board is of a garden you do not reach: your own, or one inside it";

const VIEWING: ItsTendyWords = {
  byToolkit:
    "a board's view is moved by a Tendy or by the person, never by a toolkit's own code",
  undrawn:
    "a press moves a board's view only as the Tendy that drew it, and no Tendy drew this one, so nothing moved: the person moves it with the board's own − % + Fit bar",
};

export const viewsToolkit = (held: () => Views): Toolkit =>
  derivedToolkit("boards.view", "Board", "anyRole", (tend, input) =>
    asItsTendy(tend, VIEWING, null, async (by) =>
      reaches(tend.roster(), by, input.garden)
        ? held().ask(input.garden, input.view, by)
        : refused("denied", UNREACHED),
    ),
  );
