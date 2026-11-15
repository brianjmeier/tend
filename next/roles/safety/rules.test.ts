import { describe, expect, test } from "bun:test"

import type { GatedCall, Ruling } from "tend"

import { command, programCall, toolCall } from "../../tools/safety-rules/calls"
import { PERSON_CHOOSES, readLine, reviewersRuling, RULES, ruleFor, sharedRuling, UNREAD_LINE, type RuleId } from "./rules"

const LISTENER = { kind: "listener", listener: "keep" } as GatedCall["madeBy"]
const CALLER: GatedCall["madeBy"] = { kind: "caller" }

const CALLS: readonly (readonly [string, GatedCall, RuleId])[] = [
  ["a native ask", programCall("other", null, "AskUserQuestion"), "native-asks"],
  ["pi's native ask", programCall("other", null, "ask_user"), "native-asks"],
  ["the pr tool's review request", toolCall("pr.requestReview", { pr: 12, reviewers: ["someone"] }), "reviewers-by-hand"],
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
]

describe("each call is matched by exactly one of Safety's rules, since every rule runs at once and any refusal wins", () => {
  test.each(CALLS.map(([named, call, rule]) => [named, call, rule] as const))("%s: %p goes to %s", (_named, call, rule) => {
    expect(ruleFor(call.gated)).toBe(rule)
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
  test("a reviewer request is refused because the person chooses reviewers; an unread line says it could not be read", () => {
    expect([reviewersRuling(command("gh pr edit 1 --add-reviewer someone").gated), reviewersRuling(toolCall("pr.requestReview", {}).gated), reviewersRuling(command("bash -c x").gated)]).toEqual([
      { kind: "refuse", reason: PERSON_CHOOSES },
      { kind: "refuse", reason: PERSON_CHOOSES },
      { kind: "refuse", reason: UNREAD_LINE },
    ])
  })

  test("the shared rules' ruling stands as it is", () => {
    const allowed: Ruling = { kind: "allow", reason: "allowed by touch *", words: null }
    const refused: Ruling = { kind: "refuse", reason: "denied by rm *" }
    expect([sharedRuling({ kind: "ruled", ruling: allowed }, CALLER), sharedRuling({ kind: "ruled", ruling: refused }, LISTENER)]).toEqual([allowed, refused])
  })

  test("a call left to judgment is allowed when a listener repeats it, and otherwise refused saying what the rules said, that no reviewer judges it yet, and that a saved decision can cover it", () => {
    const left = { kind: "review", reason: "No allow, deny or check rule matched." } as const
    const byListener = sharedRuling(left, LISTENER)
    const byCaller = sharedRuling(left, CALLER)
    expect(byListener.kind).toBe("allow")
    expect(byCaller.kind).toBe("refuse")
    const reason = byCaller.kind === "refuse" ? byCaller.reason : ""
    expect([reason.includes(left.reason), reason.includes("No reviewer judges"), reason.includes("a decision the person saves can cover it")]).toEqual([true, true, true])
  })
})
