import { decodeWith, dict, flag, getTendy, GITHUB, githubRepositoryOf, handedOn, list, nullable, REPOSITORY, struct, succeeded, text, whole, words, type Fetched, type Json, type Output, type Tend } from "tend"

import { groupIn, headerOf, readmeOrder, type Header } from "./parse"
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

type Readme = { readonly blob: string | null; readonly order: readonly string[] }

const NO_README: Readme = { blob: null, order: [] }

type Kept = {
  readonly head: string
  readonly version: string
  readonly files: readonly File[]
  readonly readme: Readme
  readonly named: Readonly<Record<string, number>>
  readonly landings: Readonly<Record<string, number>>
  readonly unknown: readonly string[]
  readonly checked: boolean
}

const header = struct<Header>({ id: nullable(text), title: nullable(text), status: nullable(text), created: nullable(text), landed: nullable(text) })

const headers = dict(text, header)

const kept = struct<Kept>({
  head: text,
  version: text,
  files: list(struct<File>({ path: text, blob: text })),
  readme: struct<Readme>({ blob: nullable(text), order: list(text) }),
  named: dict(text, whole),
  landings: dict(text, whole),
  unknown: list(text),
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
  if (output.exit.kind === "not-started") return output.exit.why
  return `${new TextDecoder().decode(output.stderr)}${new TextDecoder().decode(output.stdout)}`.trim().split("\n", 1).join("")
}

const git = (tend: Tend, checkout: string, args: readonly string[], stdin: Uint8Array): Promise<Output> =>
  tend.world.processes.run({ program: "git", args: ["-C", checkout, ...args], cwd: checkout, env: handedOn(tend.world.env, ["PATH", "HOME"]), stdin }, tend.signal)

const gitText = async (tend: Tend, checkout: string, args: readonly string[], what: string): Promise<string> => {
  const output = await git(tend, checkout, args, new Uint8Array())
  if (!succeeded(output)) throw new Error(gitFailedWords(what, said(output)))
  return new TextDecoder().decode(output.stdout)
}

const folderOf = (path: string): string | null => {
  const found = TICKET.exec(path)
  return found === null ? null : groupIn(found, 1)
}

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

const textIn = (texts: ReadonlyMap<string, string>, blob: string): string => {
  const found = texts.get(blob)
  return found === undefined ? "" : found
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
    if (folder === null) return
    const into = grouped.get(folder)
    if (into === undefined) {
      grouped.set(folder, [file])
      return
    }
    into.push(file)
  })
  return grouped
}

const headersOf = (folders: Folders, folder: string): Readonly<Record<string, Header>> => {
  const found = folders.get(folder)
  return found === undefined ? {} : found
}

const headerIn = (folders: Folders, file: File): Header | null => {
  const folder = folderOf(file.path)
  if (folder === null) return null
  const found = headersOf(folders, folder)[file.blob]
  return found === undefined ? null : found
}

const readmeBlobOf = (files: readonly File[]): string | null => {
  const found = files.find((file) => file.path === README)
  return found === undefined ? null : found.blob
}

const readmeAt = (blob: string | null, was: Readme, texts: ReadonlyMap<string, string>): Readme => {
  if (blob === null) return NO_README
  return was.blob === blob ? was : { blob, order: readmeOrder(textIn(texts, blob)) }
}

const headersFresh = async (tend: Tend, checkout: string, files: readonly File[], readme: Readme): Promise<{ readonly folders: Folders; readonly readme: Readme }> => {
  const grouped = byFolder(files)
  const cached: Folders = new Map(await Promise.all([...grouped.keys()].map(async (folder) => [folder, await headersIn(tend, folder)] as const)))
  const readmeBlob = readmeBlobOf(files)
  const missing = files.filter((file) => file.path !== README && headerIn(cached, file) === null).map((file) => file.blob)
  const readmeMissing = readmeBlob !== null && readme.blob !== readmeBlob ? [readmeBlob] : []
  const texts = await catBlobs(tend, checkout, [...new Set([...missing, ...readmeMissing])])
  const folders = new Map(
    [...grouped].map(([folder, inFolder]) => {
      const now: Record<string, Header> = Object.fromEntries(
        inFolder.map((file) => {
          const was = headerIn(cached, file)
          return [file.blob, was === null ? headerOf(textIn(texts, file.blob)) : was]
        }),
      )
      return [folder, now] as const
    }),
  )
  await Promise.all([...folders].filter(([folder, now]) => JSON.stringify(now) !== JSON.stringify(headersOf(cached, folder))).map(([folder, now]) => tend.store.put(folderKey(folder), now)))
  return { folders, readme: readmeAt(readmeBlob, readme, texts) }
}

