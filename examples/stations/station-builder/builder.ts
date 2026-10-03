import { createHash } from "node:crypto"
import { cp, mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises"
import { basename, join, relative, sep } from "node:path"
import type { StationLoadReceipt, Tend } from "tend"

import type { Compiler } from "./compile"
import { publicationHistory, type PublicationAttempt } from "./publications"
import { ENTRY, declaredIdOf, declaredTitleOf, identityStartOf, listTemplates, wellFormedId } from "./templates"
import type { BuilderDraw, CompileFacts, DraftRow, TemplateRow } from "./types"

export type BuilderConfiguration = {
  readonly newId: () => string
  readonly templatesRoot: string | null
  readonly draftsRoot: string
  readonly compile: Compiler
}

export type CreateInput = { readonly id: string; readonly template: string; readonly title?: string }
export type ActivateInput = { readonly id: string; readonly requestId?: string }

export const wellFormedRequestId = /^[A-Za-z0-9_-]{1,128}$/

const speakably = (message: string): never => {
  throw new Error(message)
}

const messageOf = (error: unknown): string =>
  error instanceof Error && error.message.length > 0 ? error.message : String(error)

const exists = async (path: string): Promise<boolean> => {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

const escapePattern = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

export const rewriteIdentity = (entrySource: string, templateId: string, id: string, title: string | undefined): string => {
  const start = identityStartOf(entrySource)
  let identity = entrySource.slice(start)
  identity = identity.replace(new RegExp(`\\bid:\\s*(["'])${escapePattern(templateId)}\\1`), `id: ${JSON.stringify(id)}`)
  if (title !== undefined) identity = identity.replace(/\btitle:\s*(["'])[^"'\n]*\1/, `title: ${JSON.stringify(title)}`)
  return entrySource.slice(0, start) + identity
}

export const digestOf = async (directory: string): Promise<string> => {
  const hash = createHash("sha256")
  const files: string[] = []
  const walk = async (current: string): Promise<void> => {
    for (const entry of (await readdir(current, { withFileTypes: true })).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      if (entry.name === "node_modules") continue
      const path = join(current, entry.name)
      if (entry.isDirectory()) await walk(path)
      else if (entry.isFile()) files.push(path)
    }
  }
  await walk(directory)
  for (const path of files) {
    const bytes = await readFile(path)
    hash.update(`${relative(directory, path).split(sep).join("/")}\0${bytes.byteLength}\0`)
    hash.update(bytes)
  }
  return hash.digest("hex")
}

export const stateOf = (facts: Pick<DraftRow, "compile" | "activation" | "failure">): DraftRow["state"] => {
  if (facts.compile?.status === "failed") return "compile-failed"
  if (facts.failure !== null) return "activation-failed"
  if (facts.activation !== null) return "active"
  if (facts.compile?.status === "compiles") return "compiles"
  return "written"
}

export const createBuilder = (tend: Tend<BuilderDraw>, config: BuilderConfiguration) => {
  const drafts = new Map<string, DraftRow>()
  const history = publicationHistory(config.draftsRoot)
  let templatesFailure: string | null = null
  const directoryOf = (id: string): string => join(config.draftsRoot, id)

  const templates = async (): Promise<TemplateRow[]> => {
    try {
      const rows = await listTemplates(config.templatesRoot)
      templatesFailure = null
      return rows
    } catch (error) {
      templatesFailure = messageOf(error)
      return []
    }
  }

  const set = (row: Omit<DraftRow, "state">): DraftRow => {
    const whole: DraftRow = { ...row, state: stateOf(row) }
    drafts.set(whole.id, whole)
    return whole
  }

  const activationOf = ({ receipt }: PublicationAttempt): DraftRow["activation"] => receipt === null ? null : ({
    requestId: receipt.requestId, stationId: receipt.stationId, destinationName: receipt.destinationName,
    machine: receipt.activation.machine, fingerprint: receipt.activation.fingerprint, viewStatus: receipt.viewStatus,
  })
  const currentAttempt = (attempts: readonly PublicationAttempt[], id: string): PublicationAttempt | undefined => {
    const own = attempts.filter(attempt => attempt.draft.id === id).reverse()
    return own.find(attempt => attempt.receipt !== null) ?? own[0]
  }

  const scan = async (): Promise<void> => {
    await mkdir(config.draftsRoot, { recursive: true })
    const saved = history.read()
    const names = new Set([...(await readdir(config.draftsRoot)), ...saved.attempts.map(attempt => attempt.draft.id)])
    for (const name of [...names].sort()) {
      if (!wellFormedId.test(name)) continue
      const attempt = currentAttempt(saved.attempts, name)
      const entry = await readFile(join(directoryOf(name), ENTRY), "utf8").catch(() => null)
      if (entry === null && (attempt === undefined || saved.discarded.has(name))) {
        drafts.delete(name)
        continue
      }
      const row = drafts.get(name) ?? { id: name, title: attempt?.draft.title ?? name, template: attempt?.draft.template ?? null, directory: directoryOf(name), declaredId: null, compile: null, activation: null, requestId: null, requestDigest: null, failure: null }
      set({
        ...row,
        ...(entry === null ? {} : { title: declaredTitleOf(entry) ?? row.title, declaredId: declaredIdOf(entry) }),
        ...(attempt === undefined ? {} : {
          compile: row.compile ?? { status: "compiles" as const },
          activation: activationOf(attempt), requestId: attempt.input.requestId, requestDigest: attempt.digest,
          failure: attempt.receipt === null ? attempt.failure ?? `Publication is unconfirmed; retry request ${attempt.input.requestId}.` : null,
        }),
      })
    }
  }

  const draw = async (): Promise<void> => {
    const rows = await templates()
    await scan()
    const publications = history.read().attempts.map(attempt => ({ id: attempt.draft.id, requestId: attempt.input.requestId, activation: activationOf(attempt), failure: attempt.failure }))
    await tend.draw({ templatesRoot: config.templatesRoot, draftsRoot: config.draftsRoot, templatesFailure, templates: rows, drafts: [...drafts.values()], publications })
  }

  const known = async (id: string): Promise<DraftRow> => {
    await scan()
    return drafts.get(id) ?? speakably(`No draft "${id}" — create one first.`)
  }

  const refreshed = async (row: DraftRow): Promise<DraftRow> => {
    const entry = await readFile(join(row.directory, ENTRY), "utf8").catch(() => null)
    if (entry === null) return row
    return set({ ...row, title: declaredTitleOf(entry) ?? row.title, declaredId: declaredIdOf(entry) })
  }

  const listTemplateRows = async (): Promise<TemplateRow[]> => {
    const rows = await templates()
    if (templatesFailure !== null) speakably(templatesFailure)
    await draw()
    return rows
  }

  const create = ({ id, template, title }: CreateInput): Promise<DraftRow> => history.exclusive(async () => {
    if (typeof id !== "string" || !wellFormedId.test(id)) {
      speakably(`A station id is lowercase letters, digits and hyphens, starting with a letter — got ${JSON.stringify(id)}.`)
    }
    if (title !== undefined && (title.length === 0 || title.length > 80 || /[\r\n]/.test(title))) {
      speakably("A title is one line of at most 80 characters.")
    }
    const rows = await templates()
    const chosen = rows.find((row) => row.id === template)
    if (chosen === undefined) {
      speakably(templatesFailure ?? `No template "${template}" — the templates are ${rows.map((row) => row.id).join(", ") || "none"}.`)
    }
    await scan()
    const directory = directoryOf(id)
    if (drafts.has(id) || (await exists(directory))) speakably(`A draft "${id}" already exists — discard it or choose another id.`)
    const stage = `${directory}.${crypto.randomUUID()}.tmp`
    let rewritten: string
    try {
      await cp(join(config.templatesRoot!, template), stage, {
        recursive: true,
        errorOnExist: true,
        force: false,
        filter: (source) => basename(source) !== "node_modules",
      })
      rewritten = rewriteIdentity(await readFile(join(stage, ENTRY), "utf8"), template, id, title)
      await writeFile(join(stage, ENTRY), rewritten)
      await rename(stage, directory)
    } finally {
      await rm(stage, { recursive: true, force: true })
    }
    history.restore(id)
    const row = set({ id, title: title ?? declaredTitleOf(rewritten) ?? chosen!.title, template, directory, declaredId: declaredIdOf(rewritten), compile: null, activation: null, requestId: null, requestDigest: null, failure: null })
    await draw()
    return drafts.get(id) ?? row
  })

  const preview = async (id: string): Promise<{ id: string } & CompileFacts> => {
    const row = await refreshed(await known(id))
    const compile = await config.compile({ directory: row.directory })
    set({ ...row, compile })
    await draw()
    return { id, ...compile }
  }

  const prepareAttempt = async (id: string, requestId: string): Promise<PublicationAttempt> => {
    const row = await refreshed(await known(id))
    if (row.activation !== null) {
      speakably(
        `The draft "${id}" is already active as station "${row.activation.stationId}" (request ${row.activation.requestId}); ` +
          `changing a published station is operation "replace", which this builder does not offer — edit it where it was published, or discard this draft and create another id.`,
      )
    }
    const entryPath = join(row.directory, ENTRY)
    if (row.declaredId === null) speakably(`${entryPath} declares no literal id in its default export — edit it to declare id ${JSON.stringify(id)} before activating.`)
    if (row.declaredId !== id) speakably(`${entryPath} declares id ${JSON.stringify(row.declaredId)}, not ${JSON.stringify(id)} — edit it so they match before activating.`)
    const compile = await config.compile({ directory: row.directory })
    if (compile.status === "failed") {
      set({ ...row, compile })
      await draw()
      speakably(`The draft "${id}" does not compile: ${compile.detail}`)
    }
    const digest = await digestOf(row.directory)
    const attempt: PublicationAttempt = {
      draft: { id, title: row.title, template: row.template, directory: row.directory },
      input: { requestId, source: { machine: "local", directory: row.directory }, destinationName: id, operation: { kind: "create" } },
      digest, receipt: null, failure: null,
    }
    history.begin(attempt)
    set({ ...row, compile })
    return attempt
  }

  const publish = async (attempt: PublicationAttempt): Promise<StationLoadReceipt> => {
    if (attempt.receipt !== null) return attempt.receipt
    let receipt: StationLoadReceipt
    try {
      receipt = await tend.stations.load(attempt.input)
    } catch (error) {
      history.settle(attempt.input.requestId, { failure: messageOf(error).slice(0, 2_000) })
      await draw()
      throw error
    }
    history.settle(attempt.input.requestId, { receipt })
    await draw()
    return receipt
  }

  const activate = ({ id, requestId }: ActivateInput): Promise<StationLoadReceipt> => history.exclusive(async () => {
    if (requestId !== undefined && !wellFormedRequestId.test(requestId)) speakably("A request id is letters, digits, hyphens and underscores, at most 128.")
    const saved = history.read().attempts
    const current = currentAttempt(saved, id)
    if (requestId !== undefined) {
      const previous = saved.find(attempt => attempt.input.requestId === requestId)
      if (previous !== undefined) {
        if (previous.draft.id !== id) speakably("That publication request belongs to another draft.")
        return publish(previous)
      }
      if (current !== undefined) speakably("Use an existing request id to recover it. Only the user can start a new attempt; previous publication outcomes may still be unconfirmed.")
    }
    if (current !== undefined && current.receipt !== null) {
      speakably(`The draft "${id}" is already active as station "${current.receipt.stationId}" (request ${current.input.requestId}); changing a published station is operation "replace", which this builder does not offer.`)
    }
    return publish(current ?? await prepareAttempt(id, requestId ?? `create-${id}-${config.newId()}`))
  })

  const startNewAttempt = (id: string): Promise<StationLoadReceipt> => history.exclusive(async () =>
    publish(await prepareAttempt(id, `create-${id}-${config.newId()}`)),
  )

  const discard = (id: string): Promise<{ id: string; directory: string; published: string | null }> => history.exclusive(async () => {
    const row = await known(id)
    await rm(row.directory, { recursive: true, force: true })
    history.discard(id)
    drafts.delete(id)
    await draw()
    return { id, directory: row.directory, published: row.activation?.stationId ?? null }
  })

  const ensureRoot = async (): Promise<string> => {
    await mkdir(config.draftsRoot, { recursive: true })
    return config.draftsRoot
  }

  return { draw, listTemplates: listTemplateRows, create, preview, activate, startNewAttempt, discard, ensureRoot }
}

export type Builder = ReturnType<typeof createBuilder>
