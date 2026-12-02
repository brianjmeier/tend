import { describe, expect, test } from "bun:test"

import { ToolkitId, type GatedCall, type Roster, type RosterEntry, type Settle } from "tend"

import { RoleId, TendyId } from "../../packages/protocol/src/index"
import type { MachineId } from "../../packages/world/src/index"

import { callerIn, command, HOME, programCall, toolCall } from "./calls"
import { NATIVE_ASK_GOES, nativeAskRuling, PERSON_CHOOSES, READS_IN_REACH, readLine, readsJudged, REQUEST_NEEDS_WORDS, REVIEWER_RUNS_NOTHING, REVIEWERS_LISTED, reviewerRuling, reviewersRuling, RULES, ruleFor, sharedRuling, UNREAD_LINE, type RuleId } from "./judging"
import { UNMATCHED } from "./rules"
import { reviewerOf, sameReviewer } from "../pr/reviewers"

const outsideList = (name: string): string => `${name} is not on the person's list of reviewers. ${REQUEST_NEEDS_WORDS} The person adds names under Settings › Home and gardens › Pull requests › Who is asked to review.`

const LISTENER = { kind: "listener", listener: "keep" } as GatedCall["madeBy"]
const CALLER: GatedCall["madeBy"] = { kind: "caller" }
const WRITTEN = { kind: "written", listener: "keep" } as GatedCall["madeBy"]
const VIEW = toolCall("pr.view", { owner: "o", repo: "r", number: 1 }).gated

const asReviewer = (call: GatedCall): GatedCall => ({ ...call, caller: callerIn("t-home", "safety-reviewer", "t-9") })

const entry = (id: string, name: string, parent: string | null, helping: string | null): RosterEntry => ({
  id: TendyId.spelled(id),
  name,
  role: RoleId.spelled("builder"),
  parent: parent === null ? null : TendyId.spelled(parent),
  machine: "home" as MachineId,
  worktree: null,
  state: { kind: "idle" },
  helping: helping === null ? null : ToolkitId.spelled(helping),
  turns: 0,
  result: null, runsOn: null,
})

const ROSTER: Roster = {
  entries: [
    entry("t-lead", "lead", null, null),
    entry("t-7", "builder", "t-lead", null),
    entry("t-8", "reviewer", "t-lead", null),
    entry("t-70", "below", "t-7", null),
    entry("t-71", "twin", "t-7", null),
    entry("t-72", "twin", "t-7", null),
    entry("t-80", "nephew", "t-8", null),
    entry("t-9", "safety reviewer", "t-7", "safety-rules"),
    entry("t-other", "other", null, null),
    entry("t-90", "stranger", "t-other", null),
  ],
}

