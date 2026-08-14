import { forwardRef } from "react"

/**
 * The shared quiet icon control for session-card actions and session-window
 * chrome (pass `large`). Styles live in `.icon-action` (styles.css).
 */
export const IconActionButton = forwardRef<
  HTMLButtonElement,
  {
    readonly label: string
    readonly title?: string
    readonly large?: boolean
    readonly className?: string
    readonly disabled?: boolean
    /** A dispatch in flight: the content yields to a turning ring and the
     *  control disables itself until the answer lands. */
    readonly busy?: boolean
    readonly expanded?: boolean
    readonly hasPopup?: "menu" | "dialog"
    readonly onClick: () => void
    readonly children: React.ReactNode
  }
>(function IconActionButton(
  { label, title, large, className, disabled, busy, expanded, hasPopup, onClick, children },
  ref,
) {
  return (
    <button
      ref={ref}
      className={`icon-action${large ? " icon-action--lg" : ""}${
        busy === true ? " icon-action--busy" : ""
      }${className === undefined ? "" : ` ${className}`}`}
      type="button"
      aria-label={label}
      title={title ?? label}
      aria-busy={busy || undefined}
      aria-expanded={expanded}
      aria-haspopup={hasPopup}
      disabled={disabled === true || busy === true}
      onClick={onClick}
      onPointerDown={(event) => event.stopPropagation()}
    >
      {children}
    </button>
  )
})
