import { decodeWith, dict, flag, getTendy, GITHUB, githubRepositoryOf, handedOn, list, nullable, REPOSITORY, struct, succeeded, text, whole, words, type Fetched, type Json, type Output, type Tend } from "tend"

import { headerOf, readmeOrder, type Header } from "./parse"
import { boardOf, type Fetch, type Landing, type Linked, type Seen, type Ticket } from "./shown"
import { writtenOf } from "./written"

export const README = "backlog/README.md"

const TICKET = /^backlog\/([^/]+)\/issues\/\d[^/]*\.md$/

const COMMIT = /^[0-9a-f]{7,40}$/

const MAIN_KEY = "backlog.main"

const FETCH_KEY = "backlog.fetched"

const FETCH_EVERY_MS = 5 * 60_000

const folderKey = (folder: string): string => `backlog.folder.${folder}`

export const NO_CHECKOUT = "This garden holds no checkout of its repository, so its backlog cannot be read: choose the repository on the garden's board."

export const mainUnreadWords = (said: string): string => `The backlog cannot be read: origin/main is not in this garden's checkout as last fetched (${said}).`

export const gitFailedWords = (what: string, said: string): string => `The backlog could not be read: git ${what} failed (${said}).`

type File = { readonly path: string; readonly blob: string }

type Kept = {
  readonly head: string
  readonly version: string
  readonly files: readonly File[]
  readonly readme: { readonly blob: string; readonly order: readonly string[] } | null
  readonly named: Readonly<Record<string, number>>
  readonly landings: Readonly<Record<string, number>>
  readonly checked: boolean
}

const header = struct<Header>({ id: nullable(text), title: nullable(text), status: nullable(text), created: nullable(text), landed: nullable(text) })

const headers = dict(text, header)

const kept = struct<Kept>({
  head: text,
  version: text,
  files: list(struct<File>({ path: text, blob: text })),
  readme: nullable(struct<{ readonly blob: string; readonly order: readonly string[] }>({ blob: text, order: list(text) })),
  named: dict(text, whole),
  landings: dict(text, whole),
  checked: flag,
})

const keptOf = async (tend: Tend): Promise<Kept | null> => {
  const read = decodeWith(kept, await tend.store.get(MAIN_KEY))
  return read.kind === "decoded" ? read.value : null
}

const headersIn = async (tend: Tend, folder: string): Promise<Readonly<Record<string, Header>>> => {
  const read = decodeWith(headers, await tend.store.get(folderKey(folder)))
  return read.kind === "decoded" ? read.value : {}
}

const said = (output: Output): string => {
  const words = `${new TextDecoder().decode(output.stderr)}${new TextDecoder().decode(output.stdout)}`.trim().split("\n")[0] ?? ""
  return output.exit.kind === "not-started" ? output.exit.why : words
}

const git = (tend: Tend, checkout: string, args: readonly string[], stdin: Uint8Array): Promise<Output> =>
  tend.world.processes.run({ program: "git", args: ["-C", checkout, ...args], cwd: checkout, env: handedOn(tend.world.env, ["PATH", "HOME"]), stdin }, tend.signal)

const gitText = async (tend: Tend, checkout: string, args: readonly string[], what: string): Promise<string> => {
  const output = await git(tend, checkout, args, new Uint8Array())
  if (!succeeded(output)) throw new Error(gitFailedWords(what, said(output)))
  return new TextDecoder().decode(output.stdout)
}

const folderOf = (path: string): string | null => TICKET.exec(path)?.[1] ?? null

const filesIn = (listing: string): readonly File[] =>
  listing.split("\0").flatMap((line) => {
    const tab = line.indexOf("\t")
    const [, kind, blob] = line.slice(0, tab).split(" ")
    const path = line.slice(tab + 1)
    return tab === -1 || kind !== "blob" || blob === undefined || (path !== README && folderOf(path) === null) ? [] : [{ path, blob }]
  })

const NEWLINE = 10

const blobsIn = (bytes: Uint8Array): ReadonlyMap<string, string> => {
  const found = new Map<string, string>()
  const decoder = new TextDecoder()
  const at = { place: 0 }
  while (at.place < bytes.length) {
    const end = bytes.indexOf(NEWLINE, at.place)
    const stop = end === -1 ? bytes.length : end
    const [blob, kind, size] = decoder.decode(bytes.subarray(at.place, stop)).split(" ")
    const held = kind === "blob" ? Number(size) + 1 : 0
    if (kind === "blob" && blob !== undefined) found.set(blob, decoder.decode(bytes.subarray(stop + 1, stop + held)))
    at.place = stop + 1 + held
  }
  return found
}

