import { memo, type ReactNode } from "react";

import { Plot } from "../../../../../../packages/kit/src/parts/plot/plot";
import {
  standingOf,
  stateWordsOf,
} from "../../../../../../packages/view/src/fill";
import {
  countedCalls,
  type At,
} from "../../../../../../packages/protocol/src/index";
import {
  type AskWho,
  type Pose,
  type Tendy,
} from "../../../../../../packages/view/src/index";
import { faceIn } from "../../../../../../packages/view/src/calls";
import { heardWords } from "../../../../../../packages/view/src/machines";
import { Sprite } from "../../../face/sprite";
import { cx } from "../../../kit/icons";
import { useMachineWords } from "../../../kit/offered";
import { useTouched } from "../../../screen/on-screen";
import { FOCUS_RING } from "../../../kit/primitives";
import { InWordsOf } from "../../../transcript/live-words";
import { LinkedLive } from "../../../transcript/markdown";
import { openGarden } from "../../../transcript/tendy-refs";
import {
  needsUnder,
  Reading,
  tendyIn,
  whoIn,
  type Live,
  type Needed,
} from "../../live";
import { CardFace } from "../card/card";
import { drawn } from "../drawing";
import { NeedBox, NeedLine } from "../need/need";
import { NO_GARDEN } from "../garden/garden";
import { OpensWith } from "../../frame-state";
import { SayTo } from "../../region-kinds/say";
import { useSnoozeClock, wakeWhen } from "../../region-kinds/snooze-menu";

const SHOWN_NEEDS = 2;

export type Sleep =
  { readonly kind: "awake" } | { readonly kind: "asleep"; readonly until: At };

export type Grown = {
  readonly tendy: Tendy;
  readonly who: AskWho;
  readonly pose: Pose;
  readonly standing: string;
  readonly word: string;
  readonly since: readonly string[];
  readonly needs: readonly Needed[];
  readonly sleep: Sleep;
};

export const grownOf = (live: Live, id: string): Grown | null => {
  const tendy = tendyIn(live.data, id);
  const who = whoIn(live.data, id);
  if (tendy === null || who === null) return null;
  const said = stateWordsOf(live.data, tendy, live.now);
  const needs = needsUnder(live, tendy.id);
  const snooze = live.data.snoozes.find((one) => one.garden === tendy.id);
  const sleep: Sleep =
    snooze === undefined
      ? { kind: "awake" }
      : { kind: "asleep", until: snooze.until };
  return {
    tendy,
    who,
    pose: faceIn(live.data, tendy).pose,
    standing: standingOf(tendy.standing, live.now),
    word: said.word,
    since: tendy.standing.kind === "set" ? [] : said.age,
    needs,
    sleep,
  };
};

export type GrownAs = "card" | "row";

const PARTS = " · ";

const runsWhereItGrows = (live: Live, tendy: Tendy): boolean =>
  tendy.parent !== null &&
  tendyIn(live.data, tendy.parent)?.machine === tendy.machine;

function Status({
  grown,
  column,
  live,
  as,
}: {
  readonly grown: Grown;
  readonly column: string | null;
  readonly live: Live;
  readonly as: GrownAs;
}) {
  const place = useMachineWords()(live.data)(grown.tendy.machine);
  const heard = heardWords(live.data, grown.tendy.machine, live.now);
  const mobile = useTouched();
  const clock = useSnoozeClock();
  const asleep = grown.sleep.kind === "asleep";
  const questions =
    mobile && !asleep
      ? []
      : countedCalls(
          grown.needs.flatMap((need) =>
            need.on === "you" ? [need.wants] : [],
          ),
        );
  const wakes =
    grown.sleep.kind === "asleep"
      ? [`wakes ${wakeWhen(grown.sleep.until, clock)}`]
      : [];
  const lead = [
    ...(grown.word === column ? [] : [grown.word]),
    ...questions,
    ...wakes,
    ...grown.since,
  ];
  const hidden = runsWhereItGrows(live, grown.tendy);
  const here = lead.length > 0 ? PARTS + place : place;
  return (
    <p
      data-plot-status=""
      className={cx(
        "m-0 min-w-0 text-meta text-muted wrap-anywhere",
        as === "row" && "flex-1",
      )}
    >
      {lead.join(PARTS)}
      <span
        data-plot-place=""
        className={hidden && lead.length > 0 ? "touch:hidden" : undefined}
      >
        {here}
      </span>
      {heard === null ? null : PARTS + heard}
    </p>
  );
}

