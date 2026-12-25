import {
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";

import { useOffered } from "../kit/offered";
import {
  commentPlace,
  onWords,
  WHOLE,
  type At,
  type On,
  type PageId,
  type TendyId,
  type Thread,
  type ThreadId,
} from "../../../../packages/protocol/src/index";
import type { ShownBody } from "../pages/book";
import type { PageBar } from "../pages/shown";
import { cx, Icon } from "../kit/icons";
import { FOCUS_RING, pressClass } from "../kit/primitives";
import { Tip } from "../kit/tip";
import { printedFor } from "../shell/keys";
import { MARKDOWN_LOOK, MarkdownBlockShown } from "../transcript/markdown";
import { useScroll } from "../transcript/scroll";
import { useCard, useCommentClaim, type StandIn } from "../descriptions/card";
import { useCanvasSeat, useSelection } from "../descriptions/selection";
import { focusKept } from "../kit/use-overlay-focus";
import { blocksOf, headOf, type PageBlock } from "./blocks";
import {
  blockElementAt,
  elementsIn,
  onIn,
  placeOn,
  quoteOf,
  WORDS_CHANGED,
  type Candidate,
} from "./element";
import type { Draft } from "./book";
import { Composer, DraftShown, holdsSendLine, SendLine } from "./composer";
import { NumbersContext, ResolvedShownContext } from "./numbered";
import { BoardCommentsContext, useCommenting } from "./context";
import { useNamedCard } from "./naming";
import {
  MarksContext,
  pinName,
  spotKeyOf,
  type Marks,
  type SpotOn,
} from "./spots";
import { Dotted, marksOf, THREAD_ROOM_PX, useCommented } from "./dots";
import { onLine, ResolvedFold, ThreadShown } from "./thread";

const WHOLE_SPOT = "page";

const DRAWING_CHANGED = "The drawing changed after this comment.";

const DOT_IN_HEAD = "relative touch:-m-2.5";

const DOT_ON_BLOCK =
  "absolute right-1 top-1 origin-right touch:-top-1.5 touch:-right-1";

const AIMING = "Press the spot on the drawing you want to comment on.";

const escapeKey = (): string => {
  const printed = printedFor("out", "none");
  if (printed === null)
    throw new Error("The keys table names the key that steps out.");
  return printed;
};

const WHOLE_WORDS = "Comment on the page as a whole";

const WHOLE_KEY = escapeKey();

type Composing = {
  readonly spot: string;
  readonly on: On;
  readonly editing: Draft | null;
};

type Placed<T> = {
  readonly item: T;
  readonly spot: string;
  readonly changed: string | null;
};

type Item = Candidate & { readonly block: string; readonly top: number };

const selectedIn = (element: HTMLElement): string => {
  const selection = document.getSelection();
  if (selection === null) return "";
  return element.contains(selection.anchorNode) &&
    element.contains(selection.focusNode)
    ? selection.toString()
    : "";
};

type Elements = {
  readonly blocks: readonly PageBlock[];
  readonly items: readonly Item[];
  readonly floats: boolean;
};

const spotOf = (
  on: On,
  elements: Elements,
): { readonly spot: string; readonly changed: string | null } => {
  if (on.kind === "spot") return { spot: spotKeyOf(on), changed: null };
  const { blocks, items, floats } = elements;
  const spot = placeOn(on, [...blocks, ...items]);
  if (spot.kind === "whole")
    return { spot: WHOLE_SPOT, changed: spot.changed ? WORDS_CHANGED : null };
  const item = items[spot.index - blocks.length];
  return {
    spot:
      item === undefined
        ? blocks[spot.index]!.selector
        : floats
          ? item.selector
          : item.block,
    changed: null,
  };
};

const placed = <T,>(
  items: readonly T[],
  onOfItem: (item: T) => On,
  elements: Elements,
): readonly Placed<T>[] =>
  items.map((item) => {
    const where = spotOf(onOfItem(item), elements);
    return { item, spot: where.spot, changed: where.changed };
  });

const itemsIn = (
  region: HTMLElement,
  box: (element: HTMLElement, within: HTMLElement) => { readonly y: number },
): readonly Item[] =>
  [...region.querySelectorAll<HTMLElement>("[data-block-shown]")].flatMap(
    (shown) => {
      const block = shown.getAttribute("data-block-shown") ?? "";
      const root = shown.firstElementChild;
      const holder = shown.closest<HTMLElement>("[data-block]");
      if (root === null || holder === null) return [];
      return elementsIn(root, block).flatMap((found) =>
        found.element instanceof HTMLElement
          ? [
              {
                selector: found.selector,
                words: found.words,
                block,
                top: box(found.element, holder).y,
              },
            ]
          : [],
      );
    },
  );

const spotsIn = (ons: readonly On[]): readonly SpotOn[] => [
  ...new Map(
    ons.flatMap((on) =>
      on.kind === "spot" ? [[spotKeyOf(on), on] as const] : [],
    ),
  ).values(),
];

type Spots = {
  readonly threads: readonly Placed<Thread>[];
  readonly drafts: readonly Placed<Draft>[];
  readonly composing: Composing | null;
  readonly composer: (composing: Composing) => ReactNode;
  readonly edit: (draft: Draft, spot: string) => void;
  readonly named: (spot: string) => string | null;
};

function Spot({
  spot,
  spots,
}: {
  readonly spot: string;
  readonly spots: Spots;
}) {
  const seat = useCanvasSeat();
  if (seat !== null && spots.composing?.spot === spot)
    return spots.composer(spots.composing);
  const threads = spots.threads.filter((each) => each.spot === spot);
  const drafts = spots.drafts.filter((each) => each.spot === spot);
  const composing = spots.composing?.spot === spot ? spots.composing : null;
  if (threads.length === 0 && drafts.length === 0 && composing === null)
    return null;
  return (
    <div data-comments-on={spot} className="my-2 flex flex-col gap-2">
      {threads.map(({ item, changed }) => (
        <ThreadShown
          key={item.id}
          thread={item}
          named={spots.named(spot)}
          headed={true}
          changed={changed}
        />
      ))}
      {drafts.map(({ item }) => (
        <DraftShown
          key={item.id}
          draft={item}
          onEdit={() => spots.edit(item, spot)}
        />
      ))}
      {composing === null ? null : spots.composer(composing)}
    </div>
  );
}

const ARROWS: ReadonlyMap<string, number> = new Map([
  ["ArrowDown", 1],
  ["ArrowUp", -1],
]);

const TARGET = cx(
  "cursor-pointer rounded-press outline-offset-2 hover:not-has-[li:hover,tr:hover]:bg-hover [&_:is(li,tr)]:rounded-press [&_:is(li,tr):hover:not(:has(li:hover,tr:hover))]:bg-hover",
  FOCUS_RING,
);

function BlockShown({
  block,
  index,
  targets,
  picked,
  pin,
  dotted,
  inner,
  open,
  spots,
  onPin,
  onPick,
}: {
  readonly block: PageBlock;
  readonly index: number;
  readonly targets: boolean;
  readonly picked: boolean;
  readonly pin: number | null;
  readonly dotted: ReactNode;
  readonly inner: ReactNode;
  readonly open: boolean;
  readonly spots: Spots;
  readonly onPin: () => void;
  readonly onPick: (selected: string, pressed: EventTarget | null) => void;
}) {
  const shown = (
    <div data-block-shown={block.selector}>
      <MarkdownBlockShown block={block.block} index={index} drawnIn="page" />
    </div>
  );
  return (
    <div data-block={block.selector} className="relative pr-8 touch:pr-11">
      <div
        role={targets ? "button" : undefined}
        tabIndex={targets ? 0 : undefined}
        data-comment-target={targets ? block.selector : undefined}
        aria-pressed={targets ? picked : undefined}
        aria-label={
          targets
            ? `Select ${onWords({ kind: "element", selector: block.selector, quote: quoteOf(block.words, "") })}`
            : undefined
        }
        className={targets ? TARGET : undefined}
        onClick={(event) => {
          if (targets) onPick(selectedIn(event.currentTarget), event.target);
        }}
        onKeyDown={(event) => {
          if (
            !targets ||
            event.target !== event.currentTarget ||
            (event.key !== "Enter" && event.key !== " ")
          )
            return;
          event.preventDefault();
          onPick(selectedIn(event.currentTarget), null);
        }}
      >
        {shown}
      </div>
      {dotted}
      {inner}
      {pin === null || dotted !== null ? null : (
        <button
          type="button"
          data-pin={pin}
          aria-expanded={open}
          aria-label={`Comments ${pin}`}
          className={cx(
            "absolute right-0 top-2 flex h-5 min-w-5 cursor-pointer items-center justify-center rounded-full bg-accent px-1 font-mono text-fact text-accent-foreground",
            FOCUS_RING,
          )}
          onClick={onPin}
        >
          {pin}
        </button>
      )}
      {open ? <Spot spot={block.selector} spots={spots} /> : null}
    </div>
  );
}

function Asking({ onWhole }: { readonly onWhole: () => void }) {
  return (
    <div
      data-asking=""
      className="pointer-events-auto flex flex-col items-start gap-1 rounded-press border border-line bg-paper p-2 floating-quiet shadow-card"
    >
      <p role="status" className="m-0 text-meta text-muted">
        {AIMING}
      </p>
      <Tip detail={null} text={WHOLE_WORDS} keys={WHOLE_KEY}>
        <button type="button" className={pressClass("quiet")} onClick={onWhole}>
          <Icon name="comment" size={14} />
          {WHOLE_WORDS}
        </button>
      </Tip>
    </div>
  );
}

export function CommentablePage({
  tendy,
  page,
  body,
  name,
  bar,
  above,
  frame,
}: {
  readonly tendy: TendyId;
  readonly page: PageId;
  readonly body: ShownBody;
  readonly name: string;
  readonly bar: PageBar;
  readonly above: ReactNode;
  readonly frame: ReactNode;
}) {
  const { drafting, threads, aim, spend, naming } = useCommenting();
  const namedCard = useNamedCard();
  const comments = useOffered().commentPages;
  const card = useCard();
  const seat = useCanvasSeat();
  const commenting = useSelection().commenting && seat !== null;
  const commentsBoard = useContext(BoardCommentsContext);
  const [composing, setComposing] = useState<Composing | null>(null);
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const [aiming, setAiming] = useState(false);
  const [beside, setBeside] = useState<string | null>(null);
  const region = useRef<HTMLDivElement>(null);
  const scroll = useScroll();
  const [items, setItems] = useState<readonly Item[]>([]);
  const blocks = useMemo(
    () => (body.kind === "markdown" ? blocksOf(body.markdown) : []),
    [body],
  );
  const head = headOf(blocks);
  const heads = head !== null && head.words.trim() === name ? head : null;
  const resolvedShown = useContext(ResolvedShownContext);
  const mine = threads.filter(
    (thread) =>
      comments &&
      thread.tendy === tendy &&
      thread.about.kind === "page" &&
      thread.about.page === page,
  );
  const floats = seat !== null;
  const elements: Elements = { blocks, items, floats };
  useLayoutEffect(() => {
    if (region.current === null) return;
    const next = itemsIn(region.current, scroll.box);
    if (JSON.stringify(next) !== JSON.stringify(items)) setItems(next);
  });
  const drawnAt = naming(tendy).drawnAt(page);
  const olderThan = (at: At): boolean =>
    drawnAt !== null && Date.parse(at) < Date.parse(drawnAt);
  const open = placed(
    mine.filter((thread) => thread.resolved === null || resolvedShown),
    (thread) => thread.about.on,
    elements,
  ).map((one) =>
    one.item.about.on.kind === "spot" && olderThan(one.item.at)
      ? { ...one, changed: DRAWING_CHANGED }
      : one,
  );
  const drafts = placed(
    drafting.book.drafts.filter(
      (draft) =>
        comments &&
        draft.tendy === tendy &&
        draft.about.kind === "page" &&
        draft.about.page === page,
    ),
    (draft) => draft.about.on,
    elements,
  );
  const board = useContext(NumbersContext);
  const numbers = [
    ...mine.map((thread) => [thread.about.on, thread.id] as const),
    ...drafts.map((one) => [one.item.about.on, one.item.id] as const),
  ]
    .flatMap(([on, id]) => {
      const number = board.get(id);
      return on.kind === "spot" && number !== undefined
        ? [[spotKeyOf(on), number] as const]
        : [];
    })
    .reduce<ReadonlyMap<string, number>>(
      (held, [spot, number]) =>
        new Map(held).set(spot, Math.min(held.get(spot) ?? number, number)),
      new Map(),
    );
  const next = board.size + 1;
  const numberOf = (spot: string): number => numbers.get(spot) ?? next;
  const named = (spot: string): string | null =>
    numbers.has(spot) ||
    (composing !== null &&
      composing.on.kind === "spot" &&
      composing.spot === spot)
      ? pinName(numberOf(spot))
      : null;
  const [seek, setSeek] = useState<ThreadId | null>(null);
  const openThread = (thread: ThreadId): void => {
    const aimed = open.find((each) => each.item.id === thread);
    if (aimed === undefined) return;
    if (!floats) {
      setOpened((was) => new Set([...was, aimed.spot]));
      return setSeek(thread);
    }
    const spot = CSS.escape(aimed.spot);
    const dot =
      region.current?.querySelector<HTMLElement>(
        `[data-comment-dot="${spot}"], [data-spot-pin="${spot}"]`,
      ) ?? region.current?.closest<HTMLElement>("[data-card]");
    if (dot !== null && dot !== undefined)
      seat.bringBeside(dot, THREAD_ROOM_PX);
    setBeside(aimed.spot);
  };
  useCommented(`${tendy} ${page}`, name, mine, openThread);
  useEffect(() => {
    if (aim === null || aim.tendy !== tendy || aim.page !== page) return;
    spend(aim);
    openThread(aim.thread);
  }, [aim]);
  useEffect(() => {
    if (seek === null) return;
    region.current
      ?.querySelector(`[data-thread="${CSS.escape(seek)}"]`)
      ?.scrollIntoView?.({ block: "center" });
    setSeek(null);
  }, [seek]);
  const leaving = useRef<Composing | null>(null);
  leaving.current = composing;
  useEffect(() => {
    if (card.selected) return;
    const left = leaving.current;
    if (left !== null && left.editing === null)
      drafting.keepAsDraft(spotKey(left.spot));
    setComposing(null);
    setAiming(false);
    setBeside(null);
  }, [card.selected]);
  const offer = card.offerWords;
  useEffect(() => {
    if (body.kind !== "markdown" || body.markdown.trim() === "") return;
    offer(body.markdown);
    return () => offer(null);
  }, [offer, body]);
  const spotKey = (spot: string): string =>
    `${tendy}\u0000${page}\u0000${spot}`;
  const besideHere =
    beside === null ||
    [
      ...open.map((each) => each.spot),
      ...drafts.map((each) => each.spot),
      ...(composing === null ? [] : [composing.spot]),
    ].includes(beside);
  useEffect(() => {
    if (!besideHere) setBeside(null);
  }, [besideHere]);
  const blockOn = (block: PageBlock): On => ({
    kind: "element",
    selector: block.selector,
    quote: quoteOf(block.words, ""),
  });
  const pinned = blocks
    .filter(
      (block) =>
        open.some((each) => each.spot === block.selector) ||
        drafts.some((each) => each.spot === block.selector) ||
        (floats && composing?.spot === block.selector),
    )
    .map((block) => block.selector);

  const backTo = (spot: string): void =>
    focusKept(
      region.current?.querySelector<HTMLElement>(
        `[data-comment-target="${spot}"]`,
      ) ?? region.current?.closest<HTMLElement>("[data-card]"),
    );
  const compose = (next: Composing): void => {
    commentsBoard?.showPins(true);
    if (
      composing !== null &&
      composing.editing === null &&
      composing.spot !== next.spot
    )
      drafting.keepAsDraft(spotKey(composing.spot));
    setComposing(next);
    setOpened((was) => new Set([...was, next.spot]));
    if (floats && next.spot !== WHOLE_SPOT) setBeside(next.spot);
  };
  const closeComposer = (spot: string): void => {
    setComposing(null);
    setBeside((was) => (was === spot ? null : was));
    if (commenting) card.pick(null);
    backTo(spot);
  };
  const composeOn = (on: On): void =>
    compose({ spot: spotOf(on, elements).spot, on, editing: null });
  useCommentClaim(card, (how, on) => {
    if (!comments) return;
    if (body.kind !== "markdown" && how === "pointer") {
      setBeside(null);
      setAiming(true);
      return;
    }
    if (on.kind !== "element")
      return compose({ spot: WHOLE_SPOT, on: WHOLE, editing: null });
    composeOn(on);
  });
  const washOn = composing?.on ?? card.inner;
  useLayoutEffect(() => {
    const washed =
      region.current === null || washOn === null
        ? null
        : blockElementAt(region.current, washOn);
    if (washed === null) return;
    washed.setAttribute("data-comment-wash", "");
    return () => washed.removeAttribute("data-comment-wash");
  }, [JSON.stringify(washOn), items]);

  const spots: Spots = {
    threads: open,
    drafts,
    composing,
    edit: (draft, spot) => {
      if (!card.selected) card.pick(null);
      compose({ spot, on: draft.about.on, editing: draft });
    },
    named,
    composer: (now) => (
      <Composer
        key={now.editing?.id ?? now.spot}
        heading={
          now.on.kind === "spot"
            ? commentPlace(
                { kind: "page", page, on: now.on },
                namedCard(naming(tendy), tendy),
              )
            : `On ${onWords(now.on)}`
        }
        spot={now.spot}
        editing={now.editing}
        unsent={{
          key: spotKey(now.spot),
          tendy,
          about: { kind: "page", page, on: now.on },
          number: now.on.kind === "spot" ? numberOf(now.spot) : null,
        }}
        onCommit={(words) => {
          if (now.editing === null)
            drafting.add(tendy, { kind: "page", page, on: now.on }, words);
          if (now.editing !== null) drafting.reword(now.editing.id, words);
          closeComposer(now.spot);
        }}
        onClose={() => closeComposer(now.spot)}
      />
    ),
  };

  const onArrows = (event: KeyboardEvent<HTMLDivElement>): void => {
    const step = ARROWS.get(event.key);
    const from = event.target as HTMLElement;
    if (step === undefined || !from.hasAttribute("data-comment-target")) return;
    const targets = [
      ...event.currentTarget.querySelectorAll<HTMLElement>(
        "[data-comment-target]",
      ),
    ];
    const to = targets[targets.indexOf(from) + step];
    if (to === undefined) return;
    event.preventDefault();
    focusKept(to);
  };

  const closeBox = (spot: string): void => {
    setBeside(null);
    if (composing?.spot !== spot) return;
    if (composing.editing === null) drafting.keepAsDraft(spotKey(spot));
    setComposing(null);
  };

  const marks: Marks = {
    aiming: aiming || commenting,
    pins:
      commentsBoard?.pins === false
        ? []
        : spotsIn([
            ...open.map((each) => each.item.about.on),
            ...drafts.map((each) => each.item.about.on),
            ...(composing === null ? [] : [composing.on]),
          ]).map((on) => {
            const key = spotKeyOf(on);
            const thread = open.find((one) => one.spot === key)?.item;
            return { on, number: numberOf(key), thread: thread ?? null };
          }),
    open: beside,
    box: beside === null ? null : <Spot spot={beside} spots={spots} />,
    onAim: (on) => {
      if (!card.selected) card.pick(null);
      setAiming(false);
      setBeside(spotKeyOf(on));
      compose({ spot: spotKeyOf(on), on, editing: null });
    },
    onWhole: () => {
      setAiming(false);
      compose({ spot: WHOLE_SPOT, on: WHOLE, editing: null });
    },
    onLeave: () => setAiming(false),
    onPin: (key) => {
      const thread = open.find((one) => one.spot === key)?.item;
      if (commentsBoard?.listed && thread !== undefined)
        return commentsBoard.hold(thread.id);
      setBeside((was) => (was === key ? null : key));
    },
    onClose: () => {
      if (beside !== null) closeBox(beside);
    },
  };

  const standIn = card.standIn;
  const whole = useRef(marks.onWhole);
  whole.current = marks.onWhole;
  const closing = useRef(closeBox);
  closing.current = closeBox;
  const composerOf = useRef(spots.composer);
  composerOf.current = spots.composer;
  const floating =
    composing !== null && composing.spot === WHOLE_SPOT ? composing : null;
  useEffect(() => {
    const instead = (): StandIn | null => {
      if (aiming)
        return {
          drawn: <Asking onWhole={() => whole.current()} />,
          bar: "instead",
        };
      return floating === null
        ? null
        : {
            drawn: composerOf.current(floating),
            bar: "with",
            beside: null,
            close: () => closing.current(WHOLE_SPOT),
          };
    };
    standIn(instead());
    return () => standIn(null);
  }, [aiming, floating, standIn]);

  const lead = floats ? null : (
    <>
      {comments &&
      seat === null &&
      holdsSendLine(
        drafting.book.drafts,
        tendy,
        (one) => one.kind === "page" && one.page === page,
      ) ? (
        <SendLine tendy={tendy} />
      ) : null}
      <ResolvedFold
        threads={mine.filter((thread) => thread.resolved !== null)}
        lineOf={onLine}
      />
    </>
  );

  const dotFor = (spot: string, on: On, place: string): ReactNode => {
    const here = open
      .filter((each) => each.spot === spot)
      .map((each) => each.item);
    return (
      <Dotted
        spot={spot}
        place={place}
        bar={card.bar}
        where={onWords(on)}
        marks={
          composing?.spot === spot && spot !== WHOLE_SPOT
            ? []
            : marksOf(
                here,
                drafts
                  .filter((each) => each.spot === spot)
                  .map((each) => each.item),
              )
        }
        threads={composing?.spot === spot ? [] : here}
        open={beside === spot}
        onToggle={() => setBeside((was) => (was === spot ? null : spot))}
        onClose={() => closeBox(spot)}
      >
        <Spot
          spot={spot}
          spots={spot === WHOLE_SPOT ? { ...spots, composing: null } : spots}
        />
      </Dotted>
    );
  };
  const wholeDotted =
    floats &&
    (open.some((each) => each.spot === WHOLE_SPOT) ||
      drafts.some((each) => each.spot === WHOLE_SPOT))
      ? dotFor(WHOLE_SPOT, WHOLE, DOT_IN_HEAD)
      : null;
  const itemDots = (block: PageBlock): ReactNode => {
    const ons = [
      ...open.map((each) => [each.spot, each.item.about.on] as const),
      ...drafts.map((each) => [each.spot, each.item.about.on] as const),
      ...(composing === null ? [] : [[composing.spot, composing.on] as const]),
    ];
    const here = [
      ...new Map(
        ons.flatMap(([spot, on]) =>
          items
            .filter(
              (item) => item.block === block.selector && item.selector === spot,
            )
            .map((item) => [spot, { item, on }] as const),
        ),
      ).entries(),
    ];
    return here.map(([spot, { item, on }]) => (
      <div
        key={spot}
        data-item-dot={spot}
        className="absolute inset-x-0"
        style={{ top: item.top }}
      >
        {dotFor(spot, on, DOT_ON_BLOCK)}
      </div>
    ));
  };
  const headDotted =
    floats && heads !== null && pinned.includes(heads.selector)
      ? dotFor(heads.selector, blockOn(heads), DOT_IN_HEAD)
      : null;

  return (
    <div
      ref={region}
      data-commentable={page}
      className="flex min-h-0 flex-1 flex-col outline-none"
    >
      {bar(
        wholeDotted === null && headDotted === null ? null : (
          <>
            {headDotted}
            {wholeDotted}
          </>
        ),
        <>
          {above}
          {lead}
          {body.kind !== "markdown" && !floats ? (
            <Spot spot={WHOLE_SPOT} spots={{ ...spots, composing: null }} />
          ) : null}
        </>,
      )}
      {body.kind !== "markdown" ? (
        <MarksContext.Provider value={comments ? marks : null}>
          {frame}
        </MarksContext.Provider>
      ) : (
        <div
          data-page={page}
          className={cx("min-h-0 flex-1", !floats && "overflow-y-auto")}
          onKeyDown={onArrows}
        >
          {floats ? null : (
            <Spot spot={WHOLE_SPOT} spots={{ ...spots, composing: null }} />
          )}
          <div className={MARKDOWN_LOOK}>
            {blocks.map((block, index) => {
              const pin = pinned.indexOf(block.selector);
              return block === heads ? null : (
                <BlockShown
                  key={`${index}-${block.selector}`}
                  block={block}
                  index={index}
                  targets={comments && (card.selected || commenting)}
                  picked={
                    card.inner !== null &&
                    card.inner.kind === "element" &&
                    (card.inner.selector === block.selector ||
                      card.inner.selector.startsWith(`${block.selector} > `))
                  }
                  pin={pin === -1 ? null : pin + 1}
                  dotted={
                    pin === -1 || !floats
                      ? null
                      : dotFor(block.selector, blockOn(block), DOT_ON_BLOCK)
                  }
                  inner={floats ? itemDots(block) : null}
                  open={!floats && opened.has(block.selector)}
                  spots={spots}
                  onPin={() =>
                    setOpened(
                      (was) =>
                        new Set(
                          was.has(block.selector)
                            ? [...was].filter((spot) => spot !== block.selector)
                            : [...was, block.selector],
                        ),
                    )
                  }
                  onPick={(selected, pressed) => {
                    const root =
                      region.current?.querySelector(
                        `[data-block-shown="${CSS.escape(block.selector)}"]`,
                      )?.firstElementChild ?? null;
                    const from =
                      pressed instanceof Node &&
                      root?.contains(pressed) === true
                        ? pressed
                        : root;
                    const item =
                      region.current === null || from === null
                        ? WHOLE
                        : onIn(region.current, from, selected);
                    const on: On =
                      item.kind === "element" &&
                      item.selector !== block.selector
                        ? item
                        : {
                            kind: "element",
                            selector: block.selector,
                            quote: quoteOf(block.words, selected),
                          };
                    card.pick(on);
                    if (commenting) composeOn(on);
                  }}
                />
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
