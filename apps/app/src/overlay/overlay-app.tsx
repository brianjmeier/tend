import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type TransitionEvent,
} from "react";
import { answersOn } from "../answers";
import { draftsOf, KeptDrafts } from "../asks/answering";
import { DrawEvidence } from "../asks/ask-content";
import { pressesOf } from "../descriptions/acts";
import { drawStaticNote } from "../descriptions/description";
import { PressesIn } from "../descriptions/presses";
import { namingIn, NO_NAMING } from "../comments/naming";
import type { Appearances } from "../settings/appearance";

import type { Client } from "../../../../packages/client/src/index";
import {
  answeredAsks,
  askerWords,
  boxAnswerOf,
} from "../../../../packages/view/src/asks";
import { linksByName } from "../../../../packages/protocol/src/index";
import { waitingPoseOf } from "../../../../packages/view/src/fill";
import {
  homeOf,
  type Acts,
  type AskView,
  type DrawnPage,
} from "../../../../packages/view/src/index";
import type {
  Thread,
  CallId,
  SayId,
  TendyId,
  WaitingCall,
} from "../../../../packages/protocol/src/index";
import type {
  ChatKeyboard,
  Drawn,
  OnScreen,
} from "../../../../packages/protocol/src/overlay";
import type { Clock, Ids } from "../../../../packages/world/src/index";
import type { FilePorts } from "../composer/attachments";
import {
  NOTHING_HELD,
  PointingTalk,
  type Held,
} from "../conversation/conversation";
import type { Boxes } from "../conversation/use-box-commands";
import { Sprite } from "../face/sprite";
import { WINDOW_REACH } from "../kit/offered";
import { useDrafting } from "../comments/book";
import type { StartNotes } from "../descriptions/starts";
import { GARDEN_IN_VIEW, LiveData } from "../descriptions/live";
import { windowOf, WindowGiven } from "../descriptions/window";
import { usePageBook } from "../pages/context";
import { NOTICE_LOOK, noticeRole, TOAST_MS, type Notice } from "../kit/refusal";
import { useNoticeTimer } from "../kit/use-notice-timer";
import { everyOf } from "../kit/timers";
import { cx, Icon } from "../kit/icons";
import { FOCUS_RING } from "../kit/primitives";
import { outcomeOf } from "../outcome";
import { draftsKey, stashKey, type Stashes } from "../composer/stash";
import { useOutbox } from "../conversation/use-outbox";
import type { Outside } from "../transcript/markdown";
import { outsideWith, type OutsideSaying } from "../transcript/words-context";
import type { Scroll } from "../transcript/scroll";
import type { Leaves } from "../transcript/tail-loader";
import type { ViewerClock } from "../transcript/turn-time";
import type { Visibility } from "../transcript/visibility";
import { QuietLinesGiven } from "../quiet-lines";
import { dataOf, useDaemon } from "../use-daemon";
import { NOW_EVERY_MS, useNow } from "../use-now";
import { allowingOf } from "./senses";
import { AT_REST, DRAWN_AS, type TrayPort, type TrayShown } from "./tray";
import {
  companionOf,
  companionPortsOf,
  type Companion,
  type Said,
} from "./companion";
import { SenseMarks } from "./ear-level";
import {
  capturesFollowed,
  type Captures,
  type CapturesFollower,
} from "./captures";
import { stayHere } from "./here";
import { inUseOn, useKeyboard } from "./in-use";
import type { EarState, HeardShown } from "./watch";
import type { Pose } from "../../../../packages/view/src/index";
import {
  dismissed,
  askedHereSince,
  isWhole,
  latestNews,
  latestReply,
  readUpTo,
  toldOf,
  unbroken,
  UNKNOWN,
  type Replies,
  type Reply,
  type ReadUpTo,
} from "./bubble";
import {
  cardsAfter,
  moreWords,
  useCards,
  type WaitingCard as Waiting,
} from "./cards";
import { WaitingCard } from "./waiting-card";
import { useStoodAWhile, type StandTimers } from "./stood";
import { ASKED_KEY, askedHere } from "./asked-here";
import { earPortsOf, sightingOf } from "../composer/talk";
import { holdLive } from "../conversation/use-live";
import type { Live } from "../conversation/live";
import type { Timers } from "../kit/timers";
import { GlyphPress } from "../kit/glyph-press";
import type { Platform } from "../shell/keys";
import { stopsOf } from "../conversation/stop";
import { showsOf } from "../descriptions/shows";
import type { Stored } from "../stored/stored";
import { readingKey } from "../transcript/reading";

const CARRY_SLOP = 4;

const FROM_TEND = "This opens from Tend's own window.";

const NO_DAEMON = "Tend's daemon is not answering";

const NO_HOME = "Home has not started yet";

const NO_BOXES: Boxes = { hold: () => () => {} };

const NO_WAITING: readonly WaitingCall[] = [];

const NO_THREADS: readonly Thread[] = [];

const NO_PAGES: readonly DrawnPage[] = [];

export type OverlayProps = {
  readonly client: Client;
  readonly outside: Pick<OutsideSaying, "open" | "copy">;
  readonly clock: Clock;
  readonly ids: Ids;
  readonly viewer: ViewerClock;
  readonly leaves: Leaves;
  readonly scroll: Scroll;
  readonly visibility: Visibility;
  readonly starts: StartNotes;
  readonly files: FilePorts;
  readonly stashes: Stashes;
  readonly stored: Stored;
  readonly tray: TrayPort;
  readonly appearance: Appearances;
  readonly platform: Platform;
};

