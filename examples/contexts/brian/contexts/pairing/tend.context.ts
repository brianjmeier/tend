import { zellij } from 'tend/terminals'
import { pi } from 'tend/agents'
import { pairingContext } from './context'

// Local preview, independent of the Work/Personal selection.
const roots = {
  tend: '/Users/example-user/dev/tend',
  setup: '/Users/example-user/dev/ai-sharing/brian-setup/tend',
}
export default pairingContext({
  terminal: zellij(),
  agent: pi({ args: ['--workflow-profile', 'tend', '--model-profile', 'sub', '--provider', 'openai-codex', '--model', 'gpt-5.4'] }),
  roots: [
    { name: 'tend', label: 'Tend', absolutePath: roots.tend },
    { name: 'setup', label: 'Brian setup', absolutePath: roots.setup },
  ],
  typescript: {
    roots, root: 'tend',
    executable: '/usr/local/bin/typescript-language-server', args: ['--stdio'],
    tsserverPath: '/Users/example-user/dev/tend/node_modules/typescript/lib/tsserver.js',
  },
})
