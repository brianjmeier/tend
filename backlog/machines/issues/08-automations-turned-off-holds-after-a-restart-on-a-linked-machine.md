ID: LINK-8
Status: done
Landed: 19b443678
Type: bug
Created: 2026-12-23
Project: machines

# Automations turned off at Home holds on a linked machine that restarts

**Why**: A linked machine decides once, as it starts, whether a turn cut by the
restart goes on, from the last choice of Home's it kept. If Automations were
turned off right before the restart or while the link was down, the turn goes
on all the same.

**What**: The machine waits until it has read Home's choice over the link it has
now, then decides. If Home cannot be reached for a minute, it goes by the last
choice it heard, so work on a machine left alone does not stop for good.

**How to verify**: turn Automations off with the link down, restart the linked machine,
bring the link back within the minute: the cut turn stays stopped.