const useTray = (tray: TrayPort): TrayShown => {
  const [shown, setShown] = useState<TrayShown>({
    kind: "away",
    left: false,
    up: false,
  });
  useEffect(() => tray.watch(setShown), [tray]);
  return shown;
};

const useCarry = (tray: TrayPort) => {
  const from = useRef<{ readonly x: number; readonly y: number } | null>(null);
  const carried = useRef(false);
  return {
    down: (event: PointerEvent<HTMLElement>) => {
      carried.current = false;
      from.current =
        event.button === 0 ? { x: event.clientX, y: event.clientY } : null;
    },
    move: (event: PointerEvent<HTMLElement>) => {
      const at = from.current;
      if (
        at === null ||
        carried.current ||
        Math.hypot(event.clientX - at.x, event.clientY - at.y) < CARRY_SLOP
      )
        return;
      carried.current = true;
      from.current = null;
      tray.drag();
    },
    pressed: () => {
      from.current = null;
      if (carried.current) {
        carried.current = false;
        return;
      }
      tray.press();
    },
  };
};

const useCompanion = (
  companion: Companion,
  shown: TrayShown["kind"],
  client: Client,
  clock: Timers,
  visibility: Visibility,
  letsGo: () => Promise<ChatKeyboard>,
  draws: (drawn: Drawn) => Promise<OnScreen | null>,
  captures: CapturesFollower,
) => {
  useEffect(() => companion.stop, [companion]);
  useEffect(() => {
    void captures.read();
    return captures.stop;
  }, [captures]);
  useEffect(
    () => visibility.watch((seen) => companion.hidden(seen === "hidden")),
    [visibility, companion],
  );
  useEffect(() => void companion.reread(), [companion, shown]);
  useEffect(
    () =>
      stayHere(
        client.call,
        clock,
        visibility,
        (of) => {
          void companion.reread();
          if (of === "captures") void captures.read();
        },
        letsGo,
        draws,
      ),
    [client, clock, visibility, companion, letsGo, draws, captures],
  );
  return useSyncExternalStore(companion.watch, companion.shown);
};

/** Where the Tendy's feet stand on the screen, from where it rests and where it is drawn inside its button. */
export const feetOf = (seat: OnScreen, button: HTMLElement): OnScreen => {
  const rests = button.getBoundingClientRect();
  const drawn =
    button.querySelector("[data-sprite]")?.getBoundingClientRect() ?? rests;
  return {
    x: seat.x + drawn.left - rests.left + drawn.width / 2,
    y: seat.y + drawn.bottom - rests.top,
  };
};

/** Hides Home's Tendy while the Mac draws it out at work, and shows it again, then says where it stands. */
const useDrawn = (
  tray: TrayPort,
  sprite: { readonly current: HTMLElement | null },
) => {
  const [drawn, setDrawn] = useState<{
    readonly n: number;
    readonly drawn: Drawn;
  }>({ n: 0, drawn: "shown" });
  const painted = useRef<(() => void)[]>([]);
  useEffect(() => {
    for (const done of painted.current.splice(0)) done();
  }, [drawn]);
  const draws = useCallback(
    async (now: Drawn): Promise<OnScreen | null> => {
      await new Promise<void>((done) => {
        painted.current.push(done);
        setDrawn((was) => ({ n: was.n + 1, drawn: now }));
      });
      const seat = await tray.seat();
      return sprite.current === null ? null : feetOf(seat, sprite.current);
    },
    [tray, sprite],
  );
  return { hidden: drawn.drawn === "hidden", draws };
};

type HomesTalk = {
  readonly replies: Replies;
  /** Whether the latest of them grows no more. */
  readonly isWhole: boolean;
  /** The first of the person's latest words, if they all went out here. */
  readonly since: SayId | null;
};

const READING_TALK: HomesTalk = {
  replies: { kind: "reading" },
  isWhole: false,
  since: null,
};

const nothingHeard = (): (() => void) => () => {};

const useHomesTalk = (
  client: Client,
  home: TendyId | null,
  timers: Timers,
  isAskedHere: (id: SayId) => boolean,
): HomesTalk => {
  const [live, setLive] = useState<Live | null>(null);
  useEffect(() => {
    if (home === null) return;
    const held = holdLive(client, home, timers);
    setLive(held.live);
    return () => {
      setLive(null);
      held.release();
    };
  }, [client, home, timers]);
  const view = useSyncExternalStore(
    live === null ? nothingHeard : live.heard,
    () => live?.view() ?? null,
  );
  return useMemo(() => {
    if (view === null || view.transcript.kind !== "read") return READING_TALK;
    const rows = unbroken(view.transcript.rows, view.history.gaps);
    const latest = latestNews(rows, isAskedHere) ?? latestReply(rows);
    return {
      replies: { kind: "read", latest },
      isWhole: latest !== null && isWhole(rows, latest),
      since: askedHereSince(rows, isAskedHere),
    };
  }, [view, isAskedHere]);
};

const useBubble = (replies: Replies, open: boolean) => {
  const [upTo, setUpTo] = useState<ReadUpTo>(UNKNOWN);
  const next = readUpTo(upTo, replies, open);
  useEffect(() => {
    if (next !== upTo) setUpTo(next);
  }, [next, upTo]);
  return {
    told: toldOf(next, replies, open),
    dismiss: (reply: Reply) => setUpTo((was) => dismissed(was, reply)),
  };
};

