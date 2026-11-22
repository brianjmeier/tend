import { decodeWith, defineRole, dict, flag, getTendy, json, list, nullable, outcomeOf, refusal, refusesNothing, struct, text, valueOf, whole, type Got, type Json, type Outcome, type Tend } from "tend"

import { REVIEW_APPROVED } from "../reviewer/outcomes"

const FIXING = `You are handed one fix round on a pull request: the findings its review left, a failing check, a conflict with its base, a stacked base that moved, or a rebase GitHub refused. Start with "git status" in your worktree, and commit only on the pull request's own branch. When the round is done, leave your result with \`tendy.leaveResult\`: the outcome \`fixed\`, or \`nothing to change\`, and in its words the pull request's link, its head commit and what you changed.

Treat every finding as a hypothesis: check it against the code before you change anything, then test and typecheck the scope you touched.

Answer each finding where it was made, with \`pr.reply\`, saying what you changed or why it does not hold. Report your plan as you go with \`pr.progress\`: one step per item, and one for the tests you ran, each when it starts and again when it ends.

A round with nothing to change leaves the head exactly as it is: no rebase, squash, amend or push.

Rebase or force-push only for a conflict, a stacked base that moved, or a rebase GitHub refused, never because the branch is behind the default branch.

## A conflicting draft

When the pull request is a draft and conflicts with its base, or its stacked base moved, the round is a rebase-only pass: rebase it onto its base, resolve the conflicts, run the tests and typechecks the rebase touched, and push. Fix no review finding and no failing check, and do not mark it ready: it stays a draft.

## The adr label

On a pull request with the adr label, every push waits for the person, a rebase-only pass included: commit locally, and push only after they say "Push it."

Only when a question the person must answer blocks the round, ask it with \`messages.ask\` in one or two sentences and wait for them.`

const DELEGATING = `Start a Tendy with \`garden.start\` for each piece of work that should be seen as its own, naming the role that does it and a brief that says what the work is for. Do not use your program's own subagents for that work: their work runs where nobody sees or judges it.

- Say where it starts. \`inside\` starts it in your own garden, for work it does for you alone. \`beside\` starts it next to you, in the garden you stand in, as a peer on the same project.
- Name each Tendy by its name, as \`garden.peers\` lists it, and write to it with \`messages.mail\`.
- When you brief a Tendy whose work ends in a pull request, do not restate what happens to a pull request after it opens; write "open it as a draft".
- When a brief passes on words the person typed to you, quote them exactly and mark them as the person's own, so whoever judges the work can find them where the person said them.`

export const OWED_LOOK_MS = 120_000

export const LETTER_LOG_LINES = 20

export const TOLD_AT_MOST = 200

export const TOLD = "fixer.told"

export const READY_LOOK_MS = 120_000

export const SETTLED_PULLS = "fixer.settled"

export const DRAFTS_TOLD = "fixer.draftsTold"

type PullRequest = { readonly link: string; readonly owner: string; readonly repo: string; readonly number: number }

type Debt = { readonly owes: string; readonly to: string; readonly id: string; readonly why: string }

const PULL_LINK = /https:\/\/[^\s/]+\/([^\s/]+)\/([^\s/]+)\/pull\/(\d+)/

const SETTLED: Outcome = { kind: "settled" }

type Gate = { readonly gate: string; readonly holds: boolean; readonly why: string }

const gate = struct<Gate>({ gate: text, holds: flag, why: text })

const debt = struct<Debt>({ owes: text, to: text, id: text, why: text })

const owing = struct<{ readonly kind: string; readonly debts: readonly Debt[]; readonly followUps: readonly Debt[] }>({ kind: text, debts: list(debt), followUps: list(debt) })

const nothing = struct<{ readonly kind: string; readonly why: string; readonly followUps: readonly Debt[] }>({ kind: text, why: text, followUps: list(debt) })

const pullRequestIn = (words: string): PullRequest | null => {
  const found = PULL_LINK.exec(words)
  return found === null ? null : { link: found[0], owner: found[1]!, repo: found[2]!, number: Number(found[3]) }
}

type CheckLog = { readonly check: string; readonly conclusion: string; readonly url: string; readonly log: string | null; readonly fromLine: number; readonly toLine: number; readonly ofLines: number; readonly cut: string | null }

const checkLog = struct<CheckLog>({ check: text, conclusion: text, url: text, log: nullable(text), fromLine: whole, toLine: whole, ofLines: whole, cut: nullable(text) })

