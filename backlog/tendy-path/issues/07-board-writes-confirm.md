ID: TP-07
Status: needs-triage
Type: bug
Created: 2026-10-23
Spec: [Tendy wears scarves, evidence of 2026-10-22](https://claude.ai/artifact/7hEnngQsEPRGB1uY6MMXGc)

# A board write answers with what it wrote, one shape can be read back, and nothing is cut at 8 KB silently

**Why**: The status board's first page shipped cut off mid-section: the `read` tool returned 8,117 of 12,136 bytes with no error, `board_patch` answered `{}`, and `board_read` of the one page was clipped at the tool-result cap, so the page could not be verified from the read path at all.

**What**: `board_patch` returns the shapes it wrote with their sizes and a hash. `board_read` takes a shape id and returns that one shape. A read that truncates says so in the result, never silently.

**How**: Three small changes in the board tools; the hash is of the shape's serialized fields. The `read` truncation is a Pi tool concern: at least surface the cut (bytes read of bytes total) in the result.

**Ref**: `status-board-log.md` entries 18:56 ("the read tool truncates at 8 KB") and 19:16 ("a page cannot be read back to verify it")

**Now**: Fix the three tools.

**Toward Tendy**: Locked components filled from state (Q7, Q9) assume a board write is reliable; a sprout's tile on Tendy's board cannot be half a page.

## Comments
