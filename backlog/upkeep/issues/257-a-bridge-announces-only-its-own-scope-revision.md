# UPK-257 — A session's bridge announces "tool list changed" only when its own scope revision moves

ID: UPK-257
Status: done
Type: bug
Created: 2026-10-29
Project: upkeep

## Why

R-365 (report 216). After R-356 the dev-brian daemon ran 100–108% busy: tools from station "prs" 244–300 a minute, 230–283 of them "pi listings", plus 7–26 bridge peeks a minute. The `tend mcp` bridge dropped its cache and sent `list_changed` on every changes-feed frame, and Pi re-listed each one through the daemon. Three things fed it:

- Every frame on the changes feed looked alike, so the bridge could not tell its own scope moving from a relist ask or a reopened feed.
- The feed's keepalive is a bare newline; `JSON.parse("")` threw, so every bridge dropped and reopened its feed each minute (one feed read and one bridge peek each time, and a cold cache after).
- A bridge opened while its credential was still starting (a program switch) got no per-session feed, so it heard every board change on the machine for its whole life.

## What

- The daemon's per-session changes feed (`apps/daemon/src/transport/daemon-server.ts`, `tool-list-feed.ts`) puts `scope` on each frame: a hash of the session's live station and its tool list. A move to another station moves it even when the list is the same, so R-306 still holds; a grant that changes the list (R-364's repair) moves it; a board write that leaves the list alone does not. The feed's first frame waits for its first read so it always carries a scope.
- A changes stream opened with a still-starting credential ends once that credential publishes, so its bridge reopens it with its own scope.
- The bridge (`apps/cli/src/mcp.ts`) skips keepalive lines. A frame whose scope equals the one it holds does nothing, unless its client has not listed since the last announce (R-306's re-ask during compaction). A new scope drops the cache and announces once. Only the first scope a bridge hears is checked with one peek. With no scope for ten minutes (`SCOPE_SILENCE_MS`) it re-checks once with a peek. Frames with no scope keep today's behaviour.

## Comments

- Landed in the commit that adds this ticket.
