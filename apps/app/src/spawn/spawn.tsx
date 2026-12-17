import { useId, useLayoutEffect, useState, type KeyboardEvent } from "react"

import type { Picked, RoleId } from "../../../../packages/protocol/src/index"
import { NEW_TENDY, type Choice, type Offered, type RoleOn } from "../../../../packages/view/src/index"
import { repositoryName, repositoryNeeded, type SpawnRepository } from "../../../../packages/view/src/repository"
import { cx, Icon } from "../kit/icons"
import { IntakeChoice, type Submits, IntakeLine } from "../kit/intake"
import type { DraftPlace } from "../shell/garden-draft"
import { NOTICE_LOOK, noticeRole, type Notice } from "../kit/refusal"
import { COMPOSER_BOX, FOCUS_RING, LABELLED_PRESS, Press, pressClass } from "../kit/primitives"
import { fromPress } from "../kit/dropdown"
import { ChosenRoute, NO_LADDER, NOT_STARTED, OPENS_ON_ROUTE, pickedWords, RoutePicker, type PickerHost, type Picks, type RouteChoice } from "../kit/route-picker"
import { kindIn } from "../kit/program-mark"
import { FolderPicker, type FoldersOn } from "../kit/folder-picker"
import { useRoutePicks, type ReadPicks } from "./use-route-picks"

export type Draft = { readonly role: RoleId | null; readonly machine: string; readonly name: string; readonly brief: string; readonly given: string; readonly choice: RouteChoice | null }

export type Unstarted = { readonly draft: Draft; readonly notice: Notice | null }

export type { ReadPicks } from "./use-route-picks"

export const PEEK = new URL("./tendy-peek.webp", import.meta.url).href

const PICKER_TITLE = "What the new Tendy runs on"

