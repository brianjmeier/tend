import { defineTool, doneAll, json, refused, text, valueOf, type Answer, type CheckId, type GatedCall, type Json, type Ruling, type Settle, type Tend } from "tend"

import { inForce, ONS, readDecisions, replacementRefusal, scopeOf, type Decision, type Grants, type On, type Read } from "./decisions"
import { ASK_THROUGH_TEND, REVIEWER, reviewerRuling, reviewersRuling, ruleFor, sharedRuling, type Judged, type RuleId } from "./judging"
import { reviewCall, reviewerEnded, settleFrom, verdictCall, type Asked } from "./review"
import { decodeRules, narrowing, ruleOn, type Answered, type Rules } from "./rules"

const RULES_FILE = "safety-rules.rulesFile"
const OWN_RULES = ".pi/permissions.json"
const DECISIONS = "decisions"
const PERSONS_OWN = "A decision is the person's own: only their press saves or removes one."

type Loaded = { readonly kind: "loaded"; readonly rules: Rules; readonly narrow: Rules | null; readonly home: string } | { readonly kind: "refused"; readonly why: string }

type Bytes = { readonly kind: "text"; readonly text: string } | { readonly kind: "missing" } | { readonly kind: "failed"; readonly why: string }

const isMissing = (error: unknown): boolean => error instanceof Error && "kind" in error && error.kind === "missing"

const readText = async (tend: Tend, path: string): Promise<Bytes> => {
  try {
    return { kind: "text", text: new TextDecoder().decode(await tend.world.files.read(path)) }
  } catch (error) {
    if (isMissing(error)) return { kind: "missing" }
    return { kind: "failed", why: `${path} cannot be read: ${error instanceof Error ? error.message : String(error)}` }
  }
}

const parsed = (text: string): Json | null => {
  try {
    return JSON.parse(text) as Json
  } catch {
    return null
  }
}

const ownRules = async (tend: Tend, cwd: string | null): Promise<Rules | null | string> => {
  if (cwd === null) return null
  const own = await readText(tend, `${cwd}/${OWN_RULES}`)
  if (own.kind === "failed") return own.why
  const file = own.kind === "text" ? parsed(own.text) : null
  return file === null ? null : narrowing(file)
}

const load = async (tend: Tend, cwd: string | null): Promise<Loaded> => {
  const path = tend.setting(RULES_FILE, text)
  if (path.kind === "refused") return { kind: "refused", why: path.refusal.why }
  if (path.value.trim() === "") return { kind: "refused", why: `set ${RULES_FILE} in Home's settings: the shared rules file` }
  const home = tend.world.env.var("HOME")
  if (home === null || home === "") return { kind: "refused", why: "Safety needs HOME to expand ~/ in its rules." }
  const shared = await readText(tend, path.value)
  if (shared.kind === "missing") return { kind: "refused", why: `${path.value} is gone, so Safety judges nothing: put it back or choose another as ${RULES_FILE} in Home's settings` }
  if (shared.kind === "failed") return { kind: "refused", why: shared.why }
  const file = parsed(shared.text)
  if (file === null) return { kind: "refused", why: `${path.value} is not JSON` }
  const rules = decodeRules(file)
  if (typeof rules === "string") return { kind: "refused", why: `${path.value}: ${rules}` }
  const narrow = await ownRules(tend, cwd)
  if (typeof narrow === "string") return { kind: "refused", why: narrow }
  return { kind: "loaded", rules, narrow, home }
}

const cwdOf = (call: GatedCall): string | null => (call.gated.kind === "command" ? call.gated.cwd : null)

const answered = async (tend: Tend, call: GatedCall, decisions: readonly Decision[], project: string | null): Promise<Answered> => {
  const loaded = await load(tend, cwdOf(call))
  if (loaded.kind === "refused") return { kind: "ruled", ruling: { kind: "refuse", reason: loaded.why } }
  return ruleOn(call, { rules: loaded.rules, narrow: loaded.narrow, home: loaded.home, decisions, project })
}

const stored = async (tend: Tend): Promise<Read> => readDecisions(await tend.store.get(DECISIONS))

const idOf = (value: Json): string | null => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null
  const id = (value as { readonly [key: string]: Json }).id
  return typeof id === "string" ? id : null
}

