import { describe, expect, test } from "bun:test"

import { answered, fakeClient } from "../../../../packages/client/src/fake"
import { keptOverlay, keysPrinted, overlayKept, type OverlayChoice, type OverlayEdge } from "./switch"

const CONTROL_OPTION_SPACE = { modifiers: ["Control", "Option"], key: "Space" } as const
const COMMAND_K = { modifiers: ["Shift", "Command"], key: "KeyK" } as const

type Edge = OverlayEdge & { readonly stored: () => OverlayChoice | null; readonly applied: () => readonly OverlayChoice[]; readonly elsewhere: (choice: OverlayChoice) => void; readonly shownAgain: () => void }

const edgeOf = (stored: OverlayChoice | null, shell: string | null): Edge => {
  let kept = stored
  const applied: OverlayChoice[] = []
  const shown: (() => void)[] = []
  return {
    read: async () => kept,
    write: async (choice) => {
      kept = choice
      return null
    },
    set: async (choice) => {
      applied.push(choice)
      return shell
    },
    onShown: (again) => void shown.push(again),
    stored: () => kept,
    applied: () => applied,
    elsewhere: (choice) => {
      kept = choice
    },
    shownAgain: () => shown.forEach((again) => again()),
  }
}

const settled = async (): Promise<void> => {
  for (let turn = 0; turn < 4; turn += 1) await Promise.resolve()
}

describe("the main window turns Home's Tendy over other windows on and off as this machine's settings say", () => {
  test("at start the kept choice is handed to the shell, so a restart brings the overlay back", async () => {
    const edge = edgeOf({ on: true, keys: CONTROL_OPTION_SPACE }, null)
    const overlay = await keptOverlay(edge)
    expect([overlay.chosen(), edge.applied()]).toEqual([{ on: true, keys: CONTROL_OPTION_SPACE }, [{ on: true, keys: CONTROL_OPTION_SPACE }]])
  })

  test("with nothing heard from the daemon it stays off with the default keys and the shell is not asked", async () => {
    const edge = edgeOf(null, null)
    const overlay = await keptOverlay(edge)
    expect([overlay.chosen(), edge.applied()]).toEqual([{ on: false, keys: CONTROL_OPTION_SPACE }, []])
  })

  test("a choice is written to the daemon, then handed to the shell, and those watching hear it", async () => {
    const edge = edgeOf({ on: false, keys: CONTROL_OPTION_SPACE }, null)
    const overlay = await keptOverlay(edge)
    const heard: OverlayChoice[] = []
    overlay.watch(() => heard.push(overlay.chosen()))
    const refused = await overlay.choose({ on: true, keys: COMMAND_K })
    expect([refused, edge.stored(), edge.applied().at(-1), heard]).toEqual([null, { on: true, keys: COMMAND_K }, { on: true, keys: COMMAND_K }, [{ on: true, keys: COMMAND_K }]])
  })

  test("a choice the daemon refuses is not handed to the shell and the words come back", async () => {
    const edge = edgeOf({ on: false, keys: CONTROL_OPTION_SPACE }, null)
    const overlay = await keptOverlay({ ...edge, write: async () => "the daemon is not reachable" })
    const refused = await overlay.choose({ on: true, keys: CONTROL_OPTION_SPACE })
    expect([refused, overlay.chosen().on, edge.applied().length]).toEqual(["the daemon is not reachable", false, 1])
  })

  test("when the shell cannot take the keys its words come back and the choice stays kept", async () => {
    const edge = edgeOf({ on: false, keys: CONTROL_OPTION_SPACE }, "Tend could not take those keys")
    const overlay = await keptOverlay(edge)
    expect([await overlay.choose({ on: true, keys: COMMAND_K }), edge.stored()]).toEqual(["Tend could not take those keys", { on: true, keys: COMMAND_K }])
  })

  test("a change made elsewhere is taken when the window is shown again", async () => {
    const edge = edgeOf({ on: false, keys: CONTROL_OPTION_SPACE }, null)
    const overlay = await keptOverlay(edge)
    edge.elsewhere({ on: true, keys: CONTROL_OPTION_SPACE })
    edge.shownAgain()
    await settled()
    expect([overlay.chosen().on, edge.applied().at(-1)]).toEqual([true, { on: true, keys: CONTROL_OPTION_SPACE }])
  })
})

describe("the daemon keeps the switch and the keys as two settings of this machine", () => {
  test("they are read from settings.listHere and only the one that changed is written", async () => {
    const listedOf = (id: string, label: string, value: string, control: unknown) => ({ setting: { id, path: [], label, control, value }, heading: "Tend", chosen: true, from: { kind: "machine" }, above: { kind: "default" }, default: value, items: null })
    const listed = [
      listedOf("overlay.on", "Home's Tendy over your other windows", "on", { kind: "select", options: [{ value: "off", words: "Off" }, { value: "on", words: "On" }] }),
      listedOf("overlay.keys", "The keys that open Home's Tendy", "Shift+Command+KeyK", { kind: "text", trims: true }),
    ]
    const client = fakeClient({ reachable: true, script: { "settings.listHere": () => answered(listed), "settings.writeHere": () => answered({ kind: "done", done: { written: "overlay.on" } }) }, stream: [], live: [] })
    const kept = overlayKept(client.call)
    const read = await kept.read()
    await kept.write({ on: false, keys: COMMAND_K }, { on: true, keys: COMMAND_K })
    expect([read, client.calls.map((call) => [call.name, call.input])]).toEqual([
      { on: true, keys: COMMAND_K },
      [
        ["settings.listHere", {}],
        ["settings.writeHere", { id: "overlay.on", path: [], value: "off" }],
      ],
    ])
  })
})

describe("the keys are printed as the Mac prints them", () => {
  test("modifiers by their marks and the key by what is on it", () => {
    expect([keysPrinted(CONTROL_OPTION_SPACE), keysPrinted(COMMAND_K), keysPrinted({ modifiers: ["Option"], key: "ArrowLeft" }), keysPrinted({ modifiers: ["Control"], key: "Slash" })]).toEqual([
      ["⌃", "⌥", "Space"],
      ["⇧", "⌘", "K"],
      ["⌥", "←"],
      ["⌃", "/"],
    ])
  })
})
