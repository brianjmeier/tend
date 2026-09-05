import { expect, test } from "bun:test"
import { createTerminalAttachments, spawnAttachmentPty } from "./terminal-attachments"

test("the shipped runtime carries real PTY input, output and resize; older Bun refuses explicitly", async () => {
  if (typeof Bun.Terminal !== "function") {
    expect(() => spawnAttachmentPty({ command: { argv: ["/bin/sh"] }, rows: 24, cols: 80, data() {}, end() {} })).toThrow("Bun 1.3.5")
    return
  }
  const host = createTerminalAttachments({ command: async () => ({ argv: ["/bin/sh", "-c",
    "stty size; printf 'READY\\n'; read value; stty size; printf 'VALUE:%s\\n' \"$value\"; read finish",
  ] }) })
  const caller = new AbortController()
  const stream = await host.open("device:test", { id: "pty-proof", sessionId: "recorded", rows: 24, cols: 80 }, caller.signal)
  const reader = stream.getReader()
  let text = ""
  let framed = ""
  const until = async (expected: string) => {
    while (!text.includes(expected)) {
      const next = await reader.read()
      if (next.done) throw new Error(`PTY ended before ${expected}: ${text}`)
      framed += new TextDecoder().decode(next.value)
      for (;;) {
        const newline = framed.indexOf("\n")
        if (newline < 0) break
        const line = framed.slice(0, newline)
        framed = framed.slice(newline + 1)
        if (line.trim() === "") continue
        const event = JSON.parse(line)
        if (event.kind === "chunk") text += new TextDecoder().decode(new Uint8Array(event.bytes))
      }
    }
  }
  try {
    await until("READY")
    expect(text).toContain("24 80")
    host.resize("device:test", "pty-proof", 30, 100)
    host.write("device:test", "pty-proof", [...new TextEncoder().encode("from-phone\n")])
    await until("VALUE:from-phone")
    expect(text).toContain("30 100")
    caller.abort()
    await reader.cancel()
  } finally { await host.stop() }
})
