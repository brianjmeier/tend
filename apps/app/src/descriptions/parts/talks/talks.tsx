import { useLayoutEffect, useMemo, useState } from "react";

import { Talks } from "../../../../../../packages/kit/src/parts/talks/talks";
import {
  SHARED_CALLS,
  TendyId,
} from "../../../../../../packages/protocol/src/index";
import {
  distinctMaps,
  mapKeyOf,
  tendyAsks,
} from "../../../../../../packages/view/src/asks";
import { stateWordsOf } from "../../../../../../packages/view/src/fill";
import {
  homeOf,
  shownNameOf,
  type AskView,
  type Tendy,
} from "../../../../../../packages/view/src/index";
import { cx, Icon } from "../../../kit/icons";
import { FOCUS_RING } from "../../../kit/primitives";
import { StandsHere } from "../../../start/opening-view";
import { useTalksHeld, useUnsent } from "../../../talks/held";
import { TalkCount } from "../../../talks/talk-count";
import { TalkFace } from "../../../talks/talk-face";
import {
  conversationsIn,
  lastMoved,
  lastOf,
  saidNew,
} from "../../../talks/talks";
import { tendyIn, useLive, waitersIn, whoIn, type Live } from "../../live";
import { useSeats } from "../../seats";
import { drawn } from "../drawing";

const NEEDS_SHOWN = 3;

const DRAFT = "Draft: ";

const HEADING = "m-0 px-1 text-meta font-semibold text-muted";

const ROW = cx(
  "flex w-full min-w-0 cursor-pointer items-center gap-3 border-0 bg-transparent px-3 py-2.5 text-left text-ink active:bg-hover",
  FOCUS_RING,
);

const LIST =
  "m-0 flex list-none flex-col divide-y divide-line overflow-hidden rounded-card border border-line bg-card p-0";

const needsIn = (live: Live): readonly AskView[] =>
  distinctMaps(
    waitersIn(live).flatMap((one) => tendyAsks(live.data, one, live.now)),
    mapKeyOf,
  );

function Needs({ live }: { readonly live: Live }) {
  const asks = needsIn(live);
  const [every, setEvery] = useState(false);
  if (asks.length === 0) return null;
  const shown = every ? asks : asks.slice(0, NEEDS_SHOWN);
  const more = asks.length - shown.length;
  return (
    <section aria-label={SHARED_CALLS.title} className="flex flex-col gap-2">
      <h2 className={cx(HEADING, "flex items-center gap-2")}>
        {SHARED_CALLS.title}
        <TalkCount count={asks.length} least={0} />
      </h2>
      <ul className={LIST}>
        {shown.map((ask) => (
          <li key={ask.key}>
            <button
              type="button"
              data-need="you"
              data-need-from={ask.who.id}
              className={ROW}
              onClick={() => void live.act(ask.open)}
            >
              <TalkFace
                live={live}
                tendy={TendyId.spelled(ask.who.id)}
                size="mark"
              />
              <span className="flex min-w-0 flex-1 flex-col">
                <span
                  data-preview=""
                  className="line-clamp-2 text-ui font-medium wrap-anywhere"
                >
                  {ask.title}
                </span>
                <span className="text-meta text-muted wrap-anywhere">
                  {`${ask.who.name} · ${ask.at}`}
                </span>
              </span>
              <Icon name="chevron_r" size={16} />
            </button>
          </li>
        ))}
        {more > 0 ? (
          <li>
            <button
              type="button"
              className={cx(ROW, "min-h-11 text-ui text-accent-text")}
              onClick={() => setEvery(true)}
            >
              {`Show ${more} more`}
            </button>
          </li>
        ) : null}
      </ul>
    </section>
  );
}

