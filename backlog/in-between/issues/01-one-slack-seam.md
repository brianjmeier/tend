ID: IB-01
Status: needs-triage
Type: task
Created: 2026-10-25
Spec: [Between now and Tendy](https://claude.ai/artifact/9a8ViZGAEidmXMds6XpjLR)

# One Slack seam that reads and posts, and records who it spoke for

**Why**: No station can post to Slack: the herald posts with its own Slack tool, and nothing in `examples/`, `apps/daemon` or `packages` calls `chat.postMessage`. Reading is code already, but only inside the `watchSlack` monitor source. The status board found that "everything the herald posts in Slack reads as Brian; only its ledger says who posted", and that ledger is a markdown table the session keeps by hand (`herald-threads.md`).

**What**: One Slack module for Brian's stations with three calls: read a thread and the channel after it, post (to a channel or as a reply in a thread), and list what it posted. Every post writes one ledger row: when, where, the thread link, which station and which session asked for it, and the subject it was about. The voice it posts in follows IB-Q2.

**How**: Lift the read out of `workers/monitors/slack-watch.ts` (the CHECK string) into the module and make `watchSlack` build its source from it, so there is one Slack reader. Post with the same login Pi keeps (`SLACK_LOGIN`, `slack-watch.ts:24`), sent only to slack.com, unless IB-Q2 rules for an app. The ledger is a station-state file beside the PRs store, read by the PRs view. Inject the clock and the fetch.

**Ref**: `examples/stations/brian/stations/workers/monitors/slack-watch.ts:24,60-100`; dev-brian `~/.local/state/tend/workers/handoffs/document-identity/herald-threads.md`; `status-board-log.md` ("reads as Brian")

**Now**: The herald session can post through it today, and its posts appear on the PRs page with "said by sleek-kite for Brian".

**Toward Tendy**: Scarves speak in Slack through one owner, and "said by" is provenance on posts the way "drawn by" is on boards.

## Comments
