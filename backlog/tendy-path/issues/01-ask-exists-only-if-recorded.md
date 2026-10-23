ID: TP-01
Status: needs-triage
Type: task
Created: 2026-10-23
Spec: [Tendy wears scarves, evidence of 2026-10-22](https://claude.ai/artifact/7hEnngQsEPRGB1uY6MMXGc)

# A question exists only if it is recorded, and an unrecorded one is flagged

**Why**: On 22 Oct Brian asked the status board "where are the five questions? I really don't see them on the actual workers". The five came three ways: `sessions_ask`, a send to the user, and a sentence at the end of a turn. Only the first is recorded anywhere, so no roster, widget or board could show them. One recorded ask belonged to an archived Worker and reached no one.

**What**: Every question a session asks a person is one recorded ask with an open or answered state, visible on the session's row and in the asks list. A turn that ends with a question to the person and no recorded ask is flagged on the row as "asked in prose" so it can be turned into an ask or dismissed. An ask whose session is archived is reassigned to Brian's queue, not dropped.

**How**: Build on the asks program already on main (slices 1 to 5): the record exists, the gap is the two other paths and the orphan. The prose flag is a cheap end-of-turn check in the station (last agent text ends with a question mark and no ask was recorded this turn); it never guesses the question, it only points at the turn. Keep `sessions_send to:"user"` as a plain message; do not turn it into an ask silently.

**Ref**: `status-board-log.md` on dev-brian (`~/.local/state/tend/workers/handoffs/document-identity/`), entries 21:03 and 21:15 UTC; memory `tend-asks-program`

**Now**: The asks list on the Workers station, and a flag on the worker row.

**Toward Tendy**: This is the Attend region: the one list Tendy ranks. Without it Tendy has nothing to rank.

## Comments
