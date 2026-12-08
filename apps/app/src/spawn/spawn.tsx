import { useRef, useState } from "react"

import type { Picked, RoleId } from "../../../../packages/protocol/src/index"
import type { Choice, Offered, RoleOn } from "../../../../packages/view/src/index"
import { repositoryName, repositoryNeeded, type SpawnRepository } from "../../../../packages/view/src/repository"
import { cx } from "../kit/icons"
import { Intake, IntakeChoice, type Submits, IntakeField, IntakeLine, IntakeOneLine, IntakeText } from "../kit/intake"
import { ALWAYS_RETURNS_FOCUS, useOverlayFocus } from "../kit/use-overlay-focus"
import { FOCUS_RING, LABELLED_PRESS, Press } from "../kit/primitives"
import { ChosenRoute, fromPress, NOT_STARTED, OPENS_ON_ROUTE, pickedWords, RoutePicker, type PickerHost, type Picks, type RouteChoice } from "../kit/route-picker"
import type { Notice } from "../kit/refusal"
import { kindIn } from "../kit/program-mark"
import { FolderPicker, type FoldersOn } from "../kit/folder-picker"
import { useRoutePicks, type ReadPicks } from "./use-route-picks"

export type Draft = { readonly role: RoleId | null; readonly machine: string; readonly name: string; readonly brief: string; readonly given: string; readonly choice: RouteChoice | null }

export type Unstarted = { readonly draft: Draft; readonly notice: Notice }

export type { ReadPicks } from "./use-route-picks"

const PICKER_TITLE = "What the new Tendy runs on"

const choiceWords = (choice: RouteChoice | null, picks: Picks): string => {
  if (picks.kind === "reading") return "Reading…"
  if (choice === null) return "Choose a program"
  if (choice.kind === "picked") return pickedWords(choice.picked, picks.kind === "read" ? picks.pickable.entries : [])
  return choice.kind === "garden" ? "The garden's fallbacks" : choice.ladder
}

const choiceKind = (choice: RouteChoice | null, picks: Picks): string | null => (choice !== null && choice.kind === "picked" && picks.kind === "read" ? kindIn(picks.pickable.entries, choice.picked.program) : null)

const routeOf = (choice: RouteChoice | null): Picked | null => (choice !== null && choice.kind === "picked" ? choice.picked : null)

const listed = (missing: readonly string[]): string => (missing.length === 1 ? missing[0]! : `${missing.slice(0, -1).join(", ")} and ${missing.at(-1)}`)

const programsWait = (picks: Picks): string | null => {
  if (picks.kind === "reading") return "Start waits while the programs are read."
  if (picks.kind === "refused") return "Start waits: the programs could not be read."
  return picks.pickable.ladders.length === 0 && picks.pickable.entries.every((entry) => !entry.on) ? "Start waits: no program is on for this machine." : null
}

const startWaits = (programs: string | null, missing: readonly { readonly words: string; readonly is: boolean }[]): Submits => {
  if (programs !== null) return { kind: "waits", words: programs }
  const named = missing.filter((each) => each.is).map((each) => each.words)
  return named.length === 0 ? { kind: "ready" } : { kind: "waits", words: `Start waits for ${listed(named)}.` }
}

function RepositoryAsked({ asked, given, onChoose }: { readonly asked: Extract<SpawnRepository, { readonly kind: "asks" }>; readonly given: string; readonly onChoose: () => void }) {
  return (
    <div data-spawn-repository="asks" className="flex flex-col gap-1">
      <div className="flex min-w-0 items-center gap-2">
        {given === "" ? null : (
          <span className="flex min-w-0 items-baseline gap-2">
            <span data-repository-name="" className="flex-none text-meta font-medium text-ink">
              {repositoryName(given)}
            </span>
            <span title={given} className="min-w-0 truncate font-mono text-meta text-muted">
              {given}
            </span>
          </span>
        )}
        <Press kind="quiet" icon="folder" onClick={onChoose}>
          {given === "" ? "Choose a repository" : "Change"}
        </Press>
      </div>
      <span className="text-meta text-muted">{asked.words}</span>
    </div>
  )
}

