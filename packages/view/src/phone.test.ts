import { describe, expect, test } from "bun:test"

import type { CodeEnded, PhoneDevice, PhoneLine, PhoneShown } from "../../protocol/src/phone"
import { phoneView } from "./phone"

const NOW = Date.parse("2026-11-23T10:00:00.000Z")
const RELAY = "http://127.0.0.1:8787"
const LINK = "tend-gardens://pair?relay=http%3A%2F%2F127.0.0.1%3A8787&route=abcdefghijklmnopqrstuvwxyz&code=ABCD2345&seal=abcdefghijklmnopqrstuvwxyz234567"

const shown = (line: PhoneLine, devices: readonly PhoneDevice[] = [], on = true): PhoneShown => ({ on, relay: RELAY, line, devices, pairing: null, ended: null })

const DEVICE: PhoneDevice = { id: "devicefingerprintabcdefghijklmno", name: "Brian's phone", paired: "2026-11-21T10:00:00.000Z", seen: "2026-11-23T09:57:00.000Z" }

const said = (one: PhoneShown) => {
  const view = phoneView({ kind: "read", shown: one }, NOW)
  return [view.tone, view.words]
}

describe("the phone, as a machine's settings say it", () => {
  test("every state of the line has its own words", () => {
    expect([
      said(shown({ kind: "off" }, [], false)),
      said(shown({ kind: "no-relay" })),
      said(shown({ kind: "unusable-relay", why: "plain http would carry the line in the clear" })),
      said(shown({ kind: "dialling", attempt: 1, why: null })),
      said(shown({ kind: "dialling", attempt: 3, why: "the relay did not answer" })),
      said(shown({ kind: "refused", why: "this route is not this key's" })),
      said(shown({ kind: "taken" })),
      said(shown({ kind: "failed", why: "/state/phone/keys.json: the disk is full" })),
      said(shown({ kind: "up" })),
      said(shown({ kind: "up" }, [DEVICE])),
      said(shown({ kind: "up" }, [DEVICE, { ...DEVICE, id: "otherdevicefingerprintabcdefghij", name: "Tablet" }])),
    ]).toEqual([
      ["quiet", "The phone is off."],
      ["quiet", "No relay's address is set, so there is nothing to scan yet."],
      ["refused", "The relay's address is kept but not dialled: plain http would carry the line in the clear"],
      ["working", "Dialling the relay."],
      ["working", "Dialling the relay again, try 3: the relay did not answer"],
      ["refused", "The relay refused this daemon: this route is not this key's"],
      ["refused", "Another daemon took this daemon's place at the relay, so this one stopped. Turn the phone off and on again to take it back."],
      ["refused", "The phone could not start on this machine: /state/phone/keys.json: the disk is full. Fix that, then turn the phone off and on again."],
      ["quiet", "Waiting for a phone."],
      ["quiet", "Paired with 1 phone."],
      ["quiet", "Paired with 2 phones."],
    ])
  })

  test("before the machine answers it says it is asking, a refusal is said in the machine's words, and neither offers the switch", () => {
    expect([phoneView({ kind: "reading" }, NOW), phoneView({ kind: "refused", why: "this read waits for the link to devbox" }, NOW)]).toEqual([
      { tone: "working", words: "Asking about the phone.", setting: null, canPair: false, pairing: null, ended: null, devices: [] },
      { tone: "refused", words: "this read waits for the link to devbox", setting: null, canPair: false, pairing: null, ended: null, devices: [] },
    ])
  })

  test("the switch and the address are the setting as written, and pairing is offered only while the line is up", () => {
    const off = phoneView({ kind: "read", shown: { ...shown({ kind: "off" }, [], false), relay: "https://relay.example/path" } }, NOW)
    const dialling = phoneView({ kind: "read", shown: shown({ kind: "dialling", attempt: 1, why: null }) }, NOW)
    const up = phoneView({ kind: "read", shown: shown({ kind: "up" }) }, NOW)
    expect([off.setting, off.canPair, dialling.canPair, up.canPair]).toEqual([{ on: false, relay: "https://relay.example/path" }, false, false, true])
  })

  test("each device says its name, when it was paired and when it was last seen", () => {
    const view = phoneView({ kind: "read", shown: shown({ kind: "up" }, [DEVICE, { ...DEVICE, id: "otherdevicefingerprintabcdefghij", name: "Tablet", seen: "2026-11-23T10:00:00.000Z" }]) }, NOW)
    expect(view.devices).toEqual([
      { id: DEVICE.id, name: "Brian's phone", paired: "Paired 2d ago", seen: "Last seen 3m ago" },
      { id: "otherdevicefingerprintabcdefghij", name: "Tablet", paired: "Paired 2d ago", seen: "Last seen just now" },
    ])
  })

  test("a live pairing code comes as a code to scan, the link and how long it works; an ended one, or one with the line down, is not shown", () => {
    const pairing = { code: "ABCD2345", link: LINK, ends: "2026-11-23T10:10:40.000Z" }
    const live = phoneView({ kind: "read", shown: { ...shown({ kind: "up" }), pairing } }, NOW).pairing
    const ended = phoneView({ kind: "read", shown: { ...shown({ kind: "up" }), pairing: { ...pairing, ends: "2026-11-23T09:59:59.000Z" } } }, NOW).pairing
    const down = phoneView({ kind: "read", shown: { ...shown({ kind: "dialling", attempt: 2, why: "dropped" }), pairing } }, NOW).pairing
    expect([live?.code, live?.link, live?.ends, live?.scan.kind, live?.scan.kind === "code" ? live.scan.qr.version : null, ended, down]).toEqual(["ABCD2345", LINK, "The code works for 10 more minutes.", "code", 8, null, null])
  })

  test("a code that ended says how where the code was: used by a named phone, tried five times and not let in, or out of time; with the line down it says nothing", () => {
    const endedAs = (ended: CodeEnded, line: PhoneLine = { kind: "up" }): string | null => phoneView({ kind: "read", shown: { ...shown(line), ended } }, NOW).ended
    expect([endedAs({ kind: "used", device: "iPhone 2" }), endedAs({ kind: "spent", tries: 5 }), endedAs({ kind: "expired" }), endedAs({ kind: "expired" }, { kind: "dialling", attempt: 2, why: "dropped" })]).toEqual([
      "The last code paired iPhone 2.",
      "Someone tried the last code 5 times without the right letters, so it stopped working and they were not let in.",
      "The last code ran out of time before a phone used it.",
      null,
    ])
  })

  test("the minutes a code still works are whole ones it has left, never more than it has, and one while less than a minute is left", () => {
    const left = (ends: string): string | undefined => phoneView({ kind: "read", shown: { ...shown({ kind: "up" }), pairing: { code: "ABCD2345", link: LINK, ends } } }, NOW).pairing?.ends
    expect([left("2026-11-23T10:10:40.000Z"), left("2026-11-23T10:09:30.000Z"), left("2026-11-23T10:01:59.000Z"), left("2026-11-23T10:00:20.000Z")]).toEqual([
      "The code works for 10 more minutes.",
      "The code works for 9 more minutes.",
      "The code works for 1 more minute.",
      "The code works for 1 more minute.",
    ])
  })

  test("a link too long for a code to scan still comes as a link to copy", () => {
    const pairing = { code: "ABCD2345", link: `${LINK}&relay=${"x".repeat(120)}`, ends: "2026-11-23T10:01:00.000Z" }
    const view = phoneView({ kind: "read", shown: { ...shown({ kind: "up" }), pairing } }, NOW).pairing
    expect([view?.scan, view?.ends]).toEqual([{ kind: "too-long" }, "The code works for 1 more minute."])
  })
})