const ticketsOf = (files: readonly File[], folders: Folders, readme: Readme): readonly Ticket[] => {
  const order = new Map(readme.order.map((path, at) => [path, at]))
  return files.flatMap((file) => {
    const folder = folderOf(file.path)
    const found = headerIn(folders, file)
    const place = order.get(file.path)
    return folder === null || found === null ? [] : [{ path: file.path, folder, header: found, order: place === undefined ? null : place }]
  })
}

const RECORD = "\x1e"

const FIELD = "\x1f"

const escaped = (id: string): string => id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

type Open = { readonly path: string; readonly id: string; readonly created: string }

const carriedOnce = (tickets: readonly Ticket[]): ReadonlySet<string> => {
  const ids = tickets.flatMap((one) => (one.header.id === null ? [] : [one.header.id]))
  return new Set(ids.filter((id) => ids.indexOf(id) === ids.lastIndexOf(id)))
}

const openIn = (tickets: readonly Ticket[]): readonly Open[] => {
  const once = carriedOnce(tickets)
  return tickets.flatMap((one) => {
    const { id, created } = one.header
    return id === null || created === null || !once.has(id) || !isInReview(one) ? [] : [{ path: one.path, id, created }]
  })
}

const namedOf = async (tend: Tend, checkout: string, head: string, tickets: readonly Ticket[]): Promise<Readonly<Record<string, number>>> => {
  const open = openIn(tickets)
  if (open.length === 0) return {}
  const since = open.map((one) => one.created).reduce((least, one) => (one < least ? one : least))
  const log = await gitText(tend, checkout, ["log", head, `--since=${since}T00:00:00Z`, `--format=${RECORD}%ct${FIELD}%B`, "--", ".", ":(exclude)backlog"], "log")
  const commits = log.split(RECORD).flatMap((one) => {
    const cut = one.indexOf(FIELD)
    return cut === -1 ? [] : [{ at: Number(one.slice(0, cut)), body: one.slice(cut + 1) }]
  })
  return Object.fromEntries(
    open.flatMap((one) => {
      const from = Date.parse(`${one.created}T00:00:00Z`) / 1000
      const word = new RegExp(`(?<![A-Za-z0-9-])${escaped(one.id)}(?![A-Za-z0-9])`)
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
  if (read.kind !== "written" || read.written !== "done" || ticket.header.landed === null) return null
  const landed = ticket.header.landed.toLowerCase()
  return COMMIT.test(landed) ? landed : null
}

type Landings = { readonly landings: Readonly<Record<string, number>>; readonly unknown: readonly string[]; readonly checked: boolean }

const UNCHECKED: Landings = { landings: {}, unknown: [], checked: false }

const linesOf = (output: Output): readonly string[] => new TextDecoder().decode(output.stdout).split("\n")

const knownIn = (commits: readonly string[], output: Output): ReadonlySet<string> => {
  const answers = linesOf(output)
  return new Set(commits.filter((_commit, at) => answers.length > at && / commit \d+$/.test(answers.slice(at, at + 1).join(""))))
}

const landingsOf = async (tend: Tend, checkout: string, version: string, tickets: readonly Ticket[]): Promise<Landings> => {
  const commits = [...new Set(tickets.flatMap((one) => { const landed = landedOf(one); return landed === null ? [] : [landed] }))]
  if (commits.length === 0) return { landings: {}, unknown: [], checked: true }
  const asked = await git(tend, checkout, ["cat-file", "--batch-check"], new TextEncoder().encode(`${commits.join("\n")}\n`))
  if (!succeeded(asked)) return UNCHECKED
  const known = knownIn(commits, asked)
  const unknown = commits.filter((commit) => !known.has(commit))
  if (known.size === 0) return { landings: {}, unknown, checked: true }
  const output = await git(tend, checkout, ["log", `--format=%H${FIELD}%ct`, ...known, `^v${version}`, "--"], new Uint8Array())
  if (!succeeded(output)) return { ...UNCHECKED, unknown }
  const after = linesOf(output).flatMap((line) => {
    const [commit, at] = line.split(FIELD)
    return commit === undefined || at === undefined ? [] : [{ commit, at: Number(at) }]
  })
  const landings = Object.fromEntries([...known].flatMap((commit) => after.filter((one) => one.commit.startsWith(commit)).map((one) => [commit, one.at])))
  return { landings, unknown, checked: true }
}

const landingOf = (ticket: Ticket, now: Kept): Landing => {
  const commit = landedOf(ticket)
  if (commit === null) return { kind: "none" }
  if (now.unknown.includes(commit)) return { kind: "unknown" }
  if (!now.checked) return { kind: "unchecked" }
  const at = now.landings[commit]
  return at === undefined ? { kind: "in your build" } : { kind: "not in your build", at }
}

const keptFresh = async (tend: Tend, checkout: string, head: string, version: string, was: Kept | null): Promise<{ readonly kept: Kept; readonly folders: Folders }> => {
  const files = filesIn(await gitText(tend, checkout, ["ls-tree", "-r", "-z", head, "--", "backlog"], "ls-tree"))
  const fresh = await headersFresh(tend, checkout, files, was === null ? NO_README : was.readme)
  const tickets = ticketsOf(files, fresh.folders, fresh.readme)
  const named = await namedOf(tend, checkout, head, tickets)
  const landings = await landingsOf(tend, checkout, version, tickets)
  const now: Kept = { head, version, files, readme: fresh.readme, named, ...landings }
  await tend.store.put(MAIN_KEY, now)
  return { kept: now, folders: fresh.folders }
}

const keptFolders = async (tend: Tend, files: readonly File[]): Promise<Folders> => new Map(await Promise.all([...byFolder(files).keys()].map(async (folder) => [folder, await headersIn(tend, folder)] as const)))

type Asked = { readonly asked: number; readonly kind: Fetch["kind"]; readonly good: number | null; readonly why: string | null }

const asked = struct<Asked>({ asked: whole, kind: words(["fetched", "not fetched", "elsewhere", "refused"]), good: nullable(whole), why: nullable(text) })

const fetchIn = (stored: Asked): Fetch | null => {
  if (stored.kind === "fetched") return stored.good === null ? null : { kind: "fetched", good: stored.good, why: null }
  if (stored.why === null) return null
  if (stored.kind === "not fetched") return { kind: "not fetched", good: stored.good, why: stored.why }
  return { kind: stored.kind, good: null, why: stored.why }
}

const goodOf = (was: Fetch | null): number | null => (was === null ? null : was.good)

const fetchFrom = (fetched: Fetched, was: Fetch | null): Fetch => {
  if (fetched.kind === "fetched") return { kind: "fetched", good: fetched.at, why: null }
  if (fetched.kind !== "not fetched") return { kind: fetched.kind, good: null, why: fetched.why }
  return { kind: "not fetched", good: fetched.last === null ? goodOf(was) : fetched.last, why: fetched.why }
}

const storedOf = async (tend: Tend): Promise<{ readonly asked: number; readonly fetch: Fetch } | null> => {
  const read = decodeWith(asked, await tend.store.get(FETCH_KEY))
  if (read.kind !== "decoded") return null
  const fetch = fetchIn(read.value)
  return fetch === null ? null : { asked: read.value.asked, fetch }
}

const fetchOf = async (tend: Tend, now: number): Promise<Fetch> => {
  const was = await storedOf(tend)
  if (was !== null && now - was.asked < FETCH_EVERY_MS) return was.fetch
  const fresh = fetchFrom(await tend.fetched(), was === null ? null : was.fetch)
  await tend.store.put(FETCH_KEY, { ...fresh, asked: now })
  return fresh
}

const pathOf = (path: string): string => path.split("/").map(encodeURIComponent).join("/")

const linkOf = (tend: Tend, head: string): Linked => {
  const chosen = tend.setting(REPOSITORY, text)
  const repository = chosen.kind === "value" ? githubRepositoryOf(GITHUB, chosen.value) : null
  return (path) => (repository === null ? null : `${GITHUB.web}/${repository.owner}/${repository.name}/blob/${head}/${pathOf(path)}`)
}

const checkoutOf = (tend: Tend): string => {
  const tendy = getTendy(tend.roster(), tend.caller.garden)
  if (tendy === null || tendy.worktree === null) throw new Error(NO_CHECKOUT)
  return tendy.worktree
}

const versionOf = (build: string): string => {
  const plus = build.indexOf("+")
  return plus === -1 ? build : build.slice(0, plus)
}

const namedIn = (now: Kept, ticket: Ticket): number | null => {
  const at = now.named[ticket.path]
  return at === undefined ? null : at
}

export const backlogOf = async (tend: Tend): Promise<Json> => {
  const checkout = checkoutOf(tend)
  const now = tend.world.clock.now()
  const fetch = await fetchOf(tend, now)
  const resolved = await git(tend, checkout, ["rev-parse", "--verify", "--quiet", "origin/main^{commit}"], new Uint8Array())
  if (!succeeded(resolved)) throw new Error(mainUnreadWords(said(resolved) || "git found no such branch"))
  const head = new TextDecoder().decode(resolved.stdout).trim()
  const version = versionOf(String(tend.build))
  const was = await keptOf(tend)
  const read = was !== null && was.head === head && was.version === version ? { kept: was, folders: await keptFolders(tend, was.files) } : await keptFresh(tend, checkout, head, version, was)
  const seen: readonly Seen[] = ticketsOf(read.kept.files, read.folders, read.kept.readme).map((ticket) => ({ ticket, named: namedIn(read.kept, ticket), landing: landingOf(ticket, read.kept) }))
  return boardOf(seen, now, linkOf(tend, head), fetch)
}
