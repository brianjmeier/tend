import { defineTool, refused, text, type Tend } from "tend"

import { autoMerge, BOT_NUDGE, draft, keepRules, liftGate, merge, MERGE_HOWS, mergeRules, ready, resolveBot, ruleMet, setGate } from "../landing"
import { askBot } from "../nudge"
import type { Refused } from "../reads"
import { RULE_KINDS } from "../rules"
import { edgesFollowRules } from "../train"
import { answered, PR, refOf } from "./answers"

const edgeLeft = (left: Refused): Refused => ({ kind: "refused", refusing: "unreachable", why: `the rules are written, but the train's edge for a removed after rule is still drawn: ${left.why}` })

const nudgeOf = (tend: Tend): string | null => {
  const read = tend.setting(BOT_NUDGE, text)
  return read.kind === "value" ? read.value : null
}

export const landingTools = {
  mergeRules: defineTool({
    says: `Set every rule a pull request must meet before it merges, beyond its gates, replacing the ones it has (an empty list clears them): any of ${RULE_KINDS}. preview, testRecord and approvals count only at the current head, and approvals never count Tend's own. While one is unmet Tend keeps it a draft with auto-merge off and refuses to merge it or mark it ready; once every rule holds it marks it ready and turns auto-merge on again. Only the person or whoever set a rule removes it; only the person clears a note.`,
    input: { ...PR, rules: { type: "array", items: "string" } },
    onlyReads: false,
    call: async (tend, input) => {
      const ref = refOf(input)
      const moved = await mergeRules(tend, ref, input.rules)
      const edges = await edgesFollowRules(tend, ref)
      return answered(edges === null || moved.kind === "refused" ? moved : edgeLeft(edges))
    },
  }),
  ruleMet: defineTool({
    says: "Record that a pull request's preview or testRecord rule is met at its head as GitHub shows it now, with the link to the comment on that pull request that shows it; a new head unmeets it.",
    input: { ...PR, rule: { type: "string", enum: ["preview", "testRecord"] }, link: "string" },
    onlyReads: false,
    call: async (tend, input) => answered(await ruleMet(tend, refOf(input), input.rule, input.link)),
  }),
  keepRules: defineTool({
    says: "Judge a pull request's merge rules and gates at its head now and write what they ask: draft or ready, auto-merge off or on, one comment saying why; a gate whose check passed lifts and its setter is told. facts (github.pulls' facts as JSON) and open (its repository's open pull request numbers) are read again by no one only when Tend's own code passes them; from a Tendy they are ignored and GitHub is read.",
    input: { ...PR, facts: { type: "string", optional: true }, open: { type: "array", items: "number", optional: true } },
    onlyReads: false,
    call: async (tend, input) => answered(await keepRules(tend, refOf(input), { facts: input.facts ?? null, open: input.open ?? [] })),
  }),
  setGate: defineTool({
    says: "Gate a pull request by name until a check named in until.check passes at its head: until then Tend keeps it a draft with auto-merge off, no one marks it ready, and only the person merges it. Tend tells you when it lifts. You replace only a gate you set.",
    input: { ...PR, name: "string", until: { type: "object", properties: { check: "string" } } },
    onlyReads: false,
    call: async (tend, input) => answered(await setGate(tend, refOf(input), input.name, input.until)),
  }),
  liftGate: defineTool({
    says: "Lift a pull request's gate by name. A gate lifts by itself when its check passes at the head; lifting one by hand is the person's, never a Tendy's.",
    input: { ...PR, name: "string" },
    onlyReads: false,
    call: async (tend, input) => answered(await liftGate(tend, refOf(input), input.name)),
  }),
  merge: defineTool({
    says: "Merge a pull request at the head GitHub shows now, by squash, merge or rebase. Only its holder (pr.held) or the person's own press merges it. Refused while a gate GitHub judges is unmet, a merge rule is unmet at that head, the person's Draft press holds it, or a named gate holds it (only the person merges past one). Where its base branch takes a merge queue, it joins the queue at that head instead and answers queued with its position: the queue lands it with its own method, so that is done.",
    input: { ...PR, how: { type: "string", enum: MERGE_HOWS } },
    onlyReads: false,
    call: async (tend, input) => answered(await merge(tend, refOf(input), input.how)),
  }),
  ready: defineTool({
    says: "Mark a draft pull request ready for review. Refused while CI is not green, it is stacked, it is an ADR (only the person readies one), a gate holds it, a merge rule is unmet at its head, or the person's Draft press holds it.",
    input: PR,
    onlyReads: false,
    call: async (tend, input) => answered(await ready(tend, refOf(input))),
  }),
  draft: defineTool({
    says: "Put a pull request back to draft. The person's own press also holds it: no one else merges it or marks it ready, and no keep readies it, until their own pr.merge.",
    input: PR,
    onlyReads: false,
    call: async (tend, input) => answered(await draft(tend, refOf(input))),
  }),
  autoMerge: defineTool({
    says: "The person's Auto merge press: GitHub merges the pull request once it may, or no longer does. Refused to anyone but the person, and turning on is refused to a draft, a gated pull request or one with unmet merge rules.",
    input: { ...PR, on: "boolean" },
    onlyReads: false,
    call: async (tend, input) => answered(await autoMerge(tend, refOf(input), input.on)),
  }),
  askBot: defineTool({
    says: "Ask the review bot for a review: posts exactly the comment the person's pr.botAsk setting names, which names the bot with @. Up to three asks a head, at least 15 minutes apart, counted from Tend's own record; only while the pull request is open, not a draft, has no conflicts, every check but the bot's own is green, the bot's own check is not running, the head is as old as pr.botNudgeAfter and the bot has left no review on that commit. Called by hand or by Tend's clock, the rule decides: where no ask is due it posts nothing and says why in one line, because each ask spends one of the three. After three asks with no review on the commit, Tend's clock asks the bot to resolve its threads.",
    input: PR,
    onlyReads: false,
    call: async (tend, input) => answered(await askBot(tend, refOf(input))),
  }),
  resolveBot: defineTool({
    says: "Ask the review bot to resolve its threads: posts exactly the comment the person's pr.botNudge setting names, once per head; asked again at the same head it posts nothing and says so.",
    input: PR,
    onlyReads: false,
    call: async (tend, input) => {
      const nudge = nudgeOf(tend)
      return nudge === null ? refused("invalid", `the value chosen for ${BOT_NUDGE} does not read as text; choose it again in settings`) : answered(await resolveBot(tend, refOf(input), nudge))
    },
  }),
}
