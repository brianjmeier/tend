import { Machines } from "../../../../../../packages/kit/src/parts/machines/machines"
import type { MachineEntry } from "../../../../../../packages/protocol/src/index"
import { tendiesWords } from "../../../../../../packages/view/src/fill"
import { isListed } from "../../../../../../packages/view/src/index"
import { heardWords, machineWords } from "../../../../../../packages/view/src/machines"
import { cx, Icon } from "../../../kit/icons"
import { Reading, type Live } from "../../live"
import { BadgeChip } from "../badge/badge"
import { CardFace } from "../card/card"
import { drawn } from "../drawing"

const inReach = (entry: MachineEntry): boolean => entry.kind !== "notConnected"

const named = (live: Live, entries: readonly MachineEntry[]): string => entries.map((entry) => machineWords(entry.machine)).join(" and ")

const lineOf = (live: Live): string => {
  const up = live.data.machines.filter(inReach)
  const out = live.data.machines.filter((entry) => !inReach(entry))
  return [up.length > 0 ? `${named(live, up)} in reach` : "", out.length > 0 ? `${named(live, out)} out of reach` : ""].filter((words) => words !== "").join(" · ")
}

const factsOf = (live: Live, entry: MachineEntry): string =>
  [tendiesWords(live.data.tendies.filter((tendy) => tendy.machine === entry.machine && isListed(tendy)).length), heardWords(live.data, entry.machine, live.now) ?? ""].filter((words) => words !== "").join(" · ")

function Line({ live }: { readonly live: Live }) {
  return (
    <p className="m-0 flex min-w-0 items-center gap-2 text-meta text-muted">
      <span className="flex-none text-faint">
        <Icon name="machine" size={14} />
      </span>
      <span className="min-w-0">{lineOf(live)}</span>
    </p>
  )
}

function List({ live }: { readonly live: Live }) {
  return (
    <CardFace stop={false}>
      <ul className="@container/machines m-0 flex w-full min-w-0 list-none flex-col p-0">
      {live.data.machines.map((entry) => (
        <li key={entry.machine} className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5 border-b border-line py-2 text-ui first:pt-0 last:border-b-0 last:pb-0">
          <span className="flex-none text-faint">
            <Icon name="machine" size={14} />
          </span>
          <b className={cx("min-w-[72px] font-semibold", inReach(entry) ? "text-ink" : "text-muted")}>{machineWords(entry.machine)}</b>
          {inReach(entry) ? <BadgeChip words="In reach" tone="good" /> : <BadgeChip words="Out of reach" tone="plain" />}
          <span className="min-w-0 basis-full text-meta text-muted @min-[420px]/machines:ml-auto @min-[420px]/machines:basis-auto @min-[420px]/machines:text-right">{factsOf(live, entry)}</span>
        </li>
      ))}
      </ul>
    </CardFace>
  )
}

export const DrawnMachines = drawn(Machines, ({ props }) => (
  <Reading find={(live) => (live.data.machines.length > 0 ? live : null)} missing={{ words: "No machine is known yet.", id: null }}>
    {(live) => (props.as === "line" ? <Line live={live} /> : <List live={live} />)}
  </Reading>
))