const catBlobs = async (tend: Tend, checkout: string, blobs: readonly string[]): Promise<ReadonlyMap<string, string>> => {
  if (blobs.length === 0) return new Map()
  const output = await git(tend, checkout, ["cat-file", "--batch"], new TextEncoder().encode(`${blobs.join("\n")}\n`))
  if (!succeeded(output)) throw new Error(gitFailedWords("cat-file", said(output)))
  return blobsIn(output.stdout)
}

type Folders = ReadonlyMap<string, Readonly<Record<string, Header>>>

const byFolder = (files: readonly File[]): ReadonlyMap<string, readonly File[]> => {
  const grouped = new Map<string, File[]>()
  files.forEach((file) => {
    const folder = folderOf(file.path)
    if (folder !== null) grouped.set(folder, [...(grouped.get(folder) ?? []), file])
  })
  return grouped
}

const readmeAt = (blob: string | null, was: Kept["readme"], texts: ReadonlyMap<string, string>): Kept["readme"] => {
  if (blob === null) return null
  return was?.blob === blob ? was : { blob, order: readmeOrder(texts.get(blob) ?? "") }
}

const headersFresh = async (tend: Tend, checkout: string, files: readonly File[], readme: Kept["readme"]): Promise<{ readonly folders: Folders; readonly readme: Kept["readme"] }> => {
  const grouped = byFolder(files)
  const cached = new Map(await Promise.all([...grouped.keys()].map(async (folder) => [folder, await headersIn(tend, folder)] as const)))
  const readmeBlob = files.find((file) => file.path === README)?.blob ?? null
  const missing = files.filter((file) => file.path !== README && cached.get(folderOf(file.path) ?? "")?.[file.blob] === undefined).map((file) => file.blob)
  const readmeMissing = readmeBlob !== null && readme?.blob !== readmeBlob ? [readmeBlob] : []
  const texts = await catBlobs(tend, checkout, [...new Set([...missing, ...readmeMissing])])
  const folders = new Map(
    [...grouped].map(([folder, inFolder]) => {
      const was = cached.get(folder) ?? {}
      const now: Record<string, Header> = Object.fromEntries(inFolder.map((file) => [file.blob, was[file.blob] ?? headerOf(texts.get(file.blob) ?? "")]))
      return [folder, now] as const
    }),
  )
  await Promise.all([...folders].filter(([folder, now]) => JSON.stringify(now) !== JSON.stringify(cached.get(folder) ?? {})).map(([folder, now]) => tend.store.put(folderKey(folder), now)))
  return { folders, readme: readmeAt(readmeBlob, readme, texts) }
}

const ticketsOf = (files: readonly File[], folders: Folders, readme: Kept["readme"]): readonly Ticket[] => {
  const order = new Map((readme?.order ?? []).map((path, at) => [path, at]))
  return files.flatMap((file) => {
    const folder = folderOf(file.path)
    const found = folder === null ? undefined : folders.get(folder)?.[file.blob]
    return folder === null || found === undefined ? [] : [{ path: file.path, folder, header: found, order: order.get(file.path) ?? null }]
  })
}

const RECORD = "\x1e"

const FIELD = "\x1f"

const escaped = (id: string): string => id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

const namedOf = async (tend: Tend, checkout: string, head: string, tickets: readonly Ticket[]): Promise<Readonly<Record<string, number>>> => {
  const open = tickets.filter((one) => one.header.id !== null && one.header.created !== null && isInReview(one))
  if (open.length === 0) return {}
  const since = open.map((one) => one.header.created!).sort()[0]!
  const log = await gitText(tend, checkout, ["log", head, `--since=${since}T00:00:00Z`, `--format=${RECORD}%ct${FIELD}%B`, "--", ".", ":(exclude)backlog"], "log")
  const commits = log.split(RECORD).flatMap((one) => {
    const cut = one.indexOf(FIELD)
    return cut === -1 ? [] : [{ at: Number(one.slice(0, cut)), body: one.slice(cut + 1) }]
  })
  return Object.fromEntries(
    open.flatMap((one) => {
      const from = Date.parse(`${one.header.created!}T00:00:00Z`) / 1000
      const word = new RegExp(`(?<![A-Za-z0-9-])${escaped(one.header.id!)}(?![A-Za-z0-9])`)
      const found = commits.find((commit) => commit.at >= from && word.test(commit.body))
      return found === undefined ? [] : [[one.path, found.at]]
    }),
  )
}

const isInReview = (ticket: Ticket): boolean => {
  const read = writtenOf(ticket.header.status)
  return read.kind === "written" && read.written === "in-review"
}

const landedOf = (ticket: Ticket): string | null => {
  const read = writtenOf(ticket.header.status)
  const landed = ticket.header.landed?.toLowerCase() ?? null
  return read.kind === "written" && read.written === "done" && landed !== null && COMMIT.test(landed) ? landed : null
}

type Landings = { readonly landings: Readonly<Record<string, number>>; readonly checked: boolean }

