ID: AFTER-49
Status: done
Type: bug
Created: 2026-11-29
Project: upkeep
Spec: [After the first install](../spec.md)

# A model picked in the Models map applies when it is picked

**Why**: In Settings, Programs and accounts, Fallbacks, the Models map's "Change…" takes a model, but nothing changes until an effort is also pressed ("the model's own"). A person who picks a model and closes has changed nothing and is not told.

**What**: Picking a model applies it with the effort the rung had, or "the model's own" when the model does not have that effort. Or the sheet says in words that an effort is still to be chosen and cannot be closed as if done. Take the first unless the code shows a reason for the second.

**How it is proved**: A test picks a model alone and reads the map.

**Ref**: report `/Users/brianmeier/dev/tend-worktrees/night-forkreal-REPORT.md`, surprise 3, shot `pi-01-model-picker.png`.

## Comments
2026-11-29: filed from the first real fork on Pi and on Claude Code (the check of AFTER-03).
2026-11-29: built on brian/night-settle (the first way): a model pressed in a Models map card's Change… is written at once, with the effort the card had when the model offers it, else the model's own; the picker stays open on the model's levels, and a level pressed is written and closes it. The shared picker hands the model press to its caller (onModel); every other caller passes none, so the start sheet, the conversation and Models served… are unchanged.
2026-11-29: review fixes: a refused model press closes Change… so the refusal is seen on the map; an answer to an earlier press never lands over a later one's; a model that applied stays applied when its level is refused.
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.
