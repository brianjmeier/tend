import { describe, expect, test } from "bun:test"

import { said } from "../../said"
import { inStack } from "../../test-support/stack"
import { WORD_CHARS } from "../../given"
import { CONTEXT_SENTENCES, CONTEXT_WORDS, EXPLAIN_ROWS, FINDING_WORDS, LINE_WORDS, QUESTION_WORDS, WHO_WORDS } from "./explain"

const words = (count: number): string => Array.from({ length: count }, (_, at) => `w${at}`).join(" ")

type Fields = { readonly finding: string; readonly questions: string; readonly context: string; readonly uses: string; readonly change: string; readonly open: string; readonly risks: string; readonly untested: string; readonly decisions: string }

const NONE: Fields = { finding: "[]", questions: "[]", context: "[]", uses: "[]", change: "[]", open: "[]", risks: "[]", untested: "[]", decisions: "[]" }

const FULL: Fields = {
  finding: '["Nets in Orchard are now ordered before they are hung, so a row never hangs out of turn.", "tested"]',
  questions: '[["Does Fern see the change?", "Only in the order of her rows, nothing else moves.", "read in code"]]',
  context: '[["Orchard hung nets in the order they arrived.", "read in code"], ["Two crews saw rows out of turn last week.", "assumed"]]',
  uses: '[["A crew reads the rows top to bottom and hangs them in that order.", "tested"]]',
  change: '[["Rows hung as they arrived.", "Rows hung by their number.", "tested"]]',
  open: '["Whether the phone list follows the same order."]',
  risks: '[["A crew on an old app", "Rows show in the old order until it updates.", "unseen", "assumed"]]',
  untested: '["A garden of more than forty rows."]',
  decisions: '[["Ship it now or wait for the phone list?", "Ship it now.", "The phone list reads the same order already."]]',
}

const explain = (fields: Fields): string => inStack(`Explain(${[fields.finding, fields.questions, fields.context, fields.uses, fields.change, fields.open, fields.risks, fields.untested, fields.decisions].join(", ")})`)

const marked = (said: string): string => JSON.stringify([said, "tested"])

