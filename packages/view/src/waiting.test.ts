import { describe, expect, test } from "bun:test"

import { ABOUT_NOTHING, AskId, KEPT_NAMES, letterFrom, PageId, RegionId, TendyId, ThreadId, type Address, type Hand, type KeptName, type WaitingCall } from "../../protocol/src/index"
import { fixture } from "./fake"
import { tendyOfCall, waitingWords } from "./waiting"

const JUNIPER = TendyId.spelled("t-juniper")
const MOSS = TendyId.spelled("t-moss")
const FERN = TendyId.spelled("t-fern")
const TIDAL_WREN = TendyId.spelled("t-tidal-wren")

const toFern: Address = { kind: "tendy", tendy: FERN }

const callOf = (procedure: KeptName, about: Address, hand: Hand): WaitingCall => ({ id: `call-${procedure}`, procedure, about, machine: "devbox", at: "2026-11-11T11:25:00.000Z", hand, from: letterFrom(hand, ABOUT_NOTHING), refused: null })

const person: Hand = { kind: "person" }

const ABOUT: { readonly [N in KeptName]: Address } = {
  "settings.write": toFern,
  "boards.propose": toFern,
  "boards.drop": toFern,
  "tendies.end": toFern,
  "tendies.say": toFern,
  "tendies.takeRole": toFern,
  "tendies.rename": toFern,
  "tendies.adopt": toFern,
  "tendies.pin": toFern,
  "tendies.unpin": toFern,
  "asks.answer": { kind: "kept", what: "ask", id: "ask-cap" },
  "asks.dismiss": { kind: "kept", what: "ask", id: "ask-cap" },
  "comments.send": toFern,
  "comments.reply": { kind: "kept", what: "thread", id: "th-rounding-1" },
  "comments.resolve": { kind: "kept", what: "thread", id: "th-rounding-1" },
  "mail.deliver": toFern,
}

describe("the words for a call that waits", () => {
  const data = fixture()

  test("each of the sixteen kept procedures has plain words with its Tendy's name, and no procedure name", () => {
    const worded = KEPT_NAMES.map((name) => [name, waitingWords(data, callOf(name, ABOUT[name], name === "mail.deliver" ? { kind: "tendy", tendy: MOSS } : person))])
    expect(KEPT_NAMES).toHaveLength(16)
    expect(Object.fromEntries(worded)).toEqual({
      "settings.write": "A setting for fern",
      "boards.propose": "A change proposed to fern's board",
      "boards.drop": "A proposal dropped from fern's board",
      "tendies.end": "End fern",
      "tendies.say": "Words to fern",
      "tendies.takeRole": "A new role for fern",
      "tendies.rename": "Rename fern",
      "tendies.adopt": "Move fern to another garden",
      "tendies.pin": "Pin fern to an Accounts map",
      "tendies.unpin": "Unpin fern",
      "asks.answer": "An answer to tidal wren's ask",
      "asks.dismiss": "A dismissal of tidal wren's ask",
      "comments.send": "Comments to fern",
      "comments.reply": "A reply on a comment to moss",
      "comments.resolve": "Resolve or reopen a comment to moss",
      "mail.deliver": "Mail from moss to fern",
    })
  })

  test("Home's Tendy and Home's own board are named Home; a Tendy the data does not know, and mail from Tend or the person, say so plainly", () => {
    expect(waitingWords(data, callOf("tendies.rename", { kind: "tendy", tendy: JUNIPER }, person))).toBe("Rename Home")
    expect(waitingWords(data, callOf("boards.drop", { kind: "daemon" }, person))).toBe("A proposal dropped from Home's board")
    expect(waitingWords(data, callOf("tendies.say", { kind: "tendy", tendy: TendyId.spelled("t-gone") }, person))).toBe("Words to a Tendy")
    expect(waitingWords(data, callOf("asks.answer", { kind: "kept", what: "ask", id: "ask-gone" }, person))).toBe("An answer to a Tendy's ask")
    expect(waitingWords(data, callOf("mail.deliver", toFern, { kind: "tend" }))).toBe("Mail from Tend to fern")
    expect(waitingWords(data, callOf("mail.deliver", toFern, person))).toBe("Mail from you to fern")
  })

  test("mail a page's script wrote is named as that script, never as Tend's own words or yours", () => {
    const page = { kind: "page" as const, page: PageId.spelled("plan"), region: RegionId.spelled("canvas") }
    const call: WaitingCall = { ...callOf("mail.deliver", toFern, { kind: "tend" }), from: letterFrom({ kind: "tend" }, page) }
    expect(waitingWords(data, call)).toBe('Mail from the script of the page "plan" in canvas to fern')
  })

  test("the Tendy a call is for is the one it addresses, the one an ask is from, or the one a thread is on; none for anything else", () => {
    expect(tendyOfCall(data, callOf("tendies.say", toFern, person))).toBe(FERN)
    expect(tendyOfCall(data, callOf("asks.answer", { kind: "kept", what: "ask", id: AskId.spelled("ask-cap") }, person))).toBe(TIDAL_WREN)
    expect(tendyOfCall(data, callOf("comments.reply", { kind: "kept", what: "thread", id: ThreadId.spelled("th-rounding-1") }, person))).toBe(MOSS)
    expect(tendyOfCall(data, callOf("asks.answer", { kind: "kept", what: "ask", id: "ask-gone" }, person))).toBeNull()
    expect(tendyOfCall(data, callOf("boards.drop", { kind: "daemon" }, person))).toBeNull()
  })
})
