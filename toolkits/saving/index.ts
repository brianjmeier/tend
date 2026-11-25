import { defineToolkit, done, refused, type Answer, type CodeHere, type Json, type Roster, type Tend, type YourFolder } from "tend"

export const EXAMPLES = "tests/own"

export const TYPESCRIPT = "node_modules/typescript/lib/tsc.js"

export const NO_FOLDER =
  'no folder of yours is named on this machine, so nothing can be saved here: ask the person to choose one in Settings, under This machine, "Your folder of toolkits/ and roles/", then call saving.where again'

export const HANDED =
  "this machine runs a copy of the person's folder that the machine they sit at hands it, and the next hand-off replaces what is written here: nothing can be saved here, so tell the person to ask a Tendy on the machine they sit at"

export const READING = "Tend is reading the folder now: call saving.where again in a moment"

const quoted = (word: string): string => `'${word.replaceAll("'", `'"'"'`)}'`

export const typeCheckLine = (program: string, sdk: string, folder: string): string => `BUN_BE_BUN=1 ${quoted(program)} ${quoted(`${sdk}/${TYPESCRIPT}`)} -p ${quoted(folder)}`

export const testLine = (program: string, folder: string): string => `cd ${quoted(folder)} && BUN_BE_BUN=1 ${quoted(program)} test`

type Named = Extract<YourFolder, { readonly folder: string }>

const stateOf = (yours: Named): Json => {
  if (yours.kind === "loading") return { kind: "reading", words: READING }
  if (yours.kind === "refused") return { kind: "refused", why: yours.why }
  return { kind: "loaded", notes: yours.notes, toolkits: yours.toolkits, roles: yours.roles }
}

export type ThisGarden = { readonly names: readonly string[]; readonly paths: readonly string[] }

export type Saved = { readonly file: string; readonly text: string }

export type Naming = { readonly file: string; readonly words: readonly string[] }

export const thisGarden = (roster: Roster, sdk: string, folder: string, home: string | null): ThisGarden => ({
  names: [...new Set(roster.entries.filter((entry) => entry.parent !== null).map((entry) => entry.name))],
  paths: [...new Set([folder, sdk, ...(home === null ? [] : [home]), ...roster.entries.flatMap((entry) => (entry.worktree === null ? [] : [entry.worktree]))])],
})

const escaped = (word: string): string => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

const wordIn = (text: string, name: string): boolean => new RegExp(`(?<![\\w-])${escaped(name)}(?![\\w-])`).test(text)

export const namings = (here: ThisGarden, saved: readonly Saved[]): readonly Naming[] =>
  saved
    .map((one) => ({ file: one.file, words: [...here.paths.filter((path) => one.text.includes(path)), ...here.names.filter((name) => wordIn(one.text, name))] }))
    .filter((one) => one.words.length > 0)

const SAVED_IN = ["toolkits", "roles"]

const kept = (path: string): boolean => {
  const name = path.split("/").at(-1) ?? ""
  return !name.startsWith(".") && name !== "node_modules"
}

const filesUnder = async (tend: Tend, path: string): Promise<readonly string[]> => {
  const found = await tend.world.files.kind(path)
  if (found.kind === "file") return [path]
  if (found.kind !== "folder") return []
  const inside = (await tend.world.files.list(path)).filter(kept)
  return (await Promise.all(inside.map((one) => filesUnder(tend, one)))).flat()
}

const savedIn = async (tend: Tend, folder: string): Promise<readonly Saved[]> => {
  const paths = (await Promise.all(SAVED_IN.map((part) => filesUnder(tend, `${folder}/${part}`)))).flat()
  return Promise.all(paths.map(async (path) => ({ file: path.slice(folder.length + 1), text: new TextDecoder().decode(await tend.world.files.read(path)) })))
}

export const whereOf = async (program: string, code: CodeHere, named: (folder: string) => Promise<readonly Naming[]>): Promise<Answer> => {
  const { sdk, yours } = code
  if (yours.from === "handed") return refused("denied", HANDED)
  if (yours.kind === "unnamed") return refused("invalid", NO_FOLDER)
  const examples = `${sdk}/${EXAMPLES}`
  return done("here", {
    folder: yours.folder,
    state: stateOf(yours),
    namesThisGarden: await named(yours.folder),
    typeCheck: typeCheckLine(program, sdk, yours.folder),
    test: testLine(program, yours.folder),
    examples: { folder: examples, readme: `${examples}/README.md`, typeCheck: typeCheckLine(program, sdk, examples), test: testLine(program, examples) },
  })
}

export default defineToolkit({
  id: "saving",
  name: "Saving",
  settings: [],
  secrets: [],
  tools: {
    where: {
      says:
        "Answers, for this machine, where what you save goes: the person's folder; what Settings says of it now (loaded, with any notes, and the toolkits and roles it holds, or refused, and why); each file under its toolkits and roles that still names a Tendy or a path of this garden, with the words it names; the exact line that type-checks it and the exact line that runs its tests, to run as given from your own shell; and the folder of examples the app carries, with its README and the same two lines for it. Call it before you write, and again after.",
      input: {},
      onlyReads: true,
      call: async (tend) => {
        const code = await tend.code()
        return whereOf(tend.world.program, code, async (folder) => namings(thisGarden(tend.roster(), code.sdk, folder, tend.world.env.var("HOME")), await savedIn(tend, folder)))
      },
    },
  },
  listens: [],
  publishes: {},
  base: false,
  supervises: null,
  parts: {},
  components: {},
  ended: async () => {},
})
