ID: PHONE-6
Status: backlog
Landed:
Type: bug
Created: 2026-12-27
Project: phone

# Android says that its search for computers failed

**Why**: When Android cannot start its search for nearby computers, the
pairing page still says that it is searching and lists nothing. `Nearby.kt`
drops the reason in `onStartDiscoveryFailed`. It also keeps its listener when
`discoverServices` throws at once, so no later look starts a new search.

**What**:

- A search that could not start is told apart from one that found nothing,
  with the reason.
- The next look starts afresh, whichever way the search failed.

**How to verify**:

- Both ways of failing show the reason on the pairing page.
- After either, the next look finds a computer, and a late word from the
  failed search changes nothing.
