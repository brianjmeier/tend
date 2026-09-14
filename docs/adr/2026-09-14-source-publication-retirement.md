# Automatic source-publication authority retirement

Status: accepted

Tend grants a managed remote daemon narrowly scoped permission to publish a
captured context source. Those grants previously accumulated forever, so the
fixed 256-grant authority eventually refused new generations even when no live
or replayable work referenced the old grants.

The daemon now assigns every grant a monotonic issuance ordinal and reconciles
each authenticated peer against durable references before retiring grants. A
prepared local request fixes an issuance cutoff, inventory digest, protected
grant IDs, and next peer revision. The remote peer proves which grants at or
below that cutoff remain referenced; the local daemon commits that exact proof.
Grants issued after the cutoff are outside the transaction. Pending and settled
publication journals, active and recoverable hosting generations, suspended
ownership, and replayable load journals all participate in the protected set.

Authority durability uses three bounded layers. The grant manifest remains at
1 MiB with at most 256 issued and 256 received grants, subject to its local or
remote role. At most 256 permanent canonical peer records live in separate
private files bounded at 128 KiB each, and one applying or prepared intent is bounded at
256 KiB. The grant manifest hashes every peer file, so missing or changed peer
metadata refuses startup. Applying intents carry exact before and after hashes;
recovery validates the complete operation before writing or removing any
evidence. Legacy version-one authority files migrate atomically without changing
accepted grant identities.

First contact uses `POST /v1/source-publications/register-owner` on the managed
Unix-socket transport. The route rejects every Authorization header and is not
available through the generic RPC namespace, gateway, sealed connection, or
native operational bridge. Its exact versioned body binds owner ID, canonical
machine ID, and credential. Registration creates only zero-floor peer metadata;
it cannot mint a grant or activate source.

Reconciliation replies carry revision, cutoff, inventory digest, retained IDs,
and proof digest. The caller reconstructs and validates the full proof from its
durable prepared request before commit, keeping the wire response below its
128 KiB bound. Stable peers are reconciled on generation, removal, reconnect,
or capacity pressure rather than every relay poll.

A staged source is not yet a remote authority reference: activation first
accepts its publication grant, then makes that generation live. Active,
rollback, suspended, custody, and replay references remain protected.

This preserves stable grant, credential, session, archive, and replay identity.
It also keeps malformed, incomplete, or ambiguous inventories fail closed: no
retirement occurs without a durable proof tied to the exact authenticated peer
and prepared inventory.
