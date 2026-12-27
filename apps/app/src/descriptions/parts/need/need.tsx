import { useId, type ReactNode } from "react";

import { Need } from "../../../../../../packages/kit/src/parts/need/need";
import { cx, Icon } from "../../../kit/icons";
import {
  askIn,
  neededOfAsk,
  ownAskIn,
  Reading,
  tendyIn,
  useLive,
  type Live,
  type Missing,
  type Needed,
} from "../../live";
import { HOME_NAME, listedAt } from "../../../../../../packages/view/src/index";
import { FOCUS_RING, ROW_PRESS } from "../../../kit/primitives";
import { useOnPhone } from "../../../screen/on-screen";
import { drawn } from "../drawing";
import { OpensWith } from "../../frame-state";
import { Drawn } from "../../../transcript/markdown";
import { AUTOLINK_PATTERN } from "../../../transcript/markdown-links";
import type { WordsDrawn } from "../../../../../../packages/view/src/index";
import { WAITS } from "../../../kit/waits";

export function AlertMark({ size }: { readonly size: number }) {
  return (
    <span
      aria-hidden="true"
      data-alert-mark=""
      className={cx(
        "inline-flex flex-none items-center justify-center rounded-full",
        WAITS.count,
      )}
      style={{ width: size, height: size }}
    >
      <svg
        viewBox="0 0 16 16"
        width={size}
        height={size}
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
      >
        <path d="M8 3.5v5.5M8 11.8v.4" />
      </svg>
    </span>
  );
}

export function WaitsMark({ words }: { readonly words: string }) {
  return (
    <p
      data-waits-mark=""
      className="m-0 flex items-center gap-2 text-meta font-semibold text-ink"
    >
      <AlertMark size={15} />
      {words}
    </p>
  );
}

const gardenNameOf = (data: Live["data"], asker: string): string | null => {
  const tendy = tendyIn(data, asker);
  const garden =
    tendy === null ? null : tendyIn(data, listedAt(data, tendy.id));
  if (garden === null) return null;
  return garden.parent === null ? HOME_NAME : garden.name;
};

export const noAsk = (live: Live, ask: string): Missing => {
  const known = askIn(live, ask);
  if (known === null) return { words: "That question is no longer there." };
  const named = `The question “${known.title.split("\n")[0]}”`;
  const garden = gardenNameOf(live.data, known.who.id);
  return {
    words:
      garden === null
        ? `${named} is not asked in this garden.`
        : `${named} waits on you in ${garden}.`,
  };
};

const ADDRESS = new RegExp(AUTOLINK_PATTERN);

export function NeedPress({
  on,
  askers,
  text,
  drawn,
  open,
  children,
}: {
  readonly on: Needed["on"] | "expand";
  readonly askers: Needed["askers"];
  readonly text: string;
  readonly drawn: WordsDrawn;
  readonly open: () => void;
  readonly children?: ReactNode;
}) {
  const label = useId();
  const short = useOnPhone() && on === "you";
  const link = on === "link";
  const press = {
    "data-stop": "",
    "data-need": on === "expand" ? "" : on,
    "data-need-from": askers.join(" "),
    onClick: open,
  };
  const look = cx(
    "relative z-[1] flex min-h-9 min-w-0 items-center gap-2 border-0 text-ui touch:mx-0 touch:w-full touch:min-h-11 touch:px-3 touch:py-2",
    link
      ? cx(ROW_PRESS, "bg-transparent text-muted")
      : cx(
          "w-full cursor-pointer rounded-row px-2.5 py-1.5 text-left font-medium hover:bg-hover",
          WAITS.line,
          FOCUS_RING,
        ),
    on === "expand" && "flex-1 basis-[11rem] touch:basis-[16rem]",
  );
  const content = (
    <>
      {link ? <Icon name="clock" size={13} /> : <AlertMark size={15} />}
      <span
        id={label}
        data-preview={short ? "" : undefined}
        className={cx("min-w-0 flex-1 wrap-anywhere", short && "line-clamp-2")}
      >
        <Drawn text={text} drawn={drawn} />
        {children}
      </span>
      <Icon name={on === "expand" ? "chevron_d" : "chevron_r"} size={16} />
    </>
  );
  // Keep web links above the full-row press without nesting them in a button.
  if (drawn === "linked" && ADDRESS.test(text))
    return (
      <div className={cx(look, "[&_a]:relative [&_a]:z-[1]")}>
        <button
          type="button"
          {...press}
          aria-labelledby={label}
          className={cx(
            "absolute inset-0 cursor-pointer rounded-row",
            FOCUS_RING,
          )}
        />
        {content}
      </div>
    );
  return (
    <button type="button" {...press} className={look}>
      {content}
    </button>
  );
}

export function NeedLine({
  need,
  own,
  live,
}: {
  readonly need: Needed;
  readonly own: string | null;
  readonly live: Live;
}) {
  const open = () => void live.act(need.open);
  const line = (
    <NeedPress
      on={need.on}
      askers={need.askers}
      open={open}
      text={need.askers[0] === own ? need.alone : need.line}
      drawn="linked"
    />
  );
  // Enter on a grouped card opens its first question.
  return own === null ? line : <OpensWith act={open}>{line}</OpensWith>;
}

export const DrawnNeed = drawn(Need, ({ props }) => (
  <Reading
    find={(live) => ownAskIn(live, props.ask)}
    missing={noAsk(useLive(), props.ask)}
  >
    {(ask, live) => <NeedLine need={neededOfAsk(ask)} own={null} live={live} />}
  </Reading>
));
