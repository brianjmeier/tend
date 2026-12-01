ID: AFTER-176
Status: in-review
Type: bug
Created: 2026-12-01
Project: upkeep
Spec: [After the first install](../spec.md)

# Tend asks for no GitHub token: the machine's own sign-in is used

**Why**: 1 Dec (FD-R348), installed 0.1.25. A Fixer on the far machine was told twice in seven minutes that its listeners failed because "github.token is not given yet", its pull request tools failed, its board's list stayed empty and it asked the person for a token, while `gh` on that machine was signed in. A secret is kept only where Home runs, so a far machine could not have read one. His words: "we should not need to set a github token, if a machine has git access then we are good using that. Don't over complicate it", then "we should even remove that because it means we are coupling to github, people could use other remotes".

**What**: Settings asks for no token and names no GitHub. The toolkit that talks to GitHub takes its access from the machine it runs on; a machine with no sign-in gets one refusal that says to sign in there. A token is held in memory only, never kept by Tend and never sent over the link.

**How**: Lane `brian/forge-access`. The secret's declaration goes and a kept one is removed once. The client asks the machine through an injected interface: `gh` first, then git's own credential helper, asked again once when refused. Nothing in the daemon or the app names GitHub today, only the two toolkits and three role texts; the lane writes what a second forge would take and builds none of it. It also reports where a listener that fails for a reason only the person can mend is mailed to the Tendy each time.

## Comments

- 2026-12-01: built on brian/forge-access: GitHub is read with the machine's own sign-in (gh, then git's credential helper, each ended after five seconds, asked again once after a 401, a stale gh token falls to git's); Settings has no GitHub row; a kept github.token is removed at the next start and a failed removal is reported.

## Left

- `RETIRED_SECRETS` in `apps/daemon/src/settings/index.ts` names `github.token`; drop it once every install has started on this build.
