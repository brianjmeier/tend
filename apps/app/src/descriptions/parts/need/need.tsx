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
import { useWindowPorts } from "../../window";
import { FOCUS_RING, ROW_PRESS } from "../../../kit/primitives";
import { drawn } from "../drawing";
import { PressButton } from "../press/press";
import { OpensWith } from "../../frame-state";

export function AlertMark({ size }: { readonly size: number }) {
  return (
    <span
      aria-hidden="true"
      data-alert-mark=""
      className="inline-flex flex-none items-center justify-center rounded-full bg-waits text-paper"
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
      className="m-0 flex items-center gap-2 text-meta font-semibold text-waits-text"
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

export function NeedLine({
  need,
  live,
}: {
  readonly need: Needed;
  readonly live: Live;
}) {
  const onYou = need.on === "you";
  const { shows } = useWindowPorts();
  const open = () => {
    if (need.open.kind === "open" && need.open.subject.kind === "tendy") {
      const question = askIn(live, need.key);
      if (question !== null)
        shows.want({
          tendy: need.open.subject.tendy,
          view: { kind: "ask", ask: question.ask },
        });
    }
    void live.act(need.open);
  };
  return (
    <button
      type="button"
      data-stop=""
      data-need={need.on}
      className={cx(
        "relative z-[1] flex min-w-0 items-center gap-2 border-0 text-ui touch:mx-0 touch:w-full touch:min-h-11 touch:px-3 touch:py-2",
        onYou
          ? cx(
              "w-full cursor-pointer rounded-row bg-waits-wash px-2.5 py-1.5 text-left font-medium text-waits-text hover:brightness-[0.97]",
              FOCUS_RING,
            )
          : cx(ROW_PRESS, "bg-transparent text-muted"),
      )}
      onClick={open}
    >
      {onYou ? <AlertMark size={15} /> : <Icon name="clock" size={13} />}
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        {need.line}
      </span>
      <Icon name="chevron_r" size={16} />
    </button>
  );
}

export function NeedBox({
  need,
  own,
  live,
}: {
  readonly need: Needed;
  readonly own: string | null;
  readonly live: Live;
}) {
  const onYou = need.on === "you";
  return (
    <div
      data-stop=""
      data-need={need.on}
      tabIndex={0}
      className={cx(
        "relative z-[1] flex w-full min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5 rounded-press px-2.5 py-2 text-ui text-ink",
        onYou ? "bg-waits-wash" : "bg-paper-deep",
        FOCUS_RING,
      )}
    >
      {onYou ? (
        <AlertMark size={15} />
      ) : (
        <span className="flex-none text-muted">
          <Icon name="clock" size={13} />
        </span>
      )}
      <span className="min-w-[140px] flex-1 font-semibold [overflow-wrap:anywhere]">
        {need.asker === own ? need.alone : need.line}
      </span>
      <OpensWith act={() => void live.act(need.open)}>
        <PressButton
          look="plain"
          word="Open"
          glyph="chevron_r"
          onPress={() => void live.act(need.open)}
        />
      </OpensWith>
    </div>
  );
}

export const DrawnNeed = drawn(Need, ({ props }) => (
  <Reading
    find={(live) => ownAskIn(live, props.ask)}
    missing={noAsk(useLive(), props.ask)}
  >
    {(ask, live) => <NeedBox need={neededOfAsk(ask)} own={null} live={live} />}
  </Reading>
));
