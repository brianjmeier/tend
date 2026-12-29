import {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

import type {
  Cursor,
  Hand,
  MailAbout,
  OpenItem,
  Row,
} from "../../../../packages/protocol/src/index";
import type { AboveDrawn, AbovePart } from "../conversation/above";
import type { HistoryView } from "../conversation/live";
import type { Transcript } from "../conversation/transcript";
import { Guard, IN_PLACE } from "../descriptions/could-not-draw";
import { Loader } from "../kit/loader";
import { Press } from "../kit/primitives";
import { ConversationDetail, type Detailed } from "./detail";
import { DetailContext } from "./detail-context";
import { NewWordsLine, ToNewWords, useNewWords } from "./new-words";
import { stretchesOf, type Drawn } from "./calls";
import {
  DividerPress,
  Entry,
  Letter,
  PersonWords,
  Writing,
  type Carried,
  type LetterWaits,
  type ProgramOf,
  type NameOf,
} from "./rows";
import { RESTING, WorkStretch, type Working } from "./work-stretch";
import { Quoting } from "./quote";
import { nextToBring } from "./bringing";
import { FindBar } from "./find-bar";
import { FinderContext, type Hit } from "./finding";
import { entryOf, rangesIn, useFoundMarks } from "./found-marks";
import { usePushedDown } from "../notice-place";
import { useScroll, type Anchor, type ScrollAnchor } from "./scroll";
import { Steady } from "./steady";
import { useWhenShownAgain } from "./visibility";
import { AT_THE_END, readingAt, revealedTo, useKeptReading } from "./reading";
import type { Place } from "../shell/tabs";
import type { Caption } from "./turns";
import {
  SeenContext,
  turnTimesOf,
  atWords,
  type ViewerClock,
} from "./turn-time";
import { TurnTime } from "./turns";
import {
  NOTHING_REVEALED,
  revealAt,
  shownOf,
  WINDOW,
  type Reveal,
  type Shown,
} from "./window";

export const STICKS_WITHIN_PX = 48;

export const ABOVE_FOUND_PX = 72;

function SkeletonRows() {
  return (
    <div
      role="status"
      aria-label="Loading"
      className="flex flex-col gap-3 py-2"
    >
      <Loader />
      {[220, 360, 300].map((width) => (
        <div
          key={width}
          aria-hidden="true"
          className="h-3 max-w-full rounded-chip bg-hover"
          style={{ width }}
        />
      ))}
    </div>
  );
}

export type Paging = {
  readonly history: HistoryView;
  readonly earlier: () => Promise<void>;
  readonly read: (at: Cursor) => Promise<void>;
  readonly pin: (seen: readonly number[]) => void;
};

type Moves = {
  readonly reveal: (next: Reveal) => void;
  readonly hold: () => void;
  readonly latest: () => void;
};

export type Back = {
  readonly points: ReadonlySet<number>;
  readonly press: (row: number, words: string) => void;
};

export const NO_BACK: Back = { points: new Set(), press: () => {} };

const editOf = (back: Back, one: Row): (() => void) | null => {
  const row = one.row;
  return row.kind === "person" && back.points.has(one.n)
    ? () => back.press(one.n, row.words)
    : null;
};

type Keys = "entries" | "above";

const NO_OPEN: readonly OpenItem[] = [];

const NO_ROWS: readonly Row[] = [];

const rowsIn = (drawn: Drawn): readonly Row[] =>
  drawn.kind === "row"
    ? [drawn.row]
    : drawn.kind === "stretch"
      ? drawn.stretch.rows
      : [];

const keyOf = (drawn: Drawn): string =>
  drawn.kind === "row"
    ? String(drawn.row.n)
    : drawn.kind === "stretch"
      ? drawn.stretch.key
      : drawn.open.item;

const NewFrom = createContext<number | null>(null);

const Rows = memo(function Rows({
  rows,
  open,
  working,
  keys,
  gaps,
  loading,
  onGap,
  nameOf,
  programOf,
  now,
  viewer,
  back,
}: {
  readonly rows: readonly Row[];
  readonly open: readonly OpenItem[];
  readonly working: Working;
  readonly keys: Keys;
  readonly gaps: readonly number[];
  readonly loading: boolean;
  readonly onGap: (after: number) => void;
  readonly nameOf: NameOf;
  readonly programOf: ProgramOf;
  readonly now: number;
  readonly viewer: ViewerClock;
  readonly back: Back;
}) {
  const newFrom = useContext(NewFrom);
  const times = useMemo(() => turnTimesOf(rows), [rows]);
  const aboveOf = useMemo(
    () => new Map(rows.map((one, index) => [one.n, rows[index - 1]])),
    [rows],
  );
  const drawn = useMemo(
    () => stretchesOf(rows, gaps, open, working.kind === "working"),
    [rows, gaps, open, working.kind],
  );
  const tail = drawn.at(-1);
  const runs =
    working.kind === "working" && tail?.kind === "stretch" ? tail : null;
  return (
    <>
      {drawn.map((one) => {
        const inside = rowsIn(one);
        const first = inside[0];
        const last = inside.at(-1);
        const at = first === undefined ? undefined : times.get(first.n);
        const before = first === undefined ? undefined : aboveOf.get(first.n);
        return (
          <div key={keyOf(one)}>
            {newFrom !== null &&
            keys === "entries" &&
            inside.some((row) => row.n === newFrom) ? (
              <NewWordsLine />
            ) : null}
            <div
              data-entry-key={keys === "entries" ? first?.n : undefined}
              data-entry-last={keys === "entries" ? last?.n : undefined}
              data-above-entry={keys === "above" ? first?.n : undefined}
              data-turn={first?.row.kind === "agent" ? "agent" : undefined}
              data-open-item={one.kind === "said" ? "message" : undefined}
            >
              {at === undefined || first === undefined ? null : (
                <TurnTime
                  at={at}
                  words={atWords(at, now, viewer)}
                  side={
                    first.row.kind === "person" || first.row.kind === "answer"
                      ? "end"
                      : "start"
                  }
                />
              )}
              <Guard
                name="This row"
                given={
                  one.kind === "said"
                    ? [one.open]
                    : inside.map((row) => row.row)
                }
                failing={IN_PLACE}
              >
                {one.kind === "row" ? (
                  <Entry
                    n={one.row.n}
                    row={one.row.row}
                    above={
                      before !== undefined && before.n === one.row.n - 1
                        ? before.row
                        : null
                    }
                    nameOf={nameOf}
                    programOf={programOf}
                    edit={editOf(back, one.row)}
                    took={null}
                  />
                ) : one.kind === "stretch" ? (
                  <WorkStretch
                    stretch={one.stretch}
                    working={one === runs ? working : RESTING}
                    nameOf={nameOf}
                    programOf={programOf}
                  />
                ) : (
                  <Writing open={one.open} nameOf={nameOf} />
                )}
              </Guard>
            </div>
            {last !== undefined && gaps.includes(last.n) ? (
              <DividerPress
                icon="chevron_d"
                expanded={null}
                onPress={() => onGap(last.n)}
              >
                {loading ? "Loading…" : "Load messages in this gap"}
              </DividerPress>
            ) : null}
          </div>
        );
      })}
    </>
  );
});

const NO_GAPS: readonly number[] = [];

const noGap = (): void => {};

function StarterPress({
  above,
  part,
}: {
  readonly above: AboveDrawn;
  readonly part: AbovePart;
}) {
  return (
    <Press
      kind="ghost"
      icon="arrow_ur"
      onClick={() => above.open(part.starter, part.name)}
    >
      {part.name}
    </Press>
  );
}

const Above = memo(function Above({
  above,
  nameOf,
  programOf,
  now,
  viewer,
}: {
  readonly above: AboveDrawn;
  readonly nameOf: NameOf;
  readonly programOf: ProgramOf;
  readonly now: number;
  readonly viewer: ViewerClock;
}) {
  const shown = above.shown;
  return (
    <>
      {shown.unreadable === null ? null : (
        <p
          role="status"
          className="my-2 text-meta text-muted"
          data-above-unreadable=""
        >
          {shown.unreadable}
        </p>
      )}
      {shown.parts.map((part, index) => {
        const forker = shown.parts[index + 1] ?? null;
        return (
          <section
            key={part.starter}
            aria-label={`${part.name}'s conversation`}
            className="mb-3 border-b border-line pb-1"
            data-above={part.starter}
          >
            <div className="opacity-70 dark:opacity-85" data-above-rows="">
              <Rows
                rows={part.rows}
                open={NO_OPEN}
                working={RESTING}
                keys="above"
                gaps={NO_GAPS}
                loading={false}
                onGap={noGap}
                nameOf={nameOf}
                programOf={programOf}
                now={now}
                viewer={viewer}
                back={NO_BACK}
              />
            </div>
            <p
              className="mt-2 mb-0 flex items-center gap-x-1 whitespace-nowrap text-meta text-muted"
              data-above-line={forker === null ? "fork" : "ancestor"}
            >
              {forker === null ? (
                <span>Forked from</span>
              ) : (
                <StarterPress above={above} part={forker} />
              )}
              {forker === null ? " " : <span> forked from </span>}
              <StarterPress above={above} part={part} />
              <span> at {atWords(part.at, now, viewer)}</span>
            </p>
          </section>
        );
      })}
    </>
  );
});

const PREFETCH_PX = 160;

function Earlier({
  loading,
  retry,
  onEarlier,
}: {
  readonly loading: boolean;
  readonly retry: boolean;
  readonly onEarlier: () => void;
}) {
  const scroll = useScroll();
  const edge = useRef<HTMLDivElement>(null);
  const asked = useRef(false);
  const read = useEffectEvent(onEarlier);
  useEffect(() => {
    const marker = edge.current;
    const log = marker?.closest<HTMLElement>("[data-transcript]");
    if (!marker || !log || loading || retry) return;
    return scroll.nearView(log, [marker], PREFETCH_PX, (entries) => {
      if (
        edge.current !== marker ||
        asked.current ||
        !entries.some((entry) => entry.shown)
      )
        return;
      asked.current = true;
      read();
    });
  }, [scroll, loading, retry]);

  if (retry)
    return (
      <DividerPress icon="up" expanded={null} onPress={onEarlier}>
        Try again
      </DividerPress>
    );
  return (
    <div ref={edge} data-earlier="" className="min-h-px">
      {loading ? (
        <div role="status" className="py-1 text-center text-meta text-muted">
          Loading earlier…
        </div>
      ) : null}
    </div>
  );
}

function Windowed({
  rows,
  open,
  working,
  window,
  paging,
  above,
  moves,
  nameOf,
  programOf,
  now,
  viewer,
  back,
}: {
  readonly rows: readonly Row[];
  readonly open: readonly OpenItem[];
  readonly working: Working;
  readonly window: Shown;
  readonly paging: Paging;
  readonly above: AboveDrawn;
  readonly moves: Moves;
  readonly nameOf: NameOf;
  readonly programOf: ProgramOf;
  readonly now: number;
  readonly viewer: ViewerClock;
  readonly back: Back;
}) {
  const history = paging.history;
  const more = (count: number) =>
    moves.reveal(revealAt(rows, window.boundary, window.start - count));
  const older = above.shown.older;
  const atStart = window.start === 0 && !history.earlier;
  const loadEarlier = () => {
    moves.hold();
    if (window.start > 0) more(WINDOW);
    else if (history.earlier) void paging.earlier();
    else void above.earlier();
  };
  // Keep the rows memoized while a reply streams below the history in view.
  const latest = useRef({ moves, paging });
  useLayoutEffect(() => {
    latest.current = { moves, paging };
  }, [moves, paging]);
  const loadGap = useCallback((after: number) => {
    const { moves, paging } = latest.current;
    moves.hold();
    void paging.read({ kind: "after", row: after });
  }, []);
  return (
    <>
      {history.note === null ? null : (
        <p
          role="status"
          className="my-1 text-meta text-muted"
          data-history-note=""
        >
          {history.note}
        </p>
      )}
      {!atStart ? (
        <Earlier
          key={`${window.start > 0 ? "loaded" : "history"}-${window.shown[0]?.n}`}
          loading={history.loading}
          retry={window.start === 0 && history.note !== null}
          onEarlier={loadEarlier}
        />
      ) : older !== null ? (
        <Earlier
          key={`above-${older.fork}-${older.row}`}
          loading={above.shown.loading}
          retry={false}
          onEarlier={loadEarlier}
        />
      ) : null}
      {atStart ? (
        <Above
          above={above}
          nameOf={nameOf}
          programOf={programOf}
          now={now}
          viewer={viewer}
        />
      ) : null}
      <Rows
        rows={window.shown}
        open={window.below ? NO_OPEN : open}
        working={window.below ? RESTING : working}
        keys="entries"
        gaps={history.gaps}
        loading={history.loading}
        onGap={loadGap}
        nameOf={nameOf}
        programOf={programOf}
        now={now}
        viewer={viewer}
        back={back}
      />
      {window.below ? (
        <>
          <DividerPress
            icon="down"
            expanded={null}
            onPress={() => {
              moves.hold();
              more(-WINDOW);
            }}
          >
            Show newer loaded messages
          </DividerPress>
          <DividerPress icon="down" expanded={null} onPress={moves.latest}>
            Jump to latest
          </DividerPress>
          <Rows
            rows={NO_ROWS}
            open={open}
            working={working}
            keys="entries"
            gaps={NO_GAPS}
            loading={false}
            onGap={noGap}
            nameOf={nameOf}
            programOf={programOf}
            now={now}
            viewer={viewer}
            back={back}
          />
        </>
      ) : null}
    </>
  );
}

const failedOf = (transcript: Transcript): ReactNode => {
  if (transcript.kind === "reading") return <SkeletonRows />;
  if (transcript.kind === "refused")
    return (
      <p role="alert" className="my-3 text-meta text-red">
        The transcript could not be read: {transcript.why}
      </p>
    );
  return null;
};

export type Mine =
  | {
      readonly kind: "words";
      readonly key: string;
      readonly words: string;
      readonly carried: Carried;
      readonly pointed: readonly string[];
      readonly caption: Caption;
    }
  | {
      readonly kind: "letter";
      readonly key: string;
      readonly from: Hand;
      readonly words: string;
      readonly about: MailAbout;
      readonly waits: LetterWaits;
    };

const IN_THE_QUEUE: readonly Caption["kind"][] = ["queued", "held", "steering"];

const sentKeys = (mine: readonly Mine[]): readonly string[] =>
  mine.flatMap((one) =>
    one.kind === "words" && !IN_THE_QUEUE.includes(one.caption.kind)
      ? [one.key]
      : [],
  );

type Placed = { readonly top: number; readonly end: number };

export const TranscriptView = memo(function TranscriptView({
  label,
  transcript,
  open,
  working,
  interrupted,
  mine,
  nameOf,
  programOf,
  now,
  viewer,
  paging,
  above,
  back,
  kept,
}: {
  readonly label: string;
  readonly transcript: Transcript;
  readonly open: readonly OpenItem[];
  readonly working: Working;
  readonly interrupted: boolean;
  readonly mine: readonly Mine[];
  readonly nameOf: NameOf;
  readonly programOf: ProgramOf;
  readonly now: number;
  readonly viewer: ViewerClock;
  readonly paging: Paging;
  readonly above: AboveDrawn;
  readonly back: Back;
  readonly kept: Place;
}) {
  const scroll = useScroll();
  const seen = useMemo(() => ({ now, viewer }), [now, viewer]);
  const { first, readBefore, note, noteRead } = useKeptReading(kept);
  const scroller = useRef<HTMLDivElement | null>(null);
  const column = useRef<HTMLDivElement | null>(null);
  const anchor = useRef<ScrollAnchor | null>(null);
  const restoring = useRef<Anchor | null>(
    first.kind === "at" ? first.at : null,
  );
  const endsNext = useRef(false);
  const [following, setFollowing] = useState(first.kind === "end");
  const [reveal, setReveal] = useState<Reveal>(NOTHING_REVEALED);
  const rows = transcript.kind === "read" ? transcript.rows : NO_ROWS;
  const window = useMemo(
    () => shownOf(rows, reveal, following),
    [rows, reveal, following],
  );
  const fresh = useNewWords({ rows, following, readBefore });
  useEffect(() => noteRead(fresh.read), [fresh.read, noteRead]);
  const [detailed, setDetailed] = useState<Detailed | null>(null);
  const pin = paging.pin;
  const sent = useRef<readonly string[]>(sentKeys(mine));
  const placed = useRef<Placed | null>(null);
  const placing = useCallback(
    (log: HTMLElement): Placed => ({
      top: scroll.position(log),
      end: scroll.end(log),
    }),
    [scroll],
  );
  const judge = useCallback(
    (log: HTMLElement, top: number): boolean => {
      const was = placed.current;
      const up = was !== null && top < was.top;
      const follows = up
        ? scroll.near(log, 1)
        : scroll.near(log, STICKS_WITHIN_PX) ||
          (was !== null && top > was.top && top >= was.end - STICKS_WITHIN_PX);
      if (following && !follows)
        setReveal(revealAt(rows, window.boundary, window.start));
      setFollowing(follows);
      return follows;
    },
    [scroll, following, rows, window.boundary, window.start],
  );
  const latest = useCallback((): void => {
    anchor.current = null;
    restoring.current = null;
    note(AT_THE_END);
    setReveal(NOTHING_REVEALED);
    setFollowing(true);
  }, [note]);
  useLayoutEffect(() => {
    const log = scroller.current;
    if (log === null) return;
    const back = restoring.current;
    if (back !== null) {
      if (transcript.kind !== "read") return;
      const wanted = revealedTo(transcript.rows, back.row);
      if (wanted === null) {
        endsNext.current = true;
        return latest();
      }
      if (wanted.boundary !== reveal.boundary || wanted.first !== reveal.first)
        return setReveal(wanted);
      restoring.current = null;
      anchor.current = back;
    }
    const keys = sentKeys(mine);
    const fresh = keys.some((key) => !sent.current.includes(key));
    sent.current = keys;
    if (fresh && !following) return latest();
    const top = scroll.position(log);
    const moved = placed.current !== null && placed.current.top !== top;
    if (moved) anchor.current = scroll.viewport(log).anchor;
    const follows = moved ? judge(log, top) : following;
    if (follows) scroll.bottom(log);
    else if (anchor.current !== null && !scroll.hold(log, anchor.current))
      anchor.current = scroll.viewport(log).anchor;
    placed.current = placing(log);
    pin(scroll.viewport(log).seen);
  }, [
    scroll,
    pin,
    placing,
    judge,
    latest,
    following,
    reveal,
    transcript,
    above.shown,
    open,
    interrupted,
    mine,
  ]);
  useEffect(() => {
    const log = scroller.current;
    const content = column.current;
    if (log === null || content === null || !following) return;
    const followed = (): void => {
      // A reader can move up before the browser delivers the scroll event.
      const was = placed.current;
      if (was && scroll.position(log) < was.top && !scroll.near(log, 1)) return;
      scroll.bottom(log);
      placed.current = placing(log);
    };
    const unwatched = [
      scroll.resized(log, followed),
      scroll.resized(content, followed),
    ];
    return () => unwatched.forEach((unwatch) => unwatch());
  }, [scroll, following, placing]);
  useWhenShownAgain(following, () => {
    const log = scroller.current;
    anchor.current = null;
    placed.current = null;
    setFollowing(true);
    if (log !== null) scroll.bottom(log);
  });
  const settled = (log: HTMLElement, follows: boolean): void => {
    const viewport = scroll.viewport(log);
    anchor.current = viewport.anchor;
    placed.current = placing(log);
    note(readingAt(viewport.anchor, follows));
    pin(viewport.seen);
  };
  const broughtTo = useRef<number | null>(null);
  usePushedDown((by) => {
    const log = scroller.current;
    const was = placed.current;
    if (log === null || was === null || following) return;
    // Counted from where the reader was: the browser may have cut the position short.
    scroll.move(log, was.top + by);
    broughtTo.current = scroll.position(log);
    settled(log, false);
  });
  const finding = useContext(FinderContext);
  const hit = finding?.hit ?? null;
  const own = finding?.tendy ?? null;
  const bringing = useRef<{
    readonly hit: Hit;
    reads: number;
    done: boolean;
  } | null>(null);
  const [lost, setLost] = useState<Hit | null>(null);
  // Loading and drawing a message far back takes several commits, one step each.
  useLayoutEffect(() => {
    const log = scroller.current;
    // The place kept for the reader is gone, and the next commit goes to the end.
    const ends = endsNext.current;
    endsNext.current = false;
    if (ends) return;
    if (hit === null || own === null || finding === null || log === null) {
      bringing.current = null;
      return;
    }
    if (bringing.current?.hit !== hit)
      bringing.current = { hit, reads: 0, done: false };
    const now = bringing.current;
    if (now.done || transcript.kind !== "read" || restoring.current !== null)
      return;
    if (following) {
      setReveal(revealAt(rows, window.boundary, window.start));
      return setFollowing(false);
    }
    const next = nextToBring(hit, {
      own,
      rows,
      window,
      history: paging.history,
      above: above.shown,
      reads: now.reads,
    });
    if (next.kind === "wait") return;
    if (next.kind === "reveal") return setReveal(next.reveal);
    if (next.kind === "read") {
      now.reads += 1;
      return void paging.read(next.at);
    }
    if (next.kind === "readAbove") return void above.earlier();
    now.done = true;
    const entry = next.kind === "lost" ? null : entryOf(log, own, hit);
    setLost(entry === null ? hit : null);
    if (entry === null) return;
    scroll.reveal(entry, "jump");
    const words = rangesIn(entry, finding)[0]?.startContainer;
    const said = words?.parentElement ?? entry;
    const down = scroll.box(said, log).y - scroll.box(entry, log).y;
    scroll.move(log, scroll.position(log) + down - ABOVE_FOUND_PX);
    broughtTo.current = scroll.position(log);
    settled(log, false);
  });
  useFoundMarks(scroller, finding);
  const moves: Moves = {
    // The earlier marker may already be visible in a short conversation.
    // Prefetching by itself says nothing about the reader's position.
    reveal: setReveal,
    hold: () => {
      const log = scroller.current;
      if (log !== null) anchor.current = scroll.viewport(log).anchor;
    },
    latest,
  };
  return (
    <>
      {finding === null ? null : (
        <FindBar finding={finding} lost={hit !== null && lost === hit} />
      )}
      <div
        ref={scroller}
        role="log"
        aria-label={label}
        className="min-h-0 flex-1 overflow-y-auto px-5 pt-[14px] touch:px-4 [overflow-anchor:none]"
        data-transcript=""
        tabIndex={-1}
        onScroll={(event) => {
          if (restoring.current !== null) return;
          const log = event.currentTarget;
          const top = scroll.position(log);
          // A scroll from bottom() can arrive after the next chunk but
          // before its resize. The reader is still where we left them.
          const was = placed.current;
          if (following && was && top === was.top && scroll.end(log) > was.end)
            return;
          // Going to a found message near the end, or making room for a notice, is not a wish to follow the end.
          const brought = broughtTo.current === top;
          if (!brought) broughtTo.current = null;
          settled(log, brought ? following : judge(log, top));
        }}
      >
        <div
          ref={column}
          className="mx-auto w-full max-w-[800px]"
          data-column=""
        >
          <DetailContext.Provider value={setDetailed}>
            <SeenContext.Provider value={seen}>
              <NewFrom.Provider value={fresh.from}>
                {transcript.kind === "read" ? (
                  <Windowed
                    rows={transcript.rows}
                    open={open}
                    working={working}
                    window={window}
                    paging={paging}
                    above={above}
                    moves={moves}
                    nameOf={nameOf}
                    programOf={programOf}
                    now={now}
                    viewer={viewer}
                    back={back}
                  />
                ) : (
                  <>
                    {failedOf(transcript)}
                    <Rows
                      rows={NO_ROWS}
                      open={open}
                      working={working}
                      keys="entries"
                      gaps={NO_GAPS}
                      loading={false}
                      onGap={noGap}
                      nameOf={nameOf}
                      programOf={programOf}
                      now={now}
                      viewer={viewer}
                      back={back}
                    />
                  </>
                )}
              </NewFrom.Provider>
            </SeenContext.Provider>
            {detailed === null || scroller.current === null
              ? null
              : createPortal(
                  <ConversationDetail
                    detailed={detailed}
                    onClose={() => setDetailed(null)}
                  />,
                  scroller.current.ownerDocument.body,
                )}
            {interrupted &&
            working.kind === "resting" &&
            transcript.kind === "read" ? (
              <div
                role="status"
                aria-label="Loading reply"
                className="flex py-1"
              >
                <Loader />
              </div>
            ) : null}
            {mine.map((one) =>
              one.kind === "words" ? (
                <PersonWords
                  key={one.key}
                  words={one.words}
                  caption={one.caption}
                  carried={one.carried}
                  pointed={one.pointed}
                  edit={null}
                />
              ) : (
                <Letter
                  key={one.key}
                  from={one.from}
                  words={one.words}
                  about={one.about}
                  waits={one.waits}
                  nameOf={nameOf}
                />
              ),
            )}
          </DetailContext.Provider>
        </div>
        <Quoting log={scroller} />
      </div>
      <Steady log={scroller} />
      {fresh.below ? <ToNewWords onPress={latest} /> : null}
    </>
  );
});
