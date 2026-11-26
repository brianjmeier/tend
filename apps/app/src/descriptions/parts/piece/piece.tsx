import type { ReactNode } from "react"

import { Piece } from "../../../../../../packages/kit/src/parts/piece/piece"
import type { TendyId } from "../../../../../../packages/protocol/src/index"
import { faceOf, type AskWho, type Pose } from "../../../../../../packages/view/src/index"
import { Sprite } from "../../../face/sprite"
import { RoleChip } from "../../../regions/role-chip"
import { cx } from "../../../kit/icons"
import { openGarden, Reading, tendyIn, whoIn, type Live } from "../../live"
import { FOCUS_RING } from "../../../kit/primitives"
import { drawn } from "../drawing"
import { noTendy } from "../hold/hold"

type Holder = { readonly id: TendyId; readonly who: AskWho; readonly pose: Pose }

const holderOf = (live: Live, id: string): Holder | null => {
  const tendy = tendyIn(live.data, id)
  const who = whoIn(live.data, id)
  return tendy === null || who === null ? null : { id: tendy.id, who, pose: faceOf(tendy.state).pose }
}

function Checks({ passed, checks }: { readonly passed: number; readonly checks: number }) {
  const said = `${passed} of ${checks} checks pass`
  return (
    <div className="flex items-center gap-2 text-meta text-muted">
      <span role="meter" aria-label={said} aria-valuemin={0} aria-valuemax={checks} aria-valuenow={passed} className="block h-1 w-14 overflow-hidden rounded-chip bg-paper-deep">
        <span className="block h-full rounded-chip bg-green" style={{ width: `${(Math.min(passed, checks) / checks) * 100}%` }} />
      </span>
      <span aria-hidden="true">{said}</span>
    </div>
  )
}

function Worked({ name, holder, live, state, reference, passed, checks, held }: { readonly name: string; readonly holder: Holder; readonly live: Live; readonly state: string; readonly reference: string; readonly passed: number; readonly checks: number; readonly held: ReactNode }) {
  return (
    <article className="relative flex min-w-0 flex-col gap-2 rounded-card border border-line bg-card p-3 hover:border-line-strong">
      <div className="flex min-w-0 items-start gap-2">
        <Sprite palette={holder.who.palette} size="mini" pose={holder.pose} ahead={null} />
        <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
          <h4 className="m-0 min-w-0 max-w-full text-row-title font-semibold text-ink">
            <button type="button" className={cx("cursor-pointer border-0 bg-transparent p-0 text-left font-semibold text-ink after:absolute after:inset-0 after:rounded-card after:content-['']", FOCUS_RING)} onClick={() => void openGarden(live, holder.id)}>
              {name}
            </button>
          </h4>
          <span className="flex min-w-0 flex-wrap items-center gap-1.5 text-meta text-muted">
            <span className="truncate">{holder.who.name}</span>
            <RoleChip role={holder.who.role} palette={holder.who.palette} />
          </span>
        </div>
        {reference === "" ? null : <span className="mt-0.5 flex-none whitespace-nowrap font-mono text-fact text-muted">{reference}</span>}
      </div>
      <p className="m-0 text-meta text-muted">{state}</p>
      {checks > 0 ? <Checks passed={passed} checks={checks} /> : null}
      {held === null ? null : <div className="flex min-w-0 flex-col items-start gap-1.5">{held}</div>}
    </article>
  )
}

export const DrawnPiece = drawn(Piece, ({ props, held }) => (
  <Reading find={(live) => holderOf(live, props.by)} missing={noTendy(props.by)}>
    {(holder, live) => <Worked name={props.name} holder={holder} live={live} state={props.state} reference={props.ref} passed={props.passed} checks={props.checks} held={held(props.children)} />}
  </Reading>
))
