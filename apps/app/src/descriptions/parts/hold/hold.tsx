import { Hold } from "../../../../../../packages/kit/src/parts/hold/hold";
import type { AskWho } from "../../../../../../packages/view/src/index";
import { Sprite } from "../../../face/sprite";
import { RoleChip } from "../../../kit/role-chip";
import { Reading, whoIn, type Missing } from "../../live";
import { drawn, type Pressing, type PropsOf } from "../drawing";
import { WaitsMark } from "../need/need";
import { PressButton } from "../../../kit/press-button";
import { Linked } from "../../../transcript/markdown";

export const NO_TENDY: Missing = { words: "That Tendy is no longer there." };

function Holding({
  who,
  hold,
  press,
}: {
  readonly who: AskWho;
  readonly hold: PropsOf<typeof Hold>;
  readonly press: Pressing<typeof Hold.props>;
}) {
  return (
    <section
      aria-label={`${who.name} is holding ${hold.what}`}
      className="relative z-[1] flex w-full min-w-0 flex-col gap-2 rounded-press border border-line bg-paper-deep p-2.5"
    >
      <WaitsMark words="Waits for your permission" />
      <div className="flex min-w-0 items-center gap-2">
        <Sprite
          palette={who.palette}
          size="holder"
          pose="attentive"
          ahead={null}
        />
        <div className="flex min-w-0 flex-col gap-0.5 text-meta text-muted">
          <span className="flex min-w-0 flex-wrap items-center gap-1.5">
            <b className="font-semibold text-ink">{who.name}</b>
            <RoleChip role={who.role} palette={who.palette} />
          </span>
          <span className="min-w-0">is holding {hold.what}</span>
        </div>
      </div>
      <p className="m-0 text-ui text-ink">
        <Linked text={hold.why} />
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <PressButton look="plain" glyph="check" tells={press("lift")} />
        <PressButton look="plain" glyph="x" tells={press("keep")} />
      </div>
    </section>
  );
}

export const DrawnHold = drawn(Hold, ({ props, press }) => (
  <Reading find={({ data }) => whoIn(data, props.by)} missing={NO_TENDY}>
    {(who) => <Holding who={who} hold={props} press={press} />}
  </Reading>
));
