import { useState, type FormEvent } from "react"

import { ageOf, Banner, Chip, cx, EmptyState, PageHeader, Press, useTimers, type PaneNav } from "../../../kit/src/index"
import { ASK_OPEN_TEXT_WORDS, type AskQuestion, type SessionAsk } from "../../../protocol/src/session-ask"
import { ANSWER_EVERY_QUESTION } from "../boards/asks-answer"
import type { OpenAskRow, OpenAsksSurface } from "./use-open-asks"

const OWN_WORDS = "Or answer in your own words"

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

function AskCard({
  row,
  now,
  refusal,
  onAnswer,
  onRefuse,
  onOpenPage,
  onOpenText,
}: {
  readonly row: OpenAskRow
  readonly now: number
  readonly refusal: string | undefined
  readonly onAnswer: (values: readonly string[]) => void
  readonly onRefuse: (words: string) => void
  readonly onOpenPage: () => void
  readonly onOpenText: (field: string) => void
}) {
  const { ask } = row
  const [chosen, setChosen] = useState<readonly string[]>(ask.questions.map(() => ""))
  const [own, setOwn] = useState<readonly string[]>(ask.questions.map(() => ""))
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
      className={cx("mx-1 my-2 flex flex-col gap-3 rounded-card border bg-card p-3", ask.wait.waits ? "border-amber" : "border-line")}
      onSubmit={(event: FormEvent) => {
        event.preventDefault()
        submit()
      }}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2 text-meta text-muted">
        <span className="text-row-title font-medium text-ink">{row.sessionName}</span>
        <span>{row.stationTitle}</span>
        <span title={ask.askedAt}>{`asked ${ageOf(ask.askedAt, now)} ago`}</span>
        {ask.wait.waits ? <Chip tone="amber">waiting</Chip> : <span className="whitespace-pre-wrap text-ink">{`going on assuming: ${ask.wait.assumption}`}</span>}
        <FullText ask={ask} field="assumption" onOpenText={onOpenText} />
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
            onChoose={(label) => setChosen((held) => at(held, index, label))}
            onOwn={(words) => setOwn((held) => at(held, index, words))}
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
      <div>
        <Press kind="primary" onClick={submit}>
          Answer
        </Press>
      </div>
    </form>
  )
}

export function QuestionsPage({
  surface,
  refusals,
  onAnswer,
  onRefuse,
  onOpenPage,
  onOpenText,
  onRetry,
  nav,
  phone,
  inset,
}: {
  readonly surface: OpenAsksSurface
  readonly refusals: Readonly<Record<string, string>>
  readonly onAnswer: (row: OpenAskRow, values: readonly string[]) => void
  readonly onRefuse: (row: OpenAskRow, words: string) => void
  readonly onOpenPage: (row: OpenAskRow) => void
  readonly onOpenText: (row: OpenAskRow, field: string) => void
  readonly onRetry: () => void
  readonly nav?: PaneNav
  readonly phone?: boolean
  readonly inset?: boolean
}) {
  const now = useTimers().now()
  const rows = surface.phase === "ready" ? surface.rows : []
  const waiting = rows.filter((row) => row.ask.wait.waits).length
  return (
    <>
      <PageHeader title="Questions" sub={surface.phase === "ready" ? `${rows.length} open · ${waiting} waiting` : ""} nav={nav} phone={phone} inset={inset} />
      <div className={phone ? "min-h-0 flex-1 overflow-y-auto px-3 pb-[env(safe-area-inset-bottom)]" : "min-h-0 flex-1 overflow-y-auto px-2 pb-2"}>
        {surface.phase === "failed" ? (
          <Banner tone="lost" onRetry={onRetry}>
            {surface.message}
          </Banner>
        ) : null}
        {surface.phase === "ready"
          ? surface.unreachable.map((machine) => (
              <p key={machine.machineId} role="status" title={machine.detail} className="m-0 px-3 py-2 text-meta text-muted">
                {`Waiting for ${machine.machineId}; its questions appear when it answers.`}
              </p>
            ))
          : null}
        {surface.phase === "ready" && rows.length === 0 ? <EmptyState icon="inbox">No open questions</EmptyState> : null}
        {rows.map((row) => (
          <AskCard
            key={row.key}
            row={row}
            now={now}
            refusal={refusals[row.key]}
            onAnswer={(values) => onAnswer(row, values)}
            onRefuse={(words) => onRefuse(row, words)}
            onOpenPage={() => onOpenPage(row)}
            onOpenText={(field) => onOpenText(row, field)}
          />
        ))}
      </div>
    </>
  )
}
