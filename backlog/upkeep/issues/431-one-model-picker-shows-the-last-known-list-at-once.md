# UPK-431 — One model picker for Settings > Agents and station model menus shows the last known list at once

ID: UPK-431
Status: done
Type: bug
Created: 2026-11-12
Project: upkeep

## Why

R-606 (report 316). Brian: "the other selector on settings > agents is also slow and not the best." Both pickers waited on live model discovery before they showed choices: the station's Default model menu (`StationPage.tsx`) read `chat.agentInfo` each time it opened and showed "No models yet" until it answered, and Settings > Agents waited on `agents.policy()` (which carries every program's catalog) behind "Reading the agent settings…" every time it opened. On the devbox, Pi's and OpenCode's discovery regularly runs past 15 s. Neither menu could be searched, routes were repeated on every row, and a Safety-capped station listed every refused model inline, a long wall of rows that could not be picked.

## What

- `ModelPicker` (`packages/renderer/src/sessions/model-picker.tsx`) is the one picker both surfaces use: a search over name and route, choices grouped under their route (`litellm/openai/us`, `anthropic`, `openai-codex`), the current choice checked, legacy rows folded as before. Refused choices wait behind a "Show N refused" toggle; shown, each names its reason in place and cannot be picked or starred. A refused choice that is the current one or the default is always shown.
- Last known lists: the station menu keeps its last answered list per station (`lastKnownModels`, keyed by the chat port) and shows it at once while discovery refreshes behind it ("Refreshing the list…"). Settings > Agents keeps its last listing per agents port and renders it at once while it re-reads.
- `ModelRow` and `UnsetRow` are lifted out of `ModelMenu`, which the session composer's combined picker still uses; `modelMatches` is shared with it.

Open time, open to first pickable row:
- Before: as long as discovery takes: the station menu showed "No models yet" and Settings showed "Reading the agent settings…" until the daemon answered; the devbox log of 2026-11-12 00:13 UTC has Pi's and OpenCode's discovery not answering within 15 s in every hosted station. dev-brian was unreachable while this was built, so no fresh devbox number was taken.
- After, warm cache: 9–27 ms in Chromium (five reloads: 130.9 cold Vite first load, then 27.3, 9.1, 9.5, 15.2 ms), measured from mount to the first menu row with a MutationObserver. Target was under 200 ms.

Tests: `model-picker.test.tsx` (search filters; grouped with the current choice checked; a refused choice waits behind the toggle, names its reason and cannot be picked; refreshing keeps last known rows pickable), `StationPage.test.tsx` (reopened while discovery is out, the last known list shows at once), `AgentSettings.test.tsx` (reopened while the daemon is still discovering, the last listing and its models show at once; a capped override's refused row behind the toggle).

Size: install.

## Comments

- Landed in the commit that adds this ticket. Screenshots of both pickers attached to the case.
