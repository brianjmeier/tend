# SDK-08 evidence — a durable request from one context to another

- `00-station-count-closed-desktop-light.png`: the Workers station header with its neutral count, "2 requests waiting · 1 asked", list closed.
- `01-station-requests-desktop-light.png`, `01-station-requests-desktop-dark.png`: the count pressed; the list reads `requests.list` and prints the other party, the kind verbatim, the age, where it stands, and the input and result as raw JSON (visual fixture `state=requests&layout=requests&ui=requests`).
- `02-station-requests-phone-light.png`, `02-station-requests-phone-dark.png`: the same at 390 px: the bar keeps the numbers, the list spans the screen inside its gutters.
- `03-tend-call-requests-list.txt` / `.png`: `tend call` against a test daemon on a temporary home (never `~/.config/tend`): an action opens a request, `requests.list` shows it pending, the daemon restarts, it still stands, the receiver's loop settles it, the sender reads the outcome; a request to a context the daemon does not hold is refused.
- `04-acceptance-restart-test.txt` / `.png`: `TEND_ACCEPTANCE=1 bun test ./tests/acceptance/requests.test.ts` and the owner's suite, test names listed.
