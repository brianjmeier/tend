import { useEffect, useRef, type FormEvent } from "react"

import { ageOf, Banner, Chip, cx, EMPTY_STORED_FILTER, EmptyState, filterCommandCenter, filterOption, FilterReadout, FiltersButton, matchFilter, PageHeader, Press, usePageFilter, useTimers, type CommandCenterMode, type PageFilterStore, type PaneNav } from "../../../kit/src/index"
import { ASK_OPEN_TEXT_WORDS, askHoldsSecret, type AskQuestion, type SessionAsk } from "../../../protocol/src/session-ask"
import { ANSWER_EVERY_QUESTION } from "../boards/asks-answer"
import { askerStandingOf, type AskerStanding, type BoardPlace } from "./asker-standing"
import { askingSessionsOnly, questionsFilter } from "./questions-filter"
import { askSessionsOf, groupAsksBySession, sortAsks, type AskDraft, type AskSort, type OpenAskRow, type OpenAsksSurface } from "./use-open-asks"

const OWN_WORDS = "Or answer in your own words"

export const DISMISSED_WORDS = "Dismissed: its asker is gone"

const clockTimeOf = (at: number): string => new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })

function FullText({ ask, field, onOpenText }: { readonly ask: SessionAsk; readonly field: string; readonly onOpenText: (field: string) => void }) {
  if (ask.files?.[field] === undefined) return null
  return (
    <Press kind="quiet" size="sm" icon="external" onClick={() => onOpenText(field)}>
      {ASK_OPEN_TEXT_WORDS}
    </Press>
  )
}

const INPUT = "h-7 w-full min-w-0 rounded-press border border-line-strong bg-card px-2 text-ui text-ink outline-none placeholder:text-faint focus-visible:border-accent"

function QuestionFields({
  row,
  question,
  index,
  chosen,
  own,
  onChoose,
  onOwn,
  onOpenPage,
  onOpenText,
}: {
  readonly row: OpenAskRow
  readonly question: AskQuestion
  readonly index: number
  readonly chosen: string
  readonly own: string
  readonly onChoose: (label: string) => void
  readonly onOwn: (words: string) => void
  readonly onOpenPage: () => void
  readonly onOpenText: (field: string) => void
}) {
  const name = `${row.key}-q${index}`
  if (question.answer.kind === "secret") {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="password"
          aria-label={question.question}
          autoComplete="off"
          maxLength={4000}
          className={cx(INPUT, "max-w-[260px] font-mono")}
          value={own}
          onInput={(event) => onOwn((event.target as HTMLInputElement).value)}
        />
        <Press kind="quiet" size="sm" icon="external" onClick={onOpenPage}>
          Open the sign-in page
        </Press>
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-1" role="radiogroup" aria-label={question.question}>
      {question.options.map((option, at) => (
        <label key={option.label} className="flex cursor-pointer items-baseline gap-2 text-ui text-ink">
          <input type="radio" name={name} value={option.label} checked={chosen === option.label} onChange={() => onChoose(option.label)} />
          <span>
            <span className="font-medium">{option.label}</span>
            {option.consequence.length > 0 ? <span className="whitespace-pre-wrap text-muted">{` — ${option.consequence}`}</span> : null}
          </span>
          <FullText ask={row.ask} field={`q${index + 1}.o${at + 1}.consequence`} onOpenText={onOpenText} />
        </label>
      ))}
      <input
        type="text"
        aria-label={`${question.question} — ${OWN_WORDS}`}
        placeholder={OWN_WORDS}
        className={INPUT}
        value={own}
        onInput={(event) => onOwn((event.target as HTMLInputElement).value)}
      />
    </div>
  )
}

