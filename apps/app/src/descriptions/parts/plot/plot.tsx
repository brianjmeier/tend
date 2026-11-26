import type { ReactNode } from "react"

import { Plot } from "../../../../../../packages/kit/src/parts/plot/plot"
import { ageOf } from "../../../../../../packages/view/src/age"
import { faceOf, type AskView, type AskWho, type Pose, type Tendy } from "../../../../../../packages/view/src/index"
import { heardWords, machineWords } from "../../../../../../packages/view/src/machines"
import { Sprite } from "../../../face/sprite"
import { RoleChip } from "../../../regions/role-chip"
import { cx } from "../../../kit/icons"
import { asksUnder, openGarden, Reading, tendyIn, whoIn, type Live } from "../../live"
import { FOCUS_RING } from "../../../kit/primitives"
import { drawn } from "../drawing"
import { NeedLine } from "../need/need"
import { noGarden } from "../tie/tie"

const SHOWN_NEEDS = 2

type Grown = { readonly tendy: Tendy; readonly who: AskWho; readonly pose: Pose; readonly status: string; readonly needs: readonly AskView[] }

const capital = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1)

export const whereWords = (live: Live, tendy: Tendy): string => [machineWords(live.data, tendy.machine), heardWords(live.data, tendy.machine, live.now)].filter((words) => words !== null).join(", ")

const grownOf = (live: Live, id: string): Grown | null => {
  const tendy = tendyIn(live.data, id)
  const who = whoIn(live.data, id)
  if (tendy === null || who === null) return null
  const face = faceOf(tendy.state)
  return { tendy, who, pose: face.pose, status: `${capital(face.word)}. Growing for ${ageOf(tendy.startedAt, live.now)} on ${whereWords(live, tendy)}.`, needs: asksUnder(live, tendy.id) }
}

function Grows({ grown, live, ties }: { readonly grown: Grown; readonly live: Live; readonly ties: ReactNode }) {
  const more = grown.needs.length - SHOWN_NEEDS
  const lower = grown.needs.length > 0 || ties !== null
  return (
    <article className="relative flex min-w-0 flex-col gap-2 rounded-card border border-line bg-card p-3 shadow-card hover:border-line-strong">
      <div className="flex min-w-0 items-center gap-2.5">
        <Sprite palette={grown.who.palette} size="mark" pose={grown.pose} ahead={null} />
        <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
          <h4 className="m-0 min-w-0 max-w-full text-row-title font-semibold text-ink">
            <button
              type="button"
              className={cx("cursor-pointer truncate border-0 bg-transparent p-0 text-left font-semibold text-ink after:absolute after:inset-0 after:rounded-card after:content-['']", FOCUS_RING)}
              onClick={() => void openGarden(live, grown.tendy.id)}
            >
              {grown.who.name}
            </button>
          </h4>
          <RoleChip role={grown.who.role} palette={grown.who.palette} />
        </div>
      </div>
      <p className="m-0 text-meta text-muted">{grown.status}</p>
      {lower ? (
        <div className="flex min-w-0 flex-col items-start gap-0.5 border-t border-line pt-2">
          {grown.needs.slice(0, SHOWN_NEEDS).map((ask) => (
            <NeedLine key={ask.key} ask={ask} live={live} />
          ))}
          {more > 0 ? <p className="m-0 px-0 py-1 text-meta text-muted">and {more} more inside</p> : null}
          {ties}
        </div>
      ) : null}
    </article>
  )
}

export const DrawnPlot = drawn(Plot, ({ props, held }) => (
  <Reading find={(live) => grownOf(live, props.tendy)} missing={noGarden(props.tendy)}>
    {(grown, live) => <Grows grown={grown} live={live} ties={held(props.children)} />}
  </Reading>
))
