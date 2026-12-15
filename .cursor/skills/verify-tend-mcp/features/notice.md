# Duplicate warning

## Sub-features

Independent consent, keeping both connections and rejecting stale answers.

## How to get to it (user POV)

A program on the machine already connects to the host being added to Tend. The board offers **Use Tend only** and **Keep both**.

## Driving it with Bun

The daemon cases in `bun run test:mcp` read the notice, answer it and inspect the next launch. Only an affirmative answer to a current notice may add the machine setting.

## Gotchas

Aliases can differ. A name alone does not identify a host. A warning must reveal no query string, tokens or headers.
