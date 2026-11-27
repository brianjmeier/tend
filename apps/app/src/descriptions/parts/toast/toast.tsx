
import { Toast } from "../../../../../../packages/kit/src/parts/toast/toast"
import { cx } from "../../../kit/icons"
import { RETURNS_WHEN_LOST, useOpener, useReturnsFocus } from "../../../kit/use-overlay-focus"
import { drawn, type Pressing, type PropsOf } from "../drawing"
import { PressButton } from "../press/press"
import { usePlace } from "../../place"

function Toasted({ said, glyph, press }: Pick<PropsOf<typeof Toast>, "said" | "glyph"> & { readonly press: Pressing<typeof Toast.props> }) {
  const { toast } = usePlace()
  useReturnsFocus(useOpener(), RETURNS_WHEN_LOST)
  const close = press("closes")
  return (
    <div
      aria-live="polite"
      data-toast={toast.at}
      className={cx(
        "flex min-w-0 max-w-full flex-wrap items-center gap-x-3 gap-y-1.5 rounded-menu bg-toast py-1.5 pl-3.5 pr-1.5 text-toast-ink shadow-pop",
        toast.placed,
      )}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return
        event.stopPropagation()
        close.act()
      }}
    >
      <span className="min-w-0 text-ui font-medium [overflow-wrap:anywhere]">{said}</span>
      <span className="flex min-w-0 max-w-full flex-wrap items-center gap-1">
        <PressButton look="toast" glyph={glyph} tells={press("does")} />
        <PressButton look="toast-quiet" glyph="x" tells={close} />
      </span>
    </div>
  )
}

export const DrawnToast = drawn(Toast, ({ props, press }) => <Toasted said={props.said} glyph={props.glyph} press={press} />)
