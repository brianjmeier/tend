const ON = { board: { kind: "tendy", tendy: "t-otter" }, region: "canvas" }
const BODY = { kind: "scripted", html: "<p>Spinning</p><script>for (;;) {}</script>", presses: [], tells: false }

const reported = (body) => window.__TAURI_INTERNALS__.invoke("daemon_call", { name: "kept.report", body: JSON.stringify(body) })

const start = () => tendKept.startNotes(tendKept.storageKeeps(localStorage)).start(window, ON, BODY)

const froze = async () => {
  const written = start().starting()
  void reported({ phase: "written", written: written.kind })
  const framing = tendKept.scriptedFraming(BODY.html, tendKept.windowNonce(document), new DOMParser(), "light", "")
  const frame = document.createElement("iframe")
  frame.sandbox = framing.sandbox
  frame.srcdoc = framing.srcdoc
  document.body.append(frame)
  return written
}

const read = () => reported({ phase: "read", stopped: start().stoppedLastTime(), keys: Object.keys(localStorage) })

const run = STEP === "freeze" ? froze : read

run().catch((error) => reported({ phase: "failed", why: String(error) }))
