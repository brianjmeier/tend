import { join } from "node:path"
import { decodeEvidence } from "./evidence"
import { explainWithLibrary } from "./library"

const invalid = () => { process.stderr.write("Explanation unavailable\n"); process.exitCode = 1 }

const main = async () => {
  if (process.argv.length !== 4 || process.argv[2] !== "--worker") return invalid()
  try {
    let raw = ""
    let bytes = 0
    const decoder = new TextDecoder("utf-8", { fatal: true })
    for await (const chunk of Bun.stdin.stream()) {
      bytes += chunk.length
      if (bytes > 65_536) return invalid()
      raw += decoder.decode(chunk, { stream: true })
    }
    raw += decoder.decode()
    const captured = decodeEvidence(raw)
    const program = await Bun.file(join(import.meta.dir, "explain.pl")).text()
    const explanation = await explainWithLibrary(captured, process.argv[3]!, program)
    const output = JSON.stringify(explanation)
    if (Buffer.byteLength(output, "utf8") > 16_384) return invalid()
    process.stdout.write(`${output}\n`)
  } catch { invalid() }
}

await main()
