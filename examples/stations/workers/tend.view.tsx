export { presentWorkers as present } from "@ui/delegated-presentation"
import { useState } from "react"
import { EmptyState, IntakeField, IntakeText, Plate, RegionIntake, useStationView, type IntakePrefill, type RegionProps } from "tend/kit"
import { nestLive, SessionRows } from "@ui/session-rows"

import type { WorkerCard } from "./types"

/**
 * Workers file under their project's plate — the project is a place the
 * worker sits, not a chip it wears; when no worker names a project, the
 * plain list stands (a lone "No project" plate would just be noise).
 *
 * A live child rides under its supervisor as 'N inside' (ledger 119 a /
 * 280) — it is no row of its own here, and no plate counts it; a returned
 * one has left the tree and files under its own project.
 */
export default function WorkersView({ sessions, stage, dispatch }: RegionProps<unknown, WorkerCard>) {
  return (
    <>
      <WorkerIntake dispatch={dispatch} />
      <Roster sessions={sessions} stage={stage} />
    </>
  )
}

/**
 * The page's + (and Delegate… from a whiteboard shape, WB-01): one goal,
 * answered by the station's `delegate` action. The shape the shell named
 * rides along as the spawn's link and is shown so the person knows where
 * the card will stand; it belongs to that request alone. A refusal — the
 * daemon's own words when the shape cannot take the card — prints in the
 * card, the drawing untouched.
 */
function WorkerIntake({ dispatch }: { readonly dispatch: RegionProps["dispatch"] }) {
  const [goal, setGoal] = useState("")
  const [link, setLink] = useState<IntakePrefill["link"]>()
  return (
    <RegionIntake
      label="New worker"
      title="Start a worker"
      submitLabel="Start"
      canSubmit={goal.trim().length > 0}
      onSubmit={() =>
        dispatch("delegate", { goal: goal.trim(), ...(link === undefined ? {} : { link }) }).then((answer) => {
          setGoal("")
          setLink(undefined)
          return answer
        })
      }
      onRequest={(prefill) => {
        setGoal(prefill?.prompt ?? "")
        setLink(prefill?.link)
      }}
    >
      <IntakeField label="Goal">
        <IntakeText value={goal} placeholder="What this worker should do…" autoFocus onInput={setGoal} />
      </IntakeField>
      {link === undefined ? null : (
        <p className="m-0 text-meta text-muted" data-intake-link={link.shape}>
          Its card will stand on shape “{link.shape}” of the “{link.board}” board.
        </p>
      )}
    </RegionIntake>
  )
}

function Roster({ sessions, stage }: Pick<RegionProps<unknown, WorkerCard>, "sessions" | "stage">) {
  const { top, inside } = nestLive(sessions, useStationView().presentation?.relatedSessions)
  if (sessions.length === 0) return <EmptyState icon="users">No assigned tickets</EmptyState>
  const projects = [...new Set(top.map((session) => session.card.station?.project).filter((project): project is string => project !== undefined))]
  if (projects.length === 0) {
    return (
      <div className="px-2 pb-2 pt-1">
        <SessionRows sessions={top} inside={inside} stage={stage} />
      </div>
    )
  }
  const groups = [...projects.map((project) => [project, top.filter((session) => session.card.station?.project === project)] as const), ["No project", top.filter((session) => session.card.station?.project === undefined)] as const].filter(([, rows]) => rows.length > 0)
  return (
    <div className="px-2 pb-2 pt-1">
      {groups.map(([label, rows]) => (
        <div key={label} data-plate={label}>
          <Plate label={label} count={rows.length} />
          <SessionRows sessions={rows} inside={inside} stage={stage} />
        </div>
      ))}
    </div>
  )
}
