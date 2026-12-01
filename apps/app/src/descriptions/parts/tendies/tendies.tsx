import { Tendies } from "../../../../../../packages/kit/src/parts/tendies/tendies"
import { faceOf, type FaceState } from "../../../../../../packages/view/src/index"
import { Reading, type Live } from "../../live"
import { drawn } from "../drawing"
import { Card } from "../../card"
import { grownOf, Grows, type Grown } from "../plot/plot"
import { growingIn } from "../plots/plots"

const COLUMNS: readonly { readonly state: FaceState; readonly name: string }[] = [
  { state: "needs", name: "Needs you" },
  { state: "working", name: "Working" },
  { state: "idle", name: "Idle" },
]

const WORDS = { away: "The garden in view is not here." } as const

const stateOf = (grown: Grown): FaceState => (grown.needs.some((need) => need.on === "you") ? "needs" : faceOf(grown.tendy.state).state)

function Kanban({ name, live }: { readonly name: string; readonly live: Live }) {
  const grown = growingIn(live, live.here).flatMap((tendy) => grownOf(live, tendy.id) ?? [])
  const columns = COLUMNS.map((column) => ({ ...column, held: grown.filter((one) => stateOf(one) === column.state) })).filter((column) => column.held.length > 0)
  if (columns.length === 0) return null
  return (
    <Card tendy={live.here} about={{ kind: "part", name }} name={name} proposals={[]} as="section" look="@container/tendies flex min-w-0 flex-col gap-2.5" marks={{ "aria-label": name, "data-tendies": "" }}>
      <h3 className="m-0 text-pane-title font-semibold text-ink">{name}</h3>
      <div className="flex min-w-0 flex-col gap-3">
          {columns.map((column) => (
            <section key={column.state} data-column={column.state} aria-label={column.name} className="flex min-w-0 flex-col gap-2 rounded-card bg-paper-deep p-2.5">
              <h4 className="m-0 flex items-center gap-2 text-row-title font-semibold text-ink">
                {column.name}
                <span className="font-mono text-fact font-normal text-muted">{column.held.length}</span>
              </h4>
              <div className="grid min-w-0 gap-3 grid-cols-[repeat(auto-fill,minmax(min(var(--container-plot),100%),1fr))] items-start">
                {column.held.map((one) => (
                  <Grows key={one.tendy.id} grown={one} live={live} ties={null} as="card" needs="boxes" column={column.name} />
                ))}
              </div>
            </section>
          ))}
      </div>
    </Card>
  )
}

export const DrawnTendies = drawn(Tendies, ({ props }) => (
  <Reading find={(live) => live} missing={{ words: WORDS.away, id: null }}>
    {(live) => <Kanban name={props.name} live={live} />}
  </Reading>
))
