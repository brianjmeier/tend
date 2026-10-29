# UPK-256 — A PRs Worker the roster archived, or one just handed over from Workers, keeps its PRs actions; a stranger gets only report

ID: UPK-256
Status: done
Type: bug
Created: 2026-10-29
Project: upkeep

## Why

R-364 (report 146). On dev-brian (alpha.196) hardy-tern (`sess-48b49fc6-5696`, the #4106 fixer) came back to finish its round after Brian answered its question and had no `actions.prs.*`, so it could not reply, report progress or file its report. The daemon logged at 16:30:55Z `the session "sess-48b49fc6-5696" in "prs" lists none of its station's actions (164 declared); it was granted none of them.` The same happened at 16:34:03Z to `sess-ce3a1b99-0b12` right after it moved from Workers to PRs.

What dev-brian's roster showed:

- hardy-tern: its PRs roster entry had been archived (its full goal is shelved in `prs/roster.archived.jsonl`) and a later reconcile restored it. At the declaration the entry was still archived, and `capabilitiesFor` answers `[]` for an archived entry, although the PR's lanes still named the session.
- `sess-ce3a1b99-0b12`: a Workers babysitter of #4181. Workers moves the session to PRs; PRs registers its roster entry only when a later loop pass adopts the `babysit` handover. The declaration in between found no entry.

## What

- `lib/worker-delegation.ts` `capabilitiesFor`: an archived entry, or one departed under another session, whose session is alive and whose station vouches for it (`briefedBy`, which PRs sets when a PR's lane memory names the session) is reinstated at once and granted its worker profile. Workers and other stations get the same restore when they vouch.
- `lib/worker-lifecycle.ts` `reinstate`: the roster restore of `restore`, without provisioning, under the slot's hold; it also forgets a queued clone disposal.
- A session the PRs station would grant nothing (no entry, or retired and not vouched) gets the report floor: `actions.<prs>.report` only. Its report, with no PR remembering it, is refused with `this session holds no PR on this station`. Other stations still grant strangers nothing.
- `stations/prs/station.ts` `forSession`: a session with a pending, vouched `babysit` or `babysitting` claim is registered (`registerBabysitter`, idempotent) before its capabilities are declared, so the first declaration after the move sees the entry. `lib/babysit.ts` gains `handedOver`.
- No daemon or kit call is new.

Tests:

- `lib/worker-delegation.test.ts`: an archived PRs Worker whose lanes still name it is restored and granted report and reply, and its queued disposal is forgotten; one not vouched, or not alive, stays archived with only report. The R-345 test now expects the report floor before the reconcile.
- `stations/prs/talk-back.test.ts`: a session handed over from Workers is granted the PRs worker actions on its first declaration, before any pass; a stranger holding no PR is granted only report, and its report is refused with "holds no PR".

## Comments

- Spec item 4 (the daemon's "lists none of its station's actions" warning also telling the station, so its next tick can re-declare) is not built. The station now repairs the roster inside the declaration itself, so nothing is left for a later re-declaration to pick up; telling the station would need a new daemon hook and an install.
- Size: reload.
- Landed in the commit carrying `R-364 · UPK-256`.
