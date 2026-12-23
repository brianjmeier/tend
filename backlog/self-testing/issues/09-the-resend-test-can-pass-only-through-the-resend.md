ID: QA-9
Status: done
Landed: 1c12cf6a3
Type: task
Created: 2026-12-23
Project: self-testing

# The resend test can pass only through the resend

**Why**: The test that a result goes out again after a restart lets the disk answer
before Home has stopped, so a result that lands right then would pass without
the resend. Nobody has seen that happen; the test allows it.

**What**: The disk answers only once Home has stopped.

**How to verify**: with the resend taken out the test fails every time, and with it the test
passes every time, on a Mac and on Linux.
