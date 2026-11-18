import type { ReactNode } from "react"

import { PROGRAMS_OWN_CHOICE } from "../../../../packages/protocol/src/index"
import { cx, Icon } from "../kit/icons"
import { FOCUS_RING, IconButton } from "../kit/primitives"
import { sendsOnEnter } from "./keys"
import { shortModel } from "./names"

export type Unbuilt = "attach"

export type Route = { readonly program: string; readonly model: string | null; readonly effort: string | null }

export type Stop = { readonly kind: "none" } | { readonly kind: "stopping" } | { readonly kind: "stillStopping" }

const STOP_WORD: Readonly<Record<Exclude<Stop["kind"], "none">, string>> = { stopping: "Stopping…", stillStopping: "Still stopping…" }

export type ComposerProps = {
  readonly placeholder: string
  readonly draft: string
  readonly onDraft: (draft: string) => void
  readonly working: boolean
  readonly refusal: string | null
  readonly route: Route | null
  readonly onRoute: () => void
  readonly picker: ReactNode
  readonly routeRefusal: string | null
  readonly stop: Stop
  readonly onSend: () => void
  readonly onStop: () => void
  readonly onUnbuilt: (control: Unbuilt) => void
}

const NO_ROUTE = "Choose a program"

export const routeWords = (route: Route | null): string => {
  if (route === null) return NO_ROUTE
  const model = route.model === null ? PROGRAMS_OWN_CHOICE : shortModel(route.model)
  return [route.program, model, ...(route.effort === null ? [] : [route.effort])].join(" · ")
}

function RoutePress({ route, open, onPress }: { readonly route: Route | null; readonly open: boolean; readonly onPress: () => void }) {
  const words = routeWords(route)
  return (
    <button
      type="button"
      aria-label={`Runs on: ${words}`}
      aria-haspopup="dialog"
      aria-expanded={open}
      title={words}
      data-route-press=""
      className={cx("flex h-6 min-w-0 max-w-[320px] cursor-pointer items-center gap-1 rounded-press border-0 px-[6px] text-ui text-ink", open ? "bg-selected" : "bg-transparent hover:bg-hover", FOCUS_RING)}
      onClick={onPress}
    >
      <span className="truncate">{words}</span>
      <Icon name="chevron_d" size={10} />
    </button>
  )
}

export function Composer({ placeholder, draft, onDraft, working, refusal, route, onRoute, picker, routeRefusal, stop, onSend, onStop, onUnbuilt }: ComposerProps) {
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
          <RoutePress route={route} open={picker !== null} onPress={onRoute} />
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
      {picker}
      {routeRefusal === null ? null : (
        <p role="alert" data-route-refusal="" className="m-0 whitespace-pre-line px-[6px] pt-[5px] text-meta text-red">
          {routeRefusal}
        </p>
      )}
      {refusal === null ? null : (
        <p role="alert" className="m-0 whitespace-pre-line px-[6px] pt-[5px] text-meta text-red">
          Not delivered: {refusal}
        </p>
      )}
      <div className="relative flex items-center gap-[10px] px-[6px] pt-[5px] font-mono text-[10.5px] text-faint" data-print-line="" />
    </div>
  )
}