function Asker({ row, standing, onOpenSession, onOpenBoard }: { readonly row: OpenAskRow; readonly standing: AskerStanding; readonly onOpenSession: (sessionId: string) => void; readonly onOpenBoard: (sessionId: string) => void }) {
  if (standing.kind === "out-of-reach") return <span className="text-row-title font-medium text-ink">{`${row.sessionName} · on ${standing.machine}, out of reach`}</span>
  if (standing.kind === "gone") return <span className="text-row-title font-medium text-ink">{`asked by ${row.sessionName}, which is gone`}</span>
  const name = standing.kind === "replaced" ? `${row.sessionName} (now ${standing.callsign})` : row.sessionName
  return (
    <>
      <Press kind="quiet" size="sm" title="Open its chat and board" className="text-row-title font-medium text-ink" onClick={() => onOpenSession(standing.sessionId)}>
        {name}
      </Press>
      <Press kind="quiet" size="sm" onClick={() => onOpenBoard(standing.sessionId)}>
        Open board
      </Press>
    </>
  )
}

function WaitWords({ ask, gone, onOpenText }: { readonly ask: SessionAsk; readonly gone: boolean; readonly onOpenText: (field: string) => void }) {
  if (gone) return <span className="text-ink">its asker is gone; answer to close it, or dismiss</span>
  if (ask.wait.waits) return <Chip tone="amber">waiting</Chip>
  return (
    <>
      <span className="whitespace-pre-wrap text-ink">{`going on assuming: ${ask.wait.assumption}`}</span>
      <FullText ask={ask} field="assumption" onOpenText={onOpenText} />
    </>
  )
}

function AskCard({
  row,
  standing,
  now,
  refusal,
  draft,
  onDraft,
  onAnswer,
  onRefuse,
  onOpenPage,
  onOpenText,
  onOpenSession,
  onOpenBoard,
  onSendFrom,
}: {
  readonly row: OpenAskRow
  readonly standing: AskerStanding
  readonly now: number
  readonly refusal: string | undefined
  readonly draft: AskDraft
  readonly onDraft: (draft: AskDraft) => void
  readonly onAnswer: (values: readonly string[]) => void
  readonly onRefuse: (words: string) => void
  readonly onOpenPage: () => void
  readonly onOpenText: (field: string) => void
  readonly onOpenSession: (sessionId: string) => void
  readonly onOpenBoard: (sessionId: string) => void
  readonly onSendFrom: () => void
}) {
  const { ask } = row
  const gone = standing.kind === "gone"
  const { chosen, own } = draft
  const at = (list: readonly string[], index: number, value: string) => list.map((held, place) => (place === index ? value : held))
  const submit = () => {
    const values = ask.questions.map((_question, index) => (own[index]!.trim().length > 0 ? own[index]!.trim() : chosen[index]!))
    if (values.some((value) => value.length === 0)) {
      onRefuse(ANSWER_EVERY_QUESTION)
      return
    }
    onAnswer(values)
  }
  const reliesOn = (ask as { reliesOn?: readonly string[] }).reliesOn ?? []
  return (
    <form
      data-open-ask={ask.id}
      aria-label={`${row.sessionName}: ${ask.questions[0]!.question}`}
      className={cx("mx-1 my-2 flex flex-col gap-3 rounded-card border bg-card p-3", ask.wait.waits && !gone ? "border-amber" : "border-line")}
      onSubmit={(event: FormEvent) => {
        event.preventDefault()
        submit()
      }}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2 text-meta text-muted">
        <Asker row={row} standing={standing} onOpenSession={onOpenSession} onOpenBoard={onOpenBoard} />
        <span>{row.stationTitle}</span>
        <span title={ask.askedAt}>{`asked ${ageOf(ask.askedAt, now)} ago`}</span>
        <WaitWords ask={ask} gone={gone} onOpenText={onOpenText} />
      </div>
      {ask.context.length > 0 ? <p className="m-0 whitespace-pre-wrap text-ui text-muted">{ask.context}</p> : null}
      <FullText ask={ask} field="context" onOpenText={onOpenText} />
      {reliesOn.length > 0 ? <p className="m-0 text-meta text-muted">{`Relies on: ${reliesOn.join(" · ")}`}</p> : null}
      {ask.questions.map((question, index) => (
        <div key={index} className="flex flex-col gap-2">
          <p className="m-0 whitespace-pre-wrap text-ui font-medium text-ink">{`${index + 1}. ${question.question}`}</p>
          <FullText ask={ask} field={`q${index + 1}.question`} onOpenText={onOpenText} />
          <QuestionFields
            row={row}
            question={question}
            index={index}
            chosen={chosen[index]!}
            own={own[index]!}
            onChoose={(label) => onDraft({ chosen: at(chosen, index, label), own })}
            onOwn={(words) => onDraft({ chosen, own: at(own, index, words) })}
            onOpenPage={onOpenPage}
            onOpenText={onOpenText}
          />
        </div>
      ))}
      {refusal === undefined ? null : (
        <p role="alert" className="m-0 text-meta text-red">
          {refusal}
        </p>
      )}
      {row.drafted && row.board !== null ? (
        <div className="flex items-center gap-2">
          <span role="status" className="text-meta text-muted">{`Drafted, send from ${row.board.name}`}</span>
          <Press kind="primary" size="sm" icon="send" label={`Send from ${row.board.name}`} onClick={onSendFrom}>
            Send
          </Press>
        </div>
      ) : null}
      <div className="flex gap-2">
        <Press kind={row.drafted ? "quiet" : "primary"} onClick={submit}>
          {row.drafted ? "Change answer" : "Answer"}
        </Press>
        {gone && !askHoldsSecret(ask) ? (
          <Press kind="quiet" onClick={() => onAnswer(ask.questions.map(() => DISMISSED_WORDS))}>
            Dismiss
          </Press>
        ) : null}
      </div>
    </form>
  )
}

