import type { ReactNode } from "react";

import {
  Explain,
  explainedOf,
  type Answered,
  type Change,
  type Claim,
  type Mark,
  type Risk,
  type Seen,
} from "../../../../../../packages/kit/src/parts/explain/explain";
import { cx } from "../../../kit/icons";
import { Trouble } from "../../could-not-draw";
import { chipLook, TONE_LOOK } from "../badge/chip";
import { drawn } from "../drawing";
import { Linked } from "../../../transcript/markdown";

const WRAPS = "[overflow-wrap:anywhere]";

const LINE = cx("m-0 min-w-0 text-ui text-ink", WRAPS);

const STRONG = cx("m-0 min-w-0 text-ui font-semibold text-ink", WRAPS);

const ROW = cx("flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1", WRAPS);

const ROWS = "m-0 flex list-none flex-col gap-2.5 p-0";

type Tone = keyof typeof TONE_LOOK;

const MARK_TONE: Readonly<Record<Mark, Tone>> = {
  "read in code": "plain",
  tested: "good",
  assumed: "warn",
};

const SEEN_WORDS: Readonly<
  Record<Seen, { readonly words: string; readonly tone: Tone }>
> = {
  seen: { words: "would be seen", tone: "plain" },
  unseen: { words: "would go unseen", tone: "warn" },
};

function Marks({
  seen,
  mark,
}: {
  readonly seen: Seen | null;
  readonly mark: Mark;
}) {
  const said = seen === null ? null : SEEN_WORDS[seen];
  return (
    <span
      data-marks=""
      className="inline-flex shrink-0 flex-nowrap items-center gap-2"
    >
      {said === null ? null : (
        <span
          data-seen={seen}
          data-tone={said.tone}
          className={chipLook(said.tone)}
        >
          {said.words}
        </span>
      )}
      <span
        data-mark=""
        data-tone={MARK_TONE[mark]}
        className={chipLook(MARK_TONE[mark])}
      >
        {mark}
      </span>
    </span>
  );
}

function Field({
  heading,
  children,
}: {
  readonly heading: string;
  readonly children: ReactNode;
}) {
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <h4 className={cx("m-0 text-row-title font-semibold text-muted", WRAPS)}>
        {heading}
      </h4>
      <ul className={ROWS}>{children}</ul>
    </section>
  );
}

function ClaimRow({
  claim,
  name,
}: {
  readonly claim: Claim;
  readonly name: string;
}) {
  return (
    <li data-claim={name} className={ROW}>
      <p className={cx(LINE, "flex-1 basis-48")}>
        <Linked text={claim.words} />
      </p>
      <Marks seen={null} mark={claim.mark} />
    </li>
  );
}

function QuestionRow({
  answered,
  at,
}: {
  readonly answered: Answered;
  readonly at: number;
}) {
  return (
    <li
      data-claim={`question ${at}`}
      className={cx("flex min-w-0 flex-col gap-0.5", WRAPS)}
    >
      <p className={STRONG}>
        <Linked text={answered.question} />
      </p>
      <div className={ROW}>
        <p className={cx(LINE, "flex-1 basis-48")}>
          <Linked text={answered.answer.words} />
        </p>
        <Marks seen={null} mark={answered.answer.mark} />
      </div>
    </li>
  );
}

const HEAD =
  "flex min-h-5 min-w-0 flex-wrap items-center justify-between gap-2 text-meta font-semibold text-muted";

const SIDE =
  "flex min-w-0 flex-col gap-0.5 rounded-card bg-paper-deep px-3 py-2";

function ChangeRow({
  change,
  at,
}: {
  readonly change: Change;
  readonly at: number;
}) {
  return (
    <li
      data-claim={`change ${at}`}
      className={cx("flex min-w-0 flex-col gap-1.5", WRAPS)}
    >
      <dl className="m-0 grid min-w-0 grid-cols-1 gap-2 @min-[520px]/explain:grid-cols-2">
        <div className={SIDE}>
          <dt className={HEAD}>Before</dt>
          <dd className={LINE}>
            <Linked text={change.before} />
          </dd>
        </div>
        <div data-side="after" className={SIDE}>
          <dt className={HEAD}>
            After
            <Marks seen={null} mark={change.mark} />
          </dt>
          <dd className={LINE}>
            <Linked text={change.after} />
          </dd>
        </div>
      </dl>
    </li>
  );
}

function RiskRow({ risk, at }: { readonly risk: Risk; readonly at: number }) {
  return (
    <li
      data-claim={`risk ${at}`}
      className={cx("flex min-w-0 flex-col gap-0.5", WRAPS)}
    >
      <p className={STRONG}>
        <Linked text={risk.who} />
      </p>
      <div className={ROW}>
        <p className={cx(LINE, "flex-1 basis-48")}>
          <Linked text={risk.happens} />
        </p>
        <Marks seen={risk.seen} mark={risk.mark} />
      </div>
    </li>
  );
}

function PlainRow({ line }: { readonly line: string }) {
  return (
    <li className={LINE}>
      <Linked text={line} />
    </li>
  );
}

const shownWhen = (count: number, field: ReactNode): ReactNode =>
  count === 0 ? null : field;

export const DrawnExplain = drawn(Explain, ({ props }) => {
  const read = explainedOf(props);
  if (read.kind === "wrong")
    return (
      <Trouble
        words={`The explanation could not draw: ${read.reasons.join("; ")}`}
      />
    );
  const { finding, questions, context, uses, change, open, risks, untested } =
    read.value;
  return (
    <section
      data-explain=""
      className="@container/explain flex w-full min-w-0 flex-col gap-4"
    >
      <div data-claim="finding" className={ROW}>
        <h3
          className={cx(
            "m-0 min-w-0 flex-1 basis-48 text-page-heading font-semibold text-ink",
            WRAPS,
          )}
        >
          <Linked text={finding.words} />
        </h3>
        <Marks seen={null} mark={finding.mark} />
      </div>
      {shownWhen(
        questions.length,
        <Field heading="Your questions">
          {questions.map((answered, at) => (
            <QuestionRow key={at} answered={answered} at={at + 1} />
          ))}
        </Field>,
      )}
      {shownWhen(
        context.length,
        <Field heading="Context">
          {context.map((claim, at) => (
            <ClaimRow key={at} claim={claim} name={`context ${at + 1}`} />
          ))}
        </Field>,
      )}
      {shownWhen(
        uses.length,
        <Field heading="What it does for a user">
          {uses.map((claim, at) => (
            <ClaimRow key={at} claim={claim} name={`use ${at + 1}`} />
          ))}
        </Field>,
      )}
      {shownWhen(
        change.length,
        <Field heading="Before and after">
          {change.map((one, at) => (
            <ChangeRow key={at} change={one} at={at + 1} />
          ))}
        </Field>,
      )}
      {shownWhen(
        open.length,
        <Field heading="Still open">
          {open.map((line, at) => (
            <PlainRow key={at} line={line} />
          ))}
        </Field>,
      )}
      {shownWhen(
        risks.length,
        <Field heading="Risks">
          {risks.map((risk, at) => (
            <RiskRow key={at} risk={risk} at={at + 1} />
          ))}
        </Field>,
      )}
      {shownWhen(
        untested.length,
        <Field heading="Not tested">
          {untested.map((line, at) => (
            <PlainRow key={at} line={line} />
          ))}
        </Field>,
      )}
    </section>
  );
});
