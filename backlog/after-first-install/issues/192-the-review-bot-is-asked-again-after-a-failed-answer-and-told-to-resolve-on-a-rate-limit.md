ID: AFTER-192
Status: in-review
Type: bug
Created: 2026-12-01
Project: upkeep
Spec: [After the first install](../spec.md)

# The review bot is asked again after a failed answer, and told to resolve on a rate limit

**Why**: The person, 1 Dec: "is nudging coderabbit part of the fixer?", then "write the ticket and fix it". The old PRs station asked the review bot for a review, read its reply, asked again after a failed answer and posted the resolve comment on a rate limit (UPK-92, UPK-254 in `backlog/upkeep/issues/`). Tend's pull request toolkit kept one piece: its watcher posts the one comment the `pr.botNudge` setting holds, once per head. A reply that says the bot failed is never read, so nothing asks again, which is the four days of silence UPK-92 was written for.

**What**: The old rules, in the toolkit, with no bot's name in Tend's code.

- A second setting holds the comment that asks the bot for a review. The setting that exists keeps its id and holds the comment that asks it to resolve its threads. Either left empty keeps its part off; with only the resolve comment set, nothing changes from today.
- The review ask goes out when the pull request is open, has no conflicts, every check but the bot's own is done and green at the head, the bot's own check is not running, the head is older than the wait the person chose, the bot has not reviewed the head, and it was not asked at this head. The bot's own check failed or missing does not stop the ask.
- The bot's first comment after each ask at this head is read, and nothing else it says: an answer, a failure, or a rate limit. The bot is the one the ask's comment names.
- A failed answer does not count as asked: the ask goes out again 15 minutes after the failure, at most three asks at one head.
- After the third failure, or on a rate limit, the resolve comment is posted once at this head, without waiting on checks, conflicts or the bot's own check. A resolve comment already on the pull request at this head counts.
- Each ask goes through a tool the Fixer carries, so a Fixer can do by hand what the watcher does on the clock, and Safety sees each post. Asked again where nothing is due, a tool posts nothing and says why.
- Nothing is mailed to a Tendy when an ask goes out. A refused ask tells the Tendy once per head, as today.

**How**: `toolkits/pr/nudge.ts`, `landing.ts`, `watch.ts`, `record.ts`, and the facts in `toolkits/github/facts.ts`. Asks and replies are read from the pull request's own comments, so the record keeps only what stops two posts at once. The words that mean failed ("couldn't produce a complete response", "please try again") and rate limited stand beside `AT_WORK`. The clock is the injected one. A record written before this change loads with no asks. Tests first, through the tools and the watcher's listener, with UPK-92's cases: a failed answer is asked again at 15 minutes and not at 14; three failures end in one resolve and no fourth ask; a rate limit is resolved at once; no ask while other checks run or fail, with conflicts, or while the bot's check is pending; an ask when the others are green and the bot's check failed or is missing; a real answer stops the asks; words about a rate limit that are not the first reply to an ask resolve nothing; and the old report's sequence (failure, ask again, rate limit) ends in the resolve.

**How it is proved**: The tests above, an independent review before landing because this posts on real pull requests, and pictures of the toolkit's settings with both comments at 1440 and at 390 with touch.

## Comments

- 2026-12-01: built on `brian/bot-asks` (tests first, then the fix): a new setting `pr.botAsk` holds the review ask and names the bot with @; `pr.askBot` posts it and the Fixer carries it; the bot's own check is the one its app or login posted; with `pr.botAsk` empty nothing changes. In review; not yet checked against real GitHub.
- 2026-12-01: correction to the bullet on tools: `pr.resolveBot` stays the narrow resolve it was (UPK-254): called by hand it posts the resolve comment once per head whatever the review ask says. Whether a resolve is due (third failure, rate limit) is decided by the watcher, which then calls it. Only the new `pr.askBot` applies the whole rule itself and posts nothing, with one line of why, when no ask is due.
- 2026-12-01: correction to the bullet "Asked again where nothing is due, a tool posts nothing and says why": it holds for the review ask (`pr.askBot`) only. `pr.resolveBot` keeps its words and behaviour from main in every set-up. A `pr.botAsk` value that names no bot, or more than one, with @ is refused where it is typed.
- 2026-12-01: not taken from the review, by the lead's ruling: a cancelled or optional red check stops the review ask, erring silent and saying why; a record or facts written by this build are refused by an older build, so both machines take one build; drafts are asked and resolved as on main.
- 2026-12-01: only the real GitHub can show whether the bot's first reply to an ask is an acknowledgement; if it is, it reads as answered and stops the retries. Its rate-limit notice must also fit 500 characters with the phrase on its first line to be read as one; a longer one reads as answered and nothing is resolved.
- 2026-12-01: not taken (review 13): `since` is this machine's clock compared with GitHub's comment times. A clock ahead of GitHub's makes replies to asks at a new head unreadable, so they count as answered: no retry and no resolve, silent. A clock behind GitHub's by more than the time between a push and Tend's first look at it can let an old head's rate-limit reply be read at the new head, and that can post the resolve. So the cost of a skew is not only one more ask.
- 2026-12-01: not taken (review 14): a Fixer's own comment that names the bot counts as an ask; left unanswered it stops Tend asking at that head. It can only make Tend ask less.
