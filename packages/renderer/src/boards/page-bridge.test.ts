import "../../test-support/test-dom"

import { expect, test } from "bun:test"
import { waitFor } from "../../test-support/render"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"

import { PAGE_BRIDGE_SCRIPT_HASH, PAGE_POLICY } from "../../../boards/src/page-policy"
import { decodePageEvent, openPageBridge, PAGE_BRIDGE_SCRIPT, PAGE_MESSAGES_PER_SECOND, PAGE_SUBMIT_VALUE_MAX_CHARS, PAGE_WATCH_MAX, type PageEvent } from "./page-bridge"

const KEYS = { meta: false, ctrl: false, shift: false, alt: false }

test("the page policy runs exactly the bridge: its hash is the bridge's own, and the app's policy, which a page frame inherits, admits it", () => {
  const hash = `sha256-${createHash("sha256").update(PAGE_BRIDGE_SCRIPT, "utf8").digest("base64")}`
  expect(PAGE_BRIDGE_SCRIPT_HASH).toBe(hash)
  expect(PAGE_POLICY).toContain(`script-src '${hash}';`)
  expect(PAGE_POLICY.split("; ").find((directive) => directive.startsWith("script-src"))).toBe(`script-src '${hash}'`)
  const tauri = JSON.parse(readFileSync(new URL("../../../../native/tend-shell/tauri.conf.json", import.meta.url), "utf8")) as { app: { security: { csp: string } } }
  for (const policy of [tauri.app.security.csp]) {
    const scripts = policy.split("; ").find((directive) => directive.startsWith("script-src"))
    expect(scripts?.split(" ")).toContain(`'${hash}'`)
    expect(scripts).not.toContain("unsafe-inline")
  }
})

test("a frame message is one of seven typed events, each bounded; anything else is nothing", () => {
  expect(decodePageEvent({ kind: "height", px: 640 })).toEqual({ kind: "height", px: 640 })
  expect(decodePageEvent({ kind: "height", px: Number.NaN })).toBeNull()
  expect(decodePageEvent({ kind: "height", px: 640, extra: 1 })).toBeNull()
  expect(decodePageEvent({ kind: "wheel", dx: 0, dy: 120, mode: 0, zoom: false, x: 10, y: 20 })).toEqual({ kind: "wheel", dx: 0, dy: 120, mode: 0, zoom: false, at: { x: 10, y: 20 } })
  expect(decodePageEvent({ kind: "wheel", dx: 0, dy: 1e9, mode: 0, zoom: false, x: 10, y: 20 })).toBeNull()
  expect(decodePageEvent({ kind: "wheel", dx: 0, dy: 1, mode: 3, zoom: false, x: 10, y: 20 })).toBeNull()
  const pick = { selector: "#title", text: "Title", box: { x: 0, y: 0, w: 10, h: 10 } }
  expect(decodePageEvent({ kind: "press", x: 4, y: 5, pointer: "mouse", keys: KEYS, pick, link: null })).toEqual({ kind: "press", at: { x: 4, y: 5 }, pointer: "mouse", keys: KEYS, pick, link: null })
  expect(decodePageEvent({ kind: "press", x: 4, y: 5, pointer: "mouse", keys: KEYS, pick: { ...pick, selector: "x".repeat(1025) }, link: null })).toBeNull()
  expect(decodePageEvent({ kind: "press", x: 4, y: 5, pointer: "laser", keys: KEYS, pick: null, link: null })).toBeNull()
  expect(decodePageEvent({ kind: "press", x: 4, y: 5, pointer: "mouse", keys: KEYS, pick: null, link: -1 })).toBeNull()
  expect(decodePageEvent({ kind: "key", type: "keydown", key: "v", code: "KeyV", repeat: false, keys: KEYS })).toEqual({ kind: "key", type: "keydown", key: "v", code: "KeyV", repeat: false, keys: KEYS })
  expect(decodePageEvent({ kind: "key", type: "keypress", key: "v", code: "KeyV", repeat: false, keys: KEYS })).toBeNull()
  expect(decodePageEvent({ kind: "key", type: "keydown", key: "v".repeat(40), code: "KeyV", repeat: false, keys: KEYS })).toBeNull()
  const boxes = decodePageEvent({ kind: "boxes", boxes: [{ selector: "#a", box: { x: 1, y: 2, w: 3, h: 4, text: "A" } }, { selector: "#gone", box: null }] }) as Extract<PageEvent, { kind: "boxes" }>
  expect([...boxes.boxes]).toEqual([["#a", { x: 1, y: 2, w: 3, h: 4, text: "A" }], ["#gone", null]])
  expect(decodePageEvent({ kind: "boxes", boxes: Array.from({ length: PAGE_WATCH_MAX + 1 }, (_, index) => ({ selector: `#s${index}`, box: null })) })).toBeNull()
  expect(decodePageEvent({ kind: "links", links: [{ board: "b", session: "s", station: null, shape: null }] })).toEqual({ kind: "links", links: [{ board: "b", session: "s", station: null, shape: null }] })
  expect(decodePageEvent({ kind: "links", links: [{ board: "b".repeat(300), session: "s", station: null, shape: null }] })).toBeNull()
  expect(decodePageEvent({ kind: "diagrams", revision: 2, sources: ["graph TD; A --- B"] })).toEqual({ kind: "diagrams", revision: 2, sources: ["graph TD; A --- B"] })
  expect(decodePageEvent({ kind: "diagrams", revision: 2, sources: Array.from({ length: 33 }, () => "graph TD") })).toBeNull()
  expect(decodePageEvent({ kind: "navigate", to: "https://example.org" })).toBeNull()
  expect(decodePageEvent("height")).toBeNull()
})

