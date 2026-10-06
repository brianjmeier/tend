# Day source collection — read-only review

The new package/lock are legitimate transfer inputs. The borrowed whole-directory `node_modules` symlink is the likely reason for the failure; the exception does not necessarily mean a file changed on disk. No reproduction or test execution was performed in this review.

The collector skips directory traversal of `node_modules` at station-discovery.ts:558, then captures the dependency graph and projects loaded packages. For an outside package, lines703–716 require its physical package parent to be an ancestor of the station. Day's symlink instead resolves into the unrelated ai-sharing checkout. A loaded dependency can therefore lack any transferred logical path; sourceGraphIdentities later throws the same generic “changed during transfer collection” error when that mapping is empty. The final source/snapshot resolver comparison also deliberately rejects a graph it cannot reproduce. Both are integrity checks, not evidence of a timed write race by themselves.

The actual installed Zapier package folders are normal directories beneath the borrowed Day tree. The root Day `node_modules` is the outward symlink. This is distinct from the supported ancestor-node_modules and linked-source cases covered by existing collector tests.

Recommended bounded fix: replace only the receipted, owned Day-local symlink with a real station-local copy of the exact already-installed dependency tree. Keep all package manifests/transitive packages and the exact0.114.4 package/lock unchanged. Preserve the shared source tree, root dependency links and credential/settings files. This is dependency materialization, not an install or a version change. Then run the existing Day source-collection test and verify transferred package/lock plus actual SDK dependency modules reconstruct successfully. If failure remains, instrument only the failing identity/transcript mismatch in a controlled reproduction before changing production logic.

Do not externalize the SDK, remove the lock, skip dependencies in the witness, catch/retry away a deterministic mismatch, or weaken the resolver-transcript comparison. A transfer must remain self-contained and reproducible with the real locked dependency.

## Agent-first catalogue decision

The existing ui-actions-agent-callable test treats titled/UI actions as grant-callable by default. Its explicit Day person-only exceptions are OAuth begin/complete and allowAssistant because those establish sign-in or grant authority. Ordinary openReview/checkTranscript launch a validated authored review and should use `delegable: true` through the existing reviewed explicit grant, rather than grow exceptions. Keep subject validation, no automatic loop, and no review-launch operation in review sessions' own capability list. Returning an id from an agent call does not navigate the person's renderer.

The retired automateMeeting action currently only refuses. Remove it from the current UI/catalogue if retired; if compatibility requires the refusal, preserve that explicit boundary without using it to justify broader person-only exemptions or automatic execution.

Only this report changed. No source, dependency tree, test, process or live setup mutation occurred.
