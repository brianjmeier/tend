import {
  useLayoutEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import { Asks } from "../../../../../../packages/kit/src/parts/asks/asks";
import {
  callPlaceOf,
  countOfCalls,
  countedCalls,
  SHARED_CALLS,
  TendyId,
  type CallPlace,
} from "../../../../../../packages/protocol/src/index";
import {
  askerWords,
  grouped,
  distinctMaps,
  mapKeyOf,
  isLook,
  lookCardKey,
  lookCardsOf,
  tendyAsks,
  type Group,
  type LookView,
} from "../../../../../../packages/view/src/asks";
import { toolkitCardsOf } from "../../../../../../packages/view/src/fill";
import {
  tallyOf,
  type Act,
  type AskView,
  type Data,
  type DrawingView,
  type TroubleView,
} from "../../../../../../packages/view/src/index";
import { callsReach } from "../../../../../../packages/view/src/snooze";
import { answersHere } from "../../../asks/answer-sheet";
import { CLEAR_GLYPH, useClearAll, useClearOne } from "../../../asks/clear-all";
import { cx, Icon } from "../../../kit/icons";
import { FOCUS_RING } from "../../../kit/primitives";
import { useOnPhone } from "../../../screen/on-screen";
import {
  NOT_HERE,
  helpersOf,
  neededOfAsk,
  Reading,
  tendyIn,
  type Live,
} from "../../live";
import { Decided, InContext, AnswerDecision } from "../decision/decision";
import { DrawnLook, DrawnLooks } from "../decision/look";
import { useGoesOn } from "../../../asks/goes-on";
import { SkipPress } from "../../../asks/skip";
import { useWindowPorts } from "../../window";
import { TroubleCard } from "../../../asks/trouble-card";
import { stateTroublesOf } from "../../../../../../packages/view/src/calls";
import { drawn } from "../drawing";
import { AlertMark, NeedLine } from "../need/need";
import { PressButton } from "../../../kit/press-button";
import { Card, InOneCard, useCard } from "../../card";
import { DrawingCard, RegionHeading } from "../../region-kinds/regions";
import { useNotesOfAsks } from "../../asked-about";
import { useOnBoard } from "../../canvas-holds";
import { CardFace, CardTitle } from "../card/card";
import { Drawn } from "../../../transcript/markdown";

type Reach = "own" | "inside";

type Reached = { readonly ask: AskView; readonly reach: Reach };

type Placed = { readonly place: CallPlace; readonly asks: readonly Reached[] };

type Waiting = {
  readonly troubles: readonly TroubleView[];
  readonly cards: readonly DrawingView[];
  readonly placed: readonly Placed[];
};

const placed = (asks: readonly Reached[]): readonly Placed[] => {
  const byPlace = new Map<CallPlace, readonly Reached[]>([[SHARED_CALLS, []]]);
  for (const reached of asks) {
    const place = callPlaceOf([reached.ask.wants.kind]);
    byPlace.set(place, [...(byPlace.get(place) ?? []), reached]);
  }
  return [...byPlace].flatMap(([place, here]) =>
    here.length === 0 ? [] : [{ place, asks: here }],
  );
};

const reachedAs =
  (reach: Reach) =>
  (ask: AskView): Reached => ({ ask, reach });

export const insideOf = (
  data: Data,
  tendy: TendyId,
  skip: ReadonlySet<TendyId>,
): readonly TendyId[] =>
  data.tendies
    .filter((one) => one.parent === tendy && !skip.has(one.id))
    .flatMap((one) => [one.id, ...insideOf(data, one.id, skip)]);

const waitingIn = (live: Live, reach: Reach): Waiting | null => {
  const tendy = tendyIn(live.data, live.here);
  if (tendy === null) return null;
  const own = [tendy.id, ...helpersOf(live.data, tendy.id)];
  const troubles = own.flatMap((id) => {
    const one = tendyIn(live.data, id);
    return one === null ? [] : stateTroublesOf(live.data, one);
  });
  const asksOf = (ids: readonly TendyId[]) =>
    ids.flatMap((id) => tendyAsks(live.data, id, live.now));
  const inside =
    reach === "inside"
      ? asksOf(
          insideOf(live.data, tendy.id, new Set(own)).filter((id) =>
            callsReach(live.data, live.here, id),
          ),
        )
      : [];
  const insideFirst = [
    ...inside.filter((ask) => ask.wentAheadOn === null),
    ...inside.filter((ask) => ask.wentAheadOn !== null),
  ];
  return {
    troubles,
    cards: toolkitCardsOf(live.data, tendy.id, live.now),
    placed: placed([
      ...asksOf(own).map(reachedAs("own")),
      ...insideFirst.map(reachedAs("inside")),
    ]),
  };
};

function Closed({
  ask,
  own,
  onOpen,
  onAct,
}: {
  readonly ask: AskView;
  readonly own: boolean;
  readonly onOpen: () => void;
  readonly onAct: (act: Act) => Promise<void> | void;
}) {
  const card = useCard();
  const open = () => {
    card.pick(null);
    onOpen();
  };
  const clearing = useClearAll(ask.clearAll, "press", onAct);
  const clearingOne = useClearOne(ask.clear, () => void onAct(ask.clear.act));
  return (
    <div
      data-asks-line={ask.title}
      data-call-line={ask.key}
      className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 rounded-card border border-line bg-card px-3 py-2.5"
    >
      <AlertMark size={15} />
      <span className="flex min-w-0 flex-1 basis-[11rem] flex-col touch:basis-[16rem]">
        <span className="text-ui font-semibold text-ink [overflow-wrap:anywhere]">
          <Drawn text={ask.title} drawn={ask.wordsDrawn} />
        </span>
        {own ? null : (
          <span className="text-meta text-muted">
            {askerWords(ask.who.name, ask.wants.kind)}
          </span>
        )}
      </span>
      <SkipPress call={ask.key} />
      <PressButton
        look="ghost"
        glyph={CLEAR_GLYPH[ask.clear.word]}
        word={ask.clear.word}
        title={ask.clear.says}
        aria-label={ask.clear.says}
        onPress={clearingOne.press}
      />
      {ask.clearAll === null ? null : (
        <PressButton
          look="plain"
          glyph="close_all"
          word={ask.clearAll.press}
          onPress={clearing.ask}
        />
      )}
      <InContext ask={ask.ask} />
      <PressButton
        look="plain"
        glyph="chevron_d"
        word="Open"
        data-stop=""
        data-need=""
        onPress={open}
      />
      {clearing.confirm}
      {clearingOne.confirm}
    </div>
  );
}

const useShortLines = (): boolean => {
  const onBoard = useOnBoard();
  return useOnPhone() && onBoard;
};

/** A phone's one short line for a question. It rises on its sheet; one no sheet can answer opens in its place. */
function ShortLine({
  ask,
  own,
  live,
  onOpen,
}: {
  readonly ask: AskView;
  readonly own: boolean;
  readonly live: Live;
  readonly onOpen: () => void;
}) {
  const open = () => {
    if (answersHere(live.data, ask)) return void live.act(ask.open);
    onOpen();
  };
  return (
    <button
      type="button"
      data-asks-line={ask.title}
      data-call-line={ask.key}
      data-stop=""
      data-need="you"
      className={cx(
        "flex min-h-12 w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-card border border-line bg-card px-3 py-2.5 text-left text-ui text-ink active:bg-hover",
        FOCUS_RING,
      )}
      onClick={open}
    >
      <AlertMark size={15} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span
          data-preview=""
          className="line-clamp-2 font-semibold wrap-anywhere"
        >
          {ask.title}
        </span>
        {own ? null : (
          <span className="text-meta text-muted">
            {askerWords(ask.who.name, ask.wants.kind)}
          </span>
        )}
      </span>
      <Icon name="chevron_r" size={16} />
    </button>
  );
}

type Opens = {
  readonly isOpen: (asks: readonly AskView[], at: number) => boolean;
  readonly opening: (ask: AskView) => () => void;
};

function CallHolder({
  ask,
  name,
  children,
}: {
  readonly ask: AskView;
  readonly name: string;
  readonly children: ReactNode;
}) {
  return (
    <Card
      tendy={TendyId.spelled(ask.who.id)}
      about={{ kind: "ask", ask: ask.ask }}
      name={name}
      proposals={[]}
      erases={null}
      as="div"
      look="flex min-w-0 flex-col rounded-card"
      marks={{}}
    >
      {children}
    </Card>
  );
}

function Own({
  ask,
  open,
  live,
  onOpen,
}: {
  readonly ask: AskView;
  readonly open: boolean;
  readonly live: Live;
  readonly onOpen: () => void;
}) {
  const short = useShortLines();
  return (
    <CallHolder ask={ask} name={ask.title}>
      {open ? (
        ask.shared === undefined ? (
          <Decided ask={ask.ask} />
        ) : (
          <AnswerDecision view={ask} live={live} />
        )
      ) : short ? (
        <ShortLine
          ask={ask}
          own={ask.who.id === live.here}
          live={live}
          onOpen={onOpen}
        />
      ) : (
        <Closed
          ask={ask}
          own={ask.who.id === live.here}
          onOpen={onOpen}
          onAct={live.act}
        />
      )}
    </CallHolder>
  );
}

function OneNote({
  asks,
  title,
}: {
  readonly asks: Group<AskView>;
  readonly title: string;
}) {
  const [first] = asks;
  return (
    <CallHolder ask={first} name={title}>
      <CardFace stop={false}>
        <CardTitle words={title} wordsDrawn={first.wordsDrawn} byline={null} />
        <InOneCard.Provider value={title}>
          <div
            data-asks-note=""
            className="flex w-full min-w-0 flex-col divide-y divide-line"
          >
            {asks.map((ask) => (
              <div key={ask.key} className="min-w-0 py-3 first:pt-1 last:pb-0">
                <Decided ask={ask.ask} />
              </div>
            ))}
          </div>
        </InOneCard.Provider>
      </CardFace>
    </CallHolder>
  );
}

function OwnAsks({
  asks,
  opens,
  live,
}: {
  readonly asks: readonly AskView[];
  readonly opens: Opens;
  readonly live: Live;
}) {
  const notes = useNotesOfAsks();
  const groups = grouped(asks, (ask) => {
    const note = notes.get(ask.ask);
    return note === undefined ? `ask ${ask.key}` : `note ${note}`;
  });
  return groups.map((here, at) => {
    const [first, ...rest] = here;
    const open = opens.isOpen(here, at);
    if (rest.length === 0 || !open)
      return here.map((ask) => (
        <Own
          key={ask.key}
          ask={ask}
          open={open}
          live={live}
          onOpen={opens.opening(ask)}
        />
      ));
    return (
      <OneNote key={first.key} asks={here} title={first.why ?? first.title} />
    );
  });
}

function Looks({
  place,
  looks,
  live,
}: {
  readonly place: CallPlace;
  readonly looks: readonly LookView[];
  readonly live: Live;
}) {
  return (
    <section data-calls={place.id} className="flex min-w-0 flex-col gap-3">
      <PlaceHeading place={place} asks={looks} />
      {lookCardsOf(looks).map((here) => {
        const [first, ...rest] = here;
        return (
          <CallHolder key={lookCardKey(first)} ask={first} name={first.title}>
            {rest.length === 0 ? (
              <DrawnLook look={first} live={live} />
            ) : (
              <DrawnLooks looks={here} live={live} />
            )}
          </CallHolder>
        );
      })}
    </section>
  );
}

function PlaceHeading({
  place,
  asks,
}: {
  readonly place: CallPlace;
  readonly asks: readonly AskView[];
}) {
  const tallies = asks.map(tallyOf);
  return (
    <RegionHeading
      title={place.title}
      count={countOfCalls(tallies)}
      said={countedCalls(tallies).join(", ")}
      voice="loud"
      end={null}
    />
  );
}

function Shared({
  asks,
  opens,
  live,
}: {
  readonly asks: readonly Reached[];
  readonly opens: Opens;
  readonly live: Live;
}) {
  const maps = distinctMaps(
    asks.flatMap(({ ask }) => (ask.shared === undefined ? [] : [ask])),
    mapKeyOf,
  );
  const separate = asks.filter(({ ask }) => ask.shared === undefined);
  const own = separate.flatMap(({ ask, reach }) =>
    reach === "own" ? [ask] : [],
  );
  const inside = separate.flatMap(({ ask, reach }) =>
    reach === "inside" ? [ask] : [],
  );
  return (
    <>
      {maps.map((view) => (
        <Own
          key={mapKeyOf(view)}
          ask={view}
          open={opens.isOpen([view], 0)}
          live={live}
          onOpen={opens.opening(view)}
        />
      ))}
      <OwnAsks asks={own} opens={opens} live={live} />
      {inside.length === 0 ? null : (
        <div className="flex min-w-0 flex-col">
          {inside.map((ask) => (
            <NeedLine key={ask.key} need={neededOfAsk(ask)} live={live} />
          ))}
        </div>
      )}
    </>
  );
}

function Waits({
  waiting,
  live,
}: {
  readonly waiting: Waiting;
  readonly live: Live;
}) {
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const { shows } = useWindowPorts();
  const goesOn = useGoesOn();
  const short = useShortLines();
  const requested = useSyncExternalStore(shows.watch, () =>
    shows.wanted(live.here),
  );
  const target =
    requested?.kind === "ask"
      ? waiting.placed
          .flatMap((one) => one.asks)
          .find(
            ({ ask, reach }) => reach === "own" && ask.ask === requested.ask,
          )?.ask
      : null;
  useLayoutEffect(() => {
    if (target)
      setOpened((was) =>
        was.has(target.key) ? was : new Set([...was, target.key]),
      );
  }, [target?.key]);
  if (
    waiting.troubles.length + waiting.cards.length + waiting.placed.length ===
    0
  )
    return null;
  const opens: Opens = {
    isOpen: (asks, at) =>
      (at === 0 && !short) || asks.some((ask) => opened.has(ask.key)),
    opening: (ask) => () => setOpened(new Set([...opened, ask.key])),
  };
  return (
    <section {...goesOn} data-asks="" className="flex min-w-0 flex-col gap-3">
      {waiting.troubles.map((trouble) => (
        <TroubleCard key={trouble.key} trouble={trouble} />
      ))}
      {waiting.cards.map((card) => (
        <DrawingCard
          key={
            card.drawing.kind === "view"
              ? card.drawing.on.region
              : (card.maker ?? "")
          }
          title={null}
          view={card}
        />
      ))}
      {waiting.placed.map(({ place, asks }) =>
        place === SHARED_CALLS ? (
          <Shared key={place.id} asks={asks} opens={opens} live={live} />
        ) : (
          <Looks
            key={place.id}
            place={place}
            looks={asks.flatMap(({ ask }) => (isLook(ask) ? [ask] : []))}
            live={live}
          />
        ),
      )}
    </section>
  );
}

export const DrawnAsks = drawn(Asks, ({ props }) => (
  <Reading find={(live) => waitingIn(live, props.reach)} missing={NOT_HERE}>
    {(waiting, live) => <Waits waiting={waiting} live={live} />}
  </Reading>
));
