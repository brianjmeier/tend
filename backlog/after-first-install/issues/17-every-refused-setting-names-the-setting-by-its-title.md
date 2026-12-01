ID: AFTER-17
Status: done
Type: bug
Created: 2026-11-28
Project: upkeep
Spec: [After the first install](../spec.md)

# Every refused setting names the setting by its title

**Why**: Since `brian/night-words`, a refused value names its setting by the title its page shows, as a sentence ("The rules Safety judges every call by cannot take that value: rule 2 needs a pattern."). That sentence is built once, by `cannotTake` in `apps/daemon/src/settings/index.ts`, for every write that goes through `writeOne`. A few places still build their own "<id> cannot take that value: …", so the same kind of refusal reads by id in one place and by title in another, and one setting (roles.board) refuses under both names:
- `apps/daemon/src/settings/tend.ts`: roles.carry, roles.board (an unknown component) and models.ladders (a program not listed under Programs).
- `apps/daemon/src/compose.ts`: mcpProxy.servers.
- The fake in `packages/tend/src/testing/garden.ts` (roles.carry, roles.board, and a field's refusal), which the contract tests compare the daemon against (`packages/tend/src/testing/contract.ts`).

**What**: Every refused setting, wherever it is refused, says "<the setting's title> cannot take that value: <why>." with a full stop, and the id only where the setting has no title.

**How**: Export one builder of the sentence from the settings module (today's `cannotTake`, taking the setting's id and its declaration) and call it from each place above instead of the template string; the fake calls the same builder, so the contract tests keep comparing like with like. No refusal changes when it is raised or why.

**How it is proved**: A test per place that writes a refused value (roles.carry, roles.board's unknown component, models.ladders' unlisted program, mcpProxy.servers) and reads the setting's title in the refusal; the contract test agreeing for the fake and the daemon; and no "<id> cannot take that value" left outside tests.

**Ref**: `/Users/brianmeier/dev/tend-worktrees/night-words-VERDICTS.md` (the note on `apps/daemon/src/settings/tend.ts:251,255,260`); `/Users/brianmeier/dev/tend-worktrees/night-words-REPORT.md` (item 2, "Still naming the id").

## Comments

- 2026-11-28: cannotTake moved to packages/tend/src/declare.ts; roles.carry, roles.board, models.ladders, mcpProxy.servers and the fake's own refusals call it, so each refusal names the setting by its title, with a full stop (brian/night-smalls).
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.
