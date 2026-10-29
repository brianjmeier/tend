#!/bin/sh
# Spike 7: a PreToolUse hook that never answers in time (sleeps past its timeout).
cat > /dev/null
sleep 30
exit 0
