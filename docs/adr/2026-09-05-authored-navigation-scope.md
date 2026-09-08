# Authored navigation scopes do not alter runtime ownership

Status: superseded and rejected, 2026-09-05.

This proposal added `contextScope`, hidden default navigation, and a
Show-other-contexts control. The single-context-set decision rejects that model:
one registry is always visible, and a userland selection changes dependencies of
the same stable context IDs rather than selecting alternate instances.

Superseded by
[2026-09-05-profile-independent-context-selection.md](2026-09-05-profile-independent-context-selection.md).
