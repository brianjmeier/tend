import {
  at as atCodec,
  decodeWith,
  drawnFromBefore,
  formatOf,
  isRecord,
  isToolkitCard,
  keptSince,
  list,
  maker,
  nullable,
  PageId,
  pageBody,
  pressesOf,
  RegionId,
  regionNameOf,
  shownRegions,
  struct,
  view as viewCodec,
  decodeView,
  whole,
  type Answer,
  type At,
  type BoardShown,
  type Decoder,
  type GardenBoard,
  type Json,
  type Maker,
  type PageBody,
  type PageRead,
  type Press,
  type Refusal,
  type TendyId,
  type Titled,
  type View,
} from "../../../../packages/protocol/src/index";
import {
  done,
  drawnAnswer,
  pagedAnswer,
  refusal,
  refused,
} from "../../../../packages/tend/src/answers";
import { nothingDrawnWords } from "../../../../packages/tend/src/erase";
import {
  fillable,
  heldPress,
  pagePresses,
  regionPresses,
  regionRefusal,
  type InputOf,
  type PressHeld,
  type Sent,
} from "../../../../packages/tend/src/press";
import type { Drawn, DrawnPage } from "../../../../packages/view/src/index";
import { pageBodyRefusal } from "../../../../packages/protocol/src/page-check";
import { nowAt, type Clock } from "../../../../packages/world/src/index";
import { shownBoard, type Place } from "../boards/index";
import { partKey } from "../runtime/stores";
import type { Report } from "../scope/task";
import {
  directKeysUnder,
  directKeysUnderIfIndexed,
  type Doc,
  type PartKey,
  type Writer,
} from "../state/index";

export const VIEW_CHARS = 131_072;

export const TENDY_BYTES = 2 * 1024 * 1024;

export type DrawsOptions = {
  readonly writer: Writer;
  readonly clock: Pick<Clock, "now">;
  readonly place: (tendy: TendyId) => Place;
  readonly live: () => readonly TendyId[];
  readonly touched: () => void;
  readonly report: Report;
  readonly shownOn: (tendy: TendyId, board: GardenBoard) => BoardShown;
};

export type Draws = {
  erase(tendy: TendyId, region: RegionId): Promise<Answer>;
  draw(
    tendy: TendyId,
    region: RegionId,
    view: View,
    made: Maker,
  ): Promise<Answer>;
  page(
    tendy: TendyId,
    region: RegionId,
    page: PageId,
    body: PageBody,
    made: Maker,
  ): Promise<Answer>;
  drawn(): readonly Drawn[];
  pages(): readonly DrawnPage[];
  read(tendy: TendyId, page: PageId): PageHeld;
  press(tendy: TendyId, sent: Sent, inputOf: InputOf): PressHeld;
  told(tendy: TendyId, region: RegionId): PageTold;
  holdsPage(tendy: TendyId, region: RegionId): boolean;
  pageWords(tendy: TendyId, region: RegionId): PageWords | null;
  pageIn(tendy: TendyId, region: RegionId): PageBody | null;
  files(): ReadonlySet<string>;
  regionName(tendy: TendyId, page: PageId): string;
  regions(tendy: TendyId): readonly Titled[];
};

export type PageTold =
  | { readonly kind: "page"; readonly page: PageId }
  | { readonly kind: "refused"; readonly answer: Answer };

export type PageHeld =
  | { readonly kind: "held"; readonly read: PageRead }
  | { readonly kind: "refused"; readonly refusal: Refusal };

type Fill = {
  readonly region: RegionId;
  readonly view: View;
  readonly made: Maker;
  readonly at: At | null;
  readonly since: At | null;
};

export type PageWords = { readonly words: string; readonly revision: number };

type Kept = {
  readonly page: PageId;
  readonly body: PageBody;
  readonly revision: number;
};

type Part = {
  readonly revision: number;
  readonly draws: readonly Fill[];
  readonly pages: readonly Kept[];
};

type Held =
  { readonly kind: "kept"; readonly part: Part } | { readonly kind: "unread" };

type Change = (part: Part) => Part | Answer;

const fillCodec = struct<Fill>({
  region: RegionId,
  view: viewCodec,
  made: maker,
  at: nullable(atCodec),
  since: nullable(atCodec),
});

const sinceItsTime: Decoder<Fill> = keptSince(
  "since read from at",
  fillCodec,
  (value, where, refuse) =>
    fillCodec.decode(
      isRecord(value) && !Object.hasOwn(value, "since")
        ? { ...value, since: value.at }
        : value,
      where,
      refuse,
    ),
);

