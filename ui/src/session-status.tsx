/** The compact status mark shared by cards, title bars, and phone rows. */
export function SessionStatusGlyph({
  status,
}: {
  readonly status: "running" | "settled"
}) {
  return (
    <span
      className={`session-card__liveness session-card__liveness--${status}`}
      aria-label={status}
      title={status}
    />
  )
}
