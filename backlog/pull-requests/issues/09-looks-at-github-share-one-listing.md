ID: PULL-9
Status: done
Landed: 516cbcecf1
Type: bug
Created: 2026-12-25
Project: pull-requests
Reports: 6466d170bea630190fdf8a5d10c50ccf5ef02cb0ed162a72b7f5b648773d46ed, a5af7194ffd3a0629f20141a659cfadc90c74119c56edf61acf2fae04b4025a6, 91457ce44c30e1b549d99f8bb15fbcbf77b734ad53e82376e976e0671c8af273, 8451937c75db22ff831252ce5b5d5b2e324a34bb6141a85969afd41bea8a941c, aeadc051ed968b72b7028fc0c16f514a683f781f574d4895561a462d1e928d03, e4db83d7518cbf1a5ff2e10f28a99c1639320ce76eb850e6b5e407a77f59fa95

# Tend's looks at GitHub share one listing, and a rest ends when GitHub says

**Why**: Each Fixer read its pull request in full every two minutes, also
drafts that nothing had touched for hours, and a sign-in's hourly allowance
ran out. Tend then rested longer than GitHub asked, because GitHub's real
answer is `RATE_LIMIT` and only `RATE_LIMITED` was known, and it mailed
every Tendy whose listener met the rest.

**What**:

- One listing for each sign-in and repository serves every look. A pull
  request is read in full only when it changed or its last full read is old.
- A rest ends at the reset the refused call names. The last part of the
  allowance is kept for what a person or a Tendy asks for.
- A rest that ends by itself wakes nobody.

**How to verify**:

- 26 quiet pull requests cost at most 138 points an hour.
- GitHub's exact answer to a spent allowance rests until its reset, and no
  write is given up for it.
