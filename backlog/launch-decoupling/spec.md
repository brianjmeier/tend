# Launch decoupling: a stranger can install and run Tend

Brian's direction, 2026-09-09: decouple Tend from his personal setup so it
can launch. The core carries no personal hostnames or paths outside tests, but
the docs, the default relay, the release pipeline and several tickets assume
Brian's Mac and devbox. Proper CD comes after launch; the README must be right
now.

Evidence: [core stability audit](../research/2026-09-09-core-stability-audit.md)
§5, and the backlog check that found no ticket owning any of this. The desk
spec, the file-surface ticket, the configuration spec and the context-load
primitive proposal cite `brian-setup/` paths or Mac/devbox roles as the
implementation.

Not a gap: the terminal is an SDK interface with shipped `zellij` and `tmux`
adapters and a context chooses one; the relay is a blind program anyone can
host and Settings › Connections swaps it with one URL.

| Ticket | Type | Status |
| --- | --- | --- |
| [LD-01 — Cut and verify the first signed release](issues/01-first-release.md) | task | ready-for-human |
| [LD-02 — Desktop getting-started for a stranger](issues/02-getting-started.md) | task | ready-for-agent |
| [LD-03 — Make the relay a chosen host, like the terminal](issues/03-relay-posture.md) | task | ready-for-agent |
| [LD-04 — Remove personal vocabulary and stale versions from core and docs](issues/04-personal-vocabulary.md) | task | ready-for-agent |
| [LD-05 — Generalize the Mac/devbox roles the backlog assumes](issues/05-machine-roles.md) | research | ready-for-agent |
| [LD-06 — Bring the chat-surface arc into the backlog](issues/06-chat-surface-tickets.md) | task | done |
| [LD-07 — Drop the relay's browser page door](issues/07-drop-page-door.md) | task | ready-for-agent |
| [LD-09 — A fresh install's Workers draws instead of failing on unset facts](issues/09-fresh-workers-draws.md) | bug | done |
