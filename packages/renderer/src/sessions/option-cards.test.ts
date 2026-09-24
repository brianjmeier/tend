import { describe, expect, test } from "bun:test"

import { askOf, answerOfQuestions, leafOf, nextCardOf, questionsOf } from "./option-cards"

describe("an ask as option cards", () => {
  test("a select lists its options as lettered cards; the program's lean wears the chip", () => {
    const ask = askOf({
      requestId: "r1",
      kind: "select",
      title: "Two honest scopes",
      options: [
        { value: "emit", label: "Emit only — ~1 day" },
        { value: "deliver", label: "Emit + deliver: ~3 days, touches RLS" },
        { value: "neither", label: "Neither" },
      ],
      lean: "emit",
    })
    expect(ask.cards.map((card) => [card.letter, card.title, card.body ?? null, card.lean ?? false])).toEqual([
      ["A", "Emit only", "~1 day", true],
      ["B", "Emit + deliver", "~3 days, touches RLS", false],
      ["C", "Neither", null, false],
    ])
    /* The card answers by the option's VALUE, whatever its label says. */
    expect(ask.cards[1]!.answer).toEqual({ kind: "choice", value: "deliver" })
    expect(ask.composerAnswers).toBe(false)
    expect(ask.freeform).toBe(false)
    /* An option with a description of its own keeps it as the body. */
    expect(askOf({ requestId: "r1b", kind: "select", options: [{ value: "a", label: "A: not a body", description: "the body" }] }).cards[0])
      .toMatchObject({ title: "A: not a body", body: "the body" })
  })

  test("a permission is its program's own verdicts as cards; a text ask is answered by the composer", () => {
    const permission = askOf({ requestId: "r2", kind: "permission", message: "Touch RLS?", options: [{ value: "allow", label: "Yes" }, { value: "deny", label: "No" }] })
    expect(permission.cards.map((card) => card.title)).toEqual(["Yes", "No"])
    expect(permission.cards[0]!.answer).toEqual({ kind: "choice", value: "allow" })
    const text = askOf({ requestId: "r3", kind: "text", placeholder: "main" })
    expect(text.cards).toEqual([])
    expect(text.composerAnswers).toBe(true)
    expect(text.placeholder).toBe("main")
    expect(text.title).toBe("Your words")
  })

  test("a select that also takes the person's words says so; the words are never a card", () => {
    const ask = askOf({ requestId: "r4", kind: "select", options: [{ value: "one", label: "One file" }], allowFreeform: true })
    expect(ask.freeform).toBe(true)
    expect(ask.cards.map((card) => card.title)).toEqual(["One file"])
  })

  test("a secret is a secret: no cards, never the composer, its address beside it", () => {
    const secret = askOf({ requestId: "r5", kind: "secret", title: "Paste the authorization code", open: "https://accounts.google.com/o/oauth2/auth?x=1", placeholder: "never" })
    expect(secret.cards).toEqual([])
    expect(secret.composerAnswers).toBe(false)
    expect(secret.placeholder).toBe("")
    expect(secret.secret).toEqual({ open: "https://accounts.google.com/o/oauth2/auth?x=1" })
    expect(askOf({ requestId: "r6", kind: "secret" })).toMatchObject({ title: "Secret", secret: {} })
  })

  test("↑↓ walk the cards and wrap; a letter jumps to its card; the rest is not theirs (null)", () => {
    expect(nextCardOf("ArrowDown", null, 3)).toBe(0)
    expect(nextCardOf("ArrowDown", 2, 3)).toBe(0)
    expect(nextCardOf("ArrowUp", null, 3)).toBe(2)
    expect(nextCardOf("ArrowUp", 0, 3)).toBe(2)
    expect(nextCardOf("b", 0, 3)).toBe(1)
    expect(nextCardOf("z", 0, 3)).toBeNull()
    expect(nextCardOf("b", 1, 3)).toBe(1)
    expect(nextCardOf("Enter", 1, 3)).toBeNull()
    expect(nextCardOf("ArrowDown", 0, 0)).toBeNull()
  })
})