const partCodec: Decoder<Part> = struct<Part>({
  revision: whole,
  draws: list(drawnFromBefore(sinceItsTime)),
  pages: list(struct<Kept>({ page: PageId, body: pageBody, revision: whole })),
});

const EMPTY: Part = { revision: 0, draws: [], pages: [] };

export const drawsKey = (tendy: TendyId): PartKey => partKey(["draws", tendy]);

const DRAWS_PREFIX = `${partKey(["draws"])}/`;

export const pagesInPart = (value: Json): ReadonlyMap<PageId, PageRead> => {
  const read = decodeWith(partCodec, value);
  return new Map(
    read.kind === "decoded"
      ? read.value.pages.map((one) => [
          one.page,
          { revision: one.revision, body: one.body },
        ])
      : [],
  );
};

const decodedParts = new WeakMap<object, Held>();

const heldAt = (doc: Doc, tendy: TendyId): Held => {
  const part = doc.part(drawsKey(tendy));
  if (part === null) return { kind: "kept", part: EMPTY };
  if (typeof part === "object") {
    const kept = decodedParts.get(part);
    if (kept !== undefined) return kept;
  }
  const read = decodeWith(partCodec, part);
  const held: Held =
    read.kind === "decoded"
      ? { kind: "kept", part: read.value }
      : { kind: "unread" };
  if (typeof part === "object") decodedParts.set(part, held);
  return held;
};

export const drawnIn = (doc: Doc, tendy: TendyId, region: string): boolean => {
  const held = heldAt(doc, tendy);
  return (
    held.kind === "kept" && held.part.draws.some((one) => one.region === region)
  );
};

const pointsAt = (view: View, tendy: TendyId, page: PageId): boolean =>
  view.kind === "page" && view.tendy === tendy && view.page === page;

const shows = (one: Fill, fill: Fill): boolean =>
  one.at !== null &&
  JSON.stringify([one.view, one.made]) ===
    JSON.stringify([fill.view, fill.made]);

const sameSlot = (one: Fill, other: Fill): boolean =>
  one.region === other.region &&
  isToolkitCard(one.region, one.made) ===
    isToolkitCard(other.region, other.made);

const filled = (part: Part, fill: Fill, fresh: boolean): readonly Fill[] =>
  part.draws.some((one) => sameSlot(one, fill))
    ? part.draws.map((one) =>
        sameSlot(one, fill) && (fresh || !shows(one, fill))
          ? { ...fill, since: one.since }
          : one,
      )
    : [...part.draws, fill];

const pruned = (tendy: TendyId, part: Part): Part => ({
  ...part,
  pages: part.pages.filter((kept) =>
    part.draws.some((one) => pointsAt(one.view, tendy, kept.page)),
  ),
});

const bytesOf = (part: Part): number =>
  new TextEncoder().encode(JSON.stringify(part)).length;

const isAnswer = (made: Part | Answer): made is Answer => "kind" in made;

const sameBody = (left: PageBody, right: PageBody): boolean =>
  JSON.stringify(left) === JSON.stringify(right);

const written = (part: Part, page: PageId, body: PageBody): Part => {
  const kept = part.pages.find((one) => one.page === page);
  if (kept !== undefined && sameBody(kept.body, body)) return part;
  const revision = part.revision + 1;
  const next: Kept = { page, body, revision };
  return {
    revision,
    draws: part.draws,
    pages:
      kept === undefined
        ? [...part.pages, next]
        : part.pages.map((one) => (one.page === page ? next : one)),
  };
};

export const forgotten = (
  doc: Doc,
  tendy: TendyId,
  before: GardenBoard,
  after: GardenBoard,
): ReadonlyMap<PartKey, Json> => {
  const held = heldAt(doc, tendy);
  const shown = shownRegions(after).map((one) => one.id);
  const gone = fillable(before, tendy, { kind: "tendy", tendy }).filter(
    (region) =>
      !before.template.regions.some((one) => one.id === region) &&
      !shown.includes(region),
  );
  const proposedAt = (region: RegionId): At | null =>
    before.proposals.find(
      (one) =>
        one.edit.kind === "add" &&
        one.edit.region.id === region &&
        one.by.kind === "tendy" &&
        one.by.tendy === tendy,
    )?.at ?? null;
  const sinceProposed = (one: Fill): boolean => {
    const at = proposedAt(one.region);
    return (
      gone.includes(one.region) &&
      at !== null &&
      one.since !== null &&
      one.since >= at
    );
  };
  if (held.kind === "unread" || !held.part.draws.some(sinceProposed))
    return new Map();
  return new Map([
    [
      drawsKey(tendy),
      pruned(tendy, {
        ...held.part,
        draws: held.part.draws.filter((one) => !sinceProposed(one)),
      }),
    ],
  ]);
};

