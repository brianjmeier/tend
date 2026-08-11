import { useState } from "react"
import {
  EmptyState,
  SessionList,
  type RegionProps,
} from "tend/ui"

export default function ShellsView({
  sessions,
  dispatch,
}: RegionProps) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string>()

  return (
    <div className="artifact-stack">
      <button
        className="artifact-action"
        type="button"
        disabled={pending}
        aria-busy={pending || undefined}
        onClick={() => {
          setPending(true)
          setError(undefined)
          void dispatch("open-shell", {}).then(
            () => setPending(false),
            (failure) => {
              setPending(false)
              setError(
                failure instanceof Error ? failure.message : String(failure),
              )
            },
          )
        }}
      >
        Open shell
      </button>
      {error === undefined ? null : <p role="alert">{error}</p>}
      {sessions.length === 0 ? (
        <EmptyState>No shell sessions.</EmptyState>
      ) : (
        <SessionList />
      )}
    </div>
  )
}
