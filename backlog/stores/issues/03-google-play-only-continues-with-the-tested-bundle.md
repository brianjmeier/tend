ID: STORE-3
Status: backlog
Landed:
Type: bug
Created: 2026-12-23
Project: stores

# Google Play only goes on with the bundle that was tested

**Why**: When Play already holds the version code, the delivery takes it for its own
stopped run and puts that bundle on Alpha. A bundle someone uploaded by hand with
the same number would go out untested. And a rerun fails, with the whole release
run, once a person has promoted that release to another track.

**What**: Read the edit's bundles and go on only when the one with this number has
the tested digest. Treat a release that is already on Alpha or further as done.
Land this before `TEND_PLAY_DELIVERY` is set to `on`.

**How to verify**: with a stand-in for Play holding the same number and another digest,
the job refuses. With the release promoted to production, a rerun succeeds and
changes nothing.