function TalkRow({
  live,
  tendy,
}: {
  readonly live: Live;
  readonly tendy: Tendy;
}) {
  const { looked, open } = useTalksHeld();
  const unsent = useUnsent(tendy.id);
  const last = lastOf(
    tendy,
    unsent.words,
    stateWordsOf(live.data, tendy, live.now).word,
  );
  const fresh = last.kind === "said" && saidNew(looked, tendy);
  return (
    <li>
      <button
        type="button"
        data-talk={tendy.id}
        className={ROW}
        onClick={() => open(tendy.id, false)}
      >
        <TalkFace live={live} tendy={tendy.id} size="asker" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex min-w-0 items-baseline gap-2">
            <span className="min-w-0 flex-1 text-ui font-semibold wrap-anywhere">
              {shownNameOf(live.data, tendy)}
            </span>
            <span className="flex-none text-meta tabular-nums text-muted">
              {lastMoved(tendy, live.now)}
            </span>
          </span>
          <span className="flex min-w-0 items-center gap-2">
            <span
              data-preview=""
              className={cx(
                "line-clamp-2 min-w-0 flex-1 text-ui wrap-anywhere",
                fresh ? "font-medium text-ink" : "text-muted",
              )}
            >
              {last.kind === "draft" ? (
                <span className="text-accent-text">{DRAFT}</span>
              ) : null}
              {last.words}
            </span>
            {fresh ? (
              <span
                role="img"
                aria-label="New"
                className="size-2.5 flex-none rounded-full bg-accent"
              />
            ) : null}
            <TalkCount
              count={tendyAsks(live.data, tendy.id, live.now).length}
              least={0}
            />
          </span>
        </span>
      </button>
    </li>
  );
}

/** The bar Tendy lands on when Tend opens, at the end where Send stands once you write. */
function HomeBar({
  live,
  home,
}: {
  readonly live: Live;
  readonly home: Tendy;
}) {
  const { open, under } = useTalksHeld();
  const { beside } = useSeats();
  const { drawn: drawnBeside } = beside;
  useLayoutEffect(
    () =>
      under
        ? undefined
        : drawnBeside(
            home.id,
            { open: () => open(home.id, true), fold: null },
            null,
          ),
    [drawnBeside, home.id, open, under],
  );
  const who = whoIn(live.data, home.id);
  const words = `Message ${shownNameOf(live.data, home)}`;
  return who === null ? null : (
    <div className="flex-none border-t border-line bg-surface px-3 py-1.5">
      <button
        type="button"
        data-home-bar=""
        aria-label={words}
        className={cx(
          "flex w-full min-w-0 cursor-pointer items-center gap-2 border-0 bg-transparent p-0 text-left",
          FOCUS_RING,
        )}
        onClick={() => open(home.id, true)}
      >
        <span className="flex min-h-11 min-w-0 flex-1 items-center rounded-full border border-line-strong bg-paper px-4 text-ui text-muted">
          <span className="wrap-anywhere">{words}</span>
        </span>
        <span className="flex size-14 flex-none items-center justify-center">
          <StandsHere palette={who.palette} here={!under} hidden={false}>
            <TalkFace live={live} tendy={home.id} size="garden" />
          </StandsHere>
        </span>
      </button>
    </div>
  );
}

export const DrawnTalks = drawn(Talks, ({ props }) => {
  const live = useLive();
  const listed = useMemo(() => conversationsIn(live.data), [live.data]);
  const home = homeOf(live.data);
  return (
    <div data-talks="" className="flex h-full min-h-0 min-w-0 flex-1 flex-col">
      <div
        data-talks-scroll=""
        className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto overscroll-contain px-4 pt-3 pb-5"
      >
        <Needs live={live} />
        <section aria-label={props.name} className="flex flex-col gap-2">
          <h2 className={HEADING}>{props.name}</h2>
          <ul className={LIST}>
            {listed.flatMap((id: TendyId) => {
              const tendy = tendyIn(live.data, id);
              return tendy === null
                ? []
                : [<TalkRow key={id} live={live} tendy={tendy} />];
            })}
          </ul>
        </section>
      </div>
      {home === null ? null : <HomeBar live={live} home={home} />}
    </div>
  );
});
