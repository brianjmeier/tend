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

## Launch shape (ST-03, Brian 2026-09-23)

- **One launch, one name.** The first public launch is stock, and it keeps
  the name Tend.
- **Stock** means the built-in stations **Workers, Pull requests and
  Tunnels**, all on, with Workers always there. A stranger gets them without
  writing anything. (The ruling also said the Inbox is Tend's own surface,
  not a station. There is no Inbox on main, and on 2026-09-23 Brian removed
  the concept from the backlog: see [IR-01](../inbox-revisit/issues/01-a-place-for-what-needs-you.md).)
- **Customization ships in the same launch as a beta** behind one setting.
  The flag's label says beta, and the docs and README say the SDK may have
  breaking changes; nothing else in the UI is marked. It works like pi
  packages. Turning the flag on enables:
  - on/off switches for built-in stations (ST-06);
  - customize/detach a built-in (ST-05);
  - install a station from a URL (ST-07);
  - write one with the Context Builder (CB-01);
  - the stations folder as a path in Settings.
- **LD-02's page** describes the stock launch first, then gives the beta one
  short section that names the SDK instability.

## Reconciled ticket index

These tickets are also indexed in [the canonical backlog](../README.md).

| Ticket | Status |
| --- | --- |
| [LD-08 — A daemon run from source writes a `tend` launcher that runs](issues/08-source-daemon-launcher.md) | needs-triage |
| [LD-10 — A phone reaches any remote machine with the Mac off](issues/10-phone-reaches-machines-mac-off.md) | ready-for-agent |
| [LD-11 — One Durable Object per home on the Cloudflare relay](issues/11-one-durable-object-per-home.md) | ready-for-agent |
