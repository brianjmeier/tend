/** The daemon's first board snapshot, read off /v1/board/stream (a large snapshot rides as a gzip "stream object" —
 *  begin/block/end — reassembled here). As a module: readSnapshot(url). As a script (bun, over the socket):
 *  TEND_SOCK=<socket> bun snapshot.mjs  → the snapshot as JSON on stdout. Setup and lookups only. */
import { gunzipSync } from "node:zlib"

export const readSnapshot = async (url, options = {}) => {
  const res = await fetch(url, options)
  const reader = res.body.getReader()
  let buf = ""
  const blocks = []
  for (;;) {
    const { value, done } = await reader.read()
    if (done) return undefined
    buf += new TextDecoder().decode(value)
    let nl
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl); buf = buf.slice(nl + 1)
      if (!line.trim()) continue
      const msg = JSON.parse(line)
      if (msg.type === "snapshot") { await reader.cancel().catch(() => {}); return msg.snapshot }
      if (msg.streamObjectVersion === 1 && msg.type === "block") blocks.push(msg.data)
      if (msg.streamObjectVersion === 1 && msg.type === "end") {
        const inner = JSON.parse(gunzipSync(Buffer.concat(blocks.map((b) => Buffer.from(b, "base64")))).toString("utf8"))
        blocks.length = 0
        if (inner.type === "snapshot" || inner.snapshot) { await reader.cancel().catch(() => {}); return inner.snapshot ?? inner }
      }
    }
  }
}

if (process.env.TEND_SOCK) {
  const snapshot = await readSnapshot("http://tend.local/v1/board/stream", { unix: process.env.TEND_SOCK })
  console.log(JSON.stringify(snapshot))
  process.exit(0)
}
