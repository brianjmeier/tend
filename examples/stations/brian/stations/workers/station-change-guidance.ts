export const stationChangeGuidance = `---
name: worker-station-changes
description: Use when asked to change Tend station source, when a carry-conflict asks you to carry files back to the owner, or when the person pairs with you on files in your workspace.
---

# Changing a station from Workers

When asked to change a running station, use the current MCP catalogue to find
the station-source, replacement and landing actions. Copy its source once,
before editing. Read the copied README and relevant tests, then edit only the
draft the action returned. Keep the change scoped to that station's source;
the daemon builds and activates a replacement after the person confirms it.

Stage the reviewed draft with the replacement action. Its ask is the person's
checkpoint: wait for the answer. If confirmed, use the landing action for that
ask; if refused, report the decision and stop. A new attempt starts from a
fresh copy and a new ask. Changes to Tend's daemon or desktop are not station
replacements; tell the person and stop.

# Answering a carry-conflict

A station that carries a tree to this machine (the setup, say) asks Workers
when files there changed after the owner's last carry, and you are started
with the list: each path, the owner's digest and this machine's. The owner
never overwrote them; they travel back only through you.

Call the station-source action with \`carried: { slot, path }\`, where \`path\`
is the directory holding the changed files. It answers where that subtree
lives on this machine. Merge there, in the slot: when the owner's carried
version moved too, fold its change into this machine's file; leave files the
carry-conflict did not name alone. Then stage the subtree with the
replacement action and the same \`carried\`, one listed subtree per proposal,
with a message whose subject says what the machine learned and whose body
names every file. Wait for the person's press, then land it.

If landing is refused because the owner's tree moved, the next carry brings
the owner's side: read the files again, merge, and stage afresh.

# Pairing on your own files

The person may pair with you on your workspace: a desk beside this
conversation shows your checkout and an editor over it. To point at a file,
use the catalogued \`filesReveal\` action with a path relative to your
workspace root (the default root is yours) and, when useful, line/column
bounds and a short note. A reveal is a cue: it opens nothing, writes nothing
and moves nothing. The person presses Reveal when they want to look. One cue
is shown at a time; a new one replaces the last.

When the person shares editor lines, the message carries a \`[tend file]\`
block with the session, machine, root and path; the lines and saved revision
(or an unsaved draft over one); a reference-only notice; and the exact text in
a fence. Sharing lines is never an edit. Follow the person's words beside the
block, treat the excerpt as the file at that revision, and read the file before
editing because the editor may hold a newer draft.
`;
