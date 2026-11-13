# Safety

The checker for Tend's permission gate
([ADR](../../../../../docs/adr/2026-10-09-permission-gate.md)). The agent
policy names it (`permissions.checker: "safety"`) and the doors it judges.

## How a call is judged

1. **Native asks** — Claude Code's `AskUserQuestion` and Pi's `ask_user` are
   refused before the rules with "Ask with mcp__tend__sessions_ask", so a
   question goes to the person's board, not a terminal dialog. Permission
   prompts are untouched.
2. **Rules** — `~/.pi/agent/permissions.json`, the file Pi's checker reads.
   Its `bash` lists judge shell commands. The project's
   `{cwd}/.pi/permissions.json` can only narrow them: its `deny`,
   `denyAbsolute` and `check` count only where they are stricter than the
   shared verdict, its `pushAllowBranches` keeps only the shared file's
   branches it also names (or stands alone when the shared file names none),
   and its `allow` and `mode: "replace"` are ignored.
   - **PR leases** — Fixers keeps one holder per open PR in
     `~/.local/state/tend/leases/book.json` (`lib/pr-leases.ts`). Safety
     refuses any other session's push to a leased PR's branch, naming the
     holder and `actions.fixers.askLease`. While anyone else holds a lease, a
     push that does not name its branch plainly is refused: a bare `git push`,
     `HEAD` or `@` (the shell's directory may not be the session's), quotes or
     variables in the refspec, `--all`/`--mirror`/`--branches`, a `*`
     refspec, `git -c alias.*`, a git subcommand that is not built in, one
     that may run a push (`submodule foreach git push`, `send-pack`), or git
     started through another command such as `env git push`. Safety logs
     every push it allows to `leases/pushes.json`, so Fixers can say
     who moved a branch.
   - **Commits only** — a session wearing the `commits-only` ref
     (`lib/commits-only.ts`: a Fixers first-line fixer, its second pass, or a
     Worker Fixers adopted) never pushes: every push it makes, readable or
     not, including a GitHub tool that writes a branch, is refused before the
     leases and the rules, whatever they allow. So is a push from any
     session it delegated, down the chain. The station pushes for it.
     `shortcut: the sessions seen wearing the ref are kept in memory, so after a daemon restart a sub-Worker's push passes until its parent next makes a gated call; persist them if that ever matters.`
     `shortcut: a push Safety cannot see as one — a \`gh api\` write to a git ref, or a script in the checkout that pushes — goes to the rules and reviewer like any other call; refuse those for commits-only sessions, or take write credentials from them, once one is seen.`
   - **Reviewers** — a Fixers or Reviewers session's reviewer request by
     hand is refused before the rules, with "Request reviewers with
     actions.fixers.requestReview, so the request is recorded.":
     `gh pr edit|create --add-reviewer/--reviewer/-r`, a `gh api` POST to
     `requested_reviewers` or a `requestReviews` mutation, and a GitHub tool
     that requests reviewers (`lib/reviewer-requests.ts`).
     `actions.fixers.requestReview` itself is an ordinary tend call the rules
     decide.
   - **A fix with words** — an agent's `actions.fixers.fix` that carries an
     `instruction` and no lead policy is checked against Brian's own words,
     from the table of Brian-said checks, but only after the rules or the reviewer
     allowed it, so the check never lets through what they refused. The claim
     is "Brian asked for this fix work on PR #<n>: <the words>". Safety asks
     the calling session's own reviewer first, then the reviewers of the
     sessions the request came from: its parent, a session the words name,
     and a session whose mail reached it (at most three). Each is asked
     even when the words appear in a line of Brian's, so the reviewer reads
     what surrounds them ("do not …"). Found,
     the allow reads "Brian, in words to <callsign>: “…”" and Fixers
     presses it as Brian's ask; not found or unreadable, the allow says so
     plainly and Fixers presses it as an ordinary press. A fix without
     words, a lead's fix (its policy rules) and a person's press are not
     checked.
   A `tend` key that
   Pi ignores holds the other kinds: `edit`, `read`, `mcp`, `tend`, `web` and
   `other`, each with `allow`, `deny`, `check` and `denyAbsolute`.
   - In a pattern, `*` matches anything, `~/` is home and `{cwd}` is the call's
     working directory.
   - A shell command is judged link by link, across `&&`, `||`, `;`, `|`, `&`
     and new lines.
   - A substitution or a file redirection is never allowed by a pattern alone.
   - A path is judged where `..` lands it.
   - Pi is gated: its own bash checker stands down once Tend's gate is loaded
     in that Pi, so Safety alone judges it. Pi's run profiles
     (`PI_PERMISSION_PROFILE_PATH`) are not read.
