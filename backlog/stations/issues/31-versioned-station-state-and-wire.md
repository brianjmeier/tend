# ST-31 — Versioned station state and wire across devices

ID: ST-31
Status: done
Type: task
Created: 2026-09-26
Spec: [Stations](../spec.md)
Blocked by: [ST-28](28-public-station-contract.md), [ST-29](29-authored-station-source.md), [ST-30](30-station-code-owners.md)

## Problem

Schema 8 persists `contexts`, `contextId` and lifecycle ownership; settings
persist `contextsDirectory`; snapshots, refs, procedures, client types and
mobile code carry old names. Renaming only TypeScript properties would make
saved sessions, mail, requests, remote ownership or the phone disagree about
their station.

## Outcome

Durable and cross-process shapes use station vocabulary under a versioned,
lossless transition with explicit compatibility and refusal rules.

## Acceptance criteria

- [ ] Inventory every persisted and wire field that means a station: live and
  archived sessions, lifecycle owner, refs and desk targets, requests/mail,
  state `contexts`, settings, pins/ownership, source receipts, daemon-to-daemon
  procedures, board snapshots, view URLs, desktop and mobile clients. Record
  which literals are external API contracts versus private data.
- [ ] Add a single state-schema migration rung and settings migration with
  exact input validation, backup/restore path and idempotent opening. Every
  session ID, transcript reference, mailbox, request, archived record,
  revision and authored opaque draw remains intact; no prompt replay.
- [ ] Define the wire cutover with one build identity and skew refusal, or a
  bounded compatibility bridge if required by an installed peer. Desktop,
  phone and remote daemon must agree on the same station identity; never
  silently coerce mixed `contextId`/`stationId` payloads.
- [ ] Fixtures cover the real current schema, empty state, old settings,
  native/remote pins and source records, mobile pairing, partially migrated
  inputs, duplicate/conflicting fields, downgrade refusal and rerun after an
  interrupted update.
- [ ] New code writes only canonical station fields. The reason and expiry of
  any temporary legacy reader are documented for ST-34.

## Comments

2026-09-26 — This is distinct from a source-folder rename. It needs state and
wire evidence before the daily-driver upgrade in ST-32.

2026-09-30 — State schema 8 → 9 rung, a one-time state-directory layout migration (which also rewrites change logs and host manifests), tolerant readers only where the daemon cannot migrate (the shell receipt, browser-stored preferences, the Workers roster), and one build across desktop, phone and remote. Source publication grants and load journals keep their hashed pre-rename spelling behind one codec. See ADR `docs/adr/2026-09-30-station-rename.md`.
