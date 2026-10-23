ID: TP-05
Status: needs-triage
Type: task
Created: 2026-10-23
Spec: [Tendy wears scarves, evidence of 2026-10-22](https://claude.ai/artifact/7hEnngQsEPRGB1uY6MMXGc)

# A session told to watch other sessions can read them

**Why**: The status board was briefed to read five Workers' transcripts and was refused three of them ("not your peer") because transcript reads are allowed by shared Linear ref. It fell back to reading session files on disk, which later froze when the Workers changed program.

**What**: `delegate` can grant a session read access to named sessions (or a folder of sessions); `sessions_transcript` honours the grant. The grant is visible on the roster and revoked when the watcher is archived.

**How**: A `reads` list on the delegate request recorded as a grant, checked where the peer rule is checked today. Read only; no mail reach comes with it.

**Ref**: `status-board-log.md` entry 18:45 ("sessions_transcript reads only a peer that shares a ref"); MR-01

**Now**: A grant on delegate; the peer check reads it.

**Toward Tendy**: Tendy reads every sprout by construction; the grant is what makes a read-only watcher a thing a scarf can start today.

## Comments
