# Local rehearsals and checks

Two commands let an Apple silicon Mac do work that GitHub otherwise does. Neither touches a signing key, and nothing built here is shipped: GitHub builds, signs and publishes every release itself.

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

## macOS CI checks on this Mac

`bun run ci:mac` runs the macOS jobs of [ci.yml](../.github/workflows/ci.yml) here, in a throwaway clone of your commit merged into its base. After pushing to a pull request, run it straight away:

```sh
git push && bun run ci:mac
```

It posts the tree it is testing to the pull request. CI then waits up to 15 minutes for the result and skips GitHub's Macs if the checks pass. GitHub runs them itself if the checks fail here, if this Mac stops responding, or if the base moved so that the tree no longer matches. Only a status posted by the repository's owner counts. Releases and pull requests from forks always use GitHub's Macs, and main runs them after such a pull request lands.

The checks run as you, on your own Mac, with your installed Xcode. They get a temporary home folder and none of your tokens, but that is not a sandbox. The command refuses a commit that heads an open pull request from a fork. It cannot tell where other commits came from, so read someone else's work before running it here. Ctrl-C stops the checks and hands them back to GitHub. Logs are in `.cache/tend/mac-ci`; Rust output is kept in `~/.cache/tend-ci` (about 6 GB).
