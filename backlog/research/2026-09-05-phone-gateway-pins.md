# Phone ownership pins at the gateway boundary

The isolated native phone successfully paired and opened a session, then returned
to an empty pairing form. A temporary relay observer recorded exactly one pairing
request (200), one session request (200) and one board stream (200). The phone
projection omitted machine pins; the stream decoder supplied an empty array,
and the existing credential hook consequently removed the valid credential.
A read-only projection/decoder probe reproduced this chain with one local context.

The phone projection now supplies ownership pins while retaining this daemon's
local context views. On the configuration host, its installation ownership
resolution excludes remote and ambiguous claims. A newly constructed view can
resolve a local owner before its first pin-array publication, so the projection
supplies that local pin immediately. Later ownership/declaration changes publish
through the same source. A remote daemon supplies its own canonical machine ID
for its local phone views; its inter-daemon source remains unchanged.

The initial patch failed independent startup review: its first snapshot still
copied an empty pin array. The corrected first-snapshot probe and tests pass,
and independent review is clean. This restores an existing phone contract; it
does not introduce a new public capability or change context ownership policy.

## Native evidence

A separate checkout based on merged main `e7b92f46193b1b192da08e272c85c8768c61ef27`
plus the two projection files built a fresh isolated debug preview at
`/private/tmp/tend-preview-pjC8K7`. The already-reviewed preview harness seeded
Light appearance for that baseline; no unfinished frontend changes were included.
Cached dependencies and offline Cargo were used. The context `native-qa` existed
before startup and has no loops or sessions. Installed daily-driver data was untouched.

The dedicated iOS 26.5 simulator `Tend-QA-20260905-phone` connected to the new
preview through the disposable loopback relay on port 7439. Native camera denial
left manual pairing available. Entering one fresh code showed Home with Native QA
and retained the connection; repeated heartbeat responses were 204. Screenshot:
`.cache/evidence/native-phone-pins/connected.png` in the integration working tree.
The relay observer logs only request category, method, count and response status;
it never logs request bodies, credentials, keys or codes. Restarting the observer
reset the disposable relay's in-memory rate limits.

The QA phone was stopped and reopened to test persistence. Further heartbeats
were observed. After native UI access returned, the simulator visibly remained
connected and displayed Native QA on Home (2026-09-05, approximately 19:03 UTC).
This is simulator/manual-code evidence, not physical-device, camera-scan,
sealed-QR or final frontend acceptance.

Logs: `/private/tmp/tend-phone-pins-{red,green}.log`,
`/private/tmp/tend-phone-pins-native-{build,run}.log`, and
`/private/tmp/tend-native-pair-probe/trace.log`. The compiled preview remains
staged and its identity/hash manifest remains in its own temporary directory.

## Candidate validation before cleanup

The isolated three-file candidate passed plain `bun test`: 3,017 passed,
65 skipped, zero failures, and 14,838 assertions across 251 files (378.63s).
All three TypeScript projects and dependency boundaries passed (304 modules).
Desktop, mobile web, sidecar and the isolated offline native preview builds
passed. The full-suite log is `/private/tmp/tend-phone-pins-candidate-full-tests.log`.
Skipped tests retain their existing environment gates; this does not establish
physical-device acceptance. The visual check after reopening subsequently passed
as recorded above.

## Bounded cleanup validation

One Claude cleanup pass factored revision-keyed projection caching into a
private helper shared by the local and phone sources and removed repeated test
setup. Independent Astra Medium review found no behavior or assertion changes.
The focused projection and snapshot-merger gate passes 26 tests, zero failures,
and 105 assertions; all three TypeScript projects pass. The earlier complete
suite and native preview evidence precede this cleanup. The running simulator
bundle has not been rebuilt with the cleanup.
