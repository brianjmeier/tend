# TICKET-010: Security — close renderer-trust gaps

**Status:** backlog
**Label:** P2
**Area:** contexts
**Depends on:** —
**Created:** 2026-06-22

> **Update (2026-06-24):** The Browser Bridge / SSH-tunnel / local-browser-CDP
> feature was removed from the contexts package wholesale — including the
> `src-tauri/src/tend_browser.rs` cited below — so the Browser Bridge and CDP
> renderer-trust items here are obsolete (N/A). The upload-hardening items remain
> valid.

## Summary

Extend the canonical-authority model to the remaining surfaces. Terminal/file/
upload/review already rehydrate from trusted state; Browser Bridge and SSH/CDP
do not.

## Context

Workstream 7 of the prod-readiness plan. Open items:

- Browser Bridge still allows renderer-controlled `ProxyCommand`/`sshCommand`/
  browser command strings (`src-tauri/src/tend_browser.rs`).
- SSH option validation is duplicated across modules.
- CDP is powerful and left forwarded longer than intended.
- Upload lacks size caps / timeout / source tokens.

## Acceptance criteria

- [ ] Browser Bridge commands rehydrate connection/browser profiles from trusted
      state; raw command-string overrides removed in favor of typed, allowlisted
      profiles.
- [ ] Shared SSH spec builder centralizes target/option policy and rejects unsafe
      values.
- [ ] CDP containment: ephemeral profiles by default, app owns/kills the browser
      process, expiry/consent on forwarded CDP.
- [ ] Upload hardening: size caps, timeout/cancel budget, source authority token,
      no-follow/exclusive remote writes.

## Notes

- This is the main gate before daily use on a real devbox.