const useNote = (said: Said | null, open: boolean) => {
  const [read, setRead] = useState<Said | null>(null);
  useEffect(() => {
    if (open) setRead(said);
  }, [said, open]);
  return {
    note: said?.beside === true && said !== read && !open ? said.words : null,
    dismiss: () => setRead(said),
  };
};

/** Gives the keyboard back to the app beneath, where the person goes on typing, also each time the overlay goes away. A note stands beside Tendy while the window cannot let it go. */
const useBackToTheirApp = (tray: TrayPort, shown: TrayShown["kind"]) => {
  const [stuck, setStuck] = useState<Said | null>(null);
  const sees = useRef(shown);
  const gives = useCallback(
    (): void =>
      void tray.letGo(false, sees.current).then(
        () => setStuck(null),
        () => setStuck((was) => was ?? { words: NOT_GIVEN_BACK, beside: true }),
      ),
    [tray],
  );
  useEffect(() => {
    const was = sees.current;
    sees.current = shown;
    if (shown === "open") setStuck(null);
    if (shown === "away" && was !== "away") gives();
  }, [shown, gives]);
  useEffect(
    () =>
      tray.keyboard((has) => {
        if (!has) setStuck(null);
      }),
    [tray],
  );
  return { ...useNote(stuck, shown === "open"), gives };
};

const DISMISS = "Dismiss Home's reply";

const DISMISS_NOTE = "Dismiss this note";

const DISMISS_CARD = "Hide this: the card still waits";

export const NOT_GIVEN_BACK =
  "Your app did not get the keyboard back. Click in it before you type.";

const cardWords = ({ who, wants, title }: AskView): string =>
  `${askerWords(who.name, wants.kind)}: ${linksByName(title)}`;

export type Spoken =
  | {
      readonly look: "heard";
      readonly heard: HeardShown;
      readonly note: string | null;
    }
  | {
      readonly look: "reply";
      readonly reply: Reply;
      readonly note: string | null;
    }
  | {
      readonly look: "card";
      readonly waiting: Waiting;
      readonly note: string | null;
    }
  | { readonly look: "note"; readonly note: string };

const wordsOf = (spoken: Spoken): string => {
  if (spoken.look === "reply") return spoken.reply.words;
  if (spoken.look === "heard")
    return `${spoken.heard.committed} ${spoken.heard.tentative}`;
  return spoken.look === "card"
    ? `${cardWords(spoken.waiting.card)} ${spoken.waiting.more}`
    : "";
};

const replyKey = ({ n }: Reply): string => `reply ${n}`;

type Turns = ReadonlyMap<string, number>;

const turnsOf = (was: Turns, here: readonly string[]): Turns => {
  let last = Math.max(0, ...was.values());
  const now = new Map(here.map((one) => [one, was.get(one) ?? (last += 1)]));
  return now.size === was.size && here.every((one) => was.has(one)) ? was : now;
};

/** The turn in which each of these came to this page. The machines that stamp cards and replies can have clocks that differ. */
const useCame = (here: readonly string[] | null) => {
  const [was, setTurns] = useState<Turns>(new Map());
  const turns = here === null ? was : turnsOf(was, here);
  if (turns !== was) setTurns(turns);
  return (one: string): number => turns.get(one) ?? 0;
};

type Announced = { readonly key: string; readonly words: string };

/** What a screen reader is told: a card's line, and Home's reply once it is whole. While the person speaks or a reply grows it keeps what it said, so a line that comes back is not read out twice. */
const useAnnounced = (
  spoken: Spoken | null,
  isWhole: boolean,
): Announced | null => {
  const last = useRef<Announced | null>(null);
  if (spoken === null || spoken.look === "note") last.current = null;
  else if (spoken.look === "card") {
    const { card } = spoken.waiting;
    last.current = { key: card.key, words: cardWords(card) };
  } else if (spoken.look === "reply" && isWhole) {
    const { reply } = spoken;
    last.current = { key: replyKey(reply), words: reply.words };
  }
  return last.current;
};

const turnOf = (spoken: Spoken): string => {
  if (spoken.look === "reply") return String(spoken.reply.n);
  return spoken.look === "card" ? wordsOf(spoken) : spoken.look;
};

/** What a press on the bubble opens. A reply stays the same one while it grows. */
const pressedOf = (spoken: Spoken): string | null => {
  if (spoken.look === "card") return spoken.waiting.card.key;
  return spoken.look === "reply" ? spoken.look : null;
};

const DISMISSES: Readonly<Record<Spoken["look"], string>> = {
  reply: DISMISS,
  heard: DISMISS_NOTE,
  card: DISMISS_CARD,
  note: DISMISS_NOTE,
};

function CardLine({
  waiting: { card, more },
  onOpen,
}: {
  readonly waiting: Waiting;
  readonly onOpen: () => void;
}) {
  const others = moreWords(more);
  return (
    <button
      type="button"
      aria-label={`Open the card. ${cardWords(card)}${others === null ? "" : ` ${others}`}`}
      className={cx(
        "block w-full cursor-pointer rounded-card border-0 bg-transparent px-3.5 text-left text-ui text-ink",
        FOCUS_RING,
      )}
      onClick={onOpen}
    >
      <span key={card.key} className="fades-in block [overflow-wrap:anywhere]">
        {cardWords(card)}
      </span>
      {others === null ? null : (
        <span className="block text-meta leading-[1lh] text-muted">
          {others}
        </span>
      )}
    </button>
  );
}

