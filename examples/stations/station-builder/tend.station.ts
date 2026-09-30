/**
 * Station builder — a station whose sessions build stations. Copy this
 * directory; it is yours. Its agent is an ordinary, takeable Pi session with
 * shipped guidance (`./guidance`) selected the way any station selects
 * guidance; its actions are what that agent and you use: list the
 * templates, create a draft as ordinary source, preview it with the
 * bundler, activate it through `tend.stations.load`, discard it. No builder
 * kind, no special route — the approved load verb and plain files.
 */
import { homedir } from "node:os"
import { join } from "node:path"
import { defineStation, local, type AgentProgram, type Tend, type Terminal } from "tend"
import { pi } from "tend/agents"
import { zellij } from "tend/terminals"

import { createBuilder, type ActivateInput, type Builder, type CreateInput } from "./builder"
import { bunCompiler, type Compiler } from "./compile"
import { installedDraftsRoot, installedTemplatesRoot } from "./configuration"
import guidance from "./guidance"
import type { BuilderDraw } from "./types"

export type StationBuilderConfiguration = {
  readonly terminal: Terminal
  readonly agent?: AgentProgram
  /** Every subdirectory holding `tend.station.ts` is a template; null offers none. */
  readonly templatesRoot: string | null
  /** Where drafts are written, one directory per station id. */
  readonly draftsRoot: string
  /** The preview compiler; absent runs `bun build` in a bounded child. */
  readonly compiler?: (tend: Tend<BuilderDraw>) => Compiler
}

export const BUILDER_SESSION_NAME = "Station builder"

export const builderRoots = (
  environment: Readonly<Record<string, string | undefined>>,
  home: string,
) => ({
  /* The pre-rename variable names still choose, until ST-34 retires them. */
  templatesRoot: environment.TEND_STATION_TEMPLATES ?? environment.TEND_CONTEXT_TEMPLATES ?? installedTemplatesRoot,
  draftsRoot: environment.TEND_STATION_DRAFTS ?? environment.TEND_CONTEXT_DRAFTS ?? installedDraftsRoot ?? join(home, ".local", "state", "tend", "station-drafts"),
})

/** The first prompt of a builder conversation: the interview, then the
 *  authored tools, in the order the guidance teaches. */
export const builderPrompt = (brief: string | undefined): string =>
  [
    "Help me author a Tend station as trusted, user-owned executable source; Tend hosts and renders it but does not invent its workflow.",
    "Before writing, interview me about my goal, available tools and accounts, machine and terminal, configured agent or model preferences, and any automation I want.",
    "Use only the tools actually available here. Inspect the source root, Git root, and staged, unstaged, and untracked work; explain edit risks and establish a recoverable baseline that preserves secrets and existing changes.",
    "Then use listTemplates, create, preview and activate when those actions fit. Report compile, activation, runtime, and view results separately, including checks run and anything unverified.",
    ...(brief === undefined || brief.trim().length === 0 ? [] : [`What I want: ${brief.trim()}`]),
  ].join(" ")

export function createStationBuilder(config: StationBuilderConfiguration) {
  const owners = new WeakMap<Tend<BuilderDraw>, Builder>()
  const owner = (tend: Tend<BuilderDraw>): Builder => {
    let builder = owners.get(tend)
    if (builder === undefined) {
      builder = createBuilder(tend, { templatesRoot: config.templatesRoot, draftsRoot: config.draftsRoot, compile: (config.compiler ?? bunCompiler)(tend) })
      owners.set(tend, builder)
    }
    return builder
  }
  return defineStation<BuilderDraw>({
    id: "station-builder",
    title: "Station builder",
    icon: "wrench",
    machine: local({ terminal: config.terminal, ...(config.agent === undefined ? {} : { agent: config.agent }) }),
    loop: { every: "10s", run: (tend) => owner(tend).draw() },
    actions: {
      start: {
        title: "Start builder…",
        primary: true,
        access: "user",
        description: "Start a builder conversation that interviews you and creates a station from a template.",
        input: { brief: { type: "string", optional: true } },
        run: async (tend, input: { brief?: string }) =>
          tend.sessions.spawn({
            displayName: BUILDER_SESSION_NAME,
            conversation: { prompt: builderPrompt(input.brief), cwd: await owner(tend).ensureRoot() },
          }),
      },
      listTemplates: {
        title: "List templates",
        description: "List the template stations a draft can be created from.",
        input: {},
        run: (tend) => owner(tend).listTemplates(),
      },
      create: {
        title: "New station…",
        description: "Copy a template into the drafts root as ordinary source under a new station id.",
        input: { id: "string", template: "string", title: { type: "string", optional: true } },
        run: (tend, input: CreateInput) => owner(tend).create(input),
      },
      preview: {
        title: "Preview draft…",
        description: "Run the bundler over a draft's entry and view; a failure is reported as a fact, not thrown.",
        input: { id: "string" },
        run: (tend, input: { id: string }) => owner(tend).preview(input.id),
      },
      activate: {
        title: "Activate draft…",
        description: "Publish a first compiling draft or recover its saved request before reading edited source. Supply a historical requestId to recover that exact attempt, including after discard.",
        input: { id: "string", requestId: { type: "string", optional: true } },
        run: (tend, input: ActivateInput) => owner(tend).activate(input),
      },
      startNewAttempt: {
        title: "Start a new publication attempt…",
        access: "user",
        description: "Publish today's draft under a new request. Previous outcomes remain unconfirmed and recoverable; the daemon may refuse a reserved or occupied destination. This never replaces a station.",
        input: { id: "string" },
        run: (tend, input: { id: string }) => owner(tend).startNewAttempt(input.id),
      },
      discard: {
        title: "Discard draft…",
        description: "Remove draft files, retaining publication history for recovery. This does not cancel publication or remove an activated station.",
        input: { id: "string" },
        run: (tend, input: { id: string }) => owner(tend).discard(input.id),
      },
    },
  })
}

/* Explicit owner configuration: where templates are read and drafts are
   written. Neither is inferred from the daemon or from ~/.config/tend. */
export default createStationBuilder({
  terminal: zellij(),
  agent: pi({ guidance: { source: guidance } }),
  ...builderRoots(process.env, homedir()),
})