const CALLS: readonly (readonly [string, GatedCall, RuleId])[] = [
  ["the reviewer reading the window's credential", asReviewer(command("cat ~/Library/Application\\ Support/dev.tend/credentials/app")), "window-credential"],
  ["the reviewer's verdict", asReviewer(toolCall("safety-rules.verdict", { check: "check-1" })), "reviewer-runs-nothing"],
  ["the reviewer's own command", asReviewer(command("touch made")), "reviewer-runs-nothing"],
  ["the reviewer's native ask", asReviewer(programCall("other", null, "AskUserQuestion")), "reviewer-runs-nothing"],
  ["a native ask", programCall("other", null, "AskUserQuestion"), "native-asks"],
  ["pi's native ask", programCall("other", null, "ask_user"), "native-asks"],
  ["the pr toolkit's review request", toolCall("pr.requestReview", { pr: 12, reviewers: ["someone"] }), "reviewers-by-hand"],
  ["gh pr edit --add-reviewer", command("gh pr edit 12 --add-reviewer someone"), "reviewers-by-hand"],
  ["gh pr edit --repo .. --add-reviewer=", command("gh pr edit 12 --repo acme/app --add-reviewer=someone"), "reviewers-by-hand"],
  ["gh pr create -dr", command("gh pr create -dr someone --title t"), "reviewers-by-hand"],
  ["a quoted flag", command(`gh pr edit 12 "--add-reviewer" someone`), "reviewers-by-hand"],
  ["through a wrapper", command("timeout 30 gh pr edit 12 --reviewer someone"), "reviewers-by-hand"],
  ["a later link of a chain", command("git status && /usr/local/bin/gh pr edit 12 --add-reviewer someone"), "reviewers-by-hand"],
  ["gh api requested_reviewers", command("gh api repos/acme/app/pulls/12/requested_reviewers -f reviewers[]=someone"), "reviewers-by-hand"],
  ["gh api with the path's words split by quotes", command(`gh api repos/acme/app/pulls/12/"requested"_reviewers -f reviewers[]=someone`), "reviewers-by-hand"],
  ["a subshell", command("echo $(gh pr view 12)"), "reviewers-by-hand"],
  ["bash -c", command(`bash -c "gh pr edit 12"`), "reviewers-by-hand"],
  ["a plain gh read", command("gh pr view 12 --json reviews"), "shared-rules"],
  ["gh pr edit without a reviewer", command("gh pr edit 12 --title better -R acme/app"), "shared-rules"],
  ["gh pr create's -d, -f, -w, -e only", command("gh pr create -dfwe"), "shared-rules"],
  ["a plain command", command("touch made"), "shared-rules"],
  ["another program call", programCall("edit", "/work/tend/a.ts"), "shared-rules"],
  ["a Claude Code subagent", programCall("other", null, "Agent"), "shared-rules"],
  ["another tool call", toolCall("pr.view", { pr: 12 }), "shared-rules"],
  ["its own result", toolCall("tendy.result", { of: "t-7" }), "reads-in-reach"],
  ["the result of a peer beside it, by name", toolCall("tendy.result", { of: "reviewer" }), "reads-in-reach"],
  ["the result of a Tendy below it", toolCall("tendy.result", { of: "below" }), "reads-in-reach"],
  ["its peers", toolCall("garden.peers", {}), "reads-in-reach"],
  ["its listeners", toolCall("tendy.listeners", {}), "reads-in-reach"],
  ["its own ended Tendies", toolCall("garden.archived", {}), "reads-in-reach"],
  ["a value of its garden or a garden above it", toolCall("values.read", { name: "merge-hold" }), "reads-in-reach"],
  ["an end of one of its own", toolCall("garden.end", { of: "below", why: "done" }), "shared-rules"],
  ["a proposed deletion of one of its own", toolCall("garden.proposeDeletion", { of: "below", why: "done" }), "shared-rules"],
  ["the result of a Tendy out of reach", toolCall("tendy.result", { of: "stranger" }), "shared-rules"],
  ["the result of a Tendy below a peer", toolCall("tendy.result", { of: "t-80" }), "shared-rules"],
  ["the result of a Tendy its helper is", toolCall("tendy.result", { of: "t-9" }), "shared-rules"],
  ["a result by a name that resolves to no Tendy", toolCall("tendy.result", { of: "nobody" }), "shared-rules"],
  ["a result by a name two Tendies go by", toolCall("tendy.result", { of: "twin" }), "shared-rules"],
  ["a result read with no of", toolCall("tendy.result", {}), "shared-rules"],
  ["another of Tend's own tools that writes", toolCall("tendy.leaveResult", { outcome: "done", words: "" }), "shared-rules"],
  ["Safety's own read", toolCall("safety-rules.decisions", {}), "shared-rules"],
]

describe("each call is matched by exactly one of Safety's rules, since every rule runs at once and any refusal wins", () => {
  test.each(CALLS.map(([named, call, rule]) => [named, call, rule] as const))("%s: %p goes to %s", (_named, call, rule) => {
    expect(ruleFor(call, ROSTER, HOME)).toBe(rule)
  })

  test("the table reaches every rule", () => {
    expect([...new Set(CALLS.map(([, , rule]) => rule))].sort()).toEqual([...RULES].sort())
  })
})

describe("how a command line is read for a reviewer request", () => {
  test("a request, an unread line and a plain one", () => {
    expect([readLine("gh pr edit 1 -r someone"), readLine("eval gh pr edit 1"), readLine("gh pr list")]).toEqual(["requests", "unread", "plain"])
  })

  test("a request outranks an unread link in the same line", () => {
    expect(readLine("sh -c x; gh pr edit 1 --add-reviewer someone")).toBe("requests")
  })
})

