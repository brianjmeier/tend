import { lanesOf, Lanes, type Step } from "../../../../../../packages/kit/src/parts/lanes/lanes"
import { cx, Icon } from "../../../kit/icons"
import { Card } from "../../card"
import { useLive } from "../../live"
import { TONE_BOX } from "../badge/badge"
import { drawn } from "../drawing"

function StepShown({ lanes, step }: { readonly lanes: string; readonly step: Step }) {
  const live = useLive()
  const name = `${step.title} in ${lanes}`
  return (
    <li data-tone={step.tone} data-follows={step.follows ? "" : undefined} className="flex min-w-0 flex-col items-center gap-1 @min-[36rem]/lanes:flex-row @min-[36rem]/lanes:items-stretch">
      {step.follows ? (
        <span data-arrow="" aria-hidden="true" className="flex shrink-0 items-center text-muted">
          <span className="@min-[36rem]/lanes:hidden">
            <Icon name="down" size={14} />
          </span>
          <span className="hidden @min-[36rem]/lanes:inline">
            <Icon name="right" size={14} />
          </span>
        </span>
      ) : null}
      <Card tendy={live.here} about={{ kind: "part", name }} name={name} proposals={[]} as="div" look={cx("flex w-full min-w-0 flex-col gap-0.5 rounded-card border px-2.5 py-2 @min-[36rem]/lanes:w-44", TONE_BOX[step.tone])} marks={{}}>
        <h4 className="m-0 text-row-title font-semibold text-ink [overflow-wrap:anywhere]">{step.title}</h4>
        {step.line === "" ? null : <p className="m-0 text-meta text-muted [overflow-wrap:anywhere]">{step.line}</p>}
        {step.waits.map((waits) => (
          <p key={waits.title} data-waits="" className="m-0 text-fact text-muted [overflow-wrap:anywhere]">
            After {waits.title}, in {waits.lane}
          </p>
        ))}
      </Card>
    </li>
  )
}

export const DrawnLanes = drawn(Lanes, ({ props }) => {
  const lanes = lanesOf(props.lanes)
  if (lanes.kind === "wrong") return null
  return (
    <section data-lanes="" className="@container/lanes flex w-full min-w-0 flex-col gap-3">
      <h3 className="m-0 text-pane-title font-semibold text-ink">{props.name}</h3>
      {lanes.value.map((lane) => (
        <div key={lane.name} className="flex min-w-0 flex-col gap-1.5 @min-[36rem]/lanes:flex-row @min-[36rem]/lanes:items-start @min-[36rem]/lanes:gap-3">
          <p className="m-0 text-row-title font-semibold text-ink @min-[36rem]/lanes:w-24 @min-[36rem]/lanes:shrink-0 @min-[36rem]/lanes:pt-2 [overflow-wrap:anywhere]">{lane.name}</p>
          <ol aria-label={lane.name} className="m-0 flex min-w-0 list-none flex-col items-stretch gap-1 p-0 @min-[36rem]/lanes:flex-row @min-[36rem]/lanes:flex-wrap @min-[36rem]/lanes:gap-x-1.5 @min-[36rem]/lanes:gap-y-2">
            {lane.steps.map((step) => (
              <StepShown key={step.title} lanes={props.name} step={step} />
            ))}
          </ol>
        </div>
      ))}
    </section>
  )
})
