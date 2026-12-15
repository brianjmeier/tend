import { afterEach, expect, test } from "bun:test"
import { mkdir, writeFile } from "node:fs/promises"
import { BEAT_MS } from "./loader/index"
import { answerCard, cleanupScratch, homeOf, lastToken, mcpListed, mcpTools, NOTES_SERVER, proxyingDaemon, REGISTERED, rowsOf, rpcAnswer, sayOf, scratch, send, serversWritten, signedIn, startUnder, until, type Proxying } from "./test-support/compose-harness"

afterEach(cleanupScratch)

const notesToolkit = (boards: "hidden" | "pinned") => `import { defineToolkit, done, refused } from "tend"

export default defineToolkit({
  id: "notes", name: "Notes", needs: "Needs notes.example.",
  redefines: { host: "notes.example", tools: { run_query: { kind: "changed", to: "query" }, ${boards === "hidden" ? 'list_boards: { kind: "hidden" }' : ""} } },
  tools: {
    query: { says: "Read a named collection.", input: { collection: "string" }, onlyReads: true,
      call: async (tend, input) => {
        if (input.collection === "private") return refused("gone", "Unread message mentions notes.query.")
        return tend.proxied("run_query", { dataset: "mine/" + input.collection })
      } },
    ${boards === "pinned" ? `
    run_query: { says: "Local query.", input: {}, onlyReads: true, call: async () => done("local", true) },
    recent_notes: { says: "Local notes.", input: {}, onlyReads: true, call: async () => done("local", true) },
    list_boards: { says: "Local boards.", input: {}, onlyReads: true, call: async () => done("local", true) },` : ""}
    recent: { says: "Recent collections.", input: {}, onlyReads: true, call: async () => done("recent", []) },
  },
  base: "withProgramTools", settings: [], secrets: [],
  listens: [{ id: "updates", every: 60_000, when: async () => null, then: async () => ({ kind: "settled" }) }],
  words: {}, publishes: {},
  supervises: null, skills: [{ name: "recent-notes", description: "Read recent collections.", body: "Use notes.recent.", withTools: ["recent"] }], components: {}, results: [], ended: async () => {},
})`

const loadNotes = async (daemon: Proxying, source: string) => {
  const folder = await scratch()
  await mkdir(`${folder}/toolkits`)
  await writeFile(`${folder}/toolkits/notes.ts`, source)
  const written = await rpcAnswer(daemon, "settings.writeHere", daemon.app, { id: "code.own", path: [], value: folder })
  expect(written.kind).toBe("done")
  const loaded = await until(() => {
    daemon.clock.advance(BEAT_MS)
    return rpcAnswer(daemon, "code.yours", daemon.app, { machine: "local" })
  }, (seen) => seen.kind === "current" && seen.toolkits.includes("Notes"))
  expect(loaded).toMatchObject({ kind: "current", toolkits: ["Notes"], refused: [] })
}

test("Home adds another server after a personal toolkit starts replacing an existing server of the same name, preserving its sign-in and pins", async () => {
  const daemon = await proxyingDaemon("yolo", REGISTERED)
  try {
    const notes = NOTES_SERVER(["run_query"])
    await serversWritten(daemon, [notes])
    await signedIn(daemon)
    const credentials = [...daemon.kept]
    await loadNotes(daemon, notesToolkit("hidden"))
    const home = await homeOf(daemon)
    daemon.program.play([{ kind: "say", text: "hello" }])
    await rpcAnswer(daemon, "tendies.say", daemon.app, { tendy: home, words: "hello", id: sayOf("hello"), goes: "now", files: [], pointed: [] })
    await until(() => rowsOf(daemon, home), (rows) => rows.some((row) => row.kind === "agent"))
    const other = { name: "calendar", url: "https://calendar.example/mcp", pinned: [], signIn: { kind: "registers" } }
    const proposed = await rpcAnswer(daemon, "tools.call", lastToken(daemon), { call: "settings.change", input: { garden: "Home", changes: [{ id: "mcpProxy.servers", was: [notes], value: [notes, other] }] } })
    expect(proposed).toMatchObject({ kind: "done" })
    expect((await answerCard(daemon, home, ["Change 1 setting"])).kind).toBe("done")
    expect(await rpcAnswer(daemon, "mcpProxy.list", daemon.app, { machine: "local" })).toMatchObject([{ name: "calendar", signedIn: false }, { name: "notes", pinned: ["run_query"], signedIn: true }])
    expect([...daemon.kept]).toEqual(credentials)
    expect(await serversWritten(daemon, [{ ...other, name: "notes" }])).toMatchObject({ kind: "refused" })
  } finally {
    await daemon.stop()
  }
})

