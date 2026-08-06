# Arc F gate — machines: `ssh()` end to end

Status: **complete — GO with exactly 0 MUST and 0 SHOULD findings**

Date: 2026-08-06

Branch: `claude/fresh-canvas`

Base/HEAD: `7d87d9b3620213f9fb08feafaabaeaa85d7c1e5e`

Final independent goal: `019fd80a-a8d2-71b0-8530-39658e562339`

## Accepted boundary

Arc F delivers Tend's one daemon and one wire across a local reading daemon
and Linux/x64 SSH hosting machines:

- OpenSSH resolves authored aliases to canonical `user@hostname`; one
  supervised ControlMaster and one forwarded Unix socket serve each machine.
- The app carries a deterministic compressed Bun 1.3.5 baseline runtime and a
  separately replaceable minified daemon bundle. Remote caches are
  content-addressed, while one hard-linked active pair and manifest define the
  running generation.
- Read-only target preflight precedes mutation. Provisioning uses a foreground,
  exactly identified transaction-lock owner with no lease, crash recovery at
  every visible activation boundary, exact daemon retirement, bounded process
  custody, and forwarding only after proved lock release.
- Local discovery captures one immutable dependency/byte snapshot. The hosting
  daemon recomputes the canonical transfer digest, stages and activates under
  private ownership, and recovers or rolls back without losing last-good.
- The reading daemon durably owns remote declarations, arbitrates duplicates
  before side effects, merges last-good machine snapshots under its own
  revision, retains only semantically referenced views, and routes calls to one
  proved owner. Remote attach joins the existing master; sessions cannot move
  across a machine/terminal boundary.
- Shutdown closes admission, aborts and joins admitted work, drains streams and
  transport owners, and removes only captured endpoint identities. An accepted
  response body remains owned through awaited cancellation; only Bun's exact
  shared stored `AbortError` under caller abort is normalized.

The explicitly accepted limits are the single-user same-uid
proof-to-signal boundary, version-as-build-id release discipline, deliberate
no-lease lock policy, and the standing Rust formatting baseline. Arc G, not
Arc F, owns the real agent smoke against `michiadas` using the cheapest
installed Pi model.

## Clean real-machine evidence

The unchanged reviewed harness
`/private/tmp/tend-arc-f-smoke.ts` has SHA-256
`c4027efd419c892a0140016f1260ec56fd48646ee19454258ee3ced7a0431a04`.
The lead ran it against `dev-brian` with unique remote root
`/tmp/tend-arc-f-smoke-e7a4d5fc6317`.

The run provisioned and activated the split runtime, resolved canonical
machine `brian_theoai_ai@dev-brian`, reached a ready merged stream, routed a
draw, spawned only synthetic `true`, verified the machine and terminal facts,
attached through the multiplexed SSH command, killed the session, and reached
merged revision 5. `coordinator.stop()` and targeted cleanup completed. A
separate exact read-only check found no remaining remote root or matching
transaction-lock holder; the unique local roots were absent. The smoke used no
model and no project repository.

The harness intentionally exercises the supported `collectFiles`
compatibility seam rather than the reading daemon's `collectSnapshot` call.
The immutable-snapshot/resolver and UI laws are carried by the local behavior
gate below; this is the approved Arc F smoke scope.

## Final gates

| Gate | Result |
|---|---|
| Full Bun suite | **1,132 / 0** across 70 files, 4,848 expectations |
| Rust tests | **63 / 0**, plus clean zero-test main/doc targets |
| Locked Cargo check | Pass |
| Core TypeScript | Pass |
| UI TypeScript | Pass |
| Example TypeScript | Pass |
| UI production build | Pass, 1,803 modules; unchanged 612.10 kB advisory |
| Split-sidecar behavior tests | Included in the 1,132-test gate and pass |
| Root's two consecutive sidecar builds | Byte-identical |
| `git diff --check` | Pass |
| Task-owned untracked whitespace | Pass |
| Index custody | Empty |
| Rust formatting baseline | Current output byte-identical to recorded 40-hunk current baseline |

The independent final reviewer reran the full Bun and Rust suites, locked Cargo
check, all three TypeScript checks, and the UI build. It did not repeat SSH or
rewrite the generated sidecars; it verified the current generated artifacts by
name, size, and SHA-256 only.

## Artifact and version custody

Exactly these ignored split outputs stand:

| Artifact | Bytes | SHA-256 |
|---|---:|---|
| `src-tauri/binaries/tend-bun-linux-x64.gz` | 40,044,453 | `f5ec216a35720254ec161f4b456a4aad771755b6b70481600e9880d02a810fd5` |
| `src-tauri/binaries/tend-daemon-linux-x64.mjs` | 213,900 | `72c83cf6bac7cf638418f6248d152cf052494f6d395764db811c3d69ea5ae22f` |
| `src-tauri/binaries/tend-daemon-aarch64-apple-darwin` | 60,100,080 | `53b8371fa6ae2a4038eee5ae0381db7690d86a4bb82a7c3aa18fe371a4e45094` |

No stale monolithic Linux daemon is present. Rust, Tauri configuration, and
wire vocabulary agree on version `0.1.7`. Approved machine/duplicate copy is
centralized in `src/product-copy.ts` and consumed by every producer.

During the lead's root gate, one broad read-only version search accidentally
returned truncated text from the ignored Linux bundle. It did not mutate the
artifact, and no acceptance conclusion relies on generated contents. The
final review used only the names, sizes, and hashes above.

## Final findings

- MUST: **0**
- SHOULD: **0**

No production code, test, public interface, product copy, UI behavior, or
version changed during final acceptance. No final-review SSH, configuration
access, dependency installation, staging, commit, push, install, or cutover
occurred. The unrelated untracked `HANDOFF.md` remained untouched and is
excluded from Arc F custody.
