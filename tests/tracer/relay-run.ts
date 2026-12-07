import { lines } from "../../packages/programs/src/lines"

export const BARE_PATH = "/usr/bin:/bin"

const SAYS_MS = 20_000

export type RelayRun = { readonly said: string; readonly health: string; readonly exit: number | null; readonly after: string; readonly errors: string }

export const freePort = (): number => {
  const held = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data: () => {} } })
  const port = held.port
  held.stop(true)
  return port
}

const answerOf = (port: number): Promise<string> =>
  fetch(`http://127.0.0.1:${port}/health`).then(
    async (answer) => JSON.stringify(await answer.json()),
    () => "no answer",
  )

const firstLine = async (stream: ReadableStream<Uint8Array>): Promise<string> => {
  const first = await lines(stream).next()
  return first.done === true ? "it ended" : first.value
}

export const relayRun = async (line: string, port: number, cwd: string): Promise<RelayRun> => {
  const shell = Bun.spawn(["/bin/sh", "-c", `exec /usr/bin/env ${line}`], { cwd, env: { PATH: BARE_PATH, HOME: cwd }, stdin: "ignore", stdout: "pipe", stderr: "pipe" })
  const errors = new Response(shell.stderr).text()
  try {
    const said = await Promise.race([firstLine(shell.stdout), Bun.sleep(SAYS_MS).then(() => "it said nothing in time")])
    const health = await answerOf(port)
    shell.kill("SIGTERM")
    const exit = await shell.exited
    return { said, health, exit, after: await answerOf(port), errors: await errors }
  } finally {
    shell.kill("SIGKILL")
  }
}
