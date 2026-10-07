# NIGHT-SOURCE — Dependency publication

ID: NIGHT-SOURCE
Status: needs-triage
Primary ticket: NIGHT-11
Canonical source: main 26301a3e980b2bdddfd7bd233268c574a19d5c37

## Current evidence

Normal transfer had carried reachable installed Zapier files while captured
source publication refused the bare import. A self-contained licensed bundle
preserves the calendar repair; the ancestor-package collector bug was fixed
separately. [Deployment evidence](../../evidence/2026-10-07/deployment-gaps.md)
records the working repair and remaining distribution gap. Repeating manual
package construction or SCP is not the selected standard contract.

## Outcome

Choose a generic bounded dependency-capture/preparation contract for owned
station source. A clean owner and clean remote can prepare, publish, replace,
read and re-edit immutable source through ordinary supported operations.

## In scope

[NIGHT-11](../../issues/11-publish-dependencies-through-owned-source.md) alone:
declared dependency bytes, source identity/provenance, version compatibility,
bounds, licenses, preparation and source-reading/editing proof.

## Out of scope

Implicit arbitrary package lookup, new installs during publication, unbounded
node_modules capture or manual-copy prerequisites; Zapier/Night-specific core
branches; repeating the already repaired collector bug. WC-06 keeps SDK
test-runtime distribution and AL-07 keeps packaged remote activation.

## Responsible modules

- [Source snapshot](../../../../apps/daemon/src/stations/station-source-snapshot.ts),
  [build](../../../../apps/daemon/src/stations/station-source-build.ts),
  [load](../../../../apps/daemon/src/stations/station-load.ts) and
  [publication owner](../../../../apps/daemon/src/stations/station-source-publications.ts).
- [Remote publication protocol](../../../../apps/daemon/src/machines/remote-source-publication-protocol.ts)
  and [authority](../../../../apps/daemon/src/machines/remote-source-publication-authority.ts).
- [Bundled source tooling](../../../../tooling/build/station-source-bundle.ts).
  Authored dependencies retain their own meanings; generic owners carry
  declared bytes and their immutable identity.

## Dependencies

M1 contract triage has no NIGHT prerequisite. Coordinate the clean-host source
read/edit milestone with [WC-06](../../../workers-collaboration/issues/06-draft-tests-run-somewhere.md)
and remote-generation activation proof with
[AL-07](../../../alpha-launch/issues/07-remote-daemon-update-proof.md).
These are exact existing distribution/activation seams, not a dependency on
their whole projects or on a Tendy design decision.

## Ordered milestones

1. **M1 — Select the custody contract (NIGHT-11).** Record declarations,
   closure rules, bounds, source-manifest identity, provenance/licenses and
   compatibility before implementation. Remain needs-triage until recorded.
2. **M2 — Prepare/refuse deterministically.** Exercise relative dependencies,
   ancestor-installed packages, builtins, declared third-party closure and
   optional unsupported CLI imports. Unresolved/conflicting bytes return a
   specific reason without installs or unbounded capture.
3. **M3 — Clean owner publication.** Prepare, publish, replace, then read and
   re-edit the exact source through supported operations, retaining identities
   and licenses.
4. **M4 — Clean remote receipt.** Prove the same contract on a separately
   scoped clean remote with exact generation parity; reuse AL-07 activation
   evidence and WC-06 runtime custody without duplicating their ownership.

## Concrete done gate

The selected contract is documented and bounded. Clean-owner and clean-remote
receipts prove preparation/publication/replacement/read/re-edit with matching
manifest identities and licenses. Supported dependency layouts work; missing,
conflicting and unsupported imports are specifically refused. No implicit
install, arbitrary lookup, broad node_modules capture or repeat manual copy
is required. Missing remote proof remains an explicit open gate.

## Small first slice

Compare the existing self-contained licensed repair with candidate declared
closure/preparation contracts and select the bounded manifest rules. Add a
clean-owner fixture for one unresolved bare import before extending transfer.

## Open decisions

The dependency declaration, custody/preparation format, capture limits and
version compatibility remain triage decisions. The current licensed calendar
repair is preserved while those choices are made.

## Design and evidence references

[Canonical publication ticket](../../issues/11-publish-dependencies-through-owned-source.md),
[source/deployment recovery](../../evidence/2026-10-07/deployment-gaps.md),
[calendar settings reference](../../../tendy-companion/design-system-2026-10-07/screens/11-today.html),
[Night diagnostic context](../../../tendy-companion/design-system-2026-10-07/screens/21-night-results.html).
Visual references are optional; source custody is a functional contract.