export function SpawnTendyDialog({
  garden,
  rolesOf,
  machines,
  machine,
  unstarted,
  readPicks,
  host,
  repositoryOf,
  foldersOn,
  onSettings,
  onStart,
  onCancel,
}: {
  readonly garden: string
  readonly rolesOf: (machine: string) => Offered
  readonly machines: readonly Choice<string>[]
  readonly machine: string
  readonly unstarted: Unstarted | null
  readonly readPicks: ReadPicks
  readonly host: PickerHost
  readonly repositoryOf: (on: RoleOn) => SpawnRepository
  readonly foldersOn: (machine: string) => FoldersOn
  readonly onSettings: () => void
  readonly onStart: (role: RoleId, name: string | null, brief: string, machine: string, route: Picked | null, repository: string | null, draft: Draft) => void
  readonly onCancel: () => void
}) {
  const kept = unstarted?.draft ?? null
  const [chosen, setChosen] = useState<RoleId | null>(kept === null ? rolesOf(machine).first : kept.role)
  const [on, setOn] = useState(kept?.machine ?? machine)
  const roles = rolesOf(on).roles
  const role = roles.find((each) => each.value === chosen) ?? null
  const roleWords = role === null ? "Choose a role" : role.label
  const switchTo = (next: string) => {
    const offered = rolesOf(next)
    setOn(next)
    setGiven("")
    if (!offered.roles.some((each) => each.value === chosen)) setChosen(offered.first)
  }
  const place = machines.find((each) => each.value === on) ?? null
  const [name, setName] = useState(kept?.name ?? "")
  const [brief, setBrief] = useState(kept?.brief ?? "")
  const [picking, setPicking] = useState(false)
  const runsOnPress = useRef<HTMLButtonElement | null>(null)
  const [given, setGiven] = useState(kept?.given ?? "")
  const [choosing, setChoosing] = useState(false)
  const root = useRef<HTMLDivElement | null>(null)
  const trap = useOverlayFocus(root, "textarea", ALWAYS_RETURNS_FOCUS)
  const purpose = brief.trim()
  const asking = role?.value ?? null
  const { picks, choice, choose: setChoice } = useRoutePicks(readPicks, asking, on, kept?.choice ?? null)
  const repository: SpawnRepository = role === null ? { kind: "folder" } : repositoryOf({ machine: on, role: role.value })
  const submits = startWaits(role === null ? null : programsWait(picks), [
    { words: "a role", is: role === null },
    { words: "a program to run on", is: role !== null && choice === null },
    { words: "a repository", is: repositoryNeeded(repository, given) },
    { words: "what it is for", is: purpose === "" },
  ])
  const start = () => {
    if (role === null || submits.kind === "waits") return
    onStart(role.value, name.trim() === "" ? null : name, purpose, on, routeOf(choice), repository.kind === "asks" ? given.trim() : null, { role: role.value, machine: on, name, brief, given, choice })
  }
  const cancel = onCancel
  const words = choiceWords(choice, picks)
  return (
    <div
      ref={root}
      className="fixed inset-0 z-[var(--z-dialog)] grid place-items-center bg-scrim"
      onClick={cancel}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault()
          event.stopPropagation()
          cancel()
          return
        }
        trap(event)
      }}
    >
      <div onClick={(event) => event.stopPropagation()}>
        <Intake
          title={`Start a Tendy in ${garden}`}
          submitLabel="Start"
          submitIcon="plus"
          hint="start"
          submits={submits}
          notice={unstarted?.notice ?? null}
          onSubmit={start}
          foot={
            <Press kind="ghost" icon="x" onClick={cancel}>
              Cancel
            </Press>
          }
        >
          <IntakeLine label="Role">
            {roles.length === 0 ? (
              <span className="text-meta text-muted">No role can be given to a new Tendy.</span>
            ) : (
              <IntakeChoice value={roleWords} icon="users" options={roles} onChoose={setChosen} />
            )}
          </IntakeLine>
          {machines.length > 1 ? (
            <IntakeLine label="Machine">
              <IntakeChoice value={place === null ? on : place.label} icon="machine" options={machines} onChoose={switchTo} />
            </IntakeLine>
          ) : null}
          {role === null ? null : (
            <IntakeLine label="Runs on">
              <div className="relative">
                <button
                  ref={runsOnPress}
                  type="button"
                  aria-label={`Runs on: ${words}`}
                  aria-haspopup="dialog"
                  aria-expanded={picking}
                  disabled={picks.kind === "reading"}
                  className={cx(LABELLED_PRESS, "w-full max-w-full", picking && "bg-selected", FOCUS_RING)}
                  onClick={() => setPicking((was) => !was)}
                >
                  <ChosenRoute kind={choiceKind(choice, picks)} words={words} />
                </button>
                {picking ? (
                  <RoutePicker
                    title={PICKER_TITLE}
                    titleRow="drawn"
                    anchor={fromPress(runsOnPress)}
                    picks={picks}
                    chosen={choice}
                    ladders="garden"
                    opens={OPENS_ON_ROUTE}
                    host={host}
                    now={NOT_STARTED}
                    onModel={null}
                    onChoose={(next) => {
                      setChoice(next)
                      setPicking(false)
                    }}
                    onSettings={onSettings}
                    onClose={() => setPicking(false)}
                  />
                ) : null}
              </div>
              {picks.kind === "refused" ? <span className="text-meta text-red">{picks.why}</span> : null}
              {picks.kind === "read" && choice === null ? <span className="text-meta text-muted">No Accounts map serves this role here: pick a program for it to run on.</span> : null}
            </IntakeLine>
          )}
          {repository.kind === "folder" ? null : (
            <IntakeLine label="Repository">
              {repository.kind === "worktree" ? (
                <span data-spawn-repository="" className="break-all text-meta text-muted">
                  {repository.words}
                </span>
              ) : (
                <RepositoryAsked asked={repository} given={given} onChoose={() => setChoosing(true)} />
              )}
            </IntakeLine>
          )}
          {choosing && repository.kind === "asks" ? (
            <FolderPicker
              title={repository.title}
              value={given}
              takes="repository"
              place={foldersOn(on)}
             
              onTake={(path) => {
                setChoosing(false)
                setGiven(path)
              }}
              onClose={() => setChoosing(false)}
            />
          ) : null}
          <IntakeField label="Name">
            <IntakeOneLine value={name} placeholder="Left empty, Tend picks a name" onInput={setName} />
          </IntakeField>
          <IntakeField label="What it is for">
            <IntakeText value={brief} placeholder="Add the missing test on the products endpoint" onInput={setBrief} />
          </IntakeField>
        </Intake>
      </div>
    </div>
  )
}
