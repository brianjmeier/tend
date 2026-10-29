#!/bin/sh
# Spike 7: a PreToolUse hook that answers deny at once.
cat > /dev/null
printf '%s\n' '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"spike 7 denies this"}}'
exit 0
