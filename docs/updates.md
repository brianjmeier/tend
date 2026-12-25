# Updating Tend without losing a working garden

Proposed release contract for the Gardens app. Each item below needs its
proof before a release can claim it. The last reference build for these
examples is 0.1.76.

An update is ready when the new daemon can open a private copy of the
person's state, the toolkits that work today will still work, and the
phone can still read the garden. The person chooses when to switch. If a
check fails, keep the working build and say what needs attention.

## One download, every upgrade step

An update goes straight from the build a machine runs to the newest one it
may take, and never installs the builds in between. The new build carries
every upgrade step ever shipped and takes, in order, each one the data has
not had yet.

- The [state database](../apps/daemon/src/state/store.ts) has numbered
  steps: 1 to 2, 2 to 3, and so on. A shipped step never changes, because
  a database at any older version takes it. A start takes every missing
  step in one transaction. If a step fails, the database stays as it was and the start
  is refused in that step's words. A database newer than the build is
  refused, as before.
- Before the database climbs, Tend keeps a copy of it as the older build
  left it, so that build can still be returned to. The copy is flushed to
  disk and read back before any step runs, and a copy cut off halfway is
  never kept. A copy older than the database it came from is replaced.
  A linked machine cannot yet go back to the older build once its
  database has climbed.
- Changes to what the state holds are listed once, in
  [upgrades](../apps/daemon/src/upgrades/index.ts). Each changes only what
  it has not changed yet, and a start takes them all.
- Before the switch, the staged check takes the same steps on its private
  copy. A step that would refuse the start refuses the update, and the
  current build keeps running. A step a start would only retry lets the
  update go on, and the check says which upgrades the new build will
  start with unfinished.
- With candidates chosen, the app reads the update details of every
  listed candidate newer than the running build, newest first, for up to
  a minute, and offers the first that qualifies. A candidate whose details
  do not read does not hold back an older good one. Only those details
  decide: if the download, its signature or the staged check fails later,
  the app does not go back to an older candidate.

## Which version matters?

| Boundary      | What must agree                                                            | Proof                                                                                           |
| ------------- | -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Download      | Version pins, tested commit, artifact identity and release signature       | Verify the actual app archive, then compare its daemon's build ID with the offer                |
| State         | Reader, writer and rollback copy                                           | Open the copy with the candidate daemon and exercise recovery from an interrupted switch        |
| Personal code | The person's actual sources against the SDK the candidate carries          | Check on the machine that owns the folder, including roles, dependencies and local edits        |
| Phone         | A representation the client decodes, over a supported encrypted connection | Run recorded older clients against the candidate, including pairing, reconnect and live changes |

A single change can affect more than one row. An SDK number alone cannot
tell us whether a particular toolkit works. An app version alone cannot
tell us whether a phone needs updating.

## Personal code stays personal

