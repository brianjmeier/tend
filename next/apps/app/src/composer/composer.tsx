import type { ReactNode } from "react"

import { PROGRAMS_OWN_CHOICE } from "../../../../packages/protocol/src/index"
import { cx, Icon } from "../kit/icons"
import { FOCUS_RING, IconButton } from "../kit/primitives"
import { sendsOnEnter } from "./keys"
import { shortModel } from "./names"

export type Unbuilt = "attach" | "model"

export type Route = { readonly model: string | null; readonly effort: string | null }

export type Stop = { readonly kind: "none" } | { readonly kind: "stopping" } | { readonly kind: "stillStopping" }

const STOP_WORD: Readonly<Record<Exclude<Stop["kind"], "none">, string>> = { stopping: "Stopping…", stillStopping: "Still stopping…" }

export type ComposerProps = {
  readonly placeholder: string
  readonly draft: string
  readonly onDraft: (draft: string) => void
  readonly working: boolean
  readonly refusal: string | null
  readonly route: Route | null
  readonly pin: ReactNode
  readonly stop: Stop
  readonly onSend: () => void
  readonly onStop: () => void
  readonly onUnbuilt: (control: Unbuilt) => void
}

const modelNamed = (route: Route | null): string | null => {
  if (route === null) return null
  return route.model === null ? PROGRAMS_OWN_CHOICE : shortModel(route.model)
}

function ModelPress({ named, onPress }: { readonly named: string | null; readonly onPress: () => void }) {
  return (
    <div className="relative flex min-w-0 shrink-0 items-center" data-provider-control="">
      <button
        type="button"
        aria-label={`Provider and model: ${named ?? "choose model"}`}
        title={named ?? "Choose model"}
        className={cx("flex h-6 min-w-0 max-w-[200px] cursor-pointer items-center gap-1 rounded-press border-0 bg-transparent px-[6px] text-meta text-muted hover:bg-hover", FOCUS_RING)}
        onClick={onPress}
      >
        <span className="truncate text-ui text-ink">{named ?? "Model"}</span>
        <Icon name="chevron_d" size={10} />
      </button>
    </div>
  )
}

function EffortFact({ effort }: { readonly effort: string }) {
  return (
    <span className="inline-flex h-6 items-center whitespace-nowrap rounded-press px-2 text-ui font-medium text-muted" title="Effort" data-level-fact="">
      {effort}
    </span>
  )
}

export function Composer({ placeholder, draft, onDraft, working, refusal, route, pin, stop, onSend, onStop, onUnbuilt }: ComposerProps) {
  const stops = working && draft.trim() === ""
  const stopLabel = stop.kind === "none" ? "Stop" : STOP_WORD[stop.kind]
  return (
    <div className="relative mt-auto pb-[6px] pt-2" data-composer="">
      {stop.kind === "none" ? null : (
        <p role="status" className="m-0 px-3 text-meta text-muted">
          {STOP_WORD[stop.kind]}
        </p>
      )}
      <div className="border-t border-line">
        <textarea
          aria-label="Message"
          rows={1}
          placeholder={placeholder}
          value={draft}
          onChange={(event) => onDraft(event.target.value)}
          onKeyDown={(event) => {
            if (!sendsOnEnter({ key: event.key, shiftKey: event.shiftKey, composing: event.nativeEvent.isComposing })) return
            event.preventDefault()
            onSend()
          }}
          className="block max-h-[40vh] w-full resize-none border-0 bg-transparent px-3 pb-[2px] pt-[10px] font-sans text-prose leading-[1.4] text-ink outline-none field-sizing-content placeholder:text-faint"
        />
        <div className="flex items-center gap-[2px] px-[6px] pb-[6px] pt-1">
          <IconButton name="paperclip" label="Attach" size={14} box={28} className="" onClick={() => onUnbuilt("attach")} />
          <ModelPress named={modelNamed(route)} onPress={() => onUnbuilt("model")} />
          {route === null || route.effort === null ? null : <EffortFact effort={route.effort} />}
          {pin}
          <span className="flex-1" />
          <button
            type="button"
            aria-label={stops ? stopLabel : "Send"}
            className={cx("inline-flex size-[26px] cursor-pointer items-center justify-center rounded-full border-0 text-paper", stops ? "bg-red" : "bg-ink", FOCUS_RING)}
            onClick={stops ? onStop : onSend}
          >
            <Icon name={stops ? "square" : "send"} size={13} />
          </button>
        </div>
      </div>
      {refusal === null ? null : (
        <p role="alert" className="m-0 whitespace-pre-line px-[6px] pt-[5px] text-meta text-red">
          Not delivered: {refusal}
        </p>
      )}
      <div className="relative flex items-center gap-[10px] px-[6px] pt-[5px] font-mono text-[10.5px] text-faint" data-print-line="" />
    </div>
  )
}
