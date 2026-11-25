import { describe, expect, test } from "bun:test"

import { mailAbout } from "./comments"
import { decodeWith } from "./decode"
import { PAGE_CONTRACT, PAGE_TOLD } from "./page-contract"
import { pageBody } from "./view"

describe("a page whose scripts run", () => {
  const press = { label: "Ship it", tool: "pr.merge", input: { pr: 42 }, open: [], glyph: null }

  test("is a page body of its own: its html, the presses its script may ask for, and whether it may send words, each required", () => {
    expect(decodeWith(pageBody, { kind: "scripted", html: "<p>x</p>", presses: [press], tells: true })).toEqual({ kind: "decoded", value: { kind: "scripted", html: "<p>x</p>", presses: [press], tells: true } })
    expect([decodeWith(pageBody, { kind: "scripted", html: "<p>x</p>", presses: [press] }).kind, decodeWith(pageBody, { kind: "scripted", html: "<p>x</p>", tells: false }).kind]).toEqual(["refused", "refused"])
  })

  test("what it sends its Tendy is mail about that page and its region", () => {
    expect(decodeWith(mailAbout, { kind: "page", page: "plan", region: "canvas" })).toEqual({ kind: "decoded", value: { kind: "page", page: "plan", region: "canvas" } } as never)
  })

  test("is framed by one contract: a page without scripts runs nothing, a scripted page only its own inline scripts, and neither reaches the network", () => {
    expect([PAGE_CONTRACT.words.sandbox, PAGE_CONTRACT.scripted.sandbox, PAGE_CONTRACT.target]).toEqual(["", "allow-scripts", "_blank"])
    expect([PAGE_CONTRACT.words.policy.includes("script-src"), PAGE_CONTRACT.scripted.policy.includes("script-src 'unsafe-inline'"), [PAGE_CONTRACT.words.policy, PAGE_CONTRACT.scripted.policy].some((policy) => /https?:|\*|'self'|nonce-/.test(policy))]).toEqual([false, true, false])
  })

  test("tells the agent that draws one, in the contract's own words, what does not run and the two ways out", () => {
    expect([PAGE_TOLD.includes("onclick"), PAGE_TOLD.includes("addEventListener"), PAGE_TOLD.includes(`through the object ${PAGE_CONTRACT.object}`)]).toEqual([true, true, true])
  })
})
