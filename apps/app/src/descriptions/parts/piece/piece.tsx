import type { ReactNode } from "react"

import { Piece } from "../../../../../../packages/kit/src/parts/piece/piece"
import type { TendyId } from "../../../../../../packages/protocol/src/index"
import { faceOf, type AskWho, type Pose } from "../../../../../../packages/view/src/index"
import { Sprite } from "../../../face/sprite"
import { RoleChip } from "../../../regions/role-chip"
import { openGarden, Reading, tendyIn, whoIn, type Live } from "../../live"
import { CardFace } from "../card/card"
import { drawn } from "../drawing"
import { noTendy } from "../hold/hold"
import { MeterBar } from "../meter/meter"
import { PressButton } from "../press/press"
import { OpensWith } from "../../frame-state"

type Holder = { readonly id: TendyId; readonly who: AskWho; readonly pose: Pose }

const holderOf = (live: Live, id: string): Holder | null => {
  const tendy = tendyIn(live.data, id)
  const who = whoIn(live.data, id)
  return tendy === null || who === null ? null : { id: tendy.id, who, pose: faceOf(tendy.state).pose }
}

function Worked({ name, holder, live, state, reference, passed, checks, held }: { readonly name: string; readonly holder: Holder; readonly live: Live; readonly state: string; readonly reference: string; readonly passed: number; readonly checks: number; readonly held: ReactNode }) {
  return (
    <CardFace stop>
      <div className="flex min-w-0 items-start gap-2 self-stretch">
        <Sprite palette={holder.who.palette} size="mark" pose={holder.pose} ahead={null} />
        <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
          <h3 className="m-0 min-w-0 max-w-full break-words text-ui font-semibold text-ink">{name}</h3>
          <span className="flex min-w-0 flex-wrap items-center gap-1.5 text-meta text-muted">
            <span className="min-w-0 [overflow-wrap:anywhere]">{holder.who.name}</span>
            <RoleChip role={holder.who.role} palette={holder.who.palette} />
          </span>
        </div>
        {reference === "" ? null : <span className="mt-0.5 flex-none whitespace-nowrap font-mono text-fact text-muted">{reference}</span>}
      </div>
      <p className="m-0 text-meta text-muted">{state}</p>
      {checks > 0 ? <MeterBar words={`${passed} of ${checks} checks pass`} done={passed} of={checks} /> : null}
      {held === null ? null : <div className="flex min-w-0 flex-col items-start gap-1.5 self-stretch">{held}</div>}
      <OpensWith act={() => void openGarden(live, holder.id)}>
        <PressButton look="plain" word="Step in" glyph="chevron_r" onPress={() => void openGarden(live, holder.id)} />
      </OpensWith>
    </CardFace>
  )
}

export const DrawnPiece = drawn(Piece, ({ props, held }) => (
  <Reading find={(live) => holderOf(live, props.by)} missing={noTendy(props.by)}>
    {(holder, live) => <Worked name={props.name} holder={holder} live={live} state={props.state} reference={props.ref} passed={props.passed} checks={props.checks} held={held(props.children)} />}
  </Reading>
))
