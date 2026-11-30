ID: AFTER-85
Status: in-progress
Type: bug
Created: 2026-11-29
Project: upkeep
Spec: [After the first install](../spec.md)

# The phone says "the computer", never "the Mac"

**Why**: A phone can be paired with a machine that is not a Mac. The scripted page's sentence already says "the computer" (FD-R176); the older phone sentences still say "the Mac". Brian picked, 29 Nov: "'the computer' everywhere".

**What**: Every sentence the phone shows that names the paired machine says "the computer". One test finds any that says "the Mac".

**How it is proved**: A test over the phone's words; a look in the simulator.

**Ref**: FD-R176, FD-R190.

## Comments
2026-11-29: ruled with the ask tool. Waits for a free builder; built with AFTER-84.
2026-11-29: started on `brian/night-machines19` from main.
2026-11-29: built and reviewed on `brian/night-machines19`; a fix round is running (FD-R200).
