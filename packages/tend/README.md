# `tend` — the authoring surface

This package is what a context file imports: `defineContext`, `local` /
`ssh`, the shipped terminal adapters (`tend/terminals`), the agent programs
(`tend/agents`), the kit (`tend/kit`) and the test harness (`tend/testing`).
The daemon's build resolves the bare specifier here; there is no install step
and no published npm package.

## Stability

Tend is an alpha. The SDK is matched to the exact build that runs it: the app
carries its daemon, the daemon builds your context source with this package,
and a remote machine is provisioned with the same build identity. There is no
compatibility promise between builds — a context written against one alpha may
need edits for the next, and the reload gate names the field that changed. The
product contract for what the surface is and why is `docs/rebuild-plan.md`.
