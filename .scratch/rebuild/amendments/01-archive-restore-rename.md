# Amendment 01 — archive, restore, rename

Status: approved (Brian, 2026-08-03; kill glyph = X)
Origin: Brian's arc-B UI rulings (2026-08-03): "keep archive … both
icons, two meanings" and "bring only rename back". The UI does not
change; the law grows to back what the UI already showed.

## The proposed law (plan edits, pending veto)

**§4 — the verb list grows from six to nine:**

- archive a session
- restore an archived session
- rename a session

**§5 — the SDK gains, under `sessions`:**

```ts
/** Verb: archive a session — off the canvas into the document's archive,
 *  record kept whole (facts, launch, card). The terminal's session is
 *  killed; the record is what survives. */
archive(id: string): Promise<void>
/** Verb: restore an archived session — back onto its owning context's
 *  region, alive: false, revivable. A missing owner is a speakable
 *  error (restore after the context returns, or kill the record). */
restore(id: string): Promise<void>
/** Verb: rename a session — the display name, validated like spawn's. */
rename(id: string, displayName: string): Promise<void>
```

**Scope:** the context's reach covers its own sessions for all three;
the user's reach covers everything; the agent's direct reach is
unchanged (own card slot, kill self, owning context's commands).

**Document/wire:** the state document gains a top-level `archived`
list (session records + their owning contextId). Archived sessions do
not appear on the canvas; the read procedure `sessions.archived`
answers the list, and 0.1.7's archived-sessions drawer ("Session
history", the app-bar box) returns to the chrome, restoring from
there.

**UI mapping (0.1.7's face, unchanged):** box icon = archive · pencil =
rename (inline form, 0.1.7's pattern) · revive icon replaces the
remove affordance on a dead session · kill = a NEW icon (provisionally
lucide X — glyph is Brian's to choose). Reply stays retired.

## Open for Brian

1. Approve the three verbs + wording above (or edit).
2. The kill glyph: X, trash, or another.
3. Restore into a missing context: speakable error (drafted) or
   something gentler.
