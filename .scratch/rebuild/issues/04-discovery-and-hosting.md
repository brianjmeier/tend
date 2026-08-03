# 04 — Discovery, fingerprint, hot reload

Status: ready-for-agent
Blocked by: 03
Plan: §6 (discovery + reload), §11 (identity declared; failed reload
keeps last working), §7 (frame kinds)

Hosting: the daemon discovers context dirs, builds and validates them,
activates, watches, and hot-reloads — all machinery, never authored.

## What must be true

- Contexts are direct child dirs of the contexts root holding
  `tend.context.ts`, one level deep. The root is a daemon parameter;
  tests use temp dirs; the default is `~/.config/tend/contexts/` but
  nothing touches it until cutover (18).
- Fingerprint: content hash of every file in the dir; dot-files and
  `.bak` names skipped; dot-dirs and `.bak` dirs skipped whole.
- A change rebuilds and validates before activating; a failed reload
  keeps the last working version and frames the error.
- The build resolves `tend` and `tend/terminals` to the daemon's own
  built-in modules; no install step.
- The file's top level runs once per activation (boot, passing rebuild,
  code arriving).
- Duplicate ids: neither activates; running keeps running; labeled
  frame naming both dirs; never-running shows once, framed.
- Identity is declared: moving/renaming a dir changes nothing; changing
  the id removes one context and adds another. Removal stops code,
  keeps sessions, wears `context-unavailable`.
- View-only changes are noted for 12 (rebundle without reactivation);
  here a `tend.view.tsx` edit must at least not reactivate the context.

## Notes

Salvage: the discovery/fingerprint walk exists in the archive — copy,
trim, own.
