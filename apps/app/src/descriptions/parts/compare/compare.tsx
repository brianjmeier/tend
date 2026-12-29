import { useState } from "react";

import { Compare } from "../../../../../../packages/kit/src/parts/compare/compare";
import { Side } from "../../../../../../packages/kit/src/parts/side/side";
import { cx, Icon } from "../../../kit/icons";
import { FOCUS_RING, pressClass } from "../../../kit/primitives";
import { Tip } from "../../../kit/tip";
import { ON_TRACK, RAISED_WHEN_ACTIVE, TRACK } from "../../../kit/track";
import { BadgeChip } from "../badge/badge";
import {
  drawn,
  Framed,
  HELD_FRAME,
  Nothing,
  READING_WIDE_IN_ITS_ROOM,
  useFrameLook,
  useSizedBy,
} from "../drawing";

export const DrawnSide = drawn(Side, ({ props, held }) => (
  <div data-side={props.label} className={useFrameLook(HELD_FRAME)}>
    <div
      data-spans=""
      className="flex min-w-0 items-center justify-between gap-2 border-b border-line pb-1.5"
    >
      <BadgeChip words={props.label} tone={props.tone} />
    </div>
    <Framed>
      <div className="flex min-w-0 flex-col gap-2.5">
        {held(props.children) ?? <Nothing />}
      </div>
    </Framed>
  </div>
));

export const DrawnCompare = drawn(Compare, ({ props, kept }) => {
  const sides = kept(props.children, Side);
  const [mode, setMode] = useState<"beside" | "flip">("beside");
  const sizedBy = useSizedBy();
  const [active, setActive] = useState(0);
  if (sides.length === 0) return <Nothing />;
  const shownIndex = Math.min(active, sides.length - 1);
  const toggleLabel =
    mode === "beside" ? "Switch to Flip view" : "Switch to Side by side view";
  const columns =
    sizedBy === "what it holds"
      ? sides.length === 2
        ? "grid-cols-2"
        : "grid-flow-col auto-cols-fr"
      : sides.length === 2
        ? "grid-cols-1 @min-[760px]/compare:grid-cols-2"
        : "grid-cols-1 @min-[920px]/compare:grid-cols-[repeat(auto-fit,minmax(min(300px,100%),1fr))]";
  return (
    <section
      data-compare=""
      data-wide=""
      className={cx(
        sizedBy === "its room" &&
          cx("@container/compare", READING_WIDE_IN_ITS_ROOM),
        "flex w-full min-w-0 flex-col gap-2.5",
      )}
    >
      <div
        data-spans=""
        className="flex min-w-0 flex-wrap items-center justify-between gap-2"
      >
        <h3 className="m-0 text-pane-title font-semibold text-ink [overflow-wrap:anywhere]">
          {props.name}
        </h3>
        <Tip detail={null} keys={null} text={toggleLabel}>
          <button
            type="button"
            aria-label={toggleLabel}
            className={pressClass("quiet")}
            onClick={() =>
              setMode((was) => (was === "beside" ? "flip" : "beside"))
            }
          >
            <Icon
              name={mode === "beside" ? "split_down" : "split_right"}
              size={14}
            />
            {mode === "beside" ? "Flip" : "Side by side"}
          </button>
        </Tip>
      </div>
      {mode === "flip" ? (
        <div className="flex min-w-0 flex-col gap-2.5">
          <div role="tablist" aria-label={props.name} className={TRACK}>
            {sides.map((side, at) => (
              <button
                key={at}
                type="button"
                role="tab"
                aria-selected={at === shownIndex}
                data-active={at === shownIndex ? "" : undefined}
                className={cx(
                  ON_TRACK,
                  at === shownIndex && RAISED_WHEN_ACTIVE,
                  FOCUS_RING,
                )}
                onClick={() => setActive(at)}
              >
                {side.props.label}
              </button>
            ))}
          </div>
          <div className="min-w-0">{sides[shownIndex]?.drawn}</div>
        </div>
      ) : (
        <div data-beside="" className={cx("grid items-start gap-3", columns)}>
          {sides.map((side, at) => (
            <div key={at} className="min-w-0">
              {side.drawn}
            </div>
          ))}
        </div>
      )}
    </section>
  );
});
