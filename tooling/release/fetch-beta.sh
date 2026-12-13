#!/bin/bash
set -euo pipefail

[[ "$BUILD_NUMBER" =~ ^[1-9][0-9]{0,9}$ && "$BUILD_NUMBER" -le 2100000000 ]] || exit 1
[[ "$SOURCE_RUN" =~ ^[1-9][0-9]*$ ]] || exit 1
case "$PLATFORM" in
  android) extension=apk ;;
  ios) extension=ipa ;;
  *) exit 1 ;;
esac

sha=$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$SOURCE_RUN" |
  jq -er --arg repo "$GITHUB_REPOSITORY" '
    select(.head_repository.full_name == $repo and .head_branch == "main" and
      .path == ".github/workflows/phone-beta.yml" and
      .event == "workflow_dispatch" and .conclusion == "success") | .head_sha
  ')
[[ "$sha" =~ ^[a-f0-9]{40}$ ]] || exit 1
if [[ "$sha" != "$GITHUB_SHA" ]]; then
  gh api "repos/$GITHUB_REPOSITORY/compare/$sha...$GITHUB_SHA" |
    jq -e '.status == "ahead" and .behind_by == 0' >/dev/null
fi

folder="$RUNNER_TEMP/verified"
mkdir "$folder"
gh run download "$SOURCE_RUN" --repo "$GITHUB_REPOSITORY" --name "tend-$PLATFORM-$BUILD_NUMBER" --dir "$folder"
cd "$folder"
file="Tend-$BUILD_NUMBER.$extension"
[[ -s "$file" && ! -L "$file" && -f "$file.sha256" && ! -L "$file.sha256" ]] || exit 1
shasum -a 256 "$file" | cmp - "$file.sha256"
printf 'BETA_COMMIT=%s\n' "$sha" >> "$GITHUB_ENV"