test("a form submission is one form id and at most twelve bounded name-value fields; extra keys, more fields or longer words are nothing", () => {
  const field = { name: "q0", value: "Postgres" }
  expect(decodePageEvent({ kind: "submit", form: "ask:1", fields: [field] })).toEqual({ kind: "submit", form: "ask:1", fields: [field] })
  expect(decodePageEvent({ kind: "submit", form: "ask:1", fields: [] })).toEqual({ kind: "submit", form: "ask:1", fields: [] })
  expect(decodePageEvent({ kind: "submit", form: "ask:1", fields: [field], extra: 1 })).toBeNull()
  expect(decodePageEvent({ kind: "submit", form: "ask:1", fields: [{ ...field, extra: 1 }] })).toBeNull()
  expect(decodePageEvent({ kind: "submit", form: "", fields: [field] })).toBeNull()
  expect(decodePageEvent({ kind: "submit", form: "f".repeat(81), fields: [field] })).toBeNull()
  expect(decodePageEvent({ kind: "submit", form: "ask:1", fields: Array.from({ length: 12 }, (_, index) => ({ name: `q${index}`, value: "x" })) })).not.toBeNull()
  expect(decodePageEvent({ kind: "submit", form: "ask:1", fields: Array.from({ length: 13 }, (_, index) => ({ name: `q${index}`, value: "x" })) })).toBeNull()
  expect(decodePageEvent({ kind: "submit", form: "ask:1", fields: [{ name: "q0", value: "x".repeat(PAGE_SUBMIT_VALUE_MAX_CHARS + 1) }] })).toBeNull()
  expect(decodePageEvent({ kind: "submit", form: "ask:1", fields: [{ name: "q0", value: 7 }] })).toBeNull()
})

test("a button press is one element id of at most eighty characters and nothing else", () => {
  expect(decodePageEvent({ kind: "button", element: "open-ask:1" })).toEqual({ kind: "button", element: "open-ask:1" })
  expect(decodePageEvent({ kind: "button", element: "" })).toBeNull()
  expect(decodePageEvent({ kind: "button", element: "e".repeat(81) })).toBeNull()
  expect(decodePageEvent({ kind: "button", element: 7 })).toBeNull()
  expect(decodePageEvent({ kind: "button", element: "open-ask:1", extra: 1 })).toBeNull()
})

test("a region box without a stored origin is refused", () => {
  expect(decodePageEvent({ kind: "boxes", boxes: [{ selector: "#a", box: { x: 1, y: 2, w: 3, h: 4, text: "A", region: { origin: { x: 0, y: 0 }, scale: 1, clip: { x: 0, y: 0, w: 1, h: 1 } } } }] })).toBeNull()
})

test("the bridge opens only on an opaque-origin frame, hands it one port, and takes at most its rate of messages a second", async () => {
  const shared = document.createElement("iframe")
  shared.setAttribute("sandbox", "allow-scripts allow-same-origin")
  expect(() => openPageBridge(shared, { open: () => {}, now: () => 0 }, () => {})).toThrow("opaque origin")
  const frame = document.createElement("iframe")
  frame.setAttribute("sandbox", "allow-scripts")
  let reads = 0
  let held: MessagePort | undefined
  const heard: PageEvent[] = []
  const bridge = openPageBridge(frame, { open: (_, port) => { held = port }, now: () => 2 * reads++ }, (event) => heard.push(event))
  for (let index = 1; index <= 520; index += 1) held!.postMessage({ kind: "height", px: index })
  await waitFor(() => expect(heard.at(-1)).toEqual({ kind: "height", px: 520 }))
  const firstSecond = Array.from({ length: PAGE_MESSAGES_PER_SECOND }, (_, index) => index + 1)
  const nextSecond = Array.from({ length: 21 }, (_, index) => 500 + index)
  expect(heard.map((event) => (event.kind === "height" ? event.px : 0))).toEqual([...firstSecond, ...nextSecond])
  bridge.close()
})
