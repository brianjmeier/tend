# Updating Tend without losing a working garden

Proposed release contract for the Gardens app. Each item below needs its
proof before a release can claim it. The last reference build for these
examples is 0.1.76.

An update is ready when the new daemon can open a private copy of the
person's state, the toolkits that work today will still work, and the
phone can still read the garden. The person chooses when to switch. If a
check fails, keep the working build and say what needs attention.

## Which version matters?

| Boundary | What must agree | Proof |
| --- | --- | --- |
| Download | Version pins, tested commit, artifact identity and release signature | Verify the actual app archive, then compare its daemon's build ID with the offer |
| State | Reader, writer and rollback copy | Open the copy with the candidate daemon and exercise recovery from an interrupted switch |
| Personal code | The person's actual sources against the SDK the candidate carries | Check on the machine that owns the folder, including roles, dependencies and local edits |
| Phone | A representation the client decodes, over a supported encrypted connection | Run recorded older clients against the candidate, including pairing, reconnect and live changes |

A single change can affect more than one row. An SDK number alone cannot
tell us whether a particular toolkit works. An app version alone cannot
tell us whether a phone needs updating.

## Personal code stays personal

There are two actions here. Updating Tend changes its own app, daemon and
SDK. Updating a toolkit changes source files and requires a separate review.
The first action must never perform the second as a side effect.

### Before offering Refresh

1. Use the [existing staged daemon check](../apps/daemon/src/prepare/index.ts)
   and its private state copy. Locate the configured folder just as startup
   does. A machine with no folder pays for no toolkit check. Check a linked
   machine against its actual handed copy before switching that machine.
2. Check the exact same source snapshot against the current and candidate
   SDKs. Use the shipped compiler, with Tend's configuration, in scratch
   space. Never repoint the person's `.tend/sdk`, load their build scripts,
   run toolkit code, start listeners, send the folder to CI or read secrets
   as part of this automatic check. Treat an unreadable folder or incomplete
   check as unknown, never as a pass.
3. Report new breakage by entry. Include roles and dependents. Distinguish
   a pre-existing failure so a broken, unused example cannot hold unrelated
   fixes forever. A clean type check does not establish runtime behavior.
   Check representative prior copies in CI and verify the real registry
   after activation, before any new listeners start.
4. Bind the result to the candidate build, current build, folder identity
   and a digest of the inputs. Recheck after taking the update hold. If
   anything changed, release the hold and check again. A forced switch may
   change when turns drain. It may never waive this check.
5. On new breakage, keep the current app running. Home shows the affected
   names and the SDK diagnostic together, with a way to ask Home to review
   the change. Other gardens remain usable. After a fix, retry the same
   candidate. If activation still fails, return to the previous bundle and
   its matching state before admitting work. Retain the failed copy for
   diagnosis. Never roll an older reader over the newer database.

### When someone asks to update a toolkit

Use the existing [plugin service](../apps/daemon/src/plugins/index.ts)
and [lock format](../packages/protocol/src/plugins.ts). The lock names
the upstream revision and the hash of the files placed locally. Those
are different facts.

| Copy | What the person sees | What a press may do |
| --- | --- | --- |
| Works and is unchanged | A quiet line when a newer copy exists | Show the diff, then apply exactly the reviewed revision |
| Locally changed or adopted with edits | Ask Home, with the changed files | Prepare a reconciliation in a scratch copy, retaining local edits |
| No known upstream | The specific compatibility error, if any | Work with the existing sources. Never infer ownership from a matching name |
| Source, lock or local copy changed after review | A request to look again | Discard the stale proposal and leave the new state intact |

For an edited copy, compare upstream at the locked revision, local files
and the requested revision. Preserve changes unique to either side.
Present conflicting edits together. If the base cannot be recovered,
show the two versions and require an explicit choice. Test the result
against both SDKs if it needs to run before the app switches. If the
person accepts, bind the press to all three inputs and the exact proposed
output. Keep the previous files and lock together until activation succeeds.

Adoption and reconciliation must preserve evidence of local customization.
A locally approved hash proves what was approved. It cannot prove equality
with upstream. Before offering a future replacement, check against upstream
at the recorded commit as well. Unknown provenance takes the edited path.
This closes a gap between [adoption](../backlog/toolkit-plugins/issues/40-a-copy-in-your-folder-is-adopted-with-its-lock-line.md)
and [bringing edits forward](../backlog/toolkit-plugins/issues/43-a-copy-changed-by-hand-is-brought-up-by-home.md).