const entries = (raw: Json | null): readonly Json[] => (Array.isArray(raw) ? raw : [])

const grantsFrom = (kind: string, on: string, pattern: string): Grants | string => {
  if (kind === "readOnlyGit") return on === "command" && pattern === "" ? { kind: "readOnlyGit" } : "a readOnlyGit decision is on command and names no pattern"
  if (kind !== "allow" && kind !== "refuse") return "grants is none of allow, refuse, readOnlyGit"
  if (!ONS.includes(on as On)) return `on is none of ${ONS.join(", ")}`
  if (pattern.trim() === "") return "an allow or refuse decision names the pattern it covers"
  return { kind, on: on as On, pattern }
}

const nowAt = (tend: Tend): string => new Date(tend.world.clock.now()).toISOString()

const answerOf = (verdict: Answered): Answer => {
  if (verdict.kind === "review") return doneAll({ answer: "review", reason: verdict.reason })
  return doneAll({ answer: verdict.ruling.kind, reason: verdict.ruling.reason })
}

const matched = (rule: RuleId) => async (_tend: Tend, call: GatedCall): Promise<true | null> => (ruleFor(call) === rule ? true : null)

const settled = async (tend: Tend, call: GatedCall, judged: Judged): Promise<Ruling> =>
  judged.kind === "ruled" ? judged.ruling : safetyRules.review(tend, call, { reason: judged.reason, helper: REVIEWER, needsWords: judged.needsWords })

