ID: QA-2
Status: backlog
Landed:
Type: task
Created: 2026-12-23
Project: self-testing

# The journeys people walk most run by themselves

**Why**: One journey covers first run. Chats, asks and starting a Tendy are used every day.

**What**: Add these from the QA plan, one commit each: send while it works, daemon restarts, answer an ask after a restart, a Tendy draws, start a Tendy, change a setting and reopen. Each ends within 45 seconds.

**How to verify**: Each passes ten times in a row on a busy Mac. Break what it covers, and it fails at the right step.

Design: [Tend tests and improves Tend](../../../docs/design/tend-tests-itself.md)
