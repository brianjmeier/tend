import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, within } from "@testing-library/react"

import { refusal } from "../../../../packages/client/src/index"
import type { Answer, Json } from "../../../../packages/protocol/src/index"
import type { CodeEnded, PhoneDevice, PhoneLine, PhoneShown } from "../../../../packages/protocol/src/phone"
import { manualClock } from "../../../../packages/world/src/fake"
import { TimersContext } from "../kit/timers"
import { PhoneSection, type Copy, type Opens, type PhoneCalls } from "./phone-section"
import { RELAY_IN_THE_CLEAR } from "../../../../packages/protocol/src/phone"
import { RELAY_COMMAND, RELAY_HTTPS, RELAY_INSTRUCTIONS, RELAY_REACH, RELAY_RUN } from "../../../../packages/view/src/phone"

afterEach(cleanup)

const NOW = Date.parse("2026-11-23T10:00:00.000Z")
const LINK = "tend-gardens://pair?relay=http%3A%2F%2F127.0.0.1%3A8787&route=abcdefghijklmnopqrstuvwxyz&code=ABCD2345&seal=abcdefghijklmnopqrstuvwxyz234567"
const PHONE: PhoneDevice = { id: "devicefingerprintabcdefghijklmno", name: "Brian's phone", paired: "2026-11-21T10:00:00.000Z", seen: "2026-11-23T09:57:00.000Z" }

const done = (said: string): Answer => ({ kind: "done", done: { [said]: true } as never })

const opened: string[] = []
const OUTSIDE: Opens = { kind: "outside", open: (url) => void opened.push(url) }

const keptPhone = (line: PhoneLine, devices: readonly PhoneDevice[], copy: Copy, relay = "http://127.0.0.1:8787") => {
  let shown: PhoneShown = { on: line.kind !== "off", relay, line, devices, pairing: null, ended: null }
  const sent: string[] = []
  const calls: PhoneCalls = {
    state: async () => shown,
    write: async (id: string, value: Json) => {
      sent.push(`write ${id} ${JSON.stringify(value)}`)
      shown = id === "phone.on" ? { ...shown, on: value === "on", line: value === "on" ? { kind: "up" } : { kind: "off" } } : { ...shown, relay: String(value) }
      return done("written")
    },
    pair: async () => {
      sent.push("pair")
      const pairing = { code: "ABCD2345", link: LINK, ends: "2026-11-23T10:10:00.000Z" }
      shown = { ...shown, pairing }
      return pairing
    },
    revoke: async (device) => {
      sent.push(`revoke ${device}`)
      shown = { ...shown, devices: shown.devices.filter((one) => one.id !== device) }
      return done("revoked")
    },
    rekey: async () => {
      sent.push("rekey")
      shown = { ...shown, devices: [] }
      return done("rekeyed")
    },
    copy,
    opens: OUTSIDE,
  }
  return { calls, sent }
}

const copied: string[] = []
const CLIPBOARD: Copy = { kind: "clipboard", copy: async (text) => void copied.push(text) }

const shownWith = async (calls: PhoneCalls) =>
  act(async () =>
    render(
      <TimersContext.Provider value={manualClock(NOW)}>
        <PhoneSection calls={calls} machine="local" now={NOW} />
      </TimersContext.Provider>,
    ),
  )

const press = (element: HTMLElement): Promise<void> => act(async () => void fireEvent.click(element))

