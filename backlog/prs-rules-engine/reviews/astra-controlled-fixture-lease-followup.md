**Ready to implement, conditional on actual bounded cooperative-fixture proof. No remaining plan-level blockers.**

The corrections resolve the prior review’s admission ordering, incarnation fencing, immediate guardian-exit revocation, natural-exit release, and timing gaps. Original Pi’s EOF exit and scripted Pi’s EOF/post-answer exits match the proposed synchronous authenticated release hook without patching `process.exit`.

Implementation must prove:

- Pending first-ack admission and parent-main-before-descendant readiness.
- Monotonic 3,000 ms expiry, 500 ms renewal, 1,000 ms request/body deadline, independent timers, one outstanding request, abort/late-result fencing, and one self-stop.
- Matching release accepted after revocation; missing release retains the root.
- Unchanged original bytes, terminal-only owner-selected private preload, and separate sustained heartbeat/grandchild evidence.
- Unchanged daemon conversation custody; removal of unproved OS-job mode with materializer/preflight updates, preserved admission-security tests, and retained failed evidence.

No additional guardian or ledger is needed.

Changed paths: none. Verification: read-only source review; no tests, jobs, signals, configuration changes, or installs.