const landingsOf = async (tend: Tend, checkout: string, version: string, tickets: readonly Ticket[]): Promise<Landings> => {
  const commits = [...new Set(tickets.flatMap((one) => landedOf(one) ?? []))]
  if (commits.length === 0) return { landings: {}, checked: true }
  const output = await git(tend, checkout, ["log", `--format=%H${FIELD}%ct`, ...commits, `^v${version}`, "--"], new Uint8Array())
  if (!succeeded(output)) return { landings: {}, checked: false }
  const after = new Map(
    new TextDecoder()
      .decode(output.stdout)
      .split("\n")
      .flatMap((line) => {
        const [commit, at] = line.split(FIELD)
        return commit === undefined || at === undefined ? [] : [[commit, Number(at)] as const]
      }),
  )
  return { landings: Object.fromEntries(commits.flatMap((commit) => [...after].filter(([full]) => full.startsWith(commit)).map(([, at]) => [commit, at]))), checked: true }
}

const landingOf = (ticket: Ticket, now: Kept): Landing => {
  const commit = landedOf(ticket)
  if (commit === null) return { kind: "none" }
  if (!now.checked) return { kind: "unchecked" }
  const at = now.landings[commit]
  return at === undefined ? { kind: "in your build" } : { kind: "not in your build", at }
}

const keptFresh = async (tend: Tend, checkout: string, head: string, version: string, was: Kept | null): Promise<{ readonly kept: Kept; readonly folders: Folders }> => {
  const files = filesIn(await gitText(tend, checkout, ["ls-tree", "-r", "-z", head, "--", "backlog"], "ls-tree"))
  const fresh = await headersFresh(tend, checkout, files, was?.readme ?? null)
  const tickets = ticketsOf(files, fresh.folders, fresh.readme)
  const named = await namedOf(tend, checkout, head, tickets)
  const landings = await landingsOf(tend, checkout, version, tickets)
  const now: Kept = { head, version, files, readme: fresh.readme, named, ...landings }
  await tend.store.put(MAIN_KEY, now as unknown as Json)
  return { kept: now, folders: fresh.folders }
}

const keptFolders = async (tend: Tend, files: readonly File[]): Promise<Folders> => new Map(await Promise.all([...byFolder(files).keys()].map(async (folder) => [folder, await headersIn(tend, folder)] as const)))

type Asked = Fetch & { readonly asked: number }

const asked = struct<Asked>({ asked: whole, kind: words(["fetched", "not fetched", "elsewhere", "refused"]), good: nullable(whole), why: nullable(text) })

const askedOf = (fetched: Fetched, was: Asked | null, now: number): Asked => {
  if (fetched.kind === "fetched") return { asked: now, kind: "fetched", good: fetched.at, why: null }
  const last = fetched.kind === "not fetched" ? fetched.last : null
  return { asked: now, kind: fetched.kind, good: last ?? was?.good ?? null, why: fetched.why }
}

const fetchOf = async (tend: Tend, now: number): Promise<Fetch> => {
  const read = decodeWith(asked, await tend.store.get(FETCH_KEY))
  const was = read.kind === "decoded" ? read.value : null
  if (was !== null && now - was.asked < FETCH_EVERY_MS) return was
  const fresh = askedOf(await tend.fetched(), was, now)
  await tend.store.put(FETCH_KEY, fresh)
  return fresh
}

const linkOf = (tend: Tend, head: string): Linked => {
  const chosen = tend.setting(REPOSITORY, text)
  const repository = chosen.kind === "value" ? githubRepositoryOf(GITHUB, chosen.value) : null
  return (path) => (repository === null ? null : `${GITHUB.web}/${repository.owner}/${repository.name}/blob/${head}/${path}`)
}

export const backlogOf = async (tend: Tend): Promise<Json> => {
  const checkout = getTendy(tend.roster(), tend.caller.garden)?.worktree ?? null
  if (checkout === null) throw new Error(NO_CHECKOUT)
  const now = tend.world.clock.now()
  const fetch = await fetchOf(tend, now)
  const resolved = await git(tend, checkout, ["rev-parse", "--verify", "--quiet", "origin/main^{commit}"], new Uint8Array())
  if (!succeeded(resolved)) throw new Error(mainUnreadWords(said(resolved) || "git found no such branch"))
  const head = new TextDecoder().decode(resolved.stdout).trim()
  const version = String(tend.build).split("+")[0]!
  const was = await keptOf(tend)
  const read = was !== null && was.head === head && was.version === version ? { kept: was, folders: await keptFolders(tend, was.files) } : await keptFresh(tend, checkout, head, version, was)
  const seen: readonly Seen[] = ticketsOf(read.kept.files, read.folders, read.kept.readme).map((ticket) => ({ ticket, named: read.kept.named[ticket.path] ?? null, landing: landingOf(ticket, read.kept) }))
  return boardOf(seen, now, linkOf(tend, head), fetch)
}
