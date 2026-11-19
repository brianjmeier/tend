import { Radio } from "@base-ui/react/radio"
import { RadioGroup } from "@base-ui/react/radio-group"
import { useState } from "react"

import type { Client } from "../../../packages/client/src/index"
import type { HomePlace } from "../../../packages/view/src/fill"
import { LastHeard } from "./kit/heard"
import { cx, Icon } from "./kit/icons"
import { FOCUS_RING, pressClass } from "./kit/primitives"
import { noticeOf } from "./outcome"

type Pressed = { readonly kind: "ready" } | { readonly kind: "starting" } | { readonly kind: "refused"; readonly why: string }

const QUESTION = "Where should Home run?"

const startWords = (place: HomePlace): string => (place.kind === "here" ? "Start Home here" : `Start Home on ${place.machine}`)

function Heard({ place }: { readonly place: HomePlace }) {
  if (place.kind === "connected") return <span className="flex-none text-meta text-muted">connected</span>
  if (place.kind === "notConnected") return <LastHeard words={place.heard} className="" />
  return null
}

export function FirstPage({ client, places }: { readonly client: Client; readonly places: readonly HomePlace[] }) {
  const [machine, setMachine] = useState(places[0]!.machine)
  const [pressed, setPressed] = useState<Pressed>({ kind: "ready" })
  const chosen = places.find((one) => one.machine === machine) ?? places[0]!
  const start = async (): Promise<void> => {
    setPressed({ kind: "starting" })
    const why = noticeOf(await client.call("tendies.startHome", { machine: chosen.machine }))
    setPressed(why === null ? { kind: "ready" } : { kind: "refused", why })
  }
  return (
    <div className="flex h-dvh items-center justify-center bg-paper text-ink" data-app="" data-first-page="">
      <section aria-labelledby="first-page-question" className="flex w-full max-w-[420px] flex-col gap-4 px-6">
        <h1 id="first-page-question" className="m-0 text-pane-title font-semibold">
          {QUESTION}
        </h1>
        <RadioGroup
          value={chosen.machine}
          onValueChange={(next) => {
            setMachine(next as string)
            setPressed({ kind: "ready" })
          }}
          aria-labelledby="first-page-question"
          className="flex flex-col overflow-hidden rounded-card border border-line bg-card"
        >
          {places.map((place) => (
            <Radio.Root
              key={place.machine}
              value={place.machine}
              aria-label={place.label}
              className={cx(
                "flex h-10 w-full cursor-pointer items-center gap-[10px] border-0 border-b border-line px-3 text-left text-ui text-ink last:border-b-0",
                "bg-transparent hover:bg-hover data-checked:bg-selected",
                FOCUS_RING,
              )}
            >
              <span className="flex text-muted" aria-hidden="true">
                <Icon name="machine" size={14} />
              </span>
              <span className="min-w-0 flex-1 truncate">{place.label}</span>
              <Heard place={place} />
              <span className="flex w-[14px] text-ink" aria-hidden="true">
                {chosen.machine === place.machine ? <Icon name="check" size={14} /> : null}
              </span>
            </Radio.Root>
          ))}
        </RadioGroup>
        <div className="flex flex-col items-start gap-2">
          <button type="button" className={pressClass("primary")} disabled={pressed.kind === "starting"} onClick={() => void start()}>
            <Icon name="leaf" size={14} />
            {startWords(chosen)}
          </button>
          {pressed.kind === "refused" ? (
            <p role="alert" className="m-0 text-meta text-red">
              {pressed.why}
            </p>
          ) : null}
        </div>
      </section>
    </div>
  )
}
