# Local rehearsals and checks

Two commands let an Apple silicon Mac do work that GitHub otherwise does. Your Mac may stand in for GitHub's checks. It never touches a signing key, and nothing built here is shipped: GitHub builds and signs every release, and tests the signed files.

## Rehearse a release

`bun run rehearse` upgrades the published release to your commit, with the same release scripts GitHub runs before a tag.

```sh
# macOS: published to this commit, then this commit to the next patch, also over SSH
bun run rehearse

# Any of the others, or all four
bun run rehearse --linux --ios --android
bun run rehearse --all

# Every pinned distro, and x64 too
bun run rehearse --linux --distros all --x64
```

It tests the commit, not your uncommitted changes. If the commit still has the published version, it rehearses the next patch.

- **Linux** needs Docker. The distros run the images pinned in `tooling/release/runtime-images.json`, without a network.
- **iOS** needs Xcode, XcodeGen and a simulator runtime. The iPhone and the iPad run at once.
- **Android** needs the SDK named by `ANDROID_HOME`, with the API 35 `google_apis` image for arm64.

Logs are in `.cache/tend/rehearse`, one per step in the order they started. Builds are kept in `~/.cache/tend-rehearse` until the commit they came from is no longer the one rehearsed, with the Cargo output that makes the next build quick. Delete the folder whenever you need the space. Ctrl-C stops the steps and lets them remove their simulators.

## Before landing: one command

After pushing to a pull request, run

```sh
git push && bun run ci:mac
```

It merges your commit into its base in a throwaway clone. Then it does two things, one after the other:

1. **The macOS checks.** These are the macOS jobs of [ci.yml](../.github/workflows/ci.yml). CI waits up to 15 minutes for them and skips GitHub's Macs if they pass. The first failure ends them, and GitHub's Macs then run them all. Main and the cut then accept that result too.
2. **The iPhone and iPad upgrades**, from the version everyone has. This is `bun run rehearse --ios`, and it runs only for a pull request into main. The cut that follows the landing skips its own iPhone and iPad upgrades if they passed.

You can land once CI is green. A cut waits up to 5 minutes for upgrades still running here.

Each result is posted to the pull request with the exact tree it tested. Only a status posted by the repository's owner counts. GitHub does the work itself if

- the result failed, or never came,
- the tree that landed is a different one, for example because the base moved,
- another version has been released to everyone since,
- this Mac has no Xcode, XcodeGen or iOS simulator.

A Mac that posted nothing costs no time. If it posted that it is running and then stopped, a cut waits up to 5 minutes, provided the work began within the last hour. A pull request's CI waits up to 15 minutes.

Pull requests from forks always use GitHub's Macs. Every cut runs its desktop upgrades, and all checks of the signed files, on GitHub.

Main accepts this Mac's macOS checks only if every other job of the pull request's CI passed on the same tree and base. Otherwise it runs CI again, on GitHub's Macs, and the cut waits for that.

The checks run as you, on your own Mac, with your installed Xcode. They get a temporary home folder and none of your tokens, but that is not a sandbox. The command refuses a commit that heads an open pull request from a fork. It cannot tell where other commits came from, so read someone else's work before running it here. Ctrl-C stops the work and hands it back to GitHub. Logs are in `.cache/tend/mac-ci` and `.cache/tend/rehearse`; Rust output is kept in `~/.cache/tend-ci` (about 4 GB).