describe("a questions ask is a group of independent answers", () => {
  const group = {
    requestId: "g1",
    kind: "questions" as const,
    questions: [
      { id: "scope", kind: "select" as const, title: "Which scope?", options: [{ value: "dashboard", label: "Dashboard — fast" }, { value: "shared", label: "Shared" }] },
      { id: "lanes", kind: "select" as const, title: "Which lanes?", multiple: true, options: [{ value: "a", label: "A" }, { value: "b", label: "B" }] },
      { id: "why", kind: "text" as const, title: "Why?", placeholder: "Because" },
      { id: "code", kind: "secret" as const, title: "Code" },
    ],
  }

  test("the composer never answers a group, and every question keeps its own id and exact values", () => {
    const facts = askOf(group)
    expect(facts.composerAnswers).toBe(false)
    expect(facts.freeform).toBe(false)
    expect(facts.cards).toEqual([])
    expect(facts.group?.map((question) => question.id)).toEqual(["scope", "lanes", "why", "code"])
    expect(facts.group?.[0]?.choices.map((choice) => [choice.value, choice.title, choice.body ?? null])).toEqual([
      ["dashboard", "Dashboard", "fast"],
      ["shared", "Shared", null],
    ])
    expect(facts.group?.[1]?.multiple).toBe(true)
    expect(facts.group?.[2]?.placeholder).toBe("Because")
    expect(questionsOf(group)).toHaveLength(4)
  })

  test("a single select that takes several wears the same group: one question, no cards, never the composer", () => {
    const facts = askOf({ requestId: "m1", kind: "select", title: "Lanes", multiple: true, options: [{ value: "a", label: "A" }] })
    expect(facts.cards).toEqual([])
    expect(facts.composerAnswers).toBe(false)
    expect(facts.groupSingle).toBe(true)
    expect(facts.group?.[0]).toMatchObject({ id: "m1", kind: "select", multiple: true, choices: [{ value: "a", title: "A" }] })
  })

  test("a leaf names the exact value; a group answer keeps every association, or is null until whole", () => {
    const questions = questionsOf(group)
    expect(leafOf(questions[0]!, { choice: "shared" })).toEqual({ kind: "choice", value: "shared" })
    expect(leafOf(questions[1]!, { choices: ["b", "a"] })).toEqual({ kind: "choices", values: ["b", "a"] })
    expect(leafOf(questions[1]!, {})).toBeNull()
    expect(leafOf(questions[2]!, { text: "" })).toBeNull()
    expect(leafOf(questions[2]!, { text: "because" })).toEqual({ kind: "text", text: "because" })
    expect(leafOf(questions[3]!, { text: "s3cret" })).toEqual({ kind: "text", text: "s3cret" })
    expect(answerOfQuestions(questions, { scope: { choice: "dashboard" } }, false)).toBeNull()
    expect(answerOfQuestions(questions, {
      scope: { choice: "dashboard" }, lanes: { choices: ["a"] }, why: { text: "because" }, code: { text: "s3cret" },
    }, false)).toEqual({ kind: "answers", answers: [
      { questionId: "scope", answer: { kind: "choice", value: "dashboard" } },
      { questionId: "lanes", answer: { kind: "choices", values: ["a"] } },
      { questionId: "why", answer: { kind: "text", text: "because" } },
      { questionId: "code", answer: { kind: "text", text: "s3cret" } },
    ] })
    /* A single multiple select submits its one leaf, not a group. */
    const single = questionsOf({ requestId: "m1", kind: "select", multiple: true, options: [{ value: "a", label: "A" }] })
    expect(answerOfQuestions(single, { m1: { choices: ["a"] } }, true)).toEqual({ kind: "choices", values: ["a"] })
  })

  test("an option's own description wins over a split label, and duplicate labels keep their distinct values", () => {
    const facts = askOf({ requestId: "g9", kind: "questions", questions: [
      { id: "pick", kind: "select", title: "Pick one", options: [
        { value: "first", label: "Same label", description: "the first" },
        { value: "second", label: "Same label", description: "the second" },
      ] },
    ] })
    expect(facts.group?.[0]?.choices).toEqual([
      { value: "first", title: "Same label", body: "the first" },
      { value: "second", title: "Same label", body: "the second" },
    ])
  })
})

test("a permission's address is the card's own press, never a secret's follow-through; a select's or an empty one is nothing (C7)", () => {
  const url = "https://auth.example.test/device"
  const permission = askOf({ requestId: "p", kind: "permission", open: url, options: [{ value: "accept", label: "I've completed it" }, { value: "decline", label: "Decline" }] })
  expect(permission.open).toBe(url)
  expect(permission.secret).toBeUndefined()
  expect(permission.cards.map((card) => card.answer)).toEqual([{ kind: "choice", value: "accept" }, { kind: "choice", value: "decline" }])
  expect(askOf({ requestId: "e", kind: "permission", open: "", options: [] }).open).toBeUndefined()
  expect(askOf({ requestId: "s", kind: "select", open: url, options: [{ value: "a", label: "A" }] }).open).toBeUndefined()
  expect(askOf({ requestId: "k", kind: "secret", open: url }).secret).toEqual({ open: url })
})
