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
    readonly expanded?: boolean
    readonly hasPopup?: "menu"
    readonly onClick: () => void
    readonly children: React.ReactNode
  }
>(function IconActionButton(
  { label, title, large, className, disabled, expanded, hasPopup, onClick, children },
  ref,
) {
  return (
    <button
      ref={ref}
      className={`icon-action${large ? " icon-action--lg" : ""}${
        className === undefined ? "" : ` ${className}`
      }`}
      type="button"
      aria-label={label}
      title={title ?? label}
      aria-expanded={expanded}
      aria-haspopup={hasPopup}
      disabled={disabled}
      onClick={onClick}
      onPointerDown={(event) => event.stopPropagation()}
    >
      {children}
    </button>
  )
})