export const PRESENTING_MS = 1_300;

export const SETTLE_AFTER_MS = 220;

const TAIL_FROM_EDGE = 18;

const TAIL_TIP = 10;

function HeardWords({
  heard,
  live,
}: {
  readonly heard: HeardShown;
  readonly live: boolean;
}) {
  return (
    <p
      role={live ? "status" : undefined}
      aria-live={live ? "polite" : undefined}
      data-overlay-heard={
        live ? (heard.ended ? "ended" : "hearing") : undefined
      }
      className="m-0 flex items-start gap-1.5 px-3.5"
    >
      <span className="mt-1 text-muted">
        <Icon name="mic" size={12} />
      </span>
      <span className="min-w-0">
        {heard.committed === "" ? null : (
          <span className="text-ink">{heard.committed} </span>
        )}
        {heard.tentative === "" ? null : (
          <span className="text-muted">{heard.tentative}</span>
        )}
        {heard.ended ? null : (
          <span aria-hidden="true" className="heard-caret" />
        )}
      </span>
    </p>
  );
}

const useEasedWidth = (
  card: { readonly current: HTMLElement | null },
  turn: string,
): void => {
  const wide = useRef<number | null>(null);
  useLayoutEffect(() => {
    const at = card.current;
    if (at === null) return;
    const from = wide.current;
    at.style.width = "";
    const to = at.offsetWidth;
    wide.current = to;
    if (
      from === null ||
      from === to ||
      getComputedStyle(at).transitionDuration === "0s"
    )
      return;
    at.style.width = `${from}px`;
    void at.offsetWidth;
    at.style.width = `${to}px`;
  }, [card, turn]);
};

function Bubble({
  spoken,
  clock,
  toward,
  leaving,
  onOpen,
  onDismiss,
  onStray,
  onLeft,
}: {
  readonly spoken: Spoken;
  readonly clock: StandTimers;
  readonly toward: { readonly left: boolean; readonly up: boolean };
  readonly leaving: boolean;
  readonly onOpen: () => void;
  readonly onDismiss: () => void;
  /** A click came that was meant for the app beneath. */
  readonly onStray: () => void;
  readonly onLeft: (event: TransitionEvent<HTMLElement>) => void;
}) {
  const body = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const was = useRef<Spoken>(spoken);
  const [fading, setFading] = useState<HeardShown | null>(null);
  const [overflows, setOverflows] = useState(false);
  const words = `${wordsOf(spoken)} ${spoken.note ?? ""}`;
  const pressed = pressedOf(spoken);
  const stood = useStoodAWhile(pressed ?? "", clock);
  /** The window takes a click that was meant for the app beneath, so what has just come takes none. */
  const meant = (press: () => void) => () => {
    if (pressed === null || stood) press();
    else onStray();
  };
  useLayoutEffect(() => {
    const before = was.current;
    was.current = spoken;
    if (before.look === "heard" && spoken.look === "reply")
      setFading(before.heard);
    if (spoken.look === "heard") setFading(null);
  }, [spoken]);
  useEasedWidth(
    card,
    `${turnOf(spoken)} ${fading === null ? "alone" : "fading"} ${spoken.note ?? ""}`,
  );
  useLayoutEffect(() => {
    const at = body.current;
    if (at !== null) setOverflows(at.scrollHeight > at.clientHeight);
  }, [words]);
  const tailSide = toward.left ? "right" : "left";
  const tailEdge = toward.up ? "bottom" : "top";
  const tail: CSSProperties = {
    [tailSide]: -TAIL_TIP,
    [tailEdge]: TAIL_FROM_EDGE,
    clipPath: toward.left
      ? "polygon(0 0, 100% 50%, 0 100%)"
      : "polygon(100% 0, 0 50%, 100% 100%)",
  };
  const origin = `${toward.left ? `calc(100% + ${TAIL_TIP}px)` : `-${TAIL_TIP}px`} ${toward.up ? `calc(100% - ${TAIL_FROM_EDGE + 6}px)` : `${TAIL_FROM_EDGE + 6}px`}`;
  return (
    <div
      data-overlay-bubble={spoken.look}
      data-leaving={leaving ? "" : undefined}
      aria-hidden={leaving ? true : undefined}
      inert={leaving}
      onTransitionEnd={onLeft}
      style={{ transformOrigin: origin }}
      className={cx(
        "speaks group relative w-fit min-w-[96px] max-w-[248px] flex-none",
        toward.left ? "mr-2.5 ml-5" : "mr-5 ml-2.5",
        toward.up ? "mb-[70px]" : "mt-3.5",
      )}
    >
      <span aria-hidden="true" className="speech-tail" style={tail} />
      <div
        ref={card}
        className="eases-width rounded-palette bg-card py-2.5 text-ui"
        onTransitionEnd={(event) =>
          event.target === event.currentTarget
            ? event.currentTarget.style.setProperty("width", "")
            : undefined
        }
      >
        <div
          ref={body}
          style={{
            maxHeight: `round(down, calc(100dvh - ${toward.up ? 110 : 54}px), 1lh)`,
          }}
          className={cx("overflow-y-auto", overflows && "fades-at-end")}
        >
          <div className="grid">
            {fading === null ? null : (
              <div
                aria-hidden="true"
                data-overlay-heard-fading=""
                className="fades-out col-start-1 row-start-1"
                onAnimationEnd={() => setFading(null)}
              >
                <HeardWords heard={fading} live={false} />
              </div>
            )}
            <div className="col-start-1 row-start-1">
              {spoken.look === "reply" ? (
                <button
                  type="button"
                  aria-label={`Open Home's reply: ${spoken.reply.words}`}
                  className={cx(
                    "block w-full cursor-pointer rounded-card border-0 bg-transparent px-3.5 text-left text-ui text-ink",
                    FOCUS_RING,
                  )}
                  onClick={meant(onOpen)}
                >
                  <span
                    key={`reply-${spoken.reply.n}`}
                    className="fades-in block whitespace-pre-line"
                  >
                    {spoken.reply.words}
                  </span>
                </button>
              ) : spoken.look === "heard" ? (
                <HeardWords heard={spoken.heard} live />
              ) : spoken.look === "card" ? (
                <CardLine waiting={spoken.waiting} onOpen={meant(onOpen)} />
              ) : null}
            </div>
          </div>
          {spoken.note === null ? null : (
            <p
              role="status"
              className="m-0 px-3.5 text-meta leading-[1lh] text-muted"
            >
              {spoken.note}
            </p>
          )}
        </div>
      </div>
      {spoken.look === "reply" ||
      spoken.look === "card" ||
      spoken.note !== null ? (
        <span
          className={cx(
            "absolute -top-2 rounded-full opacity-0 floating transition-opacity duration-(--duration-fade) group-focus-within:opacity-100 group-hover:opacity-100",
            toward.left ? "-left-2" : "-right-2",
          )}
        >
          <GlyphPress
            glyph="x"
            words={DISMISSES[spoken.look]}
            keys={null}
            look="row"
            current={false}
            disabled={false}
            onPress={meant(onDismiss)}
          />
        </span>
      ) : null}
    </div>
  );
}