const unreadWords = (name: string): string =>
  `${name}'s board keeps what it drew in a shape this version cannot read, so it is left as it is`;

export const draws = ({
  writer,
  clock,
  place,
  live,
  touched,
  report,
  shownOn,
}: DrawsOptions): Draws => {
  const reported = new Set<TendyId>();

  const unread = (tendy: TendyId, name: string): string => {
    const words = unreadWords(name);
    if (!reported.has(tendy)) {
      reported.add(tendy);
      report(
        words,
        new Error(`${drawsKey(tendy)} does not read as a Tendy's draws`),
      );
    }
    return words;
  };

  const boardOf = (
    doc: Doc,
    tendy: TendyId,
  ): { readonly name: string; readonly board: GardenBoard } | null => {
    const placed = place(tendy);
    return placed.kind === "here"
      ? { name: placed.name, board: shownBoard(doc, tendy, placed.starter) }
      : null;
  };

  const fill = async (
    tendy: TendyId,
    region: RegionId,
    drawnBy: Maker,
    change: Change,
    answer: Answer,
  ): Promise<Answer> => {
    const outcome: { answer: Answer; wrote: boolean } = {
      answer,
      wrote: false,
    };
    await writer.commit((doc) => {
      const placed = place(tendy);
      if (placed.kind === "ended")
        outcome.answer = refused(
          "gone",
          `${placed.name} has ended, so its board is not filled`,
        );
      if (placed.kind === "unknown")
        outcome.answer = refused(
          { kind: "unknown", closest: [] },
          `no Tendy ${tendy} is kept here, so it has no board to fill`,
        );
      if (placed.kind !== "here") return new Map();
      const name = placed.name;
      const wrong = regionRefusal(
        name,
        shownBoard(doc, tendy, placed.starter),
        tendy,
        region,
        drawnBy,
      );
      if (wrong !== null) {
        outcome.answer = refused("invalid", wrong);
        return new Map();
      }
      const held = heldAt(doc, tendy);
      if (held.kind === "unread") {
        outcome.answer = refused("invalid", unread(tendy, name));
        return new Map();
      }
      const made = change(held.part);
      if (isAnswer(made)) {
        outcome.answer = made;
        return new Map();
      }
      const next = pruned(tendy, made);
      const size = bytesOf(next);
      if (size > TENDY_BYTES) {
        outcome.answer = refused(
          "invalid",
          `${name}'s board would keep ${size} bytes, and a Tendy keeps at most ${TENDY_BYTES} (2 MiB): keep on its pages and views only what is true now and what still runs or waits; an answered question is kept with its ask and a finished piece of work with its result, so neither is written on a page or in a view`,
        );
        return new Map();
      }
      if (JSON.stringify(next) === JSON.stringify(held.part)) return new Map();
      outcome.wrote = true;
      return new Map([[drawsKey(tendy), next]]);
    });
    if (outcome.wrote) touched();
    return outcome.answer;
  };

  const viewRefusal = (region: RegionId, view: View): Answer | null => {
    const chars = JSON.stringify(view).length;
    return chars > VIEW_CHARS
      ? refused(
          "invalid",
          `the view for ${region} has ${chars} characters as JSON, and a view holds at most ${VIEW_CHARS}: keep in it only what is true now and what still runs or waits; an answered question is kept with its ask and a finished piece of work with its result, so neither is written in a view`,
        )
      : null;
  };

  const EMPTY_DRAWN: readonly Drawn[] = [];
  const EMPTY_PAGES: readonly DrawnPage[] = [];

  const sent = (): readonly {
    readonly tendy: TendyId;
    readonly part: Part;
  }[] => {
    const doc = writer.doc();
    const existing = directKeysUnderIfIndexed(doc, DRAWS_PREFIX);
    if (existing !== null && existing.length === 0) return [];
    return live().flatMap((tendy) => {
      if (doc.part(drawsKey(tendy)) === null) return [];
      const shown = boardOf(doc, tendy);
      if (shown === null) return [];
      const held = heldAt(doc, tendy);
      if (held.kind === "unread") {
        unread(tendy, shown.name);
        return [];
      }
      const draws = held.part.draws.filter((one) =>
        fillable(shown.board, tendy, one.made).includes(one.region),
      );
      return [
        {
          tendy,
          part: {
            revision: held.part.revision,
            draws,
            pages: held.part.pages.filter((kept) =>
              draws.some((one) => pointsAt(one.view, tendy, kept.page)),
            ),
          },
        },
      ];
    });
  };

  const keptIn = (tendy: TendyId, region: RegionId): Kept | undefined =>
    sent()
      .filter((one) => one.tendy === tendy)
      .flatMap(({ part }) =>
        part.draws
          .filter((one) => one.region === region)
          .flatMap((one) =>
            part.pages.filter((kept) => pointsAt(one.view, tendy, kept.page)),
          ),
      )[0];

  const fillPresses = (tendy: TendyId, view: View): readonly Press[] => {
    if (view.kind !== "page") return pressesOf(view);
    const kept = sent()
      .filter((one) => one.tendy === tendy)
      .flatMap((one) => one.part.pages)
      .find((one) => one.page === view.page);
    return kept === undefined ? [] : pagePresses(kept.body);
  };

  const erase = async (tendy: TendyId, region: RegionId): Promise<Answer> => {
    const outcome: { erasing: Answer } = {
      erasing: refused("invalid", nothingDrawnWords(region)),
    };
    await writer.commit((doc) => {
      const held = heldAt(doc, tendy);
      if (held.kind === "unread") {
        const placed = place(tendy);
        outcome.erasing = refused(
          "invalid",
          unread(tendy, placed.kind === "unknown" ? tendy : placed.name),
        );
        return new Map();
      }
      if (!held.part.draws.some((one) => one.region === region))
        return new Map();
      outcome.erasing = done("erased", tendy);
      return new Map([
        [
          drawsKey(tendy),
          pruned(tendy, {
            ...held.part,
            draws: held.part.draws.filter((one) => one.region !== region),
          }),
        ],
      ]);
    });
    if (outcome.erasing.kind === "done") touched();
    return outcome.erasing;
  };

  return {
    erase,
    draw: async (tendy, region, drawn, made) => {
      const view = decodeView(drawn);
      return fill(
        tendy,
        region,
        made,
        (part) =>
          viewRefusal(region, view) ?? {
            ...part,
            draws: filled(
              part,
              { region, view, made, at: nowAt(clock), since: nowAt(clock) },
              false,
            ),
          },
        drawnAnswer(region),
      );
    },
    page: async (tendy, region, page, given, made) => {
      const read = decodeWith(pageBody, given);
      if (read.kind === "refused")
        return refused(
          "invalid",
          `page ${page} is not a page body: ${read.why}`,
        );
      const body = read.value;
      const wrong = pageBodyRefusal(page, body);
      const onBoard = sent().some(
        (one) =>
          one.tendy === tendy &&
          one.part.pages.some((held) => held.page === page),
      );
      if (wrong !== null)
        return refused(
          "invalid",
          onBoard
            ? `${wrong}. Page ${page} on your board stays as it was until a draw of it is kept`
            : wrong,
        );
      const view: View = { kind: "page", tendy, page };
      return fill(
        tendy,
        region,
        made,
        (part) => {
          const kept = written(part, page, body);
          return {
            ...kept,
            draws: filled(
              part,
              { region, view, made, at: nowAt(clock), since: nowAt(clock) },
              kept !== part,
            ),
          };
        },
        pagedAnswer(page, region),
      );
    },
    drawn: () => {
      const existing = directKeysUnderIfIndexed(writer.doc(), DRAWS_PREFIX);
      if (existing !== null && existing.length === 0) return EMPTY_DRAWN;
      return sent().flatMap(({ tendy, part }) =>
        part.draws.map((one) => ({
          by: tendy,
          region: one.region,
          view: one.view,
          made: one.made,
          at: one.at,
        })),
      );
    },
    files: () => {
      const doc = writer.doc();
      return new Set(
        directKeysUnder(doc, DRAWS_PREFIX).flatMap((key) => {
          const read = decodeWith(partCodec, doc.part(key));
          return read.kind === "decoded"
            ? read.value.pages.flatMap((one) =>
                one.body.kind === "file" ? [one.body.hash] : [],
              )
            : [];
        }),
      );
    },
    pages: () => {
      const existing = directKeysUnderIfIndexed(writer.doc(), DRAWS_PREFIX);
      if (existing !== null && existing.length === 0) return EMPTY_PAGES;
      return sent().flatMap(({ tendy, part }) =>
        part.pages.map((one) => ({
          tendy,
          page: one.page,
          format: formatOf(one.body),
          revision: one.revision,
        })),
      );
    },
    press: (tendy, given, inputOf) => {
      const placed = place(tendy);
      if (placed.kind === "unknown")
        return {
          kind: "refused",
          answer: refused(
            { kind: "unknown", closest: [] },
            `no Tendy ${tendy} is kept here, so it has no board to press on`,
          ),
        };
      if (placed.kind === "ended")
        return {
          kind: "refused",
          answer: refused(
            "gone",
            `${placed.name} has ended, so its board holds no press`,
          ),
        };
      const shown = boardOf(writer.doc(), tendy);
      const declared =
        shown !== null &&
        shown.board.template.regions.some((one) => one.id === given.region);
      const fill = sent()
        .filter((one) => one.tendy === tendy)
        .flatMap((one) => one.part.draws)
        .find(
          (one) =>
            one.region === given.region &&
            isToolkitCard(one.region, one.made) !== declared,
        );
      const drawing =
        fill === undefined
          ? null
          : { presses: fillPresses(tendy, fill.view), drawnBy: fill.made };
      return heldPress(
        placed.name,
        shown === null
          ? { kind: "nothing" }
          : regionPresses(shownOn(tendy, shown.board), given.region, drawing),
        given,
        inputOf,
      );
    },
    told: (tendy, region) => {
      const placed = place(tendy);
      if (placed.kind === "unknown")
        return {
          kind: "refused",
          answer: refused(
            { kind: "unknown", closest: [] },
            `no Tendy ${tendy} is kept here, so no page of its can send it words`,
          ),
        };
      if (placed.kind === "ended")
        return {
          kind: "refused",
          answer: refused(
            "gone",
            `${placed.name} has ended, so its pages send it nothing`,
          ),
        };
      const fill = sent()
        .filter((one) => one.tendy === tendy)
        .flatMap((one) => one.part.draws)
        .find((one) => one.region === region);
      if (fill === undefined || fill.view.kind !== "page")
        return {
          kind: "refused",
          answer: refused(
            "invalid",
            `${region} on ${placed.name}'s board holds no page now, so nothing in it can send ${placed.name} words`,
          ),
        };
      const shown = fill.view.page;
      const kept = sent()
        .filter((one) => one.tendy === tendy)
        .flatMap((one) => one.part.pages)
        .find((one) => one.page === shown);
      if (
        kept === undefined ||
        kept.body.kind !== "scripted" ||
        !kept.body.tells
      )
        return {
          kind: "refused",
          answer: refused(
            "denied",
            `page ${shown} in ${region} was not drawn to send ${placed.name} words, so nothing was sent`,
          ),
        };
      return { kind: "page", page: shown };
    },
    holdsPage: (tendy, region) => keptIn(tendy, region) !== undefined,
    pageWords: (tendy, region) => {
      const kept = keptIn(tendy, region);
      return kept === undefined || kept.body.kind !== "markdown"
        ? null
        : { words: kept.body.markdown, revision: kept.revision };
    },
    pageIn: (tendy, region) => keptIn(tendy, region)?.body ?? null,
    regionName: (tendy, page) => {
      const doc = writer.doc();
      const shown = boardOf(doc, tendy);
      const held = heldAt(doc, tendy);
      if (shown === null || held.kind === "unread") return page;
      const showing = held.part.draws
        .filter(
          (one) =>
            fillable(shown.board, tendy, one.made).includes(one.region) &&
            pointsAt(one.view, tendy, page),
        )
        .map((one) => one.region);
      return regionNameOf(shownRegions(shown.board), showing, page);
    },
    regions: (tendy) => {
      const shown = boardOf(writer.doc(), tendy);
      return shown === null ? [] : shownRegions(shown.board);
    },
    read: (tendy, page) => {
      const placed = place(tendy);
      if (placed.kind === "unknown")
        return {
          kind: "refused",
          refusal: refusal(
            { kind: "unknown", closest: [] },
            `no Tendy ${tendy} is listed here`,
          ),
        };
      if (placed.kind === "ended")
        return {
          kind: "refused",
          refusal: refusal(
            "gone",
            `${placed.name} has ended, so it shows no page "${page}"`,
          ),
        };
      if (heldAt(writer.doc(), tendy).kind === "unread")
        return {
          kind: "refused",
          refusal: refusal("invalid", unread(tendy, placed.name)),
        };
      const kept = sent()
        .filter((one) => one.tendy === tendy)
        .flatMap((one) => one.part.pages)
        .find((one) => one.page === page);
      if (kept === undefined)
        return {
          kind: "refused",
          refusal: refusal(
            { kind: "unknown", closest: [] },
            `${placed.name} does not show a page "${page}" now`,
          ),
        };
      return {
        kind: "held",
        read: { revision: kept.revision, body: kept.body },
      };
    },
  };
};
