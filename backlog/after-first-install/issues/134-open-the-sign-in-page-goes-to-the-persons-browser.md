ID: AFTER-134
Status: done
Type: bug
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# Open the sign-in page goes to the person's browser

**Why**: 30 Nov, on 0.1.23 his press on "Open the sign-in page" in an account's sign-in did nothing (FD-R292). The press was a bare web link, and the window refuses every navigation away from its own page.

**What**: The press hands its page to the shell's way out (`open_outside`), as a link in a conversation does. One part, `OutsideLink`, owns that for a press that is a link; an account's sign-in and an MCP server's sign-in use it.

**How it is proved**: Two tests press the link and read the page handed to the app's way out, and that the window followed nothing; both were red on 0.1.23's code.

**Ref**: FD-R292. `apps/app/src/transcript/outside-link.tsx`, `apps/app/src/descriptions/parts/settings/accounts.tsx`, `apps/app/src/settings/mcp-proxy.tsx`; the window's rule is `own_page` in `native/shell/src/page.rs`.

## Comments
- 30 Nov: on main at `81af03d610`. The tests of the sign-in row had read the link's address only; a press in the real window was never made before the install.