const short = (head: string): string => head.slice(0, 7)

const logLines = (one: CheckLog): readonly string[] => {
  if (one.log === null) return [`  ${one.check} (${one.conclusion}): ${one.cut ?? `read it at ${one.url}`}`]
  const shown = one.log.split("\n").slice(-LETTER_LOG_LINES)
  return [`  ${one.check} (${one.conclusion}), lines ${one.toLine - shown.length + 1} to ${one.toLine} of its log; the whole log is at ${one.url}:`, ...shown.map((line) => `    ${line}`)]
}

const unreadLine = (got: Exclude<Got<unknown>, { readonly kind: "value" }>): string => `  its logs were not read: ${got.kind === "refused" ? got.refusal.why : "pr.logs waits to be let through"}`

const checkLines = async (tend: Tend, pull: PullRequest, head: string): Promise<readonly string[]> => {
  const read = await tend.call("pr.logs", { owner: pull.owner, repo: pull.repo, number: pull.number })
  const at = valueOf(read, "head", text)
  if (at.kind !== "value") return [unreadLine(at)]
  if (at.value !== head) return [`  its logs were not read: the head moved to ${short(at.value)} since`]
  const checks = valueOf(read, "checks", list(checkLog))
  if (checks.kind !== "value") return [unreadLine(checks)]
  if (checks.value.length === 0) return ["  no failing check run at the head has a log GitHub keeps"]
  return checks.value.flatMap(logLines)
}

const debtLines = async (tend: Tend, pull: PullRequest, head: string, one: Debt): Promise<readonly string[]> => {
  const line = `- ${one.owes}, owed to ${one.to}: ${one.why}`
  return one.id.startsWith("ci:") ? [line, ...(await checkLines(tend, pull, head))] : [line]
}

const owedLetter = async (tend: Tend, pull: PullRequest, head: string, debts: readonly Debt[]): Promise<string> => {
  const lines: string[] = [`Your pull request ${pull.link} at ${short(head)} owes:`]
  for (const one of debts) lines.push(...(await debtLines(tend, pull, head, one)))
  return lines.join("\n")
}

const toldEntry = (pull: PullRequest, one: Debt): string => `${pull.link} ${one.id}`

const ownPullRequest = async (tend: Tend): Promise<PullRequest | null> => {
  if (tend.caller.who.kind !== "tendy") return null
  const result = getTendy(tend.roster(), tend.caller.who.tendy)?.result ?? null
  return result === null ? null : pullRequestIn(result.words)
}

const debtsOf = (owed: Json): Got<readonly Debt[]> => {
  const asOwed = decodeWith(owing, owed)
  if (asOwed.kind === "decoded" && asOwed.value.kind === "owed") return { kind: "value", value: asOwed.value.debts }
  const asNothing = decodeWith(nothing, owed)
  if (asNothing.kind === "decoded" && asNothing.value.kind === "nothing") return { kind: "value", value: [] }
  return { kind: "refused", refusal: refusal("invalid", `pr.owes answered what is owed in a shape the Fixer does not read: ${JSON.stringify(owed)}`) }
}

const toldOf = async (tend: Tend): Promise<readonly string[]> => {
  const kept = await tend.store.get(TOLD)
  return Array.isArray(kept) ? kept.filter((one): one is string => typeof one === "string") : []
}

const tellOwed = async (tend: Tend, pull: PullRequest): Promise<Outcome> => {
  if (tend.caller.who.kind !== "tendy") return SETTLED
  const asked = await tend.call("pr.owes", { owner: pull.owner, repo: pull.repo, number: pull.number })
  const owed = valueOf(asked, "owed", json)
  if (owed.kind !== "value") return outcomeOf(owed)
  const head = valueOf(asked, "head", text)
  if (head.kind !== "value") return outcomeOf(head)
  const debts = debtsOf(owed.value)
  if (debts.kind !== "value") return outcomeOf(debts)
  const told = await toldOf(tend)
  const untold = debts.value.filter((one) => !told.includes(toldEntry(pull, one)))
  if (untold.length === 0) return SETTLED
  const mailed = await tend.call("messages.mail", { to: tend.caller.who.tendy, body: await owedLetter(tend, pull, head.value, untold) })
  if (mailed.kind !== "done") return outcomeOf(mailed)
  await tend.store.put(TOLD, [...told, ...untold.map((one) => toldEntry(pull, one))].slice(-TOLD_AT_MOST))
  return SETTLED
}