const EAR_WORDS: Readonly<Record<EarState, string | null>> = {
  off: null,
  arming: "starting to listen",
  listening: "listening",
  hearing: "hearing you",
  thinking: "thinking",
  deaf: "cannot hear the microphone",
};

const EAR_POSES: Readonly<Record<Exclude<EarState, "off">, Pose>> = {
  arming: "quiet",
  listening: "attentive",
  hearing: "attentive",
  thinking: "working",
  deaf: "quiet",
};

export const poseOf = (
  resting: Pose,
  ear: EarState,
  presenting: boolean,
): Pose =>
  resting !== "quiet"
    ? resting
    : presenting
      ? "presenting"
      : ear === "off"
        ? resting
        : EAR_POSES[ear];

const sensesOf = (watching: boolean, ear: EarState): string | null => {
  const hearing = EAR_WORDS[ear];
  return watching && hearing !== null
    ? `watching the apps you allowed and ${hearing}`
    : watching
      ? "watching the apps you allowed"
      : hearing;
};

const useRepliedTo = (replies: Replies, companion: Companion): void => {
  const latest =
    replies.kind === "read" ? (replies.latest?.n ?? null) : undefined;
  const was = useRef<number | null | undefined>(undefined);
  useEffect(() => {
    if (latest === undefined) return;
    if (
      latest !== null &&
      was.current !== undefined &&
      latest > (was.current ?? -1)
    )
      companion.replied();
    was.current = latest;
  }, [latest, companion]);
};

const usePresenting = (reply: Reply | null, clock: Timers): boolean => {
  const [presenting, setPresenting] = useState<number | null>(null);
  const n = reply?.n ?? null;
  useEffect(() => {
    if (n === null) return;
    setPresenting(n);
    const timer = clock.setTimeout(() => setPresenting(null), PRESENTING_MS);
    return () => clock.clearTimeout(timer);
  }, [n, clock]);
  return presenting !== null && presenting === n;
};

type Leave = { readonly from: "open" | "told"; readonly gone: boolean } | null;

const useLeaving = (kind: TrayShown["kind"], tray: TrayPort, clock: Timers) => {
  const [was, setWas] = useState(kind);
  const [leave, setLeave] = useState<Leave>(null);
  let now = leave;
  if (kind !== was) {
    now =
      kind === "away" && (was === "open" || was === "told")
        ? { from: was, gone: false }
        : kind === "away"
          ? leave
          : null;
    setWas(kind);
    setLeave(now);
  }
  const left = (): void =>
    setLeave((at) => (at === null || at.gone ? at : { ...at, gone: true }));
  const leaving = now !== null && !now.gone ? now.from : null;
  const going = leaving !== null;
  useEffect(() => {
    if (!going) return;
    const timer = clock.setTimeout(left, SETTLE_AFTER_MS);
    return () => clock.clearTimeout(timer);
  }, [going, clock]);
  useLayoutEffect(() => {
    if (leave?.gone === true) tray.settled();
  }, [leave, tray]);
  return {
    leaving,
    ended: (event: TransitionEvent<HTMLElement>): void => {
      if (event.target === event.currentTarget) left();
    },
  };
};

const outsideHere = (
  { open, copy }: OverlayProps["outside"],
  notice: (notice: Notice) => void,
): Outside =>
  outsideWith(
    {
      open,
      copy,
      file: async () => ({ kind: "refused", why: FROM_TEND }),
    },
    notice,
  );

function TrayNotice({
  notice,
  onGone,
}: {
  readonly notice: Notice;
  readonly onGone: () => void;
}) {
  const { events } = useNoticeTimer(notice, TOAST_MS, onGone);
  return (
    <p
      {...events}
      role={noticeRole(notice.tone)}
      className={cx("m-0 text-meta", NOTICE_LOOK[notice.tone])}
    >
      {notice.words}
    </p>
  );
}

