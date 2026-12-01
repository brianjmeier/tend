ID: AFTER-14
Status: done
Type: bug
Created: 2026-11-28
Project: upkeep
Blocked by: nothing
Spec: [After the first install](../spec.md)

# A link Tend will not open is drawn as plain text

**Why**: In a conversation, a markdown link whose destination Tend refuses (`javascript:`, `data:`, a bare `www.` name, a file name) is drawn looking like a link and opens nothing when pressed. Something looks pressable that is not. It was already so before the night of 28 November; the reviewer of that night's link fix found it.

**What**: A refused destination is drawn as its words, plain. Links with their own `http://` or `https://` and the in-app forms that work today keep working.

**How it is proved**: A transcript test with one link of each refused kind and one `https://` link: only the last is a link.

**Ref**: `apps/app/src/transcript/markdown-links.ts` (`SAFE_HREF`, `hrefOf`), `markdown-inline.tsx`; question 31 in `backlog/night-2026-11-28-questions.md`.

## Comments

- 2026-11-28: A markdown link whose destination Tend refuses (javascript:, data:, a bare www. name, a bare file name, a file URL that names no file here) is drawn as its words, plain; http(s), mailto, # and / links and file links keep working (brian/night-smalls).
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.