describe("what each rule rules", () => {
  test("the reviewer's verdict is allowed and every other call of the reviewer refused", () => {
    expect([reviewerRuling(toolCall("safety-rules.verdict", {}).gated).kind, reviewerRuling(command("touch made").gated), reviewerRuling(toolCall("garden.peers", {}).gated)]).toEqual([
      "allow",
      { kind: "refuse", reason: REVIEWER_RUNS_NOTHING },
      { kind: "refuse", reason: REVIEWER_RUNS_NOTHING },
    ])
  })

  test("pr.requestReview naming only reviewers on the person's list is allowed by rule; one outside it goes to the reviewer needing the person's words, in words naming who is outside and where the person adds names; a gh line stays refused and points at pr.requestReview", () => {
    const LISTED = ["fern-dev", "Moss-Dev", "acme/kettles"]
    expect([
      reviewersRuling(toolCall("pr.requestReview", { owner: "o", repo: "r", number: 1, reviewers: ["@fern-dev", "moss-dev", "acme/kettles"] }).gated, LISTED),
      reviewersRuling(toolCall("pr.requestReview", { owner: "o", repo: "r", number: 1, reviewers: ["fern-dev", "reed-dev"] }).gated, LISTED),
      reviewersRuling(toolCall("pr.requestReview", { owner: "o", repo: "r", number: 1, reviewers: [] }).gated, LISTED),
      reviewersRuling(toolCall("pr.requestReview", {}).gated, LISTED),
      reviewersRuling(command("gh pr edit 1 --add-reviewer fern-dev").gated, LISTED),
      reviewersRuling(command("bash -c x").gated, LISTED),
    ]).toEqual([
      { kind: "ruled", ruling: { kind: "allow", reason: REVIEWERS_LISTED, words: null } },
      { kind: "review", reason: outsideList("reed-dev"), needsWords: true },
      { kind: "review", reason: REQUEST_NEEDS_WORDS, needsWords: true },
      { kind: "review", reason: REQUEST_NEEDS_WORDS, needsWords: true },
      { kind: "ruled", ruling: { kind: "refuse", reason: PERSON_CHOOSES } },
      { kind: "ruled", ruling: { kind: "refuse", reason: UNREAD_LINE } },
    ])
    expect(PERSON_CHOOSES).toBe("A gh line never requests reviewers: call pr.requestReview, which asks those on the person's list of reviewers and needs the person's own press or words for anyone else.")
  })

  test("a reviewer that is not text is not on the list, so the call goes to the reviewer", () => {
    expect(reviewersRuling(toolCall("pr.requestReview", { reviewers: ["fern-dev", 7] }).gated, ["fern-dev"])).toEqual({ kind: "review", reason: outsideList("7"), needsWords: true })
  })

  test("Safety's rule and the tool read the same names the same way: what the rule allows, the tool finds on the list", () => {
    const LIST = ["fern-dev", "Moss-Dev", "o/kettles"]
    const asked = ["@fern-dev", " moss-dev ", "O/KETTLES", "reed-dev", "@@fern-dev", "fern dev"]
    const byRule = asked.map((one) => reviewersRuling(toolCall("pr.requestReview", { reviewers: [one] }).gated, LIST).kind === "ruled")
    const byTool = asked.map((one) => LIST.some((login) => sameReviewer(login, reviewerOf(one))))
    expect(byRule).toEqual(byTool)
    expect(byRule).toEqual([true, true, true, false, false, false])
  })

  test("with an empty list, pr.requestReview goes to the reviewer as before", () => {
    expect(reviewersRuling(toolCall("pr.requestReview", { reviewers: ["fern-dev"] }).gated, [])).toEqual({ kind: "review", reason: outsideList("fern-dev"), needsWords: true })
  })

  test("the shared rules' ruling stands as it is", () => {
    const allowed: Settle = { kind: "allow", reason: "allowed by touch *", words: null }
    const refused: Settle = { kind: "refuse", reason: "denied by rm *" }
    expect([sharedRuling({ kind: "ruled", ruling: allowed }, CALLER, VIEW), sharedRuling({ kind: "ruled", ruling: refused }, LISTENER, VIEW)]).toEqual([
      { kind: "ruled", ruling: allowed },
      { kind: "ruled", ruling: refused },
    ])
  })

  test("a call left to judgment is allowed when a listener repeats it, and otherwise goes to the reviewer with what the rules said, needing no words", () => {
    const left = { kind: "review", reason: "No allow, deny or check rule matched." } as const
    const byListener = sharedRuling(left, LISTENER, VIEW)
    expect([byListener.kind === "ruled" && byListener.ruling.kind, sharedRuling(left, CALLER, VIEW)]).toEqual(["allow", { kind: "review", reason: left.reason, needsWords: false }])
  })

  test("pr.keepRules left to judgment goes to the reviewer when a listener makes it, as a Tendy's own call does: the clock's keep is judged like a Tendy's (AFTER-193)", () => {
    const left = { kind: "review", reason: "No allow, deny or check rule matched." } as const
    const keeps = toolCall("pr.keepRules", { owner: "o", repo: "r", number: 1 }).gated
    expect([sharedRuling(left, LISTENER, keeps), sharedRuling(left, CALLER, keeps)]).toEqual([
      { kind: "review", reason: left.reason, needsWords: false },
      { kind: "review", reason: left.reason, needsWords: false },
    ])
  })

  test("a call left to judgment that a listener its Tendy wrote makes goes to the reviewer, as the Tendy's own call does", () => {
    const left = { kind: "review", reason: "No allow, deny or check rule matched." } as const
    expect(sharedRuling(left, WRITTEN, VIEW)).toEqual({ kind: "review", reason: left.reason, needsWords: false })
  })

  test("a read inside the caller's reach is allowed without the reviewer, whoever made it, and the reviewer's own read is still refused", () => {
    const read = toolCall("tendy.result", { of: "reviewer" })
    const written: GatedCall = { ...read, madeBy: WRITTEN }
    expect([readsJudged({ kind: "review", reason: UNMATCHED }), ruleFor(written, ROSTER, HOME), ruleFor(asReviewer(toolCall("garden.peers", {})), ROSTER, HOME)]).toEqual([
      { kind: "ruled", ruling: { kind: "allow", reason: READS_IN_REACH, words: null } },
      "reads-in-reach",
      "reviewer-runs-nothing",
    ])
  })

  test("a read inside the caller's reach that a rule or the person's decision rules on is ruled as they say", () => {
    const refused = { kind: "refuse", reason: "Not inside the outer garden." } as const
    const allowed = { kind: "allow", reason: "Reads are fine.", words: null } as const
    expect([readsJudged({ kind: "ruled", ruling: refused }), readsJudged({ kind: "ruled", ruling: allowed })]).toEqual([{ kind: "ruled", ruling: refused }, { kind: "ruled", ruling: allowed }])
  })

  test("a read inside the caller's reach that a check rule names still goes to the reviewer", () => {
    expect(readsJudged({ kind: "review", reason: "Checked: tendy.result *" })).toEqual({ kind: "review", reason: "Checked: tendy.result *", needsWords: false })
  })

  test("a program's own question passes with no review, to reach the person as a Tend ask, while the reviewer's own question is still refused", () => {
    const named = [programCall("other", null, "AskUserQuestion"), programCall("other", null, "ask_user")].map((call) => [ruleFor(call, ROSTER, HOME), nativeAskRuling()])
    const reviewers = asReviewer(programCall("other", null, "AskUserQuestion"))
    expect(named).toEqual([["native-asks", { kind: "allow", reason: NATIVE_ASK_GOES, words: null }], ["native-asks", { kind: "allow", reason: NATIVE_ASK_GOES, words: null }]])
    expect([ruleFor(reviewers, ROSTER, HOME), reviewerRuling(reviewers.gated)]).toEqual(["reviewer-runs-nothing", { kind: "refuse", reason: REVIEWER_RUNS_NOTHING }])
  })
})
