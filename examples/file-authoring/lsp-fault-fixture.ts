// Executable protocol peer: injected through the same configured server API.
import { appendFileSync } from 'node:fs'
const [mode, events] = process.argv.slice(2)
process.on('SIGTERM', () => {}) // Require the owner's bounded escalation path.
let buffer = Buffer.alloc(0)
const reply = (id: number, result: unknown) => {
  const body = Buffer.from(JSON.stringify({ jsonrpc: '2.0', id, result }))
  process.stdout.write(`Content-Length: ${body.length}\r\n\r\n`); process.stdout.write(body)
}
process.stdin.on('data', chunk => {
  buffer = Buffer.concat([buffer, Buffer.from(chunk)])
  for (;;) {
    const split = buffer.indexOf('\r\n\r\n'); if (split < 0) return
    const length = Number(/Content-Length: (\d+)/i.exec(buffer.subarray(0, split).toString())![1])
    if (buffer.length < split + 4 + length) return
    const request = JSON.parse(buffer.subarray(split + 4, split + 4 + length).toString()); buffer = buffer.subarray(split + 4 + length)
    if (request.method === 'initialize') reply(request.id, { capabilities: { positionEncoding: 'utf-16' } })
    if (request.method === '$/cancelRequest') appendFileSync(events!, 'cancel\n')
    if (request.method === 'textDocument/completion') {
      appendFileSync(events!, 'completion\n')
      if (mode === 'malformed') process.stdout.write('Content-Length: 4\r\n\r\nnull')
      if (mode === 'oversized') process.stdout.write('Content-Length: 262145\r\n\r\n')
    }
  }
})