export default defineTool({
  id: "safety-rules",
  settings: [{ id: RULES_FILE, label: "The shared rules file Safety judges by", default: "", control: { kind: "text" } }],
  secrets: [],
  actions: {
    classify: {
      says: "What the shared rules and the person's saved decisions say of a command run in cwd by the caller: allow, refuse, or review by a reviewer, and the rule that decided.",
      input: { command: "string", cwd: "string" },
      onlyReads: true,
      call: async (tend, input) => {
        const call: GatedCall = { check: "classify" as CheckId, caller: tend.caller, gated: { kind: "command", line: input.command, cwd: input.cwd }, at: nowAt(tend), madeBy: tend.madeBy }
        return answerOf(await answered(tend, call, (await stored(tend)).decisions, null))
      },
    },
    decisions: {
      says: "Every decision the person saved, each with whether it is in force now, and the stored ones that cannot be read, named.",
      input: {},
      onlyReads: true,
      call: async (tend) => {
        const read = await stored(tend)
        const at = nowAt(tend)
        return doneAll({ decisions: read.decisions.map((decision) => ({ ...decision, inForce: inForce(decision, at) })), skipped: read.skipped })
      },
    },
    save: {
      says: "Saves a decision of the person's. grants: allow or refuse calls of kind `on` that match `pattern`, or readOnlyGit (on command, pattern empty). scope and within: everyone (within empty), garden (a Tendy's id), role (its name) or project (its name). until: when it ends. replaces: the ids it ends.",
      input: {
        says: "string",
        grants: { type: "string", enum: ["allow", "refuse", "readOnlyGit"] },
        on: { type: "string", enum: ["command", "tool", "edit", "read", "mcp", "web", "other"] },
        pattern: "string",
        scope: { type: "string", enum: ["everyone", "garden", "role", "project"] },
        within: "string",
        until: "string",
        replaces: { type: "array", items: "string" },
      },
      onlyReads: false,
      call: async (tend, input) => {
        if (tend.caller.kind === "tendy") return refused("denied", PERSONS_OWN)
        if (input.says.trim() === "") return refused("invalid", "a decision says what the person decided")
        const grants = grantsFrom(input.grants, input.on, input.pattern)
        if (typeof grants === "string") return refused("invalid", grants)
        const scope = scopeOf(input.scope, input.within)
        if (typeof scope === "string") return refused("invalid", scope)
        const until = Date.parse(input.until)
        if (Number.isNaN(until) || until <= tend.world.clock.now()) return refused("invalid", `a decision ends in the future: ${input.until} is not a date and time to come`)
        const decision: Decision = { id: `dec-${tend.world.ids.mint()}`, says: input.says, grants, scope, until: new Date(until).toISOString(), savedAt: nowAt(tend), replaces: [...new Set(input.replaces)] }
        const outcome = { refusal: null as string | null }
        const written = await tend.store.update(DECISIONS, (raw) => {
          outcome.refusal = replacementRefusal(scope, decision.replaces, readDecisions(raw).decisions)
          if (outcome.refusal !== null) return raw
          return [...entries(raw).filter((entry) => !decision.replaces.includes(idOf(entry) ?? "")), decision]
        })
        if (outcome.refusal !== null) return refused("invalid", outcome.refusal)
        return written.kind === "written" ? doneAll({ saved: decision.id, ended: decision.replaces }) : refused("gone", "the call ended before the decision was kept")
      },
    },
    remove: {
      says: "Removes a saved decision by its id, so it covers nothing from now on.",
      input: { id: "string" },
      onlyReads: false,
      call: async (tend, input) => {
        if (tend.caller.kind === "tendy") return refused("denied", PERSONS_OWN)
        const outcome = { known: [] as string[], found: false }
        const written = await tend.store.update(DECISIONS, (raw) => {
          const held = entries(raw)
          outcome.known = held.flatMap((entry) => idOf(entry) ?? [])
          outcome.found = outcome.known.includes(input.id)
          return outcome.found ? held.filter((entry) => idOf(entry) !== input.id) : raw
        })
        if (!outcome.found) return refused({ kind: "unknown", closest: outcome.known.slice(0, 5) }, `no saved decision is called ${input.id}`)
        return written.kind === "written" ? doneAll({ removed: input.id }) : refused("gone", "the call ended before the decision was removed")
      },
    },
    review: {
      says: "A supervisor's own: hands a call the shared rules leave to judgment to the reviewer of the Tendy that made it, as mail from Tend, and waits for its verdict.",
      input: { call: "string", reason: "string", helper: "string", needsWords: "boolean" },
      onlyReads: false,
      call: (tend, input) => reviewCall(tend, input),
    },
    verdict: {
      says: 'Your answer to one check, once: verdict "allow" or "refuse", a short reason the person reads, and words: [] or one { tendy, quote } citing the line the person typed that an allow rests on.',
      input: {
        check: "string",
        verdict: { type: "string", enum: ["allow", "refuse"] },
        reason: "string",
        words: { type: "array", items: { type: "object", properties: { tendy: "string", quote: "string" } } },
      },
      onlyReads: false,
      call: (tend, input) => verdictCall(tend, input),
    },
  },
  listens: [],
  publishes: {},
  supervises: {
    covers: "owner",
    supervisors: [
      { id: "reviewer-runs-nothing", when: matched("reviewer-runs-nothing"), then: async (_tend, call) => reviewerRuling(call.gated) },
      { id: "native-asks", when: matched("native-asks"), then: async () => ({ kind: "refuse", reason: ASK_THROUGH_TEND }) },
      { id: "reviewers-by-hand", when: matched("reviewers-by-hand"), then: (tend, call) => settled(tend, call, reviewersRuling(call.gated)) },
      { id: "shared-rules", when: matched("shared-rules"), then: async (tend, call) => settled(tend, call, sharedRuling(await safetyRules.rule(tend, call, null), call.madeBy)) },
    ],
    helpers: [REVIEWER],
  },
  ended: (tend, tendy) => reviewerEnded(tend, tendy),
})

const decisionsOf = async (tend: Tend): Promise<Read | string> => {
  const read = valueOf(await tend.call("safety-rules.decisions", {}), "decisions", json)
  if (read.kind === "value") return readDecisions(read.value)
  return read.kind === "refused" ? read.refusal.why : "the decisions did not answer at once"
}

export const safetyRules = {
  rule: async (tend: Tend, call: GatedCall, project: string | null): Promise<Answered> => {
    const read = await decisionsOf(tend)
    if (typeof read === "string") return { kind: "ruled", ruling: { kind: "refuse", reason: `The person's saved decisions could not be read, so the rules judge nothing: ${read}` } }
    return answered(tend, call, read.decisions, project)
  },
  review: async (tend: Tend, call: GatedCall, asked: Asked): Promise<Settle> =>
    settleFrom(await tend.call("safety-rules.review", { call: JSON.stringify(call), reason: asked.reason, helper: asked.helper, needsWords: asked.needsWords })),
}
