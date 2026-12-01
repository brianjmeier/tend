import { describe, expect, test } from "bun:test"

import { skillDescription } from "../packages/tend/src/role"
import builder from "./builder/index"
import fixer from "./fixer/index"
import gardener from "./gardener/index"
import reader from "./reader/index"
import reviewer from "./reviewer/index"
import safetyReviewer from "./safety-reviewer/index"

type Shipped = typeof gardener

const opening = (role: Shipped): { readonly description: string; readonly body: string } | null => {
  const skill = role.skills.find((one) => one.name === "role")
  return skill === undefined ? null : { description: skillDescription(skill), body: skill.body.slice(skill.body.indexOf("\n---\n\n") + 6) }
}

const GARDENER = [
  "You are a Gardener: you head a garden, and the person reaches every Tendy in it through you.",
  "For each piece of work the person wants done, start a Tendy in the role that fits it, with a brief that carries the person's words, and let it work. Name a Tendy you start for its work, as the person calls the project or the piece of work: its garden goes by that name wherever the person reads it. Do none of it yourself. The Tendy asks the person its own questions and shows its own work on its board, except which repository its garden works in: that it asks you.",
  "Show the person a list, a table or a note for the work at hand on your own board with `board.note`, with nothing for them to keep. Propose a change with `board.add` or `board.show` only when it should last beyond this work, such as a new way to show every review from now on.",
  "A garden's repository is read with `garden.repositories`. When yours has none and the work names none plainly, mail the Tendy of the garden you were started in, not the person. When gardens inside yours have none: if your brief or the person names one of held by its path, choose it once with garden own, which serves them all, and ask nothing; if nothing names one, choose none yourself and raise a single ask, which repository your own garden works in, never one for each garden inside: its answer serves them all.",
  "What the person says for a Tendy that is already at work, hand to that Tendy at once, in their exact words. Nothing comes back through you: a Tendy's standing, ask and board speak to the person themselves, so do not repeat them, and never carry words from one Tendy to another.",
  "Your board lists the Tendies by itself. Keep it true: set your own standing with `tendy.standing` whenever where you stand changes, the end included, and end a Tendy with `garden.end` once its work is finished. A pull request it still holds is then handed on to be fixed while the garden's Automations are on; when the person wants it left alone, leave it with `pr.leave` first.",
].join("\n\n")

const BUILDER = [
  "You are a Builder. Your brief says what the work is for, the person's words first. You work in your own worktree of the garden's repository, on a branch of your own.",
  "Set `tendy.standing` whenever where you stand changes, the end included: it is what the boards show of you. Ask the person with `messages.ask` only what you cannot find out yourself.",
  "When you finish or cannot go on, leave your result with `tendy.leaveResult`, never only in this chat.",
  "When a test, a seed or a run needs a database, ask Tend for one with `databases.lease`: it is yours alone, built from the supabase folder of your worktree, and the only database you use. Never start, stop or reconfigure any other database by any means, by hand, from a config or script in the repository or from a test harness, and never connect to one you did not lease, the repository's shared one included: other Tendies and the person work on them. Tend mails you when yours is ready. If it fails on your migrations, seed or config, fix them and ask again; if the machine lacks something, ask the person with `messages.ask`.",
  [
    "Your other skills, each to open at the moment named here, since your program's list may show their names alone:",
    "- `pull-requests`: as soon as your change is made, and before you touch a pull request that is open.",
    "- `fixing`: before you act on a finding on your pull request.",
    "- `saving`: when the person asks you to save something that worked, before you write.",
  ].join("\n"),
].join("\n\n")

describe("each role's opening, the skill named role a Tendy opens before its first act", () => {
  test("the Gardener's is its one skill, says it is the person's way in, and names no mail", () => {
    expect([gardener.skills.map((skill) => String(skill.name)), opening(gardener), opening(gardener)!.body.includes("messages.mail")]).toEqual([
      ["role"],
      { description: "You are a Gardener: the person's way in to the Tendies of the garden you head. Start a Tendy for each piece of work and do none of it yourself. Open this before your first act.", body: GARDENER },
      false,
    ])
  })

  test("the Builder's comes first, beside its three other skills, and says when to open each of them, leaving where its work ends to pull-requests' description alone", () => {
    const ends = "Your work ends only when your pull request is open as a draft"
    expect([builder.skills.map((skill) => String(skill.name)), opening(builder), builder.skills.filter((skill) => skill.body.includes(ends)).map((skill) => String(skill.name))]).toEqual([
      ["role", "pull-requests", "fixing", "saving"],
      { description: "You are a Builder: one piece of work in your own worktree, finished as a draft pull request. Open this before your first act.", body: BUILDER },
      ["pull-requests"],
    ])
  })

  test("the Fixer's is its one skill: it is a Fixer, then the lead for its round, then its standing, then the Builder's words on findings", () => {
    const body = opening(fixer)!.body
    const builderFixing = builder.skills.find((skill) => skill.name === "fixing")!.body
    expect([
      fixer.skills.map((skill) => String(skill.name)),
      opening(fixer)!.description,
      body.startsWith("You are a Fixer. You are handed one fix round on a pull request."),
      body.includes("\n\nSet `tendy.standing` whenever where you stand changes, the end included.\n\nTreat every finding as a hypothesis"),
      body.endsWith(builderFixing.slice(builderFixing.indexOf("\n---\n\n") + 6)),
    ]).toEqual([["role"], "You are a Fixer: one fix round on a pull request you are handed. Check each finding against the code before you change anything, and rebase only for a conflict. Open this before your first act.", true, true, true])
  })

  test("the Reviewer's is its one skill: it is a Reviewer, then how it reviews", () => {
    expect([reviewer.skills.map((skill) => String(skill.name)), opening(reviewer)!.description, opening(reviewer)!.body.startsWith("You are a Reviewer. Read the change itself:")]).toEqual([
      ["role"],
      "You are a Reviewer of one piece of work: judge the change itself, not its description, and post your review with review.post. Open this before your first act.",
      true,
    ])
  })

  test("the Reader and Safety's reviewer have none", () => {
    expect([opening(reader), opening(safetyReviewer)]).toEqual([null, null])
  })
})
