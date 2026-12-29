ID: OWN-2
Status: backlog
Landed:
Type: task
Created: 2026-12-29
Project: own-toolkits

# Bound the memory used for listener output

`ownCommand` and `ownFetch` in `packages/tend/src/own-acts.ts` cut large
responses only after the full process output or HTTP body arrives. When a
listener can return enough data to strain memory, stream both sources. Keep
the first and last portions, total byte count and the same truncation notice.

Verify with large chunked output, including a split multibyte character.
Memory should stay bounded, and cancellation must still stop the work.
