import { cx, Icon } from "../kit/icons"
import { FOCUS_RING, IconButton, pressClass } from "../kit/primitives"
import { sendsOnEnter } from "./keys"

export type Unbuilt = "attach" | "model" | "pin" | "stop"

export type ComposerProps = {
  readonly placeholder: string
  readonly draft: string
  readonly onDraft: (draft: string) => void
  readonly working: boolean
  readonly refusal: string | null
  readonly onSend: () => void
  readonly onUnbuilt: (control: Unbuilt) => void
}

function ModelPress({ onPress }: { readonly onPress: () => void }) {
  return (
    <div className="relative flex min-w-0 shrink-0 items-center" data-provider-control="">
      <button
        type="button"
        aria-label="Provider and model: choose model"
        title="Choose model"
        className={cx("flex h-6 min-w-0 max-w-[200px] cursor-pointer items-center gap-1 rounded-press border-0 bg-transparent px-[6px] text-meta text-muted hover:bg-hover", FOCUS_RING)}
        onClick={onPress}
      >
        <span className="truncate text-ui text-ink">Model</span>
        <Icon name="chevron_d" size={10} />
      </button>
    </div>
  )
}

function PinPress({ onPress }: { readonly onPress: () => void }) {
  return (
    <div className="flex shrink-0 items-center gap-2 text-meta" data-pin-control="">
      <button type="button" aria-label="Pin to a ladder" className={pressClass("ghost")} onClick={onPress}>
        <Icon name="pin" size={14} />
        Pin
      </button>
    </div>
  )
}

export function Composer({ placeholder, draft, onDraft, working, refusal, onSend, onUnbuilt }: ComposerProps) {
  const stops = working && draft.trim() === ""
  return (
    <div className="relative mt-auto pb-[6px] pt-2" data-composer="">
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
          <ModelPress onPress={() => onUnbuilt("model")} />
          <PinPress onPress={() => onUnbuilt("pin")} />
          <span className="flex-1" />
          <button
            type="button"
            aria-label={stops ? "Stop" : "Send"}
            className={cx("inline-flex size-[26px] cursor-pointer items-center justify-center rounded-full border-0 text-paper", stops ? "bg-red" : "bg-ink", FOCUS_RING)}
            onClick={stops ? () => onUnbuilt("stop") : onSend}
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
