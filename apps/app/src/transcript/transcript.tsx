import {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

import type {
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
import { useScroll, type Anchor } from "./scroll";
import { useFollowedWhenShown } from "./visibility";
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
  earlierWords,
  NOTHING_REVEALED,
  revealedMore,
  shownOf,
  WINDOW,
  type Reveal,
} from "./window";

export const STICKS_WITHIN_PX = 48;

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
  readonly gap: (after: number) => Promise<void>;
  readonly pin: (seen: readonly number[]) => void;
};

type Moves = {
  readonly reveal: (change: (reveal: Reveal) => Reveal) => void;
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
  moves,
  nameOf,
  programOf,
  now,
  viewer,
}: {
  readonly above: AboveDrawn;
  readonly moves: Moves;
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
      {shown.older === null ? null : (
        <DividerPress
          icon="up"
          expanded={null}
          onPress={() => {
            moves.hold();
            void above.earlier();
          }}
        >
          {shown.loading ? "Loading earlier…" : "Load earlier messages"}
        </DividerPress>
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
            <div className="opacity-70" data-above-rows="">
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
              data-above-line=""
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

function Windowed({
  rows,
  open,
  working,
  reveal,
  following,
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
  readonly reveal: Reveal;
  readonly following: boolean;
  readonly paging: Paging;
  readonly above: AboveDrawn;
  readonly moves: Moves;
  readonly nameOf: NameOf;
  readonly programOf: ProgramOf;
  readonly now: number;
  readonly viewer: ViewerClock;
  readonly back: Back;
}) {
  const window = shownOf(rows, reveal, following);
  const history = paging.history;
  const more = (count: number) =>
    moves.reveal((held) => revealedMore(held, window.boundary, count));
  const loadEarlier = () => {
    moves.hold();
    void paging.earlier().then(() => more(WINDOW));
  };
  const loadGap = (after: number) => {
    moves.hold();
    void paging.gap(after);
  };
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
      {window.start > 0 ? (
        <DividerPress
          icon="up"
          expanded={null}
          onPress={() => {
            moves.hold();
            more(WINDOW);
          }}
        >
          {earlierWords(window.start)}
        </DividerPress>
      ) : null}
      {window.start === 0 && history.earlier ? (
        <DividerPress icon="up" expanded={null} onPress={loadEarlier}>
          {history.loading ? "Loading earlier…" : "Load earlier messages"}
        </DividerPress>
      ) : null}
      {window.start === 0 && !history.earlier ? (
        <Above
          above={above}
          moves={moves}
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

export const INTERRUPTED =
  "Live output was interrupted. Waiting for the completed message.";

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
  const keeping = useKeptReading(kept);
  const scroller = useRef<HTMLDivElement | null>(null);
  const column = useRef<HTMLDivElement | null>(null);
  const anchor = useRef<Anchor | null>(null);
  const restoring = useRef<Anchor | null>(
    keeping.first.kind === "at" ? keeping.first.at : null,
  );
  const [following, setFollowing] = useState(keeping.first.kind === "end");
  const [reveal, setReveal] = useState<Reveal>(NOTHING_REVEALED);
  const [detailed, setDetailed] = useState<Detailed | null>(null);
  const pin = paging.pin;
  const sent = useRef<readonly string[]>(sentKeys(mine));
  const placed = useRef<Placed | null>(null);
  const placing = (log: HTMLElement): Placed => ({
    top: scroll.position(log),
    end: scroll.end(log),
  });
  const judged = (log: HTMLElement): boolean => {
    const was = placed.current;
    const top = scroll.position(log);
    anchor.current = scroll.anchor(log);
    if (was !== null && top < was.top && !scroll.near(log, 1)) return false;
    return (
      scroll.near(log, STICKS_WITHIN_PX) ||
      (was !== null && top > was.top && top >= was.end - STICKS_WITHIN_PX)
    );
  };
  const latest = (): void => {
    anchor.current = null;
    restoring.current = null;
    keeping.note(AT_THE_END);
    setReveal(NOTHING_REVEALED);
    setFollowing(true);
  };
  useLayoutEffect(() => {
    const log = scroller.current;
    if (log === null) return;
    const back = restoring.current;
    if (back !== null) {
      if (transcript.kind !== "read") return;
      const wanted = revealedTo(transcript.rows, back.row);
      if (wanted === null) return latest();
      if (wanted.boundary !== reveal.boundary || wanted.count !== reveal.count)
        return setReveal(wanted);
      restoring.current = null;
      anchor.current = back;
    }
    const keys = sentKeys(mine);
    const fresh = keys.some((key) => !sent.current.includes(key));
    sent.current = keys;
    if (fresh && !following) return latest();
    const moved =
      placed.current !== null && placed.current.top !== scroll.position(log);
    const follows = moved ? judged(log) : following;
    if (follows) scroll.bottom(log);
    else if (anchor.current !== null && !scroll.hold(log, anchor.current))
      anchor.current = scroll.anchor(log);
    placed.current = placing(log);
    if (follows !== following) setFollowing(follows);
    pin(scroll.seen(log));
  }, [
    scroll,
    pin,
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
      scroll.bottom(log);
      placed.current = placing(log);
    };
    const unwatched = [
      scroll.resized(log, followed),
      scroll.resized(content, followed),
    ];
    return () => unwatched.forEach((unwatch) => unwatch());
  }, [scroll, following]);
  useFollowedWhenShown(following, () => {
    const log = scroller.current;
    anchor.current = null;
    setFollowing(true);
    if (log !== null) scroll.bottom(log);
  });
  const moves: Moves = {
    reveal: (change) => {
      setFollowing(false);
      setReveal(change);
    },
    hold: () => {
      const log = scroller.current;
      if (log !== null) anchor.current = scroll.anchor(log);
    },
    latest,
  };
  return (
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
        const follows = judged(log);
        setFollowing(follows);
        keeping.note(readingAt(anchor.current, follows));
        placed.current = placing(log);
        pin(scroll.seen(log));
      }}
    >
      <div ref={column} className="mx-auto w-full max-w-[800px]" data-column="">
        <DetailContext.Provider value={setDetailed}>
          <SeenContext.Provider value={seen}>
            {transcript.kind === "read" ? (
              <Windowed
                rows={transcript.rows}
                open={open}
                working={working}
                reveal={reveal}
                following={following}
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
          {interrupted ? (
            <p className="my-3 text-meta" role="status">
              {INTERRUPTED}
            </p>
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
  );
});