There are two actions here. Updating Tend changes its own app, daemon and
SDK. Updating a toolkit to another copy changes source files and requires a
separate review. The first action must never perform the second as a side
effect. Updating Tend edits a person's sources in two cases only: a local
agent ports what the new SDK breaks, before the switch (step 5 below), and the
new build adds the few lines it can write itself, when it starts
([below](#what-the-new-build-adds-itself)). A port that succeeds shows only as
its commit in the person's folder. Home raises a call when a port did not
finish, and when the new build added lines.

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
5. On new breakage, keep the current app running. The shell asks the
   running daemon to port the folder (`updates.port`): a local agent edits
   the broken files with the diagnostics, the staged SDK and the SDK's
   change in hand, and leaves its result. After 20 minutes without one, Tend
   ends the agent. However the agent ended, the same comparison runs again
   against the staged SDK. A clean result is committed in the person's folder
   as their own commit, and the shell prepares the candidate again. Tend
   commits only when every changed file is one whose type errors the agent was
   given: anything else may be the person's, so nothing is committed and Home's
   call names it. An edit the person makes in one of those same files while the
   agent works cannot be told apart and goes in too. Otherwise those edits
   stay uncommitted, Home raises a call naming why the port stopped and the
   type errors left, and the refusal stays. No agent starts in a folder
   outside git, ignored by the repository around it, or with uncommitted
   edits: the call names the type errors there too. Nothing is committed where
   no branch would hold it. Other gardens remain usable. After a fix, retry the same
   candidate. If activation still fails, return to the previous bundle and
   its matching state before admitting work. Retain the failed copy for
   diagnosis. Never roll an older reader over the newer database.

### When a port runs again

An automatic check never asks for the port, and does not prepare a build
whose dry run refused again by itself. The port is asked for only when the
person presses Retry on a build the dry run refused for the new SDK. What
Tend does then:

- While the build, the folder's committed files, the list of its uncommitted
  ones and its type errors are the same, the first call stands and no second
  agent starts, also after Tend restarts. A check that could not tell the
  errors does not count as a difference.
- Tend ends each round's agent once it has checked the agent's work. The next
  round starts one of its own: `SDK port`, `SDK port 2` and so on, because an
  ended Tendy keeps its name.
- When the check after an agent cannot tell the errors, Tend runs it once more
  before it asks. A later check commits nothing, because nobody can tell by
  then whose edits are in the folder. For the same reason nothing is committed
  when the files changed again after the agent ended, also when Tend's stop or a
  newer build cut the check off in between.
- An agent that could not start is tried again at the next Retry.
- A call the person answered or dismissed comes back only once another agent
  has tried, or could not start for a new reason.
- When Tend starts and the build of an open call is no longer staged, because it
  was installed or another one took its place, Tend takes the call back, unless
  the folder has uncommitted changes: only the call says which of them an agent
  made.
- Tend ports to one build at a time. Asked for another build, it ends the
  agent and compares any edits it left against that build's SDK.
- While an agent that ran out its 20 minutes, or that ported to another build,
  cannot be ended, as when it has Tendies under it, nothing is checked,
  committed or started beside it. The Updates row says why, and Retry tries
  again.
- Tend stops no commit that has begun, because a commit hook may have set the
  person's other edits aside and puts them back only at its end. A newer build
  waits for the commit. After a minute, or when Tend stops, Tend leaves it
  running. On Linux, systemd still ends it together with the daemon.
- Tend finishes a port that its own restart cut off, without the shell asking
  again. If that build is no longer staged by then, Home's call names the
  edits the agent left in the folder. If files there changed while Tend was
  off, or Tend did not stop cleanly while the agent worked, Tend commits
  nothing, because it cannot tell the person's edits from the agent's: Home's
  call names the files.

### What the new build adds itself

Some SDK changes ask for words that code can write without knowing what a
toolkit does. The new build adds those itself when it first starts with a
folder an earlier Tend loaded, before it loads it
([the bring-up](../apps/daemon/src/porting/bring-up.ts)). It knows two, both
from SDK 71: `jobs: []` in a toolkit that does not list its jobs, and
`runs: "later"` in a `critical` setting that gives only its why. Nothing else
in a file changes, and `.tend/interface` keeps it from running twice.

- The staged check tries the same additions on its scratch copy. A folder
  that lacks only these does not hold the update, and no agent starts.
- It happens in every folder, also outside git and beside edits that are not
  committed, because without the additions the new build refuses the toolkits.
- In a git folder with no other changes, Tend commits the additions as the
  person's own commit, `Bring this folder up to Tend's SDK 71`, leaving out a
  file the person changed since. Beside uncommitted edits, or outside git, the
  additions stay in the files and nothing is committed.
- Home then raises one call naming each line added, in which file, and how to
  undo it.

|                                          | What the new build adds itself                | The port                                                     |
| ---------------------------------------- | --------------------------------------------- | ------------------------------------------------------------ |
| When                                     | When the new build first starts               | Before the switch, under the running build                   |
| Who edits                                | Tend's code, which knows only the two moves   | A local agent, for any new type error                        |
| Folder outside git, or uncommitted edits | Edited in place, not committed                | Not touched: Home's call names the errors                    |
| Commit                                   | `Bring this folder up to Tend's SDK 71`       | `Port this folder to the SDK of Tend build N`                |
| The update                               | Has gone on: the call asks for a look at most | Waits until the folder type-checks against the candidate SDK |

### When someone asks to update a toolkit

Use the existing [plugin service](../apps/daemon/src/plugins/index.ts)
and [lock format](../packages/protocol/src/plugins.ts). The lock names
the upstream revision and the hash of the files placed locally. Those
are different facts.

| Copy                                            | What the person sees                     | What a press may do                                                        |
| ----------------------------------------------- | ---------------------------------------- | -------------------------------------------------------------------------- |
| Works and is unchanged                          | A quiet line when a newer copy exists    | Show the diff, then apply exactly the reviewed revision                    |
| Locally changed or adopted with edits           | Ask Home, with the changed files         | Prepare a reconciliation in a scratch copy, retaining local edits          |
| No known upstream                               | The specific compatibility error, if any | Work with the existing sources. Never infer ownership from a matching name |
| Source, lock or local copy changed after review | A request to look again                  | Discard the stale proposal and leave the new state intact                  |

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

## Keep paired phones working

The [wire mark](../packages/protocol/src/wire.ts) already ignores the
desktop build number. It changes with the protocol fixtures. Keep that
strict fingerprint.

During the alpha the phone is rebuilt with every install, so the daemon
serves one wire: its own. The [phone door](../apps/daemon/src/phone/door.ts)
converts nothing for an older phone. A phone on another mark is told it is
out of date before it proves its key. No change may grant an extra call,
weaken device proof, restore a revoked device or accept an obsolete seal.
If the handshake itself has to change, explain an unavoidable pairing
reset before the desktop switch. Never ask for another pairing to cure a
display change.

Board descriptions and data already travel over the sealed connection.
Prefer those for changes that the installed kit can draw. Ship native code,
new rendering capabilities and cryptographic changes through a signed
phone build. Keep downloaded JavaScript out of the privileged web view.

### Phone releases during the alpha

The iOS build in [apps/phone](../apps/phone/src/build.ts) targets the
simulator. The [Android builder](../apps/phone/src/android.ts) currently
produces a debug APK. Keep both for development. Neither is a public
update channel.

- **iPhone and iPad.** Signed releases go to [App Review](releasing.md#app-store-updates)
  after the matching [TestFlight](https://testflight.apple.com/) build is processed.
  Testers can opt into automatic installation before App Store approval. Each beta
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
4. Test the full upgrade from the prior release, and from the oldest
   candidate still offered since it, on a disposable machine.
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
