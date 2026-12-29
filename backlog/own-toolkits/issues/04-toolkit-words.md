ID: OWN-4
Status: backlog
Landed:
Type: feature
Created: 2026-12-29
Project: own-toolkits

# Let toolkits declare their own words

`toolkits/garden/words.ts` holds even the shipped toolkits’ terms. When a
person’s toolkit needs its own entries, let `defineToolkit` supply them to
`garden.about` and the reference build.

Verify that loading and removing a toolkit adds and removes its definitions,
that duplicate names are reported and that existing lookups still work.