function Identity({
  grown,
  as,
  live,
  column,
}: {
  readonly grown: Grown;
  readonly as: GrownAs;
  readonly live: Live;
  readonly column: string | null;
}) {
  const mobile = useTouched();
  const lined = as === "row" && !mobile;
  return (
    <div
      data-plot-identity=""
      className={cx(
        "flex w-full min-w-0 items-center gap-3",
        mobile ? "min-h-11 pr-12" : "min-h-9 pr-10",
        lined && "@2xl/plots:w-80 @2xl/plots:flex-none @2xl/plots:pr-0",
      )}
    >
      <Sprite
        palette={grown.who.palette}
        size={as === "row" ? "mark" : "garden"}
        pose={grown.pose}
        ahead={null}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5 touch:gap-1">
        <h3
          className={cx(
            "m-0 font-semibold text-ink",
            "wrap-anywhere",
            as === "row" ? "text-row-title" : "text-pane-title",
          )}
        >
          {grown.who.name}
        </h3>
        <div className="min-w-0 text-meta text-muted [&_p]:inline">
          <span data-plot-who="" className="min-w-0 font-medium wrap-anywhere">
            {grown.who.role}
          </span>
          <span aria-hidden="true">{PARTS}</span>
          <Status grown={grown} column={column} live={live} as="card" />
        </div>
      </div>
    </div>
  );
}

function OpenPress({
  grown,
  live,
}: {
  readonly grown: Grown;
  readonly live: Live;
}) {
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={grown.who.name}
      className="absolute inset-0 cursor-pointer rounded-card border-0 bg-transparent p-0"
      onClick={() => void openGarden(live.act, grown.tendy.id)}
    />
  );
}

function Face({
  as,
  children,
}: {
  readonly as: GrownAs;
  readonly children: ReactNode;
}) {
  if (as === "card") return <CardFace stop>{children}</CardFace>;
  return (
    <article
      data-stop=""
      tabIndex={0}
      className={cx(
        "relative flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1.5 rounded-card border border-line bg-card px-3.5 py-2 hover:bg-hover @2xl/plots:pr-14 touch:min-h-11 touch:gap-x-3 touch:py-3 touch:pr-3.5",
        FOCUS_RING,
      )}
    >
      {children}
    </article>
  );
}

export type NeedsAs = "lines" | "boxes";

type GrowsProps = {
  readonly grown: Grown;
  readonly live: Live;
  readonly ties: ReactNode;
  readonly as: GrownAs;
  readonly needs: NeedsAs;
  readonly column: string | null;
};

export const Grows = memo(function Grows({
  grown,
  live,
  ties,
  as,
  needs,
  column,
}: GrowsProps) {
  const mobile = useTouched();
  const shown = grown.sleep.kind === "asleep" ? [] : grown.needs;
  const more = shown.length - SHOWN_NEEDS;
  const lower = shown.length > 0 || ties !== null;
  const boxed = needs === "boxes" && shown.length > 0;
  return (
    <Face as={as}>
      <Identity grown={grown} as={as} live={live} column={column} />
      {grown.standing === "" ? null : (
        <p
          className={cx(
            "m-0 min-w-0 max-w-full text-meta text-ink touch:text-ui [overflow-wrap:anywhere] [&_[data-live-word]]:z-[1] [&_a]:relative [&_a]:z-[1]",
            as === "row" && "flex-1",
          )}
        >
          <InWordsOf garden={grown.tendy.id}>
            <LinkedLive text={grown.standing} />
          </InWordsOf>
        </p>
      )}
      {lower ? (
        <div
          className={cx(
            "flex w-full min-w-0 flex-col items-stretch gap-1",
            as === "card" && "self-stretch pt-1",
            mobile && "gap-1.5",
          )}
        >
          {shown
            .slice(0, SHOWN_NEEDS)
            .map((need) =>
              needs === "boxes" ? (
                <NeedBox
                  key={need.key}
                  need={need}
                  own={grown.tendy.id}
                  live={live}
                />
              ) : (
                <NeedLine key={need.key} need={need} live={live} />
              ),
            )}
          {more > 0 ? (
            <button
              type="button"
              className="relative z-[1] m-0 self-start cursor-pointer rounded-press border-0 bg-transparent px-0 py-1 text-left text-meta text-muted hover:text-ink touch:min-h-11 focus-visible:outline-2 focus-visible:outline-focus"
              onClick={() => void openGarden(live.act, grown.tendy.id)}
            >
              and {more} more inside
            </button>
          ) : null}
          {ties}
        </div>
      ) : null}
      <SayTo tendy={grown.tendy.id} name={grown.who.name} />
      {boxed ? (
        <OpenPress grown={grown} live={live} />
      ) : (
        <OpensWith act={() => void openGarden(live.act, grown.tendy.id)}>
          <OpenPress grown={grown} live={live} />
        </OpensWith>
      )}
    </Face>
  );
});

export const DrawnPlot = drawn(Plot, ({ props, held }) => (
  <Reading find={(live) => grownOf(live, props.tendy)} missing={NO_GARDEN}>
    {(grown, live) => (
      <Grows
        grown={grown}
        live={live}
        ties={held(props.children)}
        as="card"
        needs="lines"
        column={null}
      />
    )}
  </Reading>
));
