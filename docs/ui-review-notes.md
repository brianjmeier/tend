# UI Review Notes

The focused-session review surface is human-gated by default.

## Review Preview Contract

`buildSessionDiffPreview` returns a `reviewGate` block alongside the diff sources:

- `mode: "human-gated"` means the UI may prepare local review state, but must not publish to GitHub automatically.
- `posting.githubReview: "blocked"` means GitHub review posting requires a separate explicit human approval action.
- `annotations.mode: "local-draft"` means file annotations/comments are draftable local state until the user approves posting.
- `decision.requiredFields` names the minimum stale-review guard: `sessionId`, `sourceId`, and `expectedDiffHash`.

Each diff source also exposes `navigation` and each file summary exposes `anchor`, `displayPath`, `previewPath`, `changeCount`, and `firstChangedLine`. Those fields are intended for changed-file navigation and future draft annotation targeting without reparsing raw unified diff text in the renderer.

## Current UI Boundary

The current app still renders a compact file list and opens changed files through the workspace file preview. Rich file-by-file annotation editing and GitHub review submission are intentionally not wired yet; when they are added, posting should remain blocked until an explicit user approval is recorded against the exact diff hash the user saw.