export type QuestionsCommandCenter = {
  readonly register: (mode: () => CommandCenterMode) => () => void
  readonly open: (mode: CommandCenterMode) => () => void
}

export function QuestionsPage({
  surface,
  board,
  refusals,
  onAnswer,
  onRefuse,
  onOpenPage,
  onOpenText,
  onOpenSession,
  onOpenBoard,
  onRetry,
  onSendFrom,
  draftOf,
  onDraft,
  commandCenter,
  filters,
  nav,
  phone,
  inset,
}: {
  readonly surface: OpenAsksSurface
  readonly board: readonly BoardPlace[]
  readonly refusals: Readonly<Record<string, string>>
  readonly onAnswer: (row: OpenAskRow, values: readonly string[]) => void
  readonly onRefuse: (row: OpenAskRow, words: string) => void
  readonly onOpenPage: (row: OpenAskRow) => void
  readonly onOpenText: (row: OpenAskRow, field: string) => void
  readonly onOpenSession: (sessionId: string) => void
  readonly onOpenBoard: (sessionId: string) => void
  readonly onRetry: () => void
  readonly onSendFrom: (row: OpenAskRow) => void
  readonly draftOf: (row: OpenAskRow) => AskDraft
  readonly onDraft: (row: OpenAskRow, draft: AskDraft) => void
  readonly commandCenter: QuestionsCommandCenter
  readonly filters: PageFilterStore
  readonly nav?: PaneNav
  readonly phone?: boolean
  readonly inset?: boolean
}) {
  const now = useTimers().now()
  const filter = usePageFilter(filters, "questions", { seed: EMPTY_STORED_FILTER, override: null })
  const rows = surface.phase === "ready" ? surface.rows : []
  const unreachable = surface.phase === "ready" ? surface.unreachable : []
  const unreachableKeys = new Set(unreachable.flatMap((machine) => machine.rows.map((row) => row.key)))
  const standingOf = (row: OpenAskRow): AskerStanding => askerStandingOf(row, board, unreachableKeys.has(row.key))
  const waiting = [...rows, ...unreachable.flatMap((machine) => machine.rows)].filter((row) => row.ask.wait.waits && standingOf(row).kind !== "gone").length
  const open = rows.length + unreachable.reduce((total, machine) => total + machine.rows.length, 0)
  const sessions = askSessionsOf([...rows, ...unreachable.flatMap((machine) => machine.rows)])
  const adapter = questionsFilter(sessions)
  const current = askingSessionsOnly(filter.stored.current, sessions)
  const sort = filterOption(adapter, current, "sort") as AskSort
  const grouped = filterOption(adapter, current, "group") === "session"
  const shownOf = (list: readonly OpenAskRow[]) => sortAsks(list.filter((row) => matchFilter(adapter, current, row)), sort)
  const modeOf = () => filterCommandCenter(adapter, filter.stored, filter.change)
  const latestMode = useRef(modeOf)
  latestMode.current = modeOf
  const { register } = commandCenter
  useEffect(() => register(() => latestMode.current()), [register])
  const shown = shownOf(rows)
  const card = (row: OpenAskRow) => (
    <AskCard
      key={row.key}
      row={row}
      standing={standingOf(row)}
      now={now}
      refusal={refusals[row.key]}
      draft={draftOf(row)}
      onDraft={(draft) => onDraft(row, draft)}
      onAnswer={(values) => onAnswer(row, values)}
      onRefuse={(words) => onRefuse(row, words)}
      onOpenPage={() => onOpenPage(row)}
      onOpenText={(field) => onOpenText(row, field)}
      onOpenSession={onOpenSession}
      onOpenBoard={onOpenBoard}
      onSendFrom={() => onSendFrom(row)}
    />
  )
  return (
    <>
      <PageHeader title="Questions" sub={surface.phase === "ready" ? `${open} open · ${waiting} waiting` : ""} nav={nav} phone={phone} inset={inset} />
      {open > 0 ? (
        <div className="mx-3 mt-1 flex min-w-0 flex-wrap items-center gap-2">
          <FiltersButton adapter={adapter} stored={filter.stored} onOpen={() => commandCenter.open(modeOf())} />
          <FilterReadout adapter={adapter} filter={filter} />
        </div>
      ) : null}
      <div className={phone ? "min-h-0 flex-1 overflow-y-auto px-3 pb-[env(safe-area-inset-bottom)]" : "min-h-0 flex-1 overflow-y-auto px-2 pb-2"}>
        {surface.phase === "failed" ? (
          <Banner tone="lost" onRetry={onRetry}>
            {surface.message}
          </Banner>
        ) : null}
        {surface.phase === "ready" && surface.stale !== null ? (
          <Banner onRetry={onRetry} detail={surface.stale.message}>
            {`Can't reach Tend right now; these are the questions as of ${clockTimeOf(surface.stale.readAt)}.`}
          </Banner>
        ) : null}
        {surface.phase === "ready" && open === 0 ? <EmptyState icon="inbox">No open questions</EmptyState> : null}
        {grouped
          ? groupAsksBySession(shown).map((group) => (
              <section key={group.sessionId} role="group" aria-label={group.sessionName} className="pt-2">
                <h3 className="m-0 px-2 text-meta font-medium text-muted">{`${group.sessionName} · ${group.rows.length}`}</h3>
                {group.rows.map(card)}
              </section>
            ))
          : shown.map(card)}
        {unreachable.map((machine) => (
          <section key={machine.machineId} aria-label={machine.machineId}>
            <p role="status" title={machine.detail} className="m-0 px-3 py-2 text-meta text-muted">
              {machine.rows.length > 0
                ? `${machine.machineId} is not reachable right now; answers go through when it's back.`
                : `Waiting for ${machine.machineId}; its questions appear when it answers.`}
            </p>
            {shownOf(machine.rows).map(card)}
          </section>
        ))}
      </div>
    </>
  )
}