## Keep paired phones working

The [wire mark](../packages/protocol/src/wire.ts) already ignores the
desktop build number. It changes with the protocol fixtures. Keep that
strict fingerprint. A changed mark calls for a compatibility decision.

For the chat change after 0.1.76, old clients can show a tool call without
the richer call metadata or edit counts. The daemon can supply that older
representation at the [phone door](../apps/daemon/src/phone/door.ts).
Keep arbitrary user JSON intact, preserve event sequence numbers, and
select one representation for the connection. Never guess a profile from
a semver comparison. Unknown formats stay blocked. No compatibility adapter
may grant an extra call, weaken device proof, restore a revoked device or
accept an obsolete seal.

Keep the last distributed phone build in the compatibility tests. Advance
that baseline only after a replacement phone build is available. If the
handshake itself has to change, ship a phone that understands the new
handshake first where safe. Explain an unavoidable pairing reset before
the desktop switch. Never ask for another pairing to cure a display change.

Board descriptions and data already travel over the sealed connection.
Prefer those for changes that the installed kit can draw. Ship native code,
new rendering capabilities and cryptographic changes through a signed
phone build. Keep downloaded JavaScript out of the privileged web view.

### Phone releases during the alpha

The iOS build in [apps/phone](../apps/phone/src/build.ts) targets the
simulator. The [Android builder](../apps/phone/src/android.ts) currently
produces a debug APK. Keep both for development. Neither is a public
update channel.

- **iPhone and iPad.** Use a separately numbered, device-signed
  [TestFlight](https://testflight.apple.com/) build. Testers can opt into
  automatic installation without a public App Store launch. Each beta
  build expires after 90 days. Prepare a replacement by day 75 even if
  the desktop protocol has stayed compatible. Use internal testers first
  and allow time for external beta review. Keep the app identifier,
  signing team and key storage stable. Follow Apple's
  [rules on downloaded code](https://developer.apple.com/app-store/review/guidelines/#software-requirements).
- **Android.** Offer a [signed release APK over HTTPS](https://developer.android.com/distribute/marketing-tools/alternative-distribution)
  with a stable application ID, the [same signing key](https://developer.android.com/studio/publish/app-signing)
  and a rising [version code](https://developer.android.com/studio/publish/versioning).
  Let the system installer confirm the update. A first move from a debug
  signing key can require a reinstall and a fresh pairing. Test the second
  upgrade with the release key before promising pairing survives.
- **Release decision.** Every desktop candidate runs the previous phone's
  contract against the new daemon. A green result lets desktop ship
  independently. A red result calls for a small adapter or a phone rollout
  before promotion. Separately ship a phone build when a change is worth
  bringing to the phone itself. Keep the older build supported while it
  rolls out.

## CI and over-the-air delivery

Run verification without release credentials. Release only from a reviewed
main commit with version pins in agreement. Run the required suites on the
exact revision being packaged. The release process must leave the source
branch, installed app and local development feed alone.

1. Build the app with the production HTTPS feed and pinned verification
   key. Require the matching helper archives. Keep the loopback feed for
   developer builds. Existing loopback clients need one bridge release
   before they can see a hosted feed.
2. For public Mac distribution, sign the nested binaries and app with
   Developer ID, notarize and staple. Verify the resulting bundle. Then
   sign the final update archive with the Tauri updater key and verify it
   against the embedded public key. Changing the archive invalidates its
   signature.
3. Upload immutable versioned assets to a draft. Download and verify the
   staged bytes and manifest. Serialize promotion and refuse a stale or
   reused version. Only then make that release the latest. A failed upload
   or signing job must leave the previous offer reachable. A public
   download must work without a GitHub token in the app.
4. Test the full upgrade from the prior release on a disposable machine.
   Exercise a corrupt download, a modified toolkit, a busy daemon, an
   offline peer and a rejected activation. Measure time to a working Home.
   Check that the previous build still opens the matching state. For a
   bad published version, stop promotion and ship a corrected higher
   version. Keep local rollback available.

## Launch evidence

Use an empty profile and an invented garden for every public demonstration.
Run it from the actual download. Show a person starting a garden, seeing
what needs a decision, making that decision from the board and returning
to the result. Repeat on a paired phone after a desktop update. A first
run must work without the author's personal toolkit folder. Keep the
website and onboarding on the same reviewed app components. Publish only
after the integration check and release rehearsal.