describe("an Explain", () => {
  test("takes every field in its order, each claim carrying how it is known", () => {
    expect(said(explain(FULL))).toEqual([])
  })

  test("takes only some fields, the rest written []", () => {
    expect(said(explain({ ...NONE, finding: FULL.finding, open: FULL.open, decisions: FULL.decisions }))).toEqual([])
  })

  test("refuses one with nothing in it, since it would draw nothing", () => {
    expect(said(explain(NONE))).toEqual(['In root, Explain draws nothing with every field []: give at least the finding'])
  })

  test(`refuses a finding of more than one sentence or more than ${FINDING_WORDS} words, saying what was given`, () => {
    expect(said(explain({ ...NONE, finding: marked(`${words(FINDING_WORDS - 1)}.`) }))).toEqual([])
    expect(said(explain({ ...NONE, finding: marked("Nets are ordered. Rows hang in turn.") }))).toEqual(['In root, Explain "finding": the finding is one sentence, and "Nets are ordered. Rows hang in turn." holds 2: say the rest in context or in the rows'])
    expect(said(explain({ ...NONE, finding: marked(words(FINDING_WORDS + 2)) }))).toEqual([`In root, Explain "finding": the finding is at most ${FINDING_WORDS} words, and "${words(FINDING_WORDS + 2)}" holds ${FINDING_WORDS + 2}`])
  })

  test(`refuses a fourth sentence of context, and a sentence of context past ${CONTEXT_WORDS} words`, () => {
    const sentences = (count: number): string => JSON.stringify(Array.from({ length: count }, (_, at) => [`Orchard grew row ${at}.`, "read in code"]))
    expect(said(explain({ ...NONE, context: sentences(CONTEXT_SENTENCES) }))).toEqual([])
    expect(said(explain({ ...NONE, context: sentences(CONTEXT_SENTENCES + 1) }))).toEqual([`In root, Explain "context": context is at most ${CONTEXT_SENTENCES} sentences, and this one holds ${CONTEXT_SENTENCES + 1}: keep the ${CONTEXT_SENTENCES} the person needs`])
    expect(said(explain({ ...NONE, context: JSON.stringify([[words(CONTEXT_WORDS + 1), "assumed"]]) }))).toEqual([`In root, Explain "context": sentence 1 of context is at most ${CONTEXT_WORDS} words, and "${words(CONTEXT_WORDS + 1)}" holds ${CONTEXT_WORDS + 1}`])
  })

  test(`refuses a row that is a paragraph: more than one sentence, or more than ${LINE_WORDS} words`, () => {
    expect(said(explain({ ...NONE, uses: JSON.stringify([[words(LINE_WORDS), "tested"]]) }))).toEqual([])
    expect(said(explain({ ...NONE, uses: JSON.stringify([["A crew reads the rows. Then it hangs them. Then it goes home.", "tested"]]) }))).toEqual(['In root, Explain "uses": row 1 of uses is one sentence, and "A crew reads the rows. Then it hangs them. Then it goes home." holds 3: a row is a line, never a paragraph'])
    expect(said(explain({ ...NONE, open: JSON.stringify(["Fine.", words(LINE_WORDS + 4)]) }))).toEqual([`In root, Explain "open": row 2 of open is at most ${LINE_WORDS} words, and "${words(LINE_WORDS + 4)}" holds ${LINE_WORDS + 4}`])
  })

  test(`refuses more than ${EXPLAIN_ROWS} rows in a field`, () => {
    const rows = (count: number): string => JSON.stringify(Array.from({ length: count }, (_, at) => `Row ${at} is open.`))
    expect(said(explain({ ...NONE, untested: rows(EXPLAIN_ROWS) }))).toEqual([])
    expect(said(explain({ ...NONE, untested: rows(EXPLAIN_ROWS + 2) }))).toEqual([`In root, Explain "untested": untested holds at most ${EXPLAIN_ROWS} rows, and this one holds ${EXPLAIN_ROWS + 2}: keep the ones the person needs`])
  })

  test("refuses a claim without one of the three marks, naming them", () => {
    expect(said(explain({ ...NONE, finding: '["Nets are ordered.", "checked"]' }))).toEqual(['In root, Explain "finding": the finding is marked "checked", and a claim is marked "read in code", "tested" or "assumed": say how you know it'])
    expect(said(explain({ ...NONE, uses: '[["A crew hangs rows in order."]]' }))).toEqual(['In root, Explain "uses": row 1 of uses is written ["one line", "how you know it"], how you know it being "read in code", "tested" or "assumed", and this one is ["A crew hangs rows in order."]'])
  })

  test("refuses a row written bare, outside its own brackets, saying how one row alone is written", () => {
    expect(said(explain({ ...NONE, uses: '["A crew hangs rows in order.", "tested"]' }))).toEqual([
      'In root, Explain "uses": row 1 of uses is "A crew hangs rows in order.", words alone: every row is a list in its own brackets, so one row alone is written [["one line", "how you know it"]]',
      'In root, Explain "uses": row 2 of uses is "tested", words alone: every row is a list in its own brackets, so one row alone is written [["one line", "how you know it"]]',
    ])
  })

  test(`a question is at most ${QUESTION_WORDS} words, a risk's who at most ${WHO_WORDS}, and a risk says seen or unseen`, () => {
    expect(said(explain({ ...NONE, questions: JSON.stringify([[words(QUESTION_WORDS + 1), "Yes.", "tested"]]) }))).toEqual([`In root, Explain "questions": question 1 is at most ${QUESTION_WORDS} words, and "${words(QUESTION_WORDS + 1)}" holds ${QUESTION_WORDS + 1}`])
    expect(said(explain({ ...NONE, risks: JSON.stringify([[words(WHO_WORDS + 1), "Rows hang late.", "seen", "assumed"]]) }))).toEqual([`In root, Explain "risks": who meets risk 1 is at most ${WHO_WORDS} words, and "${words(WHO_WORDS + 1)}" holds ${WHO_WORDS + 1}`])
    expect(said(explain({ ...NONE, risks: '[["A crew", "Rows hang late.", "maybe", "assumed"]]' }))).toEqual(['In root, Explain "risks": whether risk 1 would be seen is "seen" or "unseen", and this one is "maybe"'])
  })

  test(`refuses a word past ${WORD_CHARS} characters, since a phone cannot break it`, () => {
    const long = "w".repeat(WORD_CHARS + 1)
    expect(said(explain({ ...NONE, decisions: JSON.stringify([["Ship it?", `Ship ${long} now.`, "It is ready."]]) }))).toEqual([`In root, Explain "decisions": a word is at most ${WORD_CHARS} characters, and the recommendation of decision 1 has one of ${WORD_CHARS + 1}: say it in shorter words`])
  })

  test("names every fault at once, field by field, so one try mends them all", () => {
    expect(
      said(
        explain({
          ...FULL,
          finding: marked("Nets are ordered. Rows hang in turn."),
          context: JSON.stringify([["One.", "tested"], ["Two.", "tested"], ["Three.", "tested"], ["Four.", "tested"]]),
          decisions: '[["Ship it?", "Ship it.", "It is ready. The list reads it."]]',
        }),
      ),
    ).toEqual([
      'In root, Explain "finding": the finding is one sentence, and "Nets are ordered. Rows hang in turn." holds 2: say the rest in context or in the rows',
      `In root, Explain "context": context is at most ${CONTEXT_SENTENCES} sentences, and this one holds 4: keep the ${CONTEXT_SENTENCES} the person needs`,
      'In root, Explain "decisions": why for decision 1 is one sentence, and "It is ready. The list reads it." holds 2: a row is a line, never a paragraph',
    ])
  })
})
