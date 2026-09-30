// An executable protocol peer for the symbols test: answers `initialize`
// and `workspace/symbol` with a fixed list under the root it is told — one
// symbol in node_modules and one outside the root, to be left out — and
// writes every `didOpen` it hears to the events file.
import { appendFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
const [root, events] = process.argv.slice(2)
process.on('SIGTERM', () => {})
let buffer = Buffer.alloc(0)
const reply = (id: number, result: unknown) => {
  const body = Buffer.from(JSON.stringify({ jsonrpc: '2.0', id, result }))
  process.stdout.write(`Content-Length: ${body.length}\r\n\r\n`); process.stdout.write(body)
}
const at = (path: string, line: number, character: number) => ({ uri: pathToFileURL(path).href, range: { start: { line, character }, end: { line, character: character + 3 } } })
process.stdin.on('data', chunk => {
  buffer = Buffer.concat([buffer, Buffer.from(chunk)])
  for (;;) {
    const split = buffer.indexOf('\r\n\r\n'); if (split < 0) return
    const length = Number(/Content-Length: (\d+)/i.exec(buffer.subarray(0, split).toString())![1])
    if (buffer.length < split + 4 + length) return
    const request = JSON.parse(buffer.subarray(split + 4, split + 4 + length).toString()); buffer = buffer.subarray(split + 4 + length)
    if (request.method === 'initialize') reply(request.id, { capabilities: { positionEncoding: 'utf-16' } })
    if (request.method === 'textDocument/didOpen') appendFileSync(events!, `open ${request.params.textDocument.uri} v${request.params.textDocument.version}\n`)
    if (request.method === 'workspace/symbol') {
      appendFileSync(events!, `symbol ${request.params.query}\n`)
      reply(request.id, [
        { name: 'scopeOf', kind: 12, location: at(`${root}/lib/scope.ts`, 4, 16), containerName: 'lib' },
        { name: 'Scope', kind: 5, location: at(`${root}/lib/scope.ts`, 10, 13) },
        { name: 'scopeDep', kind: 13, location: at(`${root}/node_modules/dep/index.ts`, 0, 0) },
        { name: 'scopeElsewhere', kind: 12, location: at(`/elsewhere/scope.ts`, 0, 0) },
      ])
    }
  }
})