describe("the phone under a machine in settings", () => {
  test("off, it says so, offers no code to scan, and turning it on writes the machine's setting", async () => {
    const { calls, sent } = keptPhone({ kind: "off" }, [], CLIPBOARD)
    const view = await shownWith(calls)
    expect([view.getByText("The phone is off.").textContent, view.queryByRole("img"), view.queryByRole("button", { name: "Pair a phone" })]).toEqual(["The phone is off.", null, null])
    await press(view.getByRole("button", { name: "Turn on" }))
    expect([sent, view.getByText("Waiting for a phone.").textContent]).toEqual([['write phone.on "on"'], "Waiting for a phone."])
  })

  test("a relay's address typed and saved is written to the machine", async () => {
    const { calls, sent } = keptPhone({ kind: "no-relay" }, [], CLIPBOARD)
    const view = await shownWith(calls)
    const field = view.getByLabelText("The relay's address")
    await act(async () => void fireEvent.change(field, { target: { value: " https://relay.example " } }))
    await press(view.getByRole("button", { name: "Save" }))
    expect([view.getByText("No relay is set.").textContent, sent]).toEqual(["No relay is set.", ['write phone.relay "https://relay.example"']])
  })

  test("with no relay written, beside the address it says a phone reaches the machine through a relay that Tend does not run, the one command that starts one, https only, and one press opens the full instructions", async () => {
    const { calls } = keptPhone({ kind: "no-relay" }, [], CLIPBOARD, "")
    const view = await shownWith(calls)
    const relay = within(view.container.querySelector("[data-phone-relay]") as HTMLElement)
    const said = [RELAY_REACH, RELAY_RUN, RELAY_COMMAND, RELAY_HTTPS].map((words) => relay.getByText(words).textContent)
    await press(relay.getByRole("button", { name: "How to run a relay" }))
    expect([said, view.getAllByText("No relay is set.").length, opened.at(-1)]).toEqual([[RELAY_REACH, RELAY_RUN, RELAY_COMMAND, RELAY_HTTPS], 1, RELAY_INSTRUCTIONS])
  })

  test("off with no relay written, it says the phone is off, and the relay's advice is still there to follow", async () => {
    const { calls } = keptPhone({ kind: "off" }, [], CLIPBOARD, "")
    const view = await shownWith(calls)
    const relay = within(view.container.querySelector("[data-phone-relay]") as HTMLElement)
    expect([view.getByText("The phone is off.").textContent, relay.getByText(RELAY_REACH).textContent, relay.getByRole("button", { name: "How to run a relay" }).textContent]).toEqual(["The phone is off.", RELAY_REACH, "How to run a relay"])
  })

  test("an address the machine refuses as it is saved is said beside it, with the two ways to give a relay https and the press to the instructions", async () => {
    const { calls, sent } = keptPhone({ kind: "no-relay" }, [], CLIPBOARD, "")
    const refusing: PhoneCalls = { ...calls, write: async (id, value) => (id === "phone.relay" ? refusal("invalid", RELAY_IN_THE_CLEAR) : calls.write(id, value)) }
    const view = await shownWith(refusing)
    await act(async () => void fireEvent.change(view.getByLabelText("The relay's address"), { target: { value: "http://192.168.1.20:8080" } }))
    await press(view.getByRole("button", { name: "Save" }))
    const relay = within(view.container.querySelector("[data-phone-relay]") as HTMLElement)
    expect([relay.getByRole("alert").textContent, relay.getByText(RELAY_HTTPS).textContent, relay.getByRole("button", { name: "How to run a relay" }).textContent, sent]).toEqual([RELAY_IN_THE_CLEAR, RELAY_HTTPS, "How to run a relay", []])
  })

  test("a kept address the machine will not dial is said beside it and not above, with the two ways to give a relay https", async () => {
    const { calls } = keptPhone({ kind: "unusable-relay", why: RELAY_IN_THE_CLEAR }, [], CLIPBOARD, "http://192.168.1.20:8080")
    const view = await shownWith(calls)
    const relay = within(view.container.querySelector("[data-phone-relay]") as HTMLElement)
    const words = `The relay's address is kept but not dialled: ${RELAY_IN_THE_CLEAR}`
    expect([relay.getByRole("alert").textContent, relay.getByText(RELAY_HTTPS).textContent, view.getAllByText(words).length]).toEqual([words, RELAY_HTTPS, 1])
  })

  test("with nothing to open the instructions with, their address is there to copy instead of a press", async () => {
    const { calls } = keptPhone({ kind: "no-relay" }, [], CLIPBOARD, "")
    const view = await shownWith({ ...calls, opens: { kind: "none" } })
    const relay = within(view.container.querySelector("[data-phone-relay]") as HTMLElement)
    expect([relay.queryByRole("button", { name: "How to run a relay" }), relay.getByText(RELAY_INSTRUCTIONS).textContent]).toEqual([null, RELAY_INSTRUCTIONS])
  })

  test("pairing shows a code to scan, the code, the link, how long it works, and copies the link", async () => {
    const { calls, sent } = keptPhone({ kind: "up" }, [], CLIPBOARD)
    const view = await shownWith(calls)
    await press(view.getByRole("button", { name: "Pair a phone" }))
    const pairing = view.container.querySelector("[data-phone-pairing]") as HTMLElement
    await press(within(pairing).getByRole("button", { name: "Copy the link" }))
    expect([
      sent,
      within(pairing).getByRole("img", { name: "The pairing code, to scan with the phone" }).getAttribute("data-phone-scan"),
      pairing.querySelector("[data-phone-code]")?.textContent,
      pairing.querySelector("[data-phone-link]")?.textContent,
      within(pairing).getByText("The code works for 10 more minutes.").textContent,
      copied.at(-1),
      within(pairing).getByText("Copied the link.").textContent,
      view.getByRole("button", { name: "A new pairing code" }).textContent,
    ]).toEqual([["pair"], "8", "ABCD2345", LINK, "The code works for 10 more minutes.", LINK, "Copied the link.", "A new pairing code"])
  })

  test("a code that ended says how where the code was, and the press beside it makes a new one", async () => {
    const { calls, sent } = keptPhone({ kind: "up" }, [], CLIPBOARD)
    let ended: CodeEnded | null = { kind: "spent", tries: 5 }
    const endedCalls: PhoneCalls = {
      ...calls,
      state: async () => ({ ...((await calls.state()) as PhoneShown), ended }),
      pair: async () => {
        ended = null
        return calls.pair()
      },
    }
    const view = await shownWith(endedCalls)
    const place = view.container.querySelector("[data-phone-ended]") as HTMLElement
    const before = [within(place).getByText("Someone tried the last code 5 times without the right letters, so it stopped working and they were not let in.").textContent, view.queryAllByRole("button", { name: /pair/i }).length]
    await press(within(place).getByRole("button", { name: "A new pairing code" }))
    expect([before, sent, view.container.querySelector("[data-phone-ended]"), view.container.querySelector("[data-phone-code]")?.textContent]).toEqual([
      ["Someone tried the last code 5 times without the right letters, so it stopped working and they were not let in.", 1],
      ["pair"],
      null,
      "ABCD2345",
    ])
  })

  test("with no clipboard handed in, the link is still there to select, and no copy is offered", async () => {
    const { calls } = keptPhone({ kind: "up" }, [], { kind: "none" })
    const view = await shownWith(calls)
    await press(view.getByRole("button", { name: "Pair a phone" }))
    expect([view.container.querySelector("[data-phone-link]")?.textContent, view.queryByRole("button", { name: "Copy the link" })]).toEqual([LINK, null])
  })

  test("a device is revoked only after a confirmation, and keeping it sends nothing", async () => {
    const { calls, sent } = keptPhone({ kind: "up" }, [PHONE], CLIPBOARD)
    const view = await shownWith(calls)
    const row = view.container.querySelector(`[data-phone-device="${PHONE.id}"]`) as HTMLElement
    const before = [view.getByText("Paired with 1 phone.").textContent, within(row).getByText("Brian's phone").textContent, within(row).getByText("Last seen 3m ago").textContent, within(row).getByText("Paired 2d ago").textContent]
    await press(within(row).getByRole("button", { name: "Revoke" }))
    await press(within(row).getByRole("button", { name: "Keep it" }))
    const kept = [...sent]
    await press(within(row).getByRole("button", { name: "Revoke" }))
    await press(within(row).getByRole("button", { name: "Revoke Brian's phone" }))
    expect([before, kept, sent, view.container.querySelector("[data-phone-device]"), view.getByText("Waiting for a phone.").textContent]).toEqual([
      ["Paired with 1 phone.", "Brian's phone", "Last seen 3m ago", "Paired 2d ago"],
      [],
      [`revoke ${PHONE.id}`],
      null,
      "Waiting for a phone.",
    ])
  })

  test("a new key is made only after a confirmation that says every phone pairs again", async () => {
    const { calls, sent } = keptPhone({ kind: "up" }, [PHONE], CLIPBOARD)
    const view = await shownWith(calls)
    await press(view.getByRole("button", { name: "New key" }))
    const asked = [view.getByText("A new key forgets every paired phone: each pairs again.").textContent, [...sent]]
    await press(view.getByRole("button", { name: "Make a new key" }))
    expect([asked, sent]).toEqual([["A new key forgets every paired phone: each pairs again.", []], ["rekey"]])
  })

  test("a refused reading is said in the machine's words, with no switch", async () => {
    const calls: PhoneCalls = { ...keptPhone({ kind: "off" }, [], CLIPBOARD).calls, state: async () => refusal("unreachable", "the link to devbox is down, so phone.state got no answer") }
    const view = await shownWith(calls)
    expect([view.getByRole("alert").textContent, view.queryByRole("button", { name: "Turn on" })]).toEqual(["the link to devbox is down, so phone.state got no answer", null])
  })
})
