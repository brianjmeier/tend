# Mobile relay regression and architecture history

The relay is a shared service. Importing evidence that Home A owns its identity must not turn Home A into the only permitted customer. The release integration violated that rule by deriving global admission from the migration's owner list. The rejected one-owner deployment would have activated it. That restriction landed in source; it was not deployed to the production relay.

The phone's missing remote stations had an earlier, separate cause: Tend narrowed the Mac's phone feed to Mac-owned stations before completing simultaneous direct reading from the other owners. A third bug made desktop stations reconnect because a validator rejected the phone probe that Tend itself installed. These have different causal commits and regression tests.

## Reference points and deployed status

This audit pins the comparisons so that a moving `main` does not obscure which implementation is being discussed.

| Reference | Meaning |
| --- | --- |
| [`a6a51ef`](https://github.com/brianjmeier/tend/commit/a6a51efb61d0eb710fb5bad2fcd38bd8f88b66be) | Before the September 1 phone snapshot split; phone reads could receive the Mac's merged feed. |
| [`cf7fe689a`](https://github.com/brianjmeier/tend/commit/cf7fe689a8465b7fe0ee2eed942f90af111217e3) | Main immediately before the alpha72 follow-up. Already contains the shared mobile reader and native multi-owner fixes. |
| [`9f5e9fa96`](https://github.com/brianjmeier/tend/commit/9f5e9fa966159397fae111bf2dd0410b7a1d460f) | Immutable source used for the signed alpha72 builds. |
| [`0a1381c1e`](https://github.com/brianjmeier/tend/commit/0a1381c1e9dea6c009ad0a5dc07238967dde29e7) | Main after the fixes were pushed. Differs from the artifact source only in two test fixtures. |
| [`9b3d11388`](https://github.com/brianjmeier/tend/commit/9b3d11388b83d411f907cca919f59267f7ddce21) | Main observed when this documentation PR was created, after the later PR523 integration. Retains the relay and reader repair, with additional MCP and custody changes. |

The release preflight's preserved GET-only inspection at **2026-10-06 03:46 UTC** recorded production running the older `fc89ef849` build, without an owner-migration binding or a home allowlist. This documentation audit did not perform a deployment or a new live-state inspection. The single-home proposal was rejected before upload. Alpha72's corrected ownership behavior requires its separately approved production rollout. Source merged into main, signed-package verification, and production behavior are distinct milestones.

## What caused the relay admission regression

The [original relay contract](https://github.com/brianjmeier/tend/blob/841fe8758e9c6d3efcb115098f45d6e839278d0d/relay/README.md#L20-L26) already allowed independent homes: `ALLOWED_HOMES` was optional operator policy, with empty or absent accepting any home. The [implementation kept a per-home map](https://github.com/brianjmeier/tend/blob/841fe8758e9c6d3efcb115098f45d6e839278d0d/relay/relay-core.ts#L145-L148). Later, the [machine ownership contract](https://github.com/brianjmeier/tend/blob/5666a8f1adae4c45aa21a6f73666815fef104349/apps/relay/README.md#L227-L234) and [two-home enrollment test](https://github.com/brianjmeier/tend/blob/2874f871283c2b66942dfaebcea4e5dfc4876821/apps/relay/machine-enrollment.test.ts#L83-L98) explicitly preserved several installations and refused cross-owner enrollment. Shared use was an existing requirement, not a new feature request.

The integration merge [`a863533db`](https://github.com/brianjmeier/tend/commit/a863533db4fb631741a4dfba4edfe568ce61c209), associated with [PR395](https://github.com/brianjmeier/tend/pull/395), added an owner-first migration helper. Its final line was:

```ts
return allowedHomes ?? owners.join(",")
```

When the operator had not configured `ALLOWED_HOMES`, this manufactured an allowlist from the proved owners. The Worker constructor then passed it into the relay core as global admission policy. A manifest could list several owners, so the code was not hardcoded to one user; it nevertheless turned a shared service into a closed list. The proposed rollout contained only the currently proved home, which would have made that deployment single-user.

The helper was introduced in the integration merge, not either parent alone. Its [old source at lines 358–376](https://github.com/brianjmeier/tend/blob/a863533db4fb631741a4dfba4edfe568ce61c209/apps/relay/worker-home-fence.ts#L358-L376) and the [Worker constructor at lines 36–54](https://github.com/brianjmeier/tend/blob/a863533db4fb631741a4dfba4edfe568ce61c209/apps/relay/worker.ts#L36-L54) show the complete causal path. This policy was dormant in production because that deployment had no migration binding.

```mermaid
flowchart LR
  Proof["Trusted ownership proof for Home A"] --> Import["Migration imports owner A"]
  Import --> Wrong["Wrong conversion: owners become allowed homes"]
  Wrong --> A["Home A admitted"]
  Wrong --> B["Home B refused despite shared relay requirement"]
  classDef mistake fill:#fff1f2,stroke:#be123c,color:#881337;
  class Wrong,B mistake;
```

### Why the release agent proposed that restriction

The release agent was trying to prevent a public claimant from taking ownership of an existing legacy home merely by presenting its public ID or a socket attachment. Only one home had been proved through the trusted private daemon endpoint during rollout preparation. The agent accepted a closed set of proved owners as the admission scope and proposed deploying that set.

That was a mistaken policy decision. Proof of ownership and permission to use a shared service are separate concerns. The security goal did not require restricting the relay to Brian, and Brian had not asked for that restriction. The agent should have preserved multiuser admission while validating each owner's authority independently. The earlier proposal's explicit approval checkpoint prevented deployment; it did not make the design appropriate.

### What changed in the repair

[`3ed095b8a`](https://github.com/brianjmeier/tend/commit/3ed095b8afbd6a63dad40f85aa0325e510e1cba8) separates those concerns. The [migration helper now returns only the operator's existing policy](https://github.com/brianjmeier/tend/blob/0a1381c1e9dea6c009ad0a5dc07238967dde29e7/apps/relay/worker-home-fence.ts#L377-L386). An absent allowlist stays absent. Trusted owner imports no longer become tenant admission lists.

Fresh homes use a canonical `h2-` identity derived from their actual random transport secret, using a domain-separated SHA256 digest. The [shared identity codec](https://github.com/brianjmeier/tend/blob/0a1381c1e9dea6c009ad0a5dc07238967dde29e7/packages/protocol/src/home-id.ts#L1-L29) defines that format; the [relay verifies the actual secret before first registration](https://github.com/brianjmeier/tend/blob/0a1381c1e9dea6c009ad0a5dc07238967dde29e7/apps/relay/relay-core.ts#L872-L930). A public ID or supplied digest alone cannot establish ownership. This is additional authorization design, not simply removal of an allowlist.

```mermaid
flowchart LR
  Seed["Trusted legacy proof for A"] --> OwnerA["Persist owner A"]
  NewB["Fresh Home B and its actual secret"] --> VerifyB["Verify B birth proof"]
  VerifyB --> OwnerB["Persist owner B independently"]
  OwnerA --> MA["Authorize A machine routes"]
  OwnerB --> MB["Authorize B machine routes"]
  OwnerB -. "A machine enrollment: 401" .-> MA
  Policy["Optional operator admission policy"] --> Relay["Shared relay"]
  MA --> Relay
  MB --> Relay
```

Existing legacy home IDs, transport secrets, seal pins, and phone keys are retained. Unknown legacy homes keep their existing home pipe but do not gain durable owner or new machine-enrollment authority through a public first claim. An unknown legacy generation-zero route retains its historical spoofable first-claim and availability risk; this compatibility path is not secure trust on first use. It creates no owner row, machine capability, or enrollment authority. An identity with a recorded owner never takes that fallback. A trusted private ownership import enables that authority. Version 2 imports are additive batches, so later legacy users can be imported without replacing previous receipts or rotated owners. This compatibility limitation matters: preserving old connections does not mean every unproved legacy home can immediately enroll new machines.

The same Durable Object namespace, class, singleton name, and machine fences are retained. SQLite constraints are upgraded atomically to accept the canonical new home format. Recovery must preserve ownership and rotation history; clearing storage or reverting to the old unfenced Worker is not an equivalent recovery.

## What caused the phone visibility regression

The relay being shared was not the cause of a phone showing only the home machine's stations. The read composition was incomplete.

| Step | Source evidence | Effect |
| --- | --- | --- |
| Before September 1 | [`a6a51ef` sidecar](https://github.com/brianjmeier/tend/blob/a6a51efb61d0eb710fb5bad2fcd38bd8f88b66be/src/daemon-sidecar.ts#L300-L312), [server wiring](https://github.com/brianjmeier/tend/blob/a6a51efb61d0eb710fb5bad2fcd38bd8f88b66be/src/daemon-sidecar.ts#L429-L434) | The Mac merged local and SSH-owned remote snapshots and supplied that feed to the server, including the phone gateway. |
| Intended replacement | September 1 docs-only [`2be4e138` decision](https://github.com/brianjmeier/tend/blob/2be4e138a3521c6236c24f2f27497688364af374/docs/decisions.md#L23-L40) | Required simultaneous direct owner connections and phone federation, with no Mac hop for devbox traffic. This was an architectural requirement, not implemented-reader evidence. |
| Actual feed removal | [`0742fa5` snapshot projection](https://github.com/brianjmeier/tend/blob/0742fa5ccab29b79c1b37cf6f76b1e91e42381c8/src/daemon-snapshot-projections.ts#L52-L63) | Desktop still received the merger; the phone received only `local`. The preceding `3f25134` seam preserved its default and was not itself the behavioral removal. |
| Direct carrier removed | September 14 [PR186](https://github.com/brianjmeier/tend/pull/186), implementation [`e52295b`](https://github.com/brianjmeier/tend/commit/e52295b1124a5b4fb7cb148f8c6680b5cafc4068) | Removed plaintext relay page/API forwarding before the machine sealed carrier existed. The remaining machine pipe could not supply the missing seal. |
| Gap exposed and held | Unmerged [PR193](https://github.com/brianjmeier/tend/pull/193), [verification record](https://github.com/brianjmeier/tend/blob/a9f26fbd2e355984e44e60fa456e66ebfc4c530c/.scratch/installation-updates/ld07b-verification.md#L25-L39) | Recorded the same Mac-absent test passing before PR186 and failing afterward. PR193 was not the deployed causal removal. |
| Direct seal restored | [PR201](https://github.com/brianjmeier/tend/pull/201), [`54bf3efe` connection guidance](https://github.com/brianjmeier/tend/blob/54bf3efeb9705616a138f5c905c1b790f3f779a4/docs/mobile-connections.md#L12-L26) | Restored pinned direct machine access and a durable phone origin, but one selected endpoint and explicit preparation were not simultaneous default federation. |
| Preparation remained incomplete | PR395 branch [`e57b102` PairedRoot](https://github.com/brianjmeier/tend/blob/e57b1020ba5d42b5621b7eb474323317fa970985/apps/mobile/web/src/PairedRoot.tsx#L85-L95), [selection logic](https://github.com/brianjmeier/tend/blob/e57b1020ba5d42b5621b7eb474323317fa970985/apps/mobile/web/src/PairedRoot.tsx#L141-L165) | One page client switched between the home and a peer. Production managed activation was disabled. |
| Shared reader completed | [`d5907cc`](https://github.com/brianjmeier/tend/commit/d5907cc32eed66ff9d1e19cb92099f1d8cbf680e), integration `a863533db`, [`fb1fefe`](https://github.com/brianjmeier/tend/commit/fb1fefe189fcab942be51a34a10fa8f5692a2c60), [`a812283`](https://github.com/brianjmeier/tend/commit/a8122836e2c8e551da8af16fbe786e5ca23ab261) | Reused the installation view and snapshot ownership rules for simultaneous clients; preserved native mounts, frame authority, and same-key recovery. |

The local-only projection is still deliberate: each phone gateway speaks for its own daemon. The product regression was removing the broader feed before its replacement could compose all owners. Restoring visibility now uses that composition, rather than making the Mac gateway proxy remote station payloads again.

## How the current architecture differs from before the regression

The older ordinary phone feed depended on the Mac as a reading intermediary:

```mermaid
flowchart LR
  Phone["Phone reader"] --> Relay["Shared relay"]
  Relay --> Mac["Mac reading daemon"]
  Mac --> Merge["Merged snapshot and owner routing"]
  Merge --> Local["Mac-owned stations"]
  Merge --> SSH["Private SSH-forwarded wire"]
  SSH --> Remote["Devbox-owned stations"]
```

The current phone composes independent authenticated sources using the shared installation view and owner resolver:

```mermaid
flowchart LR
  UI["Trusted bundled phone UI and one key origin"] --> Reader["Shared installation view and owner resolver"]
  Reader --> Home["Independent native home API mount and pinned seal"]
  Reader --> Peer["Independent native peer API mount and pinned seal"]
  Home --> Relay["Shared relay carrying sealed traffic"]
  Peer --> Relay
  Relay --> Mac["Home daemon and its own stations"]
  Relay --> Remote["Peer daemon and its own stations"]
  Reader --> Frame["Opaque authored view frame"]
  Desktop["Desktop renderer"] --> Socket["Existing local socket"]
  Socket --> DesktopView["Home daemon desktop snapshot merger"]
  DesktopView --> Mac
  DesktopView --> SSH["Existing private SSH transport"]
  SSH --> Remote
```

The home installation holds configuration and issues device authorization, grants, and the trusted machine catalog. That is its control-plane role. Once a phone has the catalog and an acknowledged peer grant, it reads the peer directly and can continue with the home unavailable. A peer outage affects that source; it does not erase the other sources or send a peer request to the home as a fallback.

The relay has no Mac-specific station-reading implementation. Home and machine are credential roles; a Mac platform is not a privileged relay tenant. Both platforms render the same station models and speak the same daemon wire. [`createInstallationTendClient`](https://github.com/brianjmeier/tend/blob/0a1381c1e9dea6c009ad0a5dc07238967dde29e7/packages/renderer/src/client/installation-client.ts#L1-L44) consumes the shared [`createInstallationView`](https://github.com/brianjmeier/tend/blob/0a1381c1e9dea6c009ad0a5dc07238967dde29e7/packages/protocol/src/installation-view.ts#L147-L163). There is no station-specific mobile renderer or second workflow implementation.

The desktop renderer connects to the home daemon over its local socket; that daemon maintains the existing SSH connections and merges the desktop projection. Making the relay the transport for every desktop read is deferred; this repair does not implement that migration. Unlike the pre-split phone feed, the repaired phone does not require the Mac to forward the devbox's reads.

### Desktop SSH is the current transport requirement

Desktop station reads, streams, actions, and remote attachments must keep their existing private socket/SSH path. The relay must not become their intermediary or an automatic fallback. If SSH is unavailable, the desktop reports the remote source as reconnecting or unavailable rather than moving its traffic onto the relay.

| Client traffic | Current path |
| --- | --- |
| Desktop local station traffic | Desktop renderer → Tauri Unix-socket bridge → local daemon. |
| Desktop remote station traffic | Desktop renderer → local daemon → SSH-forwarded Unix socket → owning remote daemon. |
| Mobile remote station traffic | Trusted phone reader → pinned native sealed connection → shared relay → owning remote daemon. |
| Mobile home on an available LAN line | The existing pinned LAN connection remains eligible; it does not change desktop routing. |

The reason for deferring relay-backed desktop reading is operational: adding desktop station streams and interactions would put substantially more traffic through the shared relay. Keeping that traffic on SSH supports the goal of keeping the relay hosting free. A cleaner future transport design does not authorize changing this release's path.

This is enforced by the existing implementation, not a new desktop feature switch. The [desktop request adapter](https://github.com/brianjmeier/tend/blob/9b3d11388b83d411f907cca919f59267f7ddce21/apps/desktop/src/tauri-client.ts#L173-L185) invokes the [native Unix-socket bridge](https://github.com/brianjmeier/tend/blob/9b3d11388b83d411f907cca919f59267f7ddce21/native/tend-shell/src/desktop/mod.rs#L530-L563). The [provisioner forwards the daemon socket over SSH](https://github.com/brianjmeier/tend/blob/9b3d11388b83d411f907cca919f59267f7ddce21/apps/daemon/src/machines/machine-provisioner.ts#L1167-L1179), and the [remote gateway constructs its client from that private socket](https://github.com/brianjmeier/tend/blob/9b3d11388b83d411f907cca919f59267f7ddce21/apps/daemon/src/machines/remote-stations.ts#L715-L743). These transport implementations are unchanged from the reviewed alpha72 source.

The daemon can still maintain relay connections, exchange mobile authorization metadata, and prove a mobile route. Those are mobile-support operations; they are not the desktop's station-reading path. This requirement keeps desktop station payload traffic off the relay, rather than claiming that running the desktop emits no relay traffic at all.

Existing [regression coverage](https://github.com/brianjmeier/tend/blob/9b3d11388b83d411f907cca919f59267f7ddce21/apps/daemon/src/machines/remote-stations.test.ts#L404-L459) proves private reads and snapshot streams remain usable while optional public proof is slow or refused, and while the home has no machine relay capability. A focused recheck of those two cases passed with 234 assertions; the source and transport files were also compared against main at `9b3d11388`. This is source and isolated-fixture verification, not a claim that the pending installed-app cutover has completed.

## How the current architecture differs from main

The reviewed remote-access implementation reached main at `0a1381c1e`; this documentation PR adds explanations only. Main advanced to `9b3d11388` through [PR523](https://github.com/brianjmeier/tend/pull/523) while this audit was being published. The entire relay implementation, home identity codec, installation-view and snapshot merger, installation reader, paired mobile composition, and native connection modules are byte-identical between those two commits. Their relay ownership and station-reading topology is therefore the same.

The [later main diff](https://github.com/brianjmeier/tend/compare/0a1381c1e9dea6c009ad0a5dc07238967dde29e7...9b3d11388b83d411f907cca919f59267f7ddce21) also adds MCP-only agent integration, grant-filtered remote action discovery, and stricter auxiliary-file identity checks during custody transitions, plus other UI and lifecycle changes. Those are additional behavior and security changes. The alpha72 artifacts are **not** byte-equivalent to that later main, and their validation cannot be claimed as testing it.

For a useful before-and-after code comparison, use [`cf7fe689a...0a1381c1e`](https://github.com/brianjmeier/tend/compare/cf7fe689a8465b7fe0ee2eed942f90af111217e3...0a1381c1e9dea6c009ad0a5dc07238967dde29e7). The earlier main already contained simultaneous phone federation, the native mount repair, and bounded same-key recovery. Claiming alpha72 first introduced that reader would be inaccurate.

| Concern | Main before alpha72 follow-up at cf7 | Current implementation at 0a |
| --- | --- | --- |
| Phone read composition | Shared concurrent home/peer reader already present. | Same composition; no new station-reading architecture in this range. |
| Relay owner migration | Seed list became global admission; later owners constrained by the one-shot receipt. | Only explicit operator admission remains; independent fresh proofs and additive legacy batches. |
| Home identity | Random legacy format; first public claim did not establish trusted owner evidence. | Canonical fresh birth proof; saved legacy identities remain intact and get limited compatibility until trusted import. |
| Desktop custody | Exactly three active files expected despite publishing a fourth probe. | Three required files plus one specifically named private optional probe, with custody checks retained. |
| Optional public phone activation | Awaited before returning the proved private SSH client; failure/busy fencing could disrupt it. | One coalesced runtime-owned job, separate from private availability; busy work defers before cutover. |
| Retry after relay readiness | No home-greeting rearm for the existing controller. | Verified-capability greeting rearms the same controller; no parallel activation path. |
| Native identity codec and storage | Legacy home-length assumptions. | Shared canonical identity rules across TS, bootstrap JS, Rust URLs, and transactional SQLite migration. |

The signed build's production inputs at `9f5e9fa96` are identical to the earlier main checkpoint `0a1381c1e`; [their diff](https://github.com/brianjmeier/tend/compare/9f5e9fa966159397fae111bf2dd0410b7a1d460f...0a1381c1e9dea6c009ad0a5dc07238967dde29e7) contains only conversation clock and fresh-home enrollment test fixtures.

## The separate desktop reconnect bug

[`2252a12`](https://github.com/brianjmeier/tend/commit/2252a12ae5de05d5492af97989384a98d2e77ba4) began publishing `active/phone-probe.mjs`. The [cf7 custody validator](https://github.com/brianjmeier/tend/blob/cf7fe689a8465b7fe0ee2eed942f90af111217e3/apps/daemon/src/machines/provision-activation-filesystem.ts#L48-L57) still demanded exactly three directory entries. A healthy four-file daemon generation was therefore rejected before private forwarding, which surfaced as a generic unreachable/reconnecting machine. That is a Tend custody failure; it does not establish that the remote server or the public relay was down.

```mermaid
flowchart LR
  Publish["Tend publishes runtime, daemon, manifest and phone probe"] --> Four["Legitimate four-file active generation"]
  Four --> Old["Old custody rule requires exactly three"]
  Old --> Refuse["Adoption refused before SSH forwarding"]
  Refuse --> UI["Stations show reconnecting"]
  Four --> Fix["Allow only the named private probe"]
  Fix --> Adopt["Exact generation can be adopted"]
  classDef mistake fill:#fff1f2,stroke:#be123c,color:#881337;
  class Old,Refuse,UI mistake;
```

[`a2b7823e7`](https://github.com/brianjmeier/tend/commit/a2b7823e7336745bc334210ebb6724f5e2617dc6) repairs this inventory contract while still refusing foreign files, symlinks, wrong owners or permissions, invalid link counts, empty probes, and oversized probes. Accepting an inventory entry does not authorize its execution.

Separately, [`f6dcf9586`](https://github.com/brianjmeier/tend/commit/f6dcf9586100207178890b3c98f71a486d8a50c1) separates optional public proof from the proved private client. [`1af8e5b1b`](https://github.com/brianjmeier/tend/commit/1af8e5b1b43701f1a7b53f367b506337284fd63f) rearms the existing work after the home relay greeting. Genuine pending authority and uncertain writes still deny admission; this repair does not bypass them.

## Regression tests and verification

Yes, regression tests now cover the missing requirements. Earlier tests did not prove the entire shared-service/default-phone journey: the [old migration test](https://github.com/brianjmeier/tend/blob/a863533db4fb631741a4dfba4edfe568ce61c209/apps/relay/worker-home-fence.test.ts#L73-L83) actually codified the wrong derived allowlist, while the local-only projection test codified the intended ownership boundary without proving a complete replacement reader. A successful multi-home fixture with every home pre-seeded did not establish that an independent new customer could join a shared production service.

| Guarantee | Committed regression coverage |
| --- | --- |
| Imported ownership must not define service membership | [worker-home-fence.test.ts, lines 73–78](https://github.com/brianjmeier/tend/blob/0a1381c1e9dea6c009ad0a5dc07238967dde29e7/apps/relay/worker-home-fence.test.ts#L73-L78), including absent and explicitly configured admission; [actual Worker constructor, lines 111–123](https://github.com/brianjmeier/tend/blob/0a1381c1e9dea6c009ad0a5dc07238967dde29e7/apps/relay/worker-owner-migration.test.ts#L111-L123). |
| Independent new users, forged birth proof, and cross-user enrollment | [multiuser-home-auth.test.ts, lines 17–137](https://github.com/brianjmeier/tend/blob/0a1381c1e9dea6c009ad0a5dc07238967dde29e7/apps/relay/multiuser-home-auth.test.ts#L17-L137): two genuine owners connect, foreign secret enrollments return 401, each own enrollment returns 200, and unknown legacy claims gain no machine authority. |
| Later legacy import and safe ownership recovery | [worker-home-fence.test.ts, lines 80–108](https://github.com/brianjmeier/tend/blob/0a1381c1e9dea6c009ad0a5dc07238967dde29e7/apps/relay/worker-home-fence.test.ts#L80-L108): preserve earlier receipts/rotations and refuse orphaned authority. |
| Preserve real SQLite state or roll back completely | [sqlite-id-migration.test.ts, lines 33–97](https://github.com/brianjmeier/tend/blob/0a1381c1e9dea6c009ad0a5dc07238967dde29e7/apps/relay/sqlite-id-migration.test.ts#L33-L97): owners, generations, receipts, and failure after table copy. |
| Simultaneous owner reads and independent outages | [installation-client.test.ts, lines 30–64](https://github.com/brianjmeier/tend/blob/0a1381c1e9dea6c009ad0a5dc07238967dde29e7/packages/renderer/src/client/installation-client.test.ts#L30-L64); [native paired composition, lines 344–424](https://github.com/brianjmeier/tend/blob/0a1381c1e9dea6c009ad0a5dc07238967dde29e7/apps/mobile/web/src/PairedRoot.test.tsx#L344-L424): concurrent authenticated home and peer, with cached peers when the home is away. |
| No owner confusion or fallback after retirement | [installation-client.test.ts, lines 97–210](https://github.com/brianjmeier/tend/blob/0a1381c1e9dea6c009ad0a5dc07238967dde29e7/packages/renderer/src/client/installation-client.test.ts#L97-L210): stale claims, duplicate owners, source retirement, and no peer-to-home write fallback. |
| Native audiences and API lifetimes remain independent | [interop.rs, lines 139–251](https://github.com/brianjmeier/tend/blob/0a1381c1e9dea6c009ad0a5dc07238967dde29e7/native/tend-shell/tests/interop.rs#L139-L251): simultaneous native peers, sessions, CORS, and exact owner routes. |
| A legitimate probe does not break ordinary custody | [persistent-service-candidate.test.ts, lines 120–252](https://github.com/brianjmeier/tend/blob/0a1381c1e9dea6c009ad0a5dc07238967dde29e7/apps/daemon/src/machines/persistent-service-candidate.test.ts#L120-L252): actual GNU publication, retry, commit/rollback, and unsafe-file refusals. |
| Public proof cannot stall or poison private reading | [remote-stations.test.ts, lines 404–525](https://github.com/brianjmeier/tend/blob/0a1381c1e9dea6c009ad0a5dc07238967dde29e7/apps/daemon/src/machines/remote-stations.test.ts#L404-L525): held/refused proof, busy deferral, coalesced rearm, recovery, and joined stop. |

Source-matched alpha72 validation included 225 native Rust unit tests and 19 sealed interop tests, plus an unchanged signed Android build exercising normal QR camera pairing, six actual opaque frame checks, three direct owners, cold operation with the home off, recovery with the same installation key, and revocation. Local integration ran all five ordinary shards, release gates, acceptance, types, dependency boundaries, and runtime ownership. Two test fixtures and one dependency-layout issue were resolved with focused verification; the original failure receipts were retained rather than relabeled as successful runs.

GitHub [CI for the pushed source](https://github.com/brianjmeier/tend/actions/runs/37412111419) did not start any job steps because of the account billing/spending restriction. Local tests and signed-fixture acceptance do not substitute for the pending real relay cutover, installed mobile checks, and owned production device enrollment/revocation journey.
