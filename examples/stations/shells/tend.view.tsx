import { EmptyState, Press, Refusal, RegionActions, useControls, type RegionProps } from "tend/kit"
import { SessionRows } from "@ui/session-rows"

/** One verb in the page's header — Open shell — and the shells as rows. */
export default function ShellsView({ sessions, dispatch, stage }: RegionProps) {
  const controls = useControls(dispatch)
  const open = controls.state("open-shell")
  return (
    <>
      <RegionActions>
        <Press kind="primary" size="sm" icon="plus" busy={open.busy === true} disabled={open.busy === true} onClick={() => controls.run("open-shell", "open-shell", {})}>
          Open shell
        </Press>
      </RegionActions>
      {sessions.length === 0 ? (
        <EmptyState icon="terminal">No shell sessions</EmptyState>
      ) : (
        <div className="px-2 pb-2 pt-1">
          <SessionRows sessions={sessions} stage={stage} />
        </div>
      )}
      <Refusal text={open.failure} />
    </>
  )
}
