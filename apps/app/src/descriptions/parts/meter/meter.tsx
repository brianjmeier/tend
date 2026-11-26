import { Meter } from "../../../../../../packages/kit/src/parts/meter/meter"
import { drawn } from "../drawing"

export const DrawnMeter = drawn(Meter, ({ props }) => {
  const done = Math.min(props.done, props.of)
  return (
    <div className="flex min-w-0 items-center gap-2 text-meta text-muted tabular-nums">
      <span role="progressbar" aria-label={props.words} aria-valuemin={0} aria-valuemax={props.of} aria-valuenow={done} className="h-1 w-14 flex-none overflow-hidden rounded-full bg-line">
        <span className="block h-full rounded-full bg-green" style={{ width: `${(done / props.of) * 100}%` }} />
      </span>
      <span className="min-w-0">{props.words}</span>
    </div>
  )
})