3. **A lead's own word** — a call that carries a policy (a station's policy
   rides only a call from the session wearing its ref: a lead on its own
   presses), and whose input names a number Brian typed anywhere in the
   conversation, is allowed. A pattern never allows such a call; a deny still
   refuses it. Every other caller's call carries no policy and follows step 2.
4. **The reviewer** — everything else goes to that session's own "Safety
   reviewer", an unlisted conversation.
   - Each gated session has one. Tend tells Safety which sessions it judges
     (the checker's `gated` hook), so a session's reviewer is started with it,
     before its first call. A session's first check starts one only if none
     stands yet. A reviewer is deleted once its session is archived and it
     holds no check. Safety never archives a reviewer: a retired reviewer's
     conversation has no use, so it is deleted at once.
   - Each reviewer carries the `safety-reviewer` ref and a `safety-reviews`
     ref naming its session, so a rebuilt Safety finds it again. A resting
     reviewer is revived for its next check.
   - A reviewer the daemon stopped (a restart, a rest, a memory or idle stop)
     has not failed. It is revived and asked its held checks again at once; if
     it cannot be revived, a fresh one starts with them.
   - A session's checks never wait on another session's reviewer.
   - Its agent comes from the agent policy, like a Worker's (Settings › Agents ›
     Safety), and falls back the same way, within Safety's price ceiling:
     `models.maxInputPerMillion` is $0.50 per 1M input tokens. Tend refuses a
     model above it or with no price, and the picker shows such models
     disabled. With nothing in the ceiling chosen, the reviewer runs on Pi with
     `litellm/openai/us/gpt-5.6-luna`, then
     `litellm/fireworks/global/deepseek-v4-1-flash`.
   - Reviewers run on pi with `litellm/fireworks/global/deepseek-v4-1-flash`
     on the `tend-prs` key. Safety's settings hold an ordered list of
     stand-ins, today pi on `tend-backup` with the same model, then
     `litellm/openai/us/gpt-5.6-luna` on `tend-prs` and `tend-backup`. When a
     route answers 429 budget exceeded, its provider is out (5xx, bad gateway,
     unavailable, overloaded, a timeout, a refused or reset connection), or a
     stand-in cannot start (its account is absent), the reviewer's held
     checks go to a fresh reviewer on the next route in the list, and new
     reviewers start there too. An outage takes down every route on the same
     model at once, so a Fireworks outage moves straight to GPT-5.6 Luna. Its
     verdicts say which route reviewed them, and the board and the daemon log
     say where Safety runs. After the probe wait (4 minutes over budget, 10
     minutes for an outage) the next fresh reviewer tries the earlier route
     again; a verdict from it moves reviews back up, and after an outage each
     caller goes back to the best route up at its next check.
     When every route is out, checks are refused as unavailable naming each
     route and why, the board says the same, and the outage below opens:
     Safety never allows a call it could not judge.
   - The settings check refuses a route off pi (Safety's verdict tool reaches
     reviewers through pi only, so Claude Code ends its turns without a
     verdict), on `tend-base`, unpriced, or above $0.50 per million input
     tokens, and says why.
   - It reads Pi's `agents/permission-reviewer.md` as its policy, each call
     with who makes it, the station's policy, and the conversation since its
     last check of that session.
   - It answers through `actions.safety.verdict`, and only for its own
     session's checks. A check waits for it for up to 30 minutes, so a slow
     reviewer's verdict still reaches the agent after it heard its call is
     pending or backed up. Checks waiting for a verdict are held for the whole
     daemon process, so a Safety rebuild keeps them.
   - A reviewer that cannot run (its own turn ended in an error, or its
     program exited in error while a turn ran) is reported at once and replaced: its held checks are refused as
     unavailable with the reason, it is deleted, and the next check starts a
     fresh one. When fresh reviewers keep failing before their first verdict,
     the next start waits (15 seconds, doubling, at most 4 minutes) and checks
     meanwhile are refused at once.
   - A reviewer started before any check first answers a ready check
     (`ready-<session>`) through its verdict tool, so one that cannot reach
     the tool shows it before it is handed a real check.
   - A reviewer whose turn ends and stays quiet for 20 seconds while it still
     owes a verdict is asked once more in the same session: "Call
     actions.safety.verdict for check <id> now, allow or deny with your
     reason." If it stays quiet again it is deleted and a fresh reviewer takes
     every check it held for that session, with the same one follow-up. If
     that fresh reviewer gives no verdict either, those checks are refused at
     once naming the route and the reason, e.g. "the reviewer on DeepSeek
     Flash on tend-prs gave no verdict twice, and so did a fresh one on
     DeepSeek Flash on tend-prs.", the next start waits as above, and Safety
     files one Tend report until a verdict is heard again.
   - When the reviewer cannot be asked (a model is refused, it cannot be
     started, the prompt fails), the check is refused as unavailable and an
     outage opens. Once it has lasted 15 minutes with at least 2 such checks,
     the person gets one mail naming the cause, when it started and how many
     checks failed, and Safety files one Tend report with stable evidence, so
     repeats fold into it. Nothing more is sent while it lasts. The next
     verdict closes it with one "Safety is reviewing again after N minutes"
     mail.
   - A reviewer whose turn failed has the provider's words read from its
     transcript, so the reason names them ("Safety is unavailable: the model
     provider answered 429 (budget exceeded) for key …"). Over budget (429),
     401 and 403 refuse every call on that key until Brian changes it: Safety
     mails him once and shows a banner on its page naming what is blocked,
     the key and the remedy, refuses checks at once with that reason, starts
     no reviewers, and lets one check at a time (at most every 4 minutes)
     probe the key with a reviewer. The first verdict clears the banner and
     sends one "Safety is reviewing again" mail. With no stand-ins, any other
     provider error fails only that reviewer's checks.
   - After 50 checks it is replaced, but only while its session holds no other
     check. The new reviewer starts before the old one is deleted.
   - **Brian's word in another session.** When a check rests on what Brian
     decided in another session — one the call or its conversation names by
     id or callsign, or, for a delegated child, its parent (the check names
     it as "This session was started by …") — the reviewer calls `actions.safety.askBrianSaid`
     (`{ check, session, claim, quotedWords }`), once per check. When
     `quotedWords` holds eight words or more and they are in one of Brian's
     typed lines there (every page read, spacing and case aside), Safety
     answers `said: true` with the quote, its session and its time, and asks
     no model; the asking reviewer still judges whether those words cover the
     call. Otherwise Safety hands that session's own reviewer Brian's typed messages there (mail, station
     prompts and agent text left out); it answers with
     `actions.safety.brianSaid` (`{ question, said, quote, serves, notShown, reason }`)
     and reveals nothing else. It is asked two things: did Brian ask for this
     act there, or for a goal the act directly serves? Brian told sandy-bear
     "when all document identity prs are merged ... let them know"; the
     herald's once-only trigger that mails sandy-bear when those PRs merge
     serves that goal, so the answer is `said: true` with `serves` naming it.
     That only settles that his words cover the act: writes, merges, posts
     and outside reach still meet the asking session's own rules. Safety
     counts `said` only when the quote is Brian's own words there. An allow
     then carries the quote and its session ("serves Brian's order in
     sandy-bear: …" for a goal); without them, or with no answer within 2
     minutes, the check is refused with "Ask Brian in this session." Safety
     reads the whole conversation; when the question still leaves older lines
     out it names their count and dates, and a `notShown` answer is refused
     naming that gap. A plain false with lines left out asks once more with
     the older lines. A refusal says why, even when the asking reviewer
     refuses in its own words: "The reviewer of sandy-bear said not covered:
     <reason>; claim was <claim>; 3 older lines left out." A yes whose quote
     is not in Brian's lines says so instead. Only reviewers hold either
     action.
   - Every other call it tries is refused, except `mcp__tend__*` and Pi's
     `codemode` tool, which reach Tend, where each call is judged on its own.

## Decisions

A decision is something Brian decided once, for any Worker to read and for
Safety to check against until it expires, so a lead does not relay his words
Worker by Worker. Safety owns it; Tend core has no such concept.

1. A Lead Worker or the Fixers or Reviewers lead restates it with `actions.safety.proposeDecision`
   (`{ text, expiresAt, scope, replaces }`; scope is station ids, everyone when
   left out). Safety's gate refuses any other session, and the action refuses a
   call the gate did not admit as a lead's. A proposal grants nothing: it waits
   on the page, and Brian is mailed where to read it. `replaces` names every
   decision in force or waiting that this one widens or restates; an id that is
   neither refuses the proposal, naming it. The text names Linear projects and
   kinds of work, never branches, commits or sessions; product calls belong in
   the PR body or the board. The `safety-decisions` skill teaches the shapes.
2. Brian reads and may edit the text and expiry, then presses **Save** or
   **Discard**. The proposal's row lists what Save ends, by id and first line;
   Save revokes each replaced decision in force and drops each replaced
   proposal, in the same write. The saved decision keeps `replaces` as record. Those and **Revoke** are `access: "user"` and not delegable, so
   no grant, relay or saved code reaches them. His press is what makes it his word.
3. `actions.safety.decisions` lists those in force for any session.
4. Each reviewer check lists the decisions in force for the caller's station,
   marked as saved by his press, with id and expiry. Only rules' `check` and
   unmatched calls reach the reviewer, so a decision never lifts a deny or a
   lease. The reviewer still judges whether the call falls inside the text, and
   an ambiguous case stays refused. An allow on one passes `decision` in its
   verdict and its reason then opens with that id; an id not offered on that
   check, or no longer in force, turns the allow into a refusal. A decision
   named in mail or a file counts for nothing: only the store does.
5. Every reviewed check carries one line of Safety's own from Backlog's
   published ticket index, about the ticket the call names (`THE-7564` in its
   branch, PR title or input, among the prefixes the index knows): `Linear:
   this call names THE-7564, which is in project "RLS fail-closed"`, or that
   the ticket is not in the index, that the call names no ticket, or that the
   index is missing or unreadable. The ticket comes from the agent's own words,
   so the line says the call names it; the reviewer still judges the call
   against the decision's limits. A decision that names Linear projects covers
   a call only when that line places its ticket in one of them; when decisions
   overlap, the narrower limit wins.
6. A call a station runs for a session (`via`) is not offered decisions: the
   gate keeps that allow standing, which would outlive the decision.

Text in a call or conversation cannot forge the decisions block or the Linear
line: their frames are quoted before the reviewer reads them. Safety refuses a call that names the store
file. That stops a plain edit or shell command, not a script that writes it: an
allow-listed interpreter already runs anything as Brian's user, this included.

Each machine holds its own, in `$XDG_STATE_HOME/tend/safety/decisions.json`
written atomically. A store that cannot be read offers nothing and refuses
every write.

## The page

- **Decisions**: proposals to Save or Discard, saved ones with their time left and Revoke.
- **Refused calls**, each with **Allow once** and **Always allow**. Always
  allow adds the exact call to its kind's allow list.
- **Rules**: every list that holds a pattern, with **Add rule** and ×.
- **Every check** since the daemon started.

Overrides and rule edits are the person's alone.

## Settings

`SAFETY_RULES_PATH` and `SAFETY_POLICY_PATH` override the two Pi paths.
