# 13 — The types installer and droppable source

Status: ready-for-agent
Blocked by: 12
Plan: §12 (install-context-types), §9 (the deal)

The editor contract and the shadcn distribution model.

## What must be true

- `install-context-types` writes a tsconfig and vendored declarations
  for `tend`, `tend/ui`, `tend/terminals` into the config dir so
  editors typecheck context files against exactly what the daemon
  serves. Carried as a test per §12. (Runs against the real
  `~/.config/tend/` only at cutover.)
- The copy-component affordance: ask the app to copy any default
  component's source into your configuration; Tend never writes there
  unprompted; copying is the act — no scaffolds.
- The same deal covers the shipped terminal adapters.
