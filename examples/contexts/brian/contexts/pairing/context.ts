import { defineContext, local, type AgentProgram, type Terminal, type Tend } from 'tend'
import { createPairingBackend, type PairingConfiguration, type RevealInput } from './backend'
import type { FilesListInput, FilesReadInput, FilesSaveInput, FilesCompleteInput, PairingDraw, PairingCard } from './types'

/** The local preview: static roots on this Mac over the shared backend and
 *  desk (docs/pairing-on-workers.md); the Workers desk is the same desk
 *  over each Worker's own workspace. */
export function pairingContext(config: PairingConfiguration & { terminal: Terminal; agent?: AgentProgram }) {
  /* The declared machine is the authority the backend reads: a session
     must stand on it — here, this Mac. */
  const machine = local({ terminal: config.terminal, ...(config.agent ? { agent: config.agent } : {}) })
  const owners = new WeakMap<Tend<PairingDraw, PairingCard>, ReturnType<typeof createPairingBackend>>()
  const owner = (tend: Tend<PairingDraw, PairingCard>) => {
    let backend = owners.get(tend)
    if (!backend) { backend = createPairingBackend(tend, { ...config, machine }); owners.set(tend, backend) }
    return backend
  }
  const reference = { sessionId: 'string', machine: 'string', root: 'string', path: 'string' } as const
  return defineContext<PairingDraw, PairingCard>({
    id: 'pairing', title: 'Pairing', machine,
    loop: { every: '2s', run: (tend, ctx) => owner(tend).draw(ctx) },
    actions: {
      open: {
        title: 'Open pairing…', primary: true, access: 'user',
        description: 'Open a local pairing session with Files, Board and Chat.', input: {},
        run: (tend) => tend.sessions.spawn({
          displayName: 'Pairing',
          conversation: {
            cwd: config.roots[0]?.absolutePath,
            env: { PI_MODEL_PROFILE: 'sub', TEND_MODEL_POLICY: 'codex-subscription' },
          },
        }),
      },
      filesList: {
        description: 'List a configured local directory, without following links.', access: 'user',
        input: { sessionId: 'string', root: 'string', path: 'string' },
        run: (tend, input: FilesListInput, ctx) => owner(tend).list(input, ctx),
      },
      filesRead: {
        description: 'Read exact UTF-8 from a configured local file.', access: 'user', input: reference,
        run: (tend, input: FilesReadInput, ctx) => owner(tend).read(input, ctx),
      },
      filesSave: {
        description: 'Save up to 8 KiB of UTF-8 at the expected saved revision.', access: 'user',
        input: { ...reference, expectedRevision: 'string', text: 'string' },
        run: (tend, input: FilesSaveInput, ctx) => owner(tend).save(input, ctx),
      },
      filesComplete: {
        description: 'Complete an editor buffer of up to 8 KiB through the configured TypeScript server.', access: 'user',
        input: { ...reference, editorId: 'string', version: 'number', text: 'string', line: 'number', column: 'number' },
        run: (tend, input: FilesCompleteInput, ctx) => owner(tend).complete(input, ctx),
      },
      filesReveal: {
        description: 'Offer a configured local file as a reveal cue for your own session; this opens and writes nothing.', access: 'context',
        input: { root: 'string', path: 'string', startLine: {type:'number',optional:true}, startColumn: {type:'number',optional:true}, endLine: {type:'number',optional:true}, endColumn: {type:'number',optional:true}, note: {type:'string',optional:true}, revision: {type:'string',optional:true} },
        run: (tend, input: RevealInput, ctx) => owner(tend).reveal(input, ctx),
      },
    },
  })
}
