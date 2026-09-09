import type { ActionProps, ContextProps, MachineDeclaration, Tend } from 'tend'
import { createPairingBackend as createSharedBackend, type PairingRoot, type RevealInput } from './lib/pairing-backend'
import type { TypeScriptConfiguration } from './file-authoring/typescript-completion'
import type { FilesListInput, FilesReadInput, FilesSaveInput, FilesCompleteInput, PairingDraw, PairingCard } from './types'

export type { RevealInput } from './lib/pairing-backend'

/** The preview's configuration: static roots on this Mac, one optional
 *  TypeScript server whose roots must be these. */
export type PairingConfiguration = {
  roots: readonly PairingRoot[]
  typescript?: TypeScriptConfiguration
}

/**
 * The local preview's backend: a thin wrapper over the shared
 * `lib/pairing-backend.ts` (docs/pairing-on-workers.md) that answers every
 * session the same static roots and draws `{ roots, lsp, reveal }` as it
 * always did. Authority, the disk, saves, cues and completion are the shared
 * backend's; this file only says which roots and which machine.
 */
export function createPairingBackend(tend: Tend<PairingDraw, PairingCard>, configuration: PairingConfiguration & { machine: MachineDeclaration }) {
  if (configuration.roots.length === 0) throw new Error('Configure at least one named root')
  const lsp = configuration.typescript
  if (lsp && (lsp.roots[lsp.root] !== configuration.roots.find(root => root.name === lsp.root)?.absolutePath || Object.entries(lsp.roots).some(([name, path]) => configuration.roots.find(root => root.name === name)?.absolutePath !== path))) {
    throw new Error('TypeScript roots must match configured file roots')
  }
  const backend = createSharedBackend(tend, {
    machine: configuration.machine,
    /* Every session on the board stands on the same static roots; the first is its own. */
    rootFor: (sessionId, ctx) => (ctx.sessions.some(session => session.id === sessionId) ? configuration.roots : null),
    typescriptFor: root => (lsp && Object.hasOwn(lsp.roots, root.name) ? { configuration: lsp } : { reason: 'No TypeScript language server is configured.' }),
    cued: ctx => draw(ctx),
  })
  const draw = async (ctx: ContextProps) => {
    await tend.draw({
      roots: configuration.roots.map(({ name, label }) => ({ name, label })),
      lsp: backend.filesEntry(configuration.roots[0]!).lsp,
      reveal: backend.reveals(ctx.sessions),
    })
  }
  return {
    draw,
    list: (input: FilesListInput, ctx: ActionProps) => backend.list(input, ctx),
    read: (input: FilesReadInput, ctx: ActionProps) => backend.read(input, ctx),
    save: (input: FilesSaveInput, ctx: ActionProps) => backend.save(input, ctx),
    complete: (input: FilesCompleteInput, ctx: ActionProps) => backend.complete(input, ctx),
    reveal: (input: RevealInput, ctx: ActionProps) => backend.reveal(input, ctx),
  }
}
