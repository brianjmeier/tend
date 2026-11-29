import { cx, Icon, type IconName } from "../kit/icons"
import { FOCUS_RING } from "../kit/primitives"
import { Tip } from "../kit/tip"

export type Look = "quiet" | "filled" | "on"

const LOOKS: Readonly<Record<Look, string>> = {
  quiet: "bg-transparent text-muted hover:bg-hover hover:text-ink",
  filled: "bg-ink text-paper",
  on: "bg-selected text-ink",
}

export const withKey = (words: string, printed: string | null): string => (printed === null ? words : `${words} (${printed})`)

export function GlyphPress({ glyph, words, look, disabled, onPress }: { readonly glyph: IconName; readonly words: string; readonly look: Look; readonly disabled: boolean; readonly onPress: () => void }) {
  return (
    <Tip text={words}>
      <button
        type="button"
        aria-label={words}
        aria-disabled={disabled}
        className={cx("inline-flex size-[26px] flex-none cursor-pointer items-center justify-center rounded-full border-0 aria-disabled:cursor-default aria-disabled:opacity-40 touch:size-11", LOOKS[look], FOCUS_RING)}
        onClick={() => {
          if (!disabled) onPress()
        }}
      >
        <Icon name={glyph} size={14} />
      </button>
    </Tip>
  )
}