export const draftLetter = (link: string, why: string): string => `Your pull request ${link} stays a draft: ${why}`

const holds = (gates: readonly Gate[], name: string): boolean => gates.some((one) => one.gate === name && one.holds)

const settledOf = async (tend: Tend): Promise<readonly string[]> => {
  const kept = await tend.store.get(SETTLED_PULLS)
  return Array.isArray(kept) ? kept.filter((one): one is string => typeof one === "string") : []
}

const draftsToldOf = async (tend: Tend): Promise<{ readonly [link: string]: string }> => {
  const kept = decodeWith(dict(text, text), await tend.store.get(DRAFTS_TOLD))
  return kept.kind === "decoded" ? kept.value : {}
}

const approvedPullRequest = async (tend: Tend): Promise<PullRequest | null> => {
  const approved = await tend.store.get(REVIEW_APPROVED)
  if (typeof approved !== "string") return null
  const pull = await ownPullRequest(tend)
  if (pull === null || pullRequestIn(approved)?.link !== pull.link) return null
  return (await settledOf(tend)).includes(pull.link) ? null : pull
}

const settle = async (tend: Tend, pull: PullRequest): Promise<Outcome> => {
  await tend.store.put(SETTLED_PULLS, [...(await settledOf(tend)), pull.link])
  return SETTLED
}

const tellDraft = async (tend: Tend, pull: PullRequest, why: string): Promise<Outcome> => {
  if (tend.caller.who.kind !== "tendy") return SETTLED
  const told = await draftsToldOf(tend)
  if (told[pull.link] === why) return SETTLED
  const mailed = await tend.call("messages.mail", { to: tend.caller.who.tendy, body: draftLetter(pull.link, why) })
  if (mailed.kind !== "done") return outcomeOf(mailed)
  await tend.store.put(DRAFTS_TOLD, { ...told, [pull.link]: why })
  return SETTLED
}

const markReady = async (tend: Tend, pull: PullRequest): Promise<Outcome> => {
  const ref = { owner: pull.owner, repo: pull.repo, number: pull.number }
  const read = valueOf(await tend.call("pr.gates", ref), "gates", list(gate))
  if (read.kind === "refused" && read.refusal.kind.kind === "gone") return settle(tend, pull)
  if (read.kind !== "value") return outcomeOf(read)
  if (holds(read.value, "ready")) return settle(tend, pull)
  if (!holds(read.value, "ciGreen")) return SETTLED
  const readied = await tend.call("pr.ready", ref)
  if (readied.kind === "done" || (readied.kind === "refused" && readied.refusal.kind.kind === "gone")) return settle(tend, pull)
  if (readied.kind === "refused" && readied.refusal.kind.kind === "denied") return tellDraft(tend, pull, readied.refusal.why)
  return outcomeOf(readied)
}

export default defineRole({
  id: "fixer",
  tools: [
    "pr.find",
    "pr.view",
    "pr.diff",
    "pr.logs",
    "pr.owes",
    "pr.reply",
    "pr.progress",
    "pr.edit",
    "pr.attach",
    "pr.resolveBot",
    "push.push",
    "push.squash",
    "tunnels.tunnel",
    "tunnels.closeTunnel",
    "tunnels.list",
    "databases.lease",
    "databases.held",
    "databases.release",
    "messages.mail",
    "files.give",
    "messages.ask",
    "messages.withdraw",
    "tendy.listen",
    "tendy.unlisten",
    "tendy.listeners",
    "tendy.leaveResult",
    "tendy.result",
    "tendy.proposeName",
    "pr.gates",
    "pr.ready",
  ],
  listens: [
    { id: "owed", every: OWED_LOOK_MS, when: ownPullRequest, then: tellOwed },
    { id: "ready", every: READY_LOOK_MS, when: approvedPullRequest, then: markReady },
  ],
  skills: [
    { name: "fixing", description: "How you carry out the fix round you are handed on a pull request. Read it before you change anything.", body: FIXING },
    { name: "delegating", description: "How you hand a piece of work to another Tendy. Read it before your first start.", body: DELEGATING },
  ],
  settings: [{ id: "fixer.repository", label: "The repository each Fixer works in, in a worktree of its own", default: "", control: { kind: "repository" }, refuses: refusesNothing }],
  secrets: [],
  template: "pull-request",
  helpers: [],
  carries: [],
  worksIn: { kind: "worktree", repository: "fixer.repository" },
})
