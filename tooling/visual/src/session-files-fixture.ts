import type { TendBoardSession, TendClientState, TendSessionFilesPort } from "../../../packages/protocol/src/client"
import type { SessionRevealed } from "../../../packages/protocol/src/session-reveal"
import type { SessionFolderEntry } from "../../../packages/protocol/src/session-files"

const ROOT = "/home/dev/work/harbor"

const APP = `import { loadConfig } from "./lib/config"
import { startServer } from "./server"

const config = loadConfig(process.env)

export async function main(): Promise<void> {
  const server = await startServer({ port: config.port, origin: config.origin })
  console.log(\`listening on \${server.url}\`)
}

void main()
`

const CONFIG = `export type Config = { readonly port: number; readonly origin: string }

export const loadConfig = (env: Record<string, string | undefined>): Config => ({
  port: Number(env.PORT ?? 8080),
  origin: env.ORIGIN ?? "http://localhost:8080",
})
`

const README = `# Harbor

A small service that keeps the docks in order.

## Running

- \`bun install\`
- \`bun run dev\`

The server reads \`PORT\` and \`ORIGIN\` from the environment.
`

const TREE: Readonly<Record<string, string | number>> = {
  "README.md": README,
  "package.json": `{\n  "name": "harbor",\n  "private": true,\n  "scripts": { "dev": "bun run src/app.ts" }\n}\n`,
  "src/app.ts": APP,
  "src/server.ts": "export const startServer = async (options: { port: number; origin: string }) => ({ url: options.origin })\n",
  "src/lib/config.ts": CONFIG,
  "src/lib/config.test.ts": `import { expect, test } from "bun:test"\nimport { loadConfig } from "./config"\n\ntest("defaults the port", () => {\n  expect(loadConfig({}).port).toBe(8080)\n})\n`,
  "docs/notes.md": "# Notes\n\nThe dock list is read once at start.\n",
  "assets/logo.png": 18_432,
}

const STAMP = 1_760_000_000_000
const KIND_RANK = { folder: 0, file: 1 } as const

const entriesOf = (path: string): SessionFolderEntry[] | null => {
  const prefix = path === "" ? "" : `${path}/`
  const kinds = new Map<string, "folder" | "file">()
  for (const file of Object.keys(TREE)) {
    if (!file.startsWith(prefix)) continue
    const [head, ...rest] = file.slice(prefix.length).split("/")
    kinds.set(head!, rest.length > 0 ? "folder" : kinds.get(head!) ?? "file")
  }
  if (kinds.size === 0) return null
  return [...kinds]
    .map(([name, kind]) => ({ name, kind }))
    .sort((a, b) => KIND_RANK[a.kind] - KIND_RANK[b.kind] || a.name.localeCompare(b.name))
}

/** An invented working folder every harness session reads the same. */
export const fixtureSessionFiles: TendSessionFilesPort = {
  list: async (_id, path) => {
    const entries = entriesOf(path)
    return entries === null ? { kind: "missing", root: ROOT, path } : { kind: "folder", root: ROOT, path, entries, omitted: 0 }
  },
  read: async (_id, path, known) => {
    const held = TREE[path]
    if (held === undefined) return { kind: "missing", root: ROOT, path }
    const stamp = { size: typeof held === "number" ? held : held.length, modifiedMs: STAMP }
    if (known !== null && known.size === stamp.size && known.modifiedMs === stamp.modifiedMs) return { kind: "unchanged", root: ROOT, path }
    return typeof held === "number" ? { kind: "binary", root: ROOT, path, stamp } : { kind: "text", root: ROOT, path, text: held, stamp }
  },
}

const REVEALING = "w-extract"

/** `?reveal=file` or `?reveal=board`: the session on stage has just revealed
 *  a line of a file, or the first shape on its first board. */
export const withVisualReveal = (state: TendClientState, asked: string | null): TendClientState => {
  if ((asked !== "file" && asked !== "board") || state.snapshot === undefined) return state
  const revealOf = (session: TendBoardSession): SessionRevealed | null => {
    if (asked === "file") return { nonce: 1, target: { kind: "file", path: "src/app.ts", line: 7 } }
    const [board, drawn] = Object.entries(session.conversation?.boards ?? {})[0] ?? []
    return board === undefined || drawn === undefined ? null : { nonce: 1, target: { kind: "board", board, shape: drawn.shapes[0]?.id ?? null, element: null } }
  }
  return {
    ...state,
    snapshot: {
      ...state.snapshot,
      stations: state.snapshot.stations.map((station) => ({
        ...station,
        sessions: station.sessions.map((session) => {
          const reveal = session.id === REVEALING ? revealOf(session) : null
          return reveal === null ? session : { ...session, reveal }
        }),
      })),
    },
  }
}
