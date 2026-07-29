# Reviewers context

This opt-in context keeps pull-request policy outside Tend core. Its generic
`create-review` context command accepts a pull-request reference and optional
instructions, then starts a deterministic Reviewers session through the
personal Codex subscription Pi profile.

Every new session is prepared in a randomized shallow clone of Tend's
configured repository. The context tracks each workspace in
`manifest.json` under the reviewers state directory Tend hands the entry file
(`join(tend.stateDirectory("reviewers"), "workspaces")` — e.g.
`~/Library/Application Support/dev.michiadas.tend/state/reviewers/workspaces/`
on a local macOS daemon), including failed preparations, and intentionally
leaves the clone on disk for inspection and recovery.

The profile selects the personal Codex subscription model and relies on the
user's normally discovered Pi extensions for the existing permission/subagent
configuration. Tend adds its bridge extension and paper theme explicitly from
`~/.config/tend/profiles/pi-personal-subscription/`; Pi outside Tend is
unchanged. The profile strips provider API-key environment routes and does not
copy credentials or provider configuration.

## Install explicitly

Tend does not install this example automatically. To opt in, create a
`reviewers` child in your configured contexts directory (normally
`~/.config/tend/contexts`) and copy these runtime files into it:

- `tend.context.ts`
- `reviewer-context.ts`
- `review-workspaces.ts`

The `*.test.ts` files are development tests and are not needed in the installed
context.

The context also imports the personal Tend profile. Copy these files into
`~/.config/tend/profiles/pi-personal-subscription/`:

- `examples/profiles/pi-personal-subscription/profile.ts`
- `examples/profiles/pi-personal-subscription/pi-extension.ts`
- `examples/profiles/pi-personal-subscription/tend-paper.json`
- `examples/profiles/pi-personal-subscription/tend-paper-dark.json`
- `examples/profiles/pi-personal-subscription/wire-client.ts`

Pi launched by Tend keeps the user's normally discovered extensions and adds
the Tend extension and light/dark paper themes explicitly from that Tend-owned
directory. The extension selects the appearance saved by the Tend app; both
themes remove tool-call background fills without replacing the user's global
Pi theme setting. Pi launched outside Tend is unchanged. The example requires
`git` and `pi` on the daemon's `PATH`.
