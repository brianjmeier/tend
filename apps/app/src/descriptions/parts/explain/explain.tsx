import type { ReactNode } from "react"

import { Explain, explainedOf, type Answered, type Change, type Choice, type Claim, type Mark, type Risk, type Seen } from "../../../../../../packages/kit/src/parts/explain/explain"
import { cx } from "../../../kit/icons"
import { Trouble } from "../../could-not-draw"
import { TONE_LOOK } from "../badge/badge"
import { drawn } from "../drawing"

const WRAPS = "[overflow-wrap:anywhere]"

const LINE = cx("m-0 min-w-0 text-ui text-ink", WRAPS)

const STRONG = cx("m-0 min-w-0 text-ui font-semibold text-ink", WRAPS)

const ROW = cx("flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1", WRAPS)

const ROWS = "m-0 flex list-none flex-col gap-2.5 p-0"

type Tone = keyof typeof TONE_LOOK

const MARK_TONE: Readonly<Record<Mark, Tone>> = { "read in code": "plain", tested: "good", assumed: "warn" }

const SEEN_WORDS: Readonly<Record<Seen, { readonly words: string; readonly tone: Tone }>> = { seen: { words: "would be seen", tone: "plain" }, unseen: { words: "would go unseen", tone: "warn" } }

function Chip({ words, tone, marks }: { readonly words: string; readonly tone: Tone; readonly marks: Readonly<Record<string, string>> }) {
  return (
    <span {...marks} data-tone={tone} className={cx("inline-flex shrink-0 items-center whitespace-nowrap rounded-chip px-[7px] py-px text-meta font-semibold", TONE_LOOK[tone])}>
      {words}
    </span>
  )
}

function Marked({ mark }: { readonly mark: Mark }) {
  return <Chip words={mark} tone={MARK_TONE[mark]} marks={{ "data-mark": "" }} />
}

function Field({ heading, children }: { readonly heading: string; readonly children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <h4 className={cx("m-0 text-row-title font-semibold text-muted", WRAPS)}>{heading}</h4>
      <ul className={ROWS}>{children}</ul>
    </section>
  )
}

function ClaimRow({ claim, name }: { readonly claim: Claim; readonly name: string }) {
  return (
    <li data-claim={name} className={ROW}>
      <p className={cx(LINE, "flex-1 basis-48")}>{claim.words}</p>
      <Marked mark={claim.mark} />
    </li>
  )
}

function QuestionRow({ answered, at }: { readonly answered: Answered; readonly at: number }) {
  return (
    <li data-claim={`question ${at}`} className={cx("flex min-w-0 flex-col gap-0.5", WRAPS)}>
      <p className={STRONG}>{answered.question}</p>
      <div className={ROW}>
        <p className={cx(LINE, "flex-1 basis-48")}>{answered.answer.words}</p>
        <Marked mark={answered.answer.mark} />
      </div>
    </li>
  )
}

const SIDE = "flex min-w-0 flex-col gap-0.5 rounded-card bg-paper-deep px-3 py-2"

function ChangeRow({ change, at }: { readonly change: Change; readonly at: number }) {
  return (
    <li data-claim={`change ${at}`} className={cx("flex min-w-0 flex-col gap-1.5", WRAPS)}>
      <dl className="m-0 grid min-w-0 grid-cols-1 gap-2 @min-[520px]/explain:grid-cols-2">
        <div className={SIDE}>
          <dt className="text-meta font-semibold text-muted">Before</dt>
          <dd className={LINE}>{change.before}</dd>
        </div>
        <div className={SIDE}>
          <dt className="text-meta font-semibold text-muted">After</dt>
          <dd className={LINE}>{change.after}</dd>
        </div>
      </dl>
      <div>
        <Marked mark={change.mark} />
      </div>
    </li>
  )
}

function RiskRow({ risk, at }: { readonly risk: Risk; readonly at: number }) {
  const seen = SEEN_WORDS[risk.seen]
  return (
    <li data-claim={`risk ${at}`} className={cx("flex min-w-0 flex-col gap-0.5", WRAPS)}>
      <p className={STRONG}>{risk.who}</p>
      <div className={ROW}>
        <p className={cx(LINE, "flex-1 basis-48")}>{risk.happens}</p>
        <span data-marks="" className="inline-flex shrink-0 flex-nowrap items-baseline gap-2">
          <Chip words={seen.words} tone={seen.tone} marks={{ "data-seen": risk.seen }} />
          <Marked mark={risk.mark} />
        </span>
      </div>
    </li>
  )
}

function DecisionRow({ choice, at }: { readonly choice: Choice; readonly at: number }) {
  return (
    <li data-decision={at} className={cx("flex min-w-0 flex-col gap-0.5 rounded-card border border-line px-3 py-2", WRAPS)}>
      <p className={STRONG}>{choice.decision}</p>
      <p className={LINE}>Recommended: {choice.recommend}</p>
      <p className={cx(LINE, "text-muted")}>Why: {choice.why}</p>
    </li>
  )
}

function PlainRow({ line }: { readonly line: string }) {
  return <li className={LINE}>{line}</li>
}

const shownWhen = (count: number, field: ReactNode): ReactNode => (count === 0 ? null : field)

export const DrawnExplain = drawn(Explain, ({ props }) => {
  const read = explainedOf(props)
  if (read.kind === "wrong") return <Trouble words={`The explanation could not draw: ${read.reasons.join("; ")}`} />
  const { finding, questions, context, uses, change, open, risks, untested, decisions } = read.value
  return (
    <section data-explain="" className="@container/explain flex w-full min-w-0 flex-col gap-4">
      {finding === null ? null : (
        <div data-claim="finding" className={ROW}>
          <h3 className={cx("m-0 min-w-0 flex-1 basis-48 text-page-heading font-semibold text-ink", WRAPS)}>{finding.words}</h3>
          <Marked mark={finding.mark} />
        </div>
      )}
      {shownWhen(questions.length, <Field heading="Your questions">{questions.map((answered, at) => <QuestionRow key={at} answered={answered} at={at + 1} />)}</Field>)}
      {shownWhen(context.length, <Field heading="Context">{context.map((claim, at) => <ClaimRow key={at} claim={claim} name={`context ${at + 1}`} />)}</Field>)}
      {shownWhen(uses.length, <Field heading="What it does for a user">{uses.map((claim, at) => <ClaimRow key={at} claim={claim} name={`use ${at + 1}`} />)}</Field>)}
      {shownWhen(change.length, <Field heading="Before and after">{change.map((one, at) => <ChangeRow key={at} change={one} at={at + 1} />)}</Field>)}
      {shownWhen(open.length, <Field heading="Still open">{open.map((line, at) => <PlainRow key={at} line={line} />)}</Field>)}
      {shownWhen(risks.length, <Field heading="Risks">{risks.map((risk, at) => <RiskRow key={at} risk={risk} at={at + 1} />)}</Field>)}
      {shownWhen(untested.length, <Field heading="Not tested">{untested.map((line, at) => <PlainRow key={at} line={line} />)}</Field>)}
      {shownWhen(decisions.length, <Field heading="Yours to decide">{decisions.map((choice, at) => <DecisionRow key={at} choice={choice} at={at + 1} />)}</Field>)}
    </section>
  )
})
