/**
 * The builder's owner — one per activation, holding the drafts it knows and
 * composing three ordinary things: copying files, the preview compiler, and
 * the approved `tend.contexts.load`. It invents no workflow: a draft is a
 * directory, its state is what the compiler and the load receipt said.
 */
import { cp, mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises"
import { basename, join } from "node:path"
import type { ContextLoadReceipt, Tend } from "tend"

import type { Compiler } from "./compile"
import { ENTRY, declaredIdOf, declaredTitleOf, listTemplates, wellFormedId } from "./templates"
import type { BuilderDraw, CompileFacts, DraftRow, TemplateRow } from "./types"

export type BuilderConfiguration = {
  /** Every subdirectory holding `tend.context.ts` is a template; null offers none. */
  readonly templatesRoot: string | null
  /** Where drafts are written as ordinary source, one directory per context id. */
  readonly draftsRoot: string
  readonly compile: Compiler
}

export type CreateInput = { readonly id: string; readonly template: string; readonly title?: string }
export type ActivateInput = { readonly id: string; readonly requestId?: string }

/** What `tend.contexts.load` accepts as a request identity. */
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

/** The copied entry with the template's literal id — and the title, when
 *  one is asked for — replaced. A template that builds its config another
 *  way is copied as it is; `declaredId` tells the author. */
export const rewriteIdentity = (entrySource: string, templateId: string, id: string, title: string | undefined): string => {
  let rewritten = entrySource.replace(new RegExp(`\\bid:\\s*(["'])${escapePattern(templateId)}\\1`), `id: ${JSON.stringify(id)}`)
  if (title !== undefined) rewritten = rewritten.replace(/\btitle:\s*(["'])[^"'\n]*\1/, `title: ${JSON.stringify(title)}`)
  return rewritten
}

/** One word for the facts a draft has accumulated, in the order they bind. */
export const stateOf = (facts: Pick<DraftRow, "compile" | "activation" | "failure">): DraftRow["state"] => {
  if (facts.compile?.status === "failed") return "compile-failed"
  if (facts.failure !== null) return "activation-failed"
  if (facts.activation !== null) return "active"
  if (facts.compile?.status === "compiles") return "compiles"
  return "written"
}

export const createBuilder = (tend: Tend<BuilderDraw>, config: BuilderConfiguration) => {
  const drafts = new Map<string, DraftRow>()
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

  /** Directories on disk the map does not know: a draft written before
   *  this activation, or by hand. They stand as written. */
  const scan = async (): Promise<void> => {
    await mkdir(config.draftsRoot, { recursive: true })
    for (const name of (await readdir(config.draftsRoot)).sort()) {
      if (drafts.has(name) || !wellFormedId.test(name)) continue
      const entry = await readFile(join(directoryOf(name), ENTRY), "utf8").catch(() => null)
      if (entry === null) continue
      set({ id: name, title: declaredTitleOf(entry) ?? name, template: null, directory: directoryOf(name), declaredId: declaredIdOf(entry), compile: null, activation: null, requestId: null, failure: null })
    }
  }

  const draw = async (): Promise<void> => {
    const rows = await templates()
    await scan()
    await tend.draw({ templatesRoot: config.templatesRoot, draftsRoot: config.draftsRoot, templatesFailure, templates: rows, drafts: [...drafts.values()] })
  }

  const known = async (id: string): Promise<DraftRow> => {
    await scan()
    return drafts.get(id) ?? speakably(`No draft "${id}" — create one first.`)
  }

  const listTemplateRows = async (): Promise<TemplateRow[]> => {
    const rows = await templates()
    if (templatesFailure !== null) speakably(templatesFailure)
    await draw()
    return rows
  }

  const create = async ({ id, template, title }: CreateInput): Promise<DraftRow> => {
    if (typeof id !== "string" || !wellFormedId.test(id)) {
      speakably(`A context id is lowercase letters, digits and hyphens, starting with a letter — got ${JSON.stringify(id)}.`)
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
    const row = set({ id, title: title ?? declaredTitleOf(rewritten) ?? chosen!.title, template, directory, declaredId: declaredIdOf(rewritten), compile: null, activation: null, requestId: null, failure: null })
    await draw()
    return row
  }

  const preview = async (id: string): Promise<{ id: string } & CompileFacts> => {
    const row = await known(id)
    const compile = await config.compile({ directory: row.directory })
    set({ ...row, compile })
    await draw()
    return { id, ...compile }
  }

  const activate = async ({ id, requestId }: ActivateInput): Promise<ContextLoadReceipt> => {
    if (requestId !== undefined && !wellFormedRequestId.test(requestId)) speakably("A request id is letters, digits, hyphens and underscores, at most 128.")
    const row = await known(id)
    const compile = await config.compile({ directory: row.directory })
    if (compile.status === "failed") {
      set({ ...row, compile })
      await draw()
      speakably(`The draft "${id}" does not compile: ${compile.detail}`)
    }
    const request = requestId ?? row.requestId ?? `create-${id}-${crypto.randomUUID()}`
    try {
      const receipt = await tend.contexts.load({
        requestId: request,
        source: { machine: "local", directory: row.directory },
        destinationName: id,
        operation: { kind: "create" },
      })
      set({
        ...row,
        compile,
        requestId: request,
        failure: null,
        activation: {
          requestId: receipt.requestId,
          contextId: receipt.contextId,
          destinationName: receipt.destinationName,
          machine: receipt.activation.machine,
          fingerprint: receipt.activation.fingerprint,
          viewStatus: receipt.viewStatus,
        },
      })
      await draw()
      return receipt
    } catch (error) {
      set({ ...row, compile, requestId: request, failure: messageOf(error) })
      await draw()
      throw error
    }
  }

  const discard = async (id: string): Promise<{ id: string; directory: string; published: string | null }> => {
    const row = await known(id)
    await rm(row.directory, { recursive: true, force: true })
    drafts.delete(id)
    await draw()
    return { id, directory: row.directory, published: row.activation?.contextId ?? null }
  }

  /** The drafts root exists before a conversation is given it as a cwd. */
  const ensureRoot = async (): Promise<string> => {
    await mkdir(config.draftsRoot, { recursive: true })
    return config.draftsRoot
  }

  return { draw, listTemplates: listTemplateRows, create, preview, activate, discard, ensureRoot }
}

export type Builder = ReturnType<typeof createBuilder>
