# CB-02 implementation seams

Read-only review by Codex and independent Astra Medium on 2026-09-05.
This is an implementation proposal, not shipped behavior or ticket completion.
Brian already approved `contexts.load` and Mac-authoritative design A in
[the primitive proposal](../context-builder/primitive-proposal.md).

## Candidate public boundary

```ts
contexts.load({
  requestId,
  source: { machineId, directory, expected: intendedManifest },
  destination: {
    name,
    expected: null /* create only */ | { contextId, sourceDigest },
  },
})
```

A stable request ID recovers the same operation; changed inputs with the same ID
refuse. Destination names identify one directory beneath the configured source
root. Existing authorized machine identity resolves the source; input cannot
choose credentials or invent a configuration owner. Trusted context code chooses
whether and how to expose this capability through an action. Direct agent SDK
projection remains absent. Existing user-only `host.reload` stays user-only.

Resolve final types during the bounded implementation. The receipt needs separate
discriminated publication, activation and view outcomes, with the captured digest,
actual context ID, execution machine, active fingerprint and revision where
available. A pending/failed publication cannot imply activation. An available
compiled view does not establish that every renderer mounted it. Recovery retries
the same operation; this design requires no separate public readiness verb.

The first [filesystem proof](2026-09-05-context-source-filesystem-proof.md)
establishes the source handoff: the author constructs `intendedManifest` from
the bytes it intends to publish before writing them. Capture accepts only those
named bytes and hashes. It does not infer a generation by rescanning an editable
tree. The resulting immutable capture survives later source edits or deletion.
This is an internal proof; the public load signature is not implemented yet.

The next compiler slice must use only captured compile-time inputs and the
existing framework modules, including captured stylesheet candidates. Ordinary
compilation's filesystem and shared-UI fallback cannot establish that property.
Trusted runtime I/O remains part of authored code; this is not a filesystem or
dynamic-code-loading sandbox. Declared identity from evaluating the resulting
controller does not prove a fresh ownership claim or activation.

## Reuse and missing ownership

- [Discovery collection](../../apps/daemon/src/contexts/context-discovery.ts)
  already freezes captured bytes, binds fingerprints and transfer digest, and
  limits transfers to 4,096 files/64 MiB. Its stable-read protection is per file:
  it can capture A before an edit and B after that edit. Repeated scans improve
  detection but cannot prove a point-in-time multi-file snapshot. Prove an
  immutable authoring-generation handoff or coordinated source writers before
  claiming the approved no-mixed-edit guarantee. Distinguish authored source
  from deployment metadata and generated/projected dependencies; do not copy an
  execution cache wholesale into authoritative source.
- The [managed connection](../../apps/daemon/src/machines/remote-machine-supervisor.ts)
  and [channel client](../../apps/daemon/src/transport/daemon-channel-client.ts)
  own connection generations and cancellation. Extend that lifetime with a
  durable control notification/pull/result path. The Mac pulls admitted snapshots
  over its existing connection; no reverse SSH credentials are needed. Bind the
  request to authenticated source machine, originating context activation,
  configuration owner and accepted publication scope. Existing forwarded-agent
  action authorization does not supply this return path.
- A daemon-owned publication journal must bridge source admission, canonical
  publication and activation. Persist the accepted scope, captured bytes/digest,
  destination precondition and phase. Serialize publication with discovery,
  refuse unrelated directories and duplicate identities, and recover interrupted
  rename/acknowledgement without choosing later source. Remote hosting's staged
  promotion supplies transaction patterns, but its execution-cache manifest is
  not an authoritative-source receipt.
- [Hosting](../../apps/daemon/src/contexts/context-hosting.ts) owns first
  activation and replacement. Its current reload requires an active context;
  add an internal directory-targeted settlement seam for first load. Reuse its
  publication and remote-generation fences. Matching active fingerprints already
  avoid resource restart. Preserve failed-view fallback on first activation and
  last-good behavior on replacement.
- A load operation belongs to hosting, outside the retiring activation's managed
  scope. Capture authority synchronously and retain independent recovery. The old
  action can receive the receipt after self-replacement, but its revoked handle
  cannot make subsequent writes. Do not store the load receipt as the result of
  an arbitrary outer action or wait for that action to end before returning it.

## Required implementation proof

Exercise first load, same-version no-op, exact-version replacement and
self-replacement; concurrent edits and duplicate IDs/names; disconnect and restart
on both sides of canonical source commit and activation; unavailable Mac; failed
build/view; and the full devbox → Mac publication → devbox activation round trip.
Then exercise move and spawn through the created context's own actions. Native
observation and actual remote-host coverage remain required by CB-02.

The original review performed no implementation or tests. The subsequent
filesystem proof is linked above; authenticated return admission, captured
compilation and crash-safe source publication remain engineering gaps to resolve,
not reasons to reopen the approved source-ownership choice.
