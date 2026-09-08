# Profile-independent context selection

Status: accepted, 2026-09-05.

Authored contexts may publish an optional nonempty opaque `configurationKey`.
The renderer offers `applyContextConfiguration` for a caller to request exact
`{contextId, key}` targets. It succeeds only after the active presented keys
match; a saved source file, a reload receipt, or a vanished pending version is
not success. The renderer uses existing reload admission for pending versions,
observes both stream and presenter changes without polling, bounds the wait,
and reports disconnects and unavailable targets.

The core never interprets a key or names a profile, provider, repository,
machine policy, or authentication mechanism. It has no hidden-context or
navigation-scope mechanism. Userland owns selection persistence, profile
composition, and any authentication UI.

For a same-ID remote-to-local change while the remote host is unavailable,
hosting records suspended remote custody before activating local ownership. This
does not retire, release, kill, or RPC the remote owner; its later snapshots are
retained session history and session operations keep their recorded machine.
Local-to-remote changes retire the local controller before normal authored SSH
activation, while terminal sessions remain. Resume of remote authority follows
that normal path. Genuine duplicate declarations and session IDs remain
fail-closed ownership conflicts.
