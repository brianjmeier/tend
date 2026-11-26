import { useTriggerAction } from "@openuidev/react-lang"
import type { z } from "zod/v4"

import { Hold } from "../../../../../../packages/kit/src/parts/hold/hold"
import type { AskWho } from "../../../../../../packages/view/src/index"
import { Sprite } from "../../../face/sprite"
import { RoleChip } from "../../../regions/role-chip"
import { Icon } from "../../../kit/icons"
import { Reading, whoIn } from "../../live"
import { pressClass } from "../../../kit/primitives"
import { drawn } from "../drawing"

export const noTendy = (tendy: string): string => `No Tendy called "${tendy}" is here.`

function Holding({ who, hold }: { readonly who: AskWho; readonly hold: z.infer<typeof Hold.props> }) {
  const trigger = useTriggerAction()
  return (
    <section aria-label={`${who.name} is holding ${hold.what}`} className="relative z-[1] flex w-full min-w-0 flex-col gap-2 rounded-press border border-line bg-paper-deep p-2.5">
      <div className="flex min-w-0 items-center gap-2">
        <Sprite palette={who.palette} size="mini" pose="attentive" ahead={null} />
        <div className="flex min-w-0 flex-col gap-0.5 text-meta text-muted">
          <span className="flex min-w-0 flex-wrap items-center gap-1.5">
            <b className="font-semibold text-ink">{who.name}</b>
            <RoleChip role={who.role} palette={who.palette} />
          </span>
          <span className="min-w-0">is holding {hold.what}</span>
        </div>
      </div>
      <p className="m-0 text-ui text-ink">{hold.why}</p>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={pressClass("quiet")} onClick={() => void trigger("Let it go ahead", undefined, hold.lift)}>
          <Icon name="check" size={14} />
          Let it go ahead
        </button>
        <button type="button" className={pressClass("quiet")} onClick={() => void trigger("Keep it held", undefined, hold.keep)}>
          <Icon name="x" size={14} />
          Keep it held
        </button>
      </div>
    </section>
  )
}

export const DrawnHold = drawn(Hold, ({ props }) => (
  <Reading find={({ data }) => whoIn(data, props.by)} missing={noTendy(props.by)}>
    {(who) => <Holding who={who} hold={props} />}
  </Reading>
))
