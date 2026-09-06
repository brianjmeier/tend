# Remote source publication: origin custody

This bounded slice adds an internal source-publication protocol and a durable origin request owner. It does not connect the public SDK, daemon transport, source collector, or canonical owner-side loader. The Mac remains the sole canonical context registry; the DevBox store retains requests and captured bytes for later delivery.

## Changed paths

- `apps/daemon/src/machines/remote-source-publication-protocol.ts` and its test: strict immutable request, verified-grant scope, capture, and settlement codecs.
- `apps/daemon/src/contexts/context-source-publications.ts` and its test: private durable origin request custody and recovery.
- `apps/daemon/src/contexts/context-source-snapshot.ts`: export the existing manifest decoder as `decodeContextSourceManifest`, without changing validation, so compact retained requests reuse its policy.
- `apps/daemon/src/state/stable-regular-file.ts`: add `O_NONBLOCK` to the existing no-follow regular-file open so a substituted FIFO cannot block before regular-file validation.
- This report.

Both existing-owner changes were explicitly approved by the coordinating agent before editing. No other existing owners were edited for this slice.

## Decisions

`authorizeOrigin` authenticates an opaque daemon-owned credential and supplies a grant plus the live activation lease. The decoder checks structure and scope but never authenticates public identity claims. A request key binds owner, grant, peer, authoring context, generation, and request ID. Its immutable input includes the expected manifest, source location, destination, and create/replace preconditions. The source digest and captured manifest must match. Reuse of a key with changed input or authority fails.

`authorizeOwner` authenticates the owner and peer for list/read/settle. An admitted write belongs to the daemon and shutdown joins it; later terminal settlement survives retirement of the original context lease. The runtime registers its disposer before startup and custody refuses concurrent operations rather than retaining an unbounded queue.

Admission atomically stores one private request record containing the normalized request and captured source. Settlement first durably stores a result record, then atomically compacts the request by releasing its captured payload. The immutable input and manifest remain alongside the settlement. Any ambiguous persistence failure fences operations until reconciliation or restart; a compact request without its terminal record is invalid. Lost acknowledgements replay historical canonical receipt facts, including the actual activation machine, fingerprint, revision, and view status.

Custody enforces 64 retained requests, 256 MiB decoded payload, 384 MiB encoded storage, 96 MiB per request record, and 16 KiB per result. Pending admissions reserve terminal space so a full store can settle. Startup counts settled records at actual size after loading their results. Limits may be reduced by configuration; requests are never silently evicted. Source payload is re-read from private files and is not kept in the entry cache. Terminal records consume retained record capacity indefinitely in this slice.

The store holds a verified private root identity and refuses a second live owner, changed roots, unknown files, non-regular files, unsafe permissions/ownership/link counts, malformed records, changed immutable requests, and missing retained records. The existing stable regular-file reader proves file/name identity before returning bytes. Its new nonblocking flag prevents a FIFO from trapping startup before that proof.

## Verification

- Initial protocol stub: 3 expected failures; initial in-memory custody stub: 2 expected failures.
- Additional regressions proved a FIFO blocks until a writer under the old file-open flags and settled-record restart incorrectly reserves pending result space. Both fail before the fixes and pass afterward. The FIFO red test opens a rescue writer after 500 ms, so the process cannot remain blocked.
- `bun test apps/daemon/src/contexts/context-source-publications.test.ts apps/daemon/src/machines/remote-source-publication-protocol.test.ts apps/daemon/src/contexts/context-source-snapshot.test.ts apps/daemon/src/state/stable-regular-file.test.ts`: 31 passed, 0 failed, 137 assertions.
- `bun run check-types:core`: passed.
- `bun run check-deps`: passed, 321 source modules.

The real private-filesystem tests cover offline admission and restart without recapture; origin/owner forgery; foreign owner/peer access; immutable returned facts; lease retirement; admission failure before/after persistence; settlement and payload-release failure before/after persistence; lost acknowledgements; capacity exhaustion and release; retained corruption/reconciliation; shutdown during an entered write; double ownership; unknown records; and FIFO refusal.

## Remaining integration and proof

The real two-daemon relay, authenticated capability issuance, bounded transport framing, DevBox capture wiring, Mac-side invocation of the existing canonical loader, retry supervision, and SDK request/receipt mapping remain separate work. These tests prove local durable custody and codecs only; they do not claim offline end-to-end publication. Origin custody must not become another canonical registry. No new public capability, production config, installed app, dependency, process per SDK call, or external system was changed.