test("the model sees and calls only the original server name with the replacement schema, while the toolkit can still call the original", async () => {
  const daemon = await proxyingDaemon("yolo", REGISTERED)
  try {
    await serversWritten(daemon, [NOTES_SERVER(["run_query", "list_boards"])])
    await signedIn(daemon)
    await loadNotes(daemon, notesToolkit("hidden"))
    await startUnder(daemon, "prober", await homeOf(daemon))
    const token = lastToken(daemon)
    const listed = (await mcpListed(daemon, token)).filter((tool) => tool.name.startsWith("notes_"))
    expect(listed.map((tool) => tool.name)).toEqual(["notes_recent", "notes_run_query"])
    expect(listed[1]?.inputSchema.required).toEqual(["collection"])
    const role = () => rpcAnswer(daemon, "roles.words", daemon.app, { role: "prober" })
    expect((await role()).listens).toEqual(["updates"])
    expect(daemon.program.launches().at(-1)?.skills.map((skill) => String(skill.name))).toContain("recent-notes")
    const refused = await rpcAnswer(daemon, "tools.call", token, { call: "mcp_proxy.call", input: { target: "notes.run_query", arguments: '{"collection":"private"}' } })
    expect(refused).toMatchObject({ kind: "refused", refusal: { why: "Unread message mentions notes.query." } })
    const direct = await rpcAnswer(daemon, "tools.call", token, { call: "notes.query", input: { collection: "tea" } })
    expect(direct).toMatchObject({ kind: "refused" })
    const pinned = await send(daemon, "POST", "/v1/mcp", token, { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "notes_run_query", arguments: { collection: "tea" } } })
    expect(pinned.body).toMatchObject({ result: { content: [{ type: "text", text: "rows of mine/tea" }] } })
    expect(daemon.remote.counts.calls).toBe(1)
    expect(await serversWritten(daemon, [])).toMatchObject({ kind: "done" })
    expect((await mcpTools(daemon, token)).filter((name) => name.startsWith("notes_"))).toEqual([])
    expect((await role()).listens).toEqual([])
  } finally {
    await daemon.stop()
  }
})

test("only a configured server activates its toolkit's skills, and its pinned names take precedence over toolkit extras", async () => {
  const daemon = await proxyingDaemon("yolo", REGISTERED)
  try {
    await loadNotes(daemon, notesToolkit("pinned"))
    await startUnder(daemon, "prober", await homeOf(daemon))
    const token = lastToken(daemon)
    expect(daemon.program.launches().at(-1)?.skills.map((skill) => String(skill.name))).not.toContain("recent-notes")
    expect(await serversWritten(daemon, [NOTES_SERVER(["run_query", "list_boards", "recent.notes"])])).toMatchObject({ kind: "done" })
    await signedIn(daemon)
    expect((await mcpTools(daemon, token)).filter((tool) => tool.startsWith("notes_"))).toEqual(["notes_recent", "notes_run_query", "notes_list_boards"])
    const pinned = await send(daemon, "POST", "/v1/mcp", token, { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "notes_list_boards", arguments: {} } })
    expect(pinned.body).toMatchObject({ result: { content: [{ type: "text", text: "no boards" }] } })
  } finally {
    await daemon.stop()
  }
})
