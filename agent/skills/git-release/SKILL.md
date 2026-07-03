---
name: git-release
description: Create consistent releases and changelogs. Use when preparing a tagged release, generating release notes, or when the user mentions "release", "changelog", or "version bump".
license: MIT
compatibility: opencode, claude-code, codex
---

# Git Release Workflow

## What I do
- Draft release notes from merged PRs
- Propose a version bump based on changes
- Provide a copy-pasteable `gh release create` command

## When to use me
Use this when you are preparing a tagged release. Ask clarifying questions if the target versioning scheme is unclear.

## Process

### 1. Analyze Changes Since Last Release
```bash
# Get the last release tag
git describe --tags --abbrev=0

# List commits since last release
git log $(git describe --tags --abbrev=0)..HEAD --oneline

# List merged PRs since last release
gh pr list --state merged --search "merged:>=$(git log -1 --format=%ci $(git describe --tags --abbrev=0) | cut -d' ' -f1)"
```

### 2. Determine Version Bump
Based on the changes, recommend a version bump following SemVer:
- **MAJOR**: Breaking changes (incompatible API changes)
- **MINOR**: New features (backwards-compatible additions)
- **PATCH**: Bug fixes (backwards-compatible fixes)

### 3. Generate Release Notes
Organize changes by category:
- **Breaking Changes** - Changes that require user action
- **New Features** - New functionality added
- **Bug Fixes** - Issues that were resolved
- **Improvements** - Enhancements to existing features
- **Documentation** - Doc updates
- **Internal** - Refactoring, dependencies, CI/CD changes

### 4. Create Release Command
Provide a ready-to-use command:
```bash
gh release create vX.Y.Z --title "vX.Y.Z" --notes "$(cat <<'EOF'
## What's Changed

### New Features
- Feature 1 (#PR)
- Feature 2 (#PR)

### Bug Fixes
- Fix 1 (#PR)

### Full Changelog
https://github.com/OWNER/REPO/compare/vPREV...vX.Y.Z
EOF
)"
```

## Questions to Ask
- What versioning scheme does this project use? (SemVer, CalVer, etc.)
- Should this be a pre-release or full release?
- Are there any changes that should be highlighted?
