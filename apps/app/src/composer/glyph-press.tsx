import { cx, Icon, type IconName } from "../kit/icons"
import { FOCUS_RING } from "../kit/primitives"
import { Tip } from "../kit/tip"

export type Look = "quiet" | "filled" | "title bar"

const ROUND = "size-[26px] rounded-full touch:size-11"

const LOOKS: Readonly<Record<Look, string>> = {
  quiet: cx(ROUND, "min-w-6 shrink-[10000] bg-transparent text-muted hover:bg-hover hover:text-ink"),
  filled: cx(ROUND, "flex-none bg-ink text-paper"),
  "title bar": "size-7 flex-none rounded-press bg-transparent text-muted hover:bg-hover hover:text-ink aria-disabled:hover:bg-transparent aria-disabled:hover:text-muted touch:size-11",
}

const GLYPH_SIZE: Readonly<Record<Look, number>> = { quiet: 14, filled: 14, "title bar": 16 }

export const withKey = (words: string, printed: string | null): string => (printed === null ? words : `${words} (${printed})`)

export function GlyphPress({ glyph, words, look, disabled, onPress }: { readonly glyph: IconName; readonly words: string; readonly look: Look; readonly disabled: boolean; readonly onPress: () => void }) {
  return (
    <Tip text={words}>
      <button
        type="button"
        aria-label={words}
        aria-disabled={disabled}
        className={cx("inline-flex cursor-pointer items-center justify-center border-0 aria-disabled:cursor-default aria-disabled:opacity-40", LOOKS[look], FOCUS_RING)}
        onClick={() => {
          if (!disabled) onPress()
        }}
      >
        <Icon name={glyph} size={GLYPH_SIZE[look]} />
      </button>
    </Tip>
  )
}
