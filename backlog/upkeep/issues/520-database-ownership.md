# UPK-520 — A lease gives out only ports served by its own running stack

ID: UPK-520
Status: ready-for-agent
Type: bug
Created: 2026-12-13
Project: upkeep
Priority: P0

## Why

A cached ready answer and even a fresh ready letter named ports which were closed or belonged to another project. Losing the connection during a test also left the lease ready. Keeping a lease did not detect this.

## How it is proved

Before seeding, publishing or returning ready, match the live database and any required API to this project and these ports. Refuse an uncertain read, invalidate a known missing stack and let a fresh lease recover. Never seed a neighbour. Repeat with a kept lease. Revision 118 retracts only the third incident in 117, where a manually generated environment file used old ports. Remind the holder to refresh those files.

## Reports

Devbox, 37 filings. Last revision and report key prefix for each group

- 104 `bb69ba2abd64`
- 106 `12aeabc01dcd`
- 108 `eb5048bae867`
- 109 `bb5dc7f0e0af`
- 112 `84b65fe22278`
- 113 `ab02358891ff`
- 114 `4a3afa00aed1`
- 116 `7fbe8a1c43f9`
- 117 `a16a0b0647f7` × 2
- 118 `bb3e3f345dde`
- 122 `487eddc4d84b`
- 125 `a7d0a6932748` × 2
- 129 `308ce514d3a0`
- 131 `68d23d8e6f76` × 2
- 133 `12dd7ef3492e` × 2
- 134 `bd6b69bd7de3`
- 136 `e467c0b262c4`
- 138 `79848dd93c1d`
- 139 `690b02b2cfb6`
- 142 `3b56fdefc9c6`
- 144 `0f43046405b5`
- 145 `9612d62bfa75`
- 147 `eb8e3e1a0276`
- 148 `a38b388aa2d7`
- 149 `501f80b7045a`
- 151 `6ef46c198712`
- 152 `a1c5126fc3e3` × 2
- 154 `fa9f8b4365dd`
- 156 `7fc992572d6e` × 2
- 157 `b7a50e137269`
- 158 `441bb71fd5d7`

## Comments

13 December 2026, on `codex/upkeep-reports-dec13`. The driver checks the running project, service and host port before seeding, publishing a ready letter or returning the connection. A missing stack loses its address and frees capacity on the next watch. A new request can rebuild. An uncertain read preserves the volume. The ready letter warns about generated environment files. Verified with controlled Docker and Supabase answers, including a neighbouring database and a missing kept stack. The reports do not establish who removed every missing container.

Proof in `toolkits/databases/index.test.ts`.
