# Durable publication and no-op writes

Status: resolved
Owner: storage
Type: task

## Acceptance

Implement the corresponding review recommendation; preserve the documented contracts and record verification below.

## Comments

Added serialized durable documents, exclusive private temp files, committed-memory publication, uncertain-commit fencing and ledger re-sync. Equal normalized region/card draws skip publication and disk writes after authority checks. A changed inbox projection still commits. Fault-injection and symlink regressions pass; benchmark with a 10 MiB archive and 25 unchanged draws records zero writes.

Directory open/fsync EPERM, EISDIR and EINVAL must also fail the durability barrier. Six real replacement regressions reproduce the former false acknowledgement; 33 storage tests pass with strict propagation.

## Answer

Implemented; behavior evidence is recorded above. Full combined verification is in issue 09.