const choiceWords = (choice: RouteChoice | null, picks: Picks): string => {
  if (picks.kind === "reading") return "Reading…"
  if (choice === null) return "Choose a program"
  if (choice.kind === "picked") return pickedWords(choice.picked, picks.kind === "read" ? picks.pickable.entries : [])
  if (choice.kind === "model") return [choice.model, choice.effort, choice.pool].filter((one) => one !== null).join(" · ")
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

export function SpawnComposer({
  location,
  onDraft,
  onHide,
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
  readonly location: DraftPlace | null
  readonly onDraft: (draft: Draft) => void
  readonly onHide: () => void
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
  const [given, setGiven] = useState(kept?.given ?? "")
  const [choosing, setChoosing] = useState(false)
  const hint = useId()
  const purpose = brief.trim()
  const asking = role?.value ?? null
  const { picks, choice, choose: setChoice } = useRoutePicks(readPicks, asking, on, kept?.choice ?? null)
  useLayoutEffect(() => {
    onDraft({ role: chosen, machine: on, name, brief, given, choice })
  }, [chosen, on, name, brief, given, choice, onDraft])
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
  const words = choiceWords(choice, picks)
  const keyed = (event: KeyboardEvent<HTMLElement>): void => {
    if (event.nativeEvent.isComposing || event.keyCode === 229 || (event.defaultPrevented && event.key !== "Escape") || picking || choosing) return
    if (event.key === "Escape") {
      event.preventDefault()
      event.stopPropagation()
      onHide()
    }
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey || (event.target instanceof Element && event.target.tagName === "TEXTAREA" && !event.shiftKey && !event.altKey))) {
      event.preventDefault()
      event.stopPropagation()
      start()
    }
  }
  const waiting = submits.kind === "waits"
  return (
    <section data-new-garden="" aria-label={`${NEW_TENDY} in ${garden}`} onKeyDown={keyed} className="@container/new flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-paper px-5 py-5 text-ink">
      <header className="mx-auto flex w-full max-w-reading items-center justify-between gap-3">
        <button type="button" onClick={onHide} className={pressClass("ghost")}>
          <Icon name="left" size={16} />
          Back
        </button>
        <Press kind="ghost" icon="x" onClick={onCancel}>Cancel</Press>
      </header>
      <div className="mx-auto my-auto flex w-full max-w-reading flex-col py-6">
        <div className="relative flex min-h-20 items-end justify-center pb-5 text-center @min-[540px]/new:min-h-24">
          <h1 className="sr-only">{name.trim() || NEW_TENDY}</h1>
          <label className="flex w-3/5 max-w-md flex-col gap-1">
            <span className="sr-only">Name</span>
            <input
              type="text"
              title="Leave the name empty for Tend to choose one"
              placeholder={NEW_TENDY}
              value={name}
              onInput={(event) => setName(event.currentTarget.value)}
              className={cx("h-12 min-w-0 rounded-press border-0 bg-transparent px-2 text-center text-garden-title font-semibold text-ink placeholder:text-ink hover:bg-hover focus:bg-surface", FOCUS_RING)}
            />
          </label>
          <img src={PEEK} alt="" draggable={false} className="pointer-events-none absolute right-[1%] bottom-0 z-10 w-[24%] max-w-44 translate-y-[16%] select-none [view-transition-name:new-peek]" />
        </div>
        <div data-composer="" className="min-w-0">
          <div className={cx(COMPOSER_BOX, "[view-transition-name:new-brief]")}>
            <label className="block px-4 pt-3 pb-1">
              <span className="sr-only">What it is for</span>
              <textarea autoFocus rows={3} value={brief} onInput={(event) => setBrief(event.currentTarget.value)}
                placeholder="What should this Tendy work on?"
                className="block max-h-[32vh] min-h-24 w-full resize-none border-0 bg-transparent px-1 py-2 text-prose text-ink placeholder:text-faint field-sizing-content outline-none touch:text-touch"
              />
            </label>
            <div className={cx("grid min-w-0 grid-cols-1 items-start gap-2 p-3 pt-1 @min-[340px]/new:grid-cols-2 [&>div]:min-w-0", machines.length > 1 ? "@min-[664px]/new:grid-cols-[1fr_1fr_1.35fr_1.6fr]" : "@min-[540px]/new:grid-cols-[1fr_1fr_1.5fr]")}>
              {location === null ? null : (
                <IntakeLine label="Garden">
                  <IntakeChoice
                    label="Garden"
                    value={location.options.find((one) => one.value === location.parent)?.label ?? garden}
                    icon="sprout"
                    options={location.options}
                    onChoose={(parent) => {
                      if (parent === location.parent) return
                      setGiven("")
                      setChoosing(false)
                      location.change(parent)
                    }}
                  />
                </IntakeLine>
              )}
              <IntakeLine label="Role">
                {roles.length === 0 ? (
                  <span className="text-meta text-muted">No role can be given to a new Tendy.</span>
                ) : (
                  <IntakeChoice label={null} value={roleWords} icon="users" options={roles} onChoose={setChosen} />
                )}
              </IntakeLine>
              {machines.length > 1 ? (
                <IntakeLine label="Machine">
                  <IntakeChoice label={null} value={place === null ? on : place.label} icon="machine" options={machines} onChoose={switchTo} />
                </IntakeLine>
              ) : null}
              {role === null ? null : (
                <IntakeLine label="Runs on">
                  <div className="relative min-w-0">
                      <RoutePicker
                        title={PICKER_TITLE}
                        titleRow="drawn"
                        from={fromPress(
                          <button type="button" aria-label={`Runs on: ${words}`} disabled={picks.kind === "reading"} className={cx(LABELLED_PRESS, "w-full max-w-full data-[popup-open]:bg-selected", FOCUS_RING)}>
                            <ChosenRoute kind={choiceKind(choice, picks)} words={words} />
                          </button>,
                        )}
                        open={picking}
                        onOpenChange={setPicking}
                        picks={picks}
                        chosen={choice}
                        ladders="garden"
                        ladder={NO_LADDER}
                        opens={OPENS_ON_ROUTE}
                        host={host}
                        now={NOT_STARTED}
                        onModel={null}
                        onChoose={(next) => {
                          setChoice(next)
                          setPicking(false)
                        }}
                        onSettings={onSettings}
                      />
                  </div>
                </IntakeLine>
              )}
            </div>
            {picks.kind === "refused" ? <p role="alert" className="m-0 px-4 pb-2 text-meta text-red">{picks.why}</p> : null}
            {picks.kind === "read" && choice === null ? <p className="m-0 px-4 pb-2 text-meta text-muted">No Accounts map serves this role here: pick a program for it to run on.</p> : null}
            {repository.kind === "folder" ? null : (
              <div className="flex min-w-0 items-start gap-2 px-4 pb-3 text-meta text-muted">
                <span className="mt-0.5 flex flex-none"><Icon name="folder" size={14} /></span>
                <span className="sr-only">Repository</span>
                {repository.kind === "worktree" ? (
                  <span data-spawn-repository="" className="min-w-0 wrap-anywhere">{repository.words}</span>
                ) : (
                  <RepositoryAsked asked={repository} given={given} onChoose={() => setChoosing(true)} />
                )}
              </div>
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
            <div className="flex items-center gap-3 border-t border-line p-3">
              <div aria-live="polite" id={hint} className="min-w-0 flex-1 px-1 text-meta text-muted">
                {submits.kind === "waits" ? submits.words : "Enter to start · Shift + Enter for a new line"}
              </div>
              <button type="button" aria-disabled={waiting || undefined} aria-describedby={waiting ? hint : undefined} onClick={start}
                className={cx(pressClass("primary"), "aria-disabled:cursor-default aria-disabled:opacity-40")}>
                <Icon name="up" size={16} />
                Start
              </button>
            </div>
          </div>
          {unstarted === null || unstarted.notice === null ? null : (
            <div role={noticeRole(unstarted.notice.tone)} data-tone={unstarted.notice.tone} className={cx("mt-3 whitespace-pre-line text-ui", NOTICE_LOOK[unstarted.notice.tone])}>
              {unstarted.notice.words}
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