export function OverlayApp({
  client: given,
  outside: opener,
  clock,
  ids,
  viewer,
  leaves,
  scroll,
  visibility,
  starts,
  files,
  stashes,
  stored,
  tray,
  appearance,
  platform,
}: OverlayProps) {
  const drafts = useMemo(() => draftsOf(stored), [stored]);
  const cardsHere = useRef<readonly CallId[]>([]);
  const { client, find: askedFrom } = useMemo(
    () => askedHere(given, stashes(ASKED_KEY), () => cardsHere.current),
    [given, stashes],
  );
  const drawEvidence = useMemo(() => {
    const presses = pressesOf(() => {}, answersOn(client.call), ids);
    return (text: string) => (
      <PressesIn presses={presses}>{drawStaticNote(text)}</PressesIn>
    );
  }, [client.call, ids]);
  const isAskedHere = useCallback(
    (id: SayId) => askedFrom(id) !== null,
    [askedFrom],
  );
  const face = useSyncExternalStore(appearance.watch, appearance.face);
  const { daemon, quiet } = useDaemon(client, clock, null);
  const data = dataOf(daemon);
  if (data !== null) cardsHere.current = data.asks.map(({ id }) => id);
  const shown = useTray(tray);
  const carry = useCarry(tray);
  const every = useMemo(() => everyOf(clock), [clock]);
  const now = useNow(clock, every, NOW_EVERY_MS);
  const [held, setHeld] = useState<Held>(NOTHING_HELD);
  const outbox = useOutbox({
    call: client.call,
    timers: clock,
    stashes,
    from: "overlay",
    files,
  });
  const [stops] = useState(stopsOf);
  const [shows] = useState(showsOf);
  const [notice, setNotice] = useState<Notice | null>(null);
  const surface = useRef<HTMLDivElement>(null);
  const sprite = useRef<HTMLButtonElement>(null);
  const home = data === null ? null : homeOf(data);
  const homeId = useRef(home?.id ?? null);
  homeId.current = home?.id ?? null;
  const opened = useRef(false);
  opened.current = shown.kind === "open";
  const companion = useMemo(
    () =>
      companionOf(
        companionPortsOf(
          client.call,
          stored,
          ids,
          () => homeId.current,
          earPortsOf(client.call),
          sightingOf(client.call, null),
          () => (opened.current ? undefined : tray.press()),
        ),
        clock,
      ),
    [client, stored, ids, clock, tray],
  );
  const sighting = useMemo(
    () => sightingOf(client.call, allowingOf(client.call)),
    [client],
  );
  const keyboard = useKeyboard(
    tray,
    held.draft !== "" || held.files.length > 0,
    shown.kind === "open",
    clock.now,
  );
  const reads = useRef(keyboard);
  reads.current = keyboard;
  const sees = useRef(shown.kind);
  sees.current = shown.kind;
  const letsGo = useCallback(async (): Promise<ChatKeyboard> => {
    const { isWriting, untouchedMs, lost } = reads.current;
    const inUse = inUseOn(document, isWriting(), untouchedMs());
    const went = await tray.letGo(inUse !== null, sees.current);
    if (went === "let-go") lost();
    return went === "kept" ? (inUse ?? "used") : went;
  }, [tray]);
  const drawn = useDrawn(tray, sprite);
  const [captured, setCaptured] = useState<Captures>({ kind: "reading" });
  const captures = useMemo(
    () => capturesFollowed(client.call, tray.outOfCaptures, clock, setCaptured),
    [client, tray, clock],
  );
  const capturesKept = captured.kind === "kept";
  const senses = useCompanion(
    companion,
    shown.kind,
    client,
    clock,
    visibility,
    letsGo,
    drawn.draws,
    captures,
  );
  const sensing = sensesOf(senses.watching, senses.ear);
  const { leaving, ended } = useLeaving(shown.kind, tray, clock);
  const stage = leaving ?? shown.kind;
  const talkable = data !== null && home !== null ? { data, home } : null;
  const holds =
    talkable === null || captured.kind === "failed" ? "line" : "talk";
  const talking = stage === "open" && capturesKept ? talkable : null;
  const line =
    stage !== "open"
      ? null
      : talkable === null
        ? data === null
          ? NO_DAEMON
          : NO_HOME
        : captured.kind === "failed"
          ? captured.words
          : null;
  const lineShown = line !== null;
  const open = shown.kind === "open" && talking !== null;
  const { replies, isWhole, since } = useHomesTalk(
    client,
    home?.id ?? null,
    clock,
    isAskedHere,
  );
  const before = since === null ? null : (askedFrom(since)?.before ?? null);
  const raised = data === null ? [] : cardsAfter(data, before, now);
  const came = useCame(
    talkable === null || replies.kind === "reading"
      ? null
      : [
          ...(replies.latest === null ? [] : [replyKey(replies.latest)]),
          ...raised.map(({ ask }) => ask),
        ],
  );
  const cards = useCards(
    [...raised].sort((one, other) => came(one.ask) - came(other.ask)),
    open,
    stashes,
  );
  useRepliedTo(replies, companion);
  const bubble = useBubble(replies, open);
  const holdScreen = home?.state.kind !== "idle" || bubble.told !== null;
  useLayoutEffect(
    () => companion.holdScreen(holdScreen),
    [companion, holdScreen],
  );
  const noted = useNote(senses.said, open);
  const keysBack = useBackToTheirApp(tray, shown.kind);
  const note = keysBack.note ?? noted.note;
  const telling =
    capturesKept &&
    (bubble.told !== null ||
      cards.told !== null ||
      senses.heard !== null ||
      note !== null);
  /** The one that came last shows, and the other once that one is put away. */
  const isCardNewer =
    cards.newest !== null &&
    (bubble.told === null || came(cards.newest) > came(replyKey(bubble.told)));
  const spokenNow: Spoken | null =
    shown.kind !== "told" || !capturesKept
      ? null
      : senses.heard !== null
        ? { look: "heard", heard: senses.heard, note }
        : cards.told !== null && isCardNewer
          ? { look: "card", waiting: cards.told, note }
          : bubble.told !== null
            ? { look: "reply", reply: bubble.told, note }
            : note !== null
              ? { look: "note", note }
              : null;
  const keptSpoken = useRef<Spoken | null>(null);
  if (spokenNow !== null) keptSpoken.current = spokenNow;
  const spoken =
    spokenNow ?? (stage === "told" && capturesKept ? keptSpoken.current : null);
  const told = spokenNow?.look === "reply" ? spokenNow.reply : null;
  const toldCard = spokenNow?.look === "card" ? spokenNow.waiting.card : null;
  const announced = useAnnounced(spokenNow, isWhole);
  const presenting = usePresenting(told, clock);
  const pose = poseOf(
    data === null ? "quiet" : waitingPoseOf(data),
    senses.ear,
    presenting,
  );
  const outside = useMemo(() => outsideHere(opener, setNotice), [opener]);
  const draftsAt = useMemo(() => stashes(draftsKey("overlay")), [stashes]);
  const drafting = useDrafting(client.call, ids, data, draftsAt);
  const pages = usePageBook(
    client.call,
    WINDOW_REACH.pages,
    data === null ? NO_PAGES : data.pages,
  );
  const windowPorts = windowOf({
    platform,
    granted: WINDOW_REACH,
    timers: clock,
    outside,
    notice: setNotice,
    comments: {
      drafting,
      threads: data === null ? NO_THREADS : data.threads,
      waiting: data === null ? NO_WAITING : data.waiting,
      whoOf: (hand) => hand.kind,
      naming: data === null ? NO_NAMING : namingIn(data),
      now,
    },
    viewer,
    aims: { kind: "none" },
    downloads: null,
    scroll,
    visibility,
    pages,
    startNotes: starts,
    stashes,
    stored,
    face,
    stops,
    shows,
  });

  useEffect(() => tray.holds(holds), [tray, holds]);

  useEffect(() => {
    if (shown.kind === "away" && telling) tray.tell(true);
    if (shown.kind === "told" && !telling) tray.tell(false);
  }, [tray, telling, shown.kind]);

  useEffect(() => {
    if (senses.said === null) return;
    const message: Notice = { words: senses.said.words, tone: "info" };
    setNotice(message);
    return () => setNotice((now) => (now === message ? null : now));
  }, [senses.said]);

  const toMessageBox = (): void =>
    surface.current
      ?.querySelector<HTMLTextAreaElement>('textarea[aria-label="Message"]')
      ?.focus();
  useEffect(() => {
    if (open) toMessageBox();
  }, [open]);

  useEffect(() => {
    if (lineShown) sprite.current?.focus();
  }, [lineShown]);

  /** Home's cards that wait their turn above. A question the message box answers is never out of sight. */
  const notInTheChat = ({ data, home }: NonNullable<typeof talking>) => {
    const boxed = boxAnswerOf(data, home.id)?.ask;
    // Shared maps are shown only by the overlay card queue. Home's copy
    // must not bypass its conversation boundary or duplicate the editor.
    return [
      ...data.asks.filter((one) => one.map !== undefined).map((one) => one.id),
      ...raised
        .map(({ ask }) => ask)
        .filter((ask) => ask !== boxed || ask === cards.held?.card.ask),
    ];
  };

  const onAct: Acts = async (act) => {
    if (act.kind === "answer" || act.kind === "dismiss") {
      const called =
        act.kind === "answer"
          ? await client.call("asks.answer", {
              ask: act.ask,
              version: act.version,
              replies: act.replies,
              ...(act.together === undefined ? {} : { together: act.together }),
            })
          : await client.call("asks.dismiss", { ask: act.ask });
      const outcome = outcomeOf(called);
      if (outcome.kind === "refused") throw new Error(outcome.why);
      if (act.kind !== "answer" || outcome.kind !== "answer") return;
      if (act.together !== undefined) {
        if (data !== null)
          for (const one of answeredAsks(data, act))
            drafting.sendOn({ kind: "ask", ask: one.id });
        return;
      }
      drafting.sendOn({ kind: "ask", ask: act.ask });
      const from = data?.asks.find((one) => one.id === act.ask)?.from;
      if (home !== null && from !== home.id)
        void client.call("asks.answeredFrom", {
          ask: act.ask,
          garden: home.id,
        });
      return;
    }
    setNotice({ words: FROM_TEND, tone: "info" });
  };

  const putAway = (event: KeyboardEvent<HTMLElement>): void => {
    if (
      event.key !== "Escape" ||
      event.defaultPrevented ||
      event.currentTarget.querySelector("[data-menu]") !== null
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    if (
      told !== null ||
      toldCard !== null ||
      (shown.kind === "told" && note !== null)
    )
      dismiss();
    else tray.putAway();
  };

  const dismiss = (): void => {
    if (told !== null) bubble.dismiss(told);
    if (toldCard !== null) cards.dismiss(toldCard);
    (keysBack.note === null ? noted : keysBack).dismiss();
    keysBack.gives();
  };

  const laid =
    stage === "told"
      ? cx(
          shown.left ? "flex-row-reverse" : "flex-row",
          shown.up ? "items-end" : "items-start",
        )
      : cx(
          shown.up ? "flex-col-reverse" : "flex-col",
          shown.left ? "items-end" : "items-start",
        );
  const corner = `${shown.left ? "right" : "left"} ${shown.up ? "bottom" : "top"}`;

  return (
    <QuietLinesGiven lines={quiet} data={data}>
      <WindowGiven window={windowPorts}>
        <div
          data-overlay={shown.kind}
          className={cx(
            "flex h-dvh w-dvw gap-2 overflow-hidden bg-transparent",
            laid,
          )}
          {...keyboard.follows}
          onKeyDown={putAway}
        >
          {/* It stands here before anything comes, or a screen reader would miss the first of it. */}
          <p role="status" data-overlay-said="" className="sr-only">
            {announced === null ? null : (
              <span key={announced.key}>{announced.words}</span>
            )}
          </p>
          <button
            ref={sprite}
            type="button"
            aria-label={
              sensing === null ? "Talk to Home" : `Talk to Home, ${sensing}`
            }
            data-watching={senses.watching ? "" : undefined}
            data-ear={senses.ear}
            style={{ width: AT_REST.width, height: AT_REST.height }}
            className={cx(
              drawn.hidden && "pointer-events-none",
              "relative z-10 flex flex-none cursor-pointer touch-none items-start justify-center border-0 bg-transparent p-0 pt-1 focus-visible:outline-none [&:focus-visible_[data-sprite]]:[filter:drop-shadow(0_0_1px_var(--color-accent))_drop-shadow(0_0_1px_var(--color-accent))]",
            )}
            onPointerDown={carry.down}
            onPointerMove={carry.move}
            onClick={carry.pressed}
          >
            <span className={cx("contents", drawn.hidden && "invisible")}>
              <Sprite palette="home" size={DRAWN_AS} pose={pose} ahead={0} />
            </span>
            <SenseMarks
              watching={senses.watching}
              ear={senses.ear}
              level={companion.level}
            />
          </button>
          {talking !== null ? (
            <div
              ref={surface}
              data-overlay-tray=""
              data-leaving={leaving === "open" ? "" : undefined}
              aria-hidden={leaving === "open" ? true : undefined}
              inert={leaving === "open"}
              onTransitionEnd={ended}
              style={{ transformOrigin: corner }}
              className={cx(
                "leaves mx-5 flex min-h-0 flex-1 flex-col gap-2 self-stretch rounded-palette bg-card px-3 py-3 shadow-pop",
                shown.up ? "mt-5" : "mb-5",
              )}
            >
              <LiveData
                live={{
                  data: talking.data,
                  now,
                  here: talking.home.id,
                  inView: GARDEN_IN_VIEW,
                  act: onAct,
                }}
              >
                <DrawEvidence.Provider value={drawEvidence}>
                  {cards.held === null ? null : (
                    <KeptDrafts.Provider value={drafts}>
                      <WaitingCard
                        waiting={cards.held}
                        platform={platform}
                        clock={clock}
                        onAct={onAct}
                        onSkip={cards.skip}
                        onGone={toMessageBox}
                      />
                    </KeptDrafts.Provider>
                  )}
                  <PointingTalk
                    platform={platform}
                    asked={{ shownBut: notInTheChat(talking) }}
                    transcript="shown"
                    client={client}
                    ids={ids}
                    data={talking.data}
                    tendy={talking.home}
                    now={now}
                    viewer={viewer}
                    outside={outside}
                    leaves={leaves}
                    notice={setNotice}
                    held={held}
                    onHeld={(change) => setHeld(change)}
                    onSettings={() =>
                      setNotice({ words: FROM_TEND, tone: "info" })
                    }
                    stashAt={stashes(stashKey(talking.home.id))}
                    outbox={outbox}
                    readingAt={stashes(readingKey(talking.home.id))}
                    boxes={NO_BOXES}
                    stops={stops}
                    onAct={onAct}
                    files={files}
                    sighting={sighting}
                    lostKeyboard={keyboard.isLost}
                  />
                </DrawEvidence.Provider>
              </LiveData>
              {notice === null ? null : (
                <TrayNotice notice={notice} onGone={() => setNotice(null)} />
              )}
            </div>
          ) : null}
          {spoken === null ? null : (
            <Bubble
              spoken={spoken}
              clock={clock}
              toward={shown}
              leaving={leaving === "told"}
              onOpen={() => {
                if (toldCard !== null) cards.open(toldCard);
                tray.press();
              }}
              onDismiss={dismiss}
              onStray={keysBack.gives}
              onLeft={ended}
            />
          )}
          {lineShown ? (
            <p
              role="status"
              data-leaving={leaving === "open" ? "" : undefined}
              onTransitionEnd={ended}
              style={{ transformOrigin: corner }}
              className={cx(
                "leaves m-0 mx-5 rounded-palette px-3 py-2 text-ui text-ink floating",
                shown.up ? "mt-5" : "mb-5",
              )}
            >
              {line}
            </p>
          ) : null}
        </div>
      </WindowGiven>
    </QuietLinesGiven>
  );
}
