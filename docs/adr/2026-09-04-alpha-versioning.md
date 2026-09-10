# Alpha version reset and exact build selection

Status: accepted, 2026-09-04. Amended 2026-09-10 by CS-04 (see the note at
the end).

Tend's public version starts over at `0.0.1-alpha.1` after development build
`0.1.96`. Public SemVer identifies the release; it is not a preference ordering
for daemon selection and is independent of data-schema/protocol versions.

The installed desktop app remains authoritative for the exact daemon build
and carried remote artifact. Existing local supervision and remote provisioning
replace a mismatched identity in either version direction. Remote artifact
verification, ownership fencing, guarded cutover and rollback remain intact.
There is no new force flag or "highest version wins" rule. Regression coverage
must prove the lower alpha target is selected and failed replacement rolls back.

Android/iOS require platform-compatible version metadata. Their marketing
version is `0.0.1`, while Android `versionCode` and iOS `CFBundleVersion` advance
to `1097` independently of public SemVer. Future packages, including packages
of older source, advance these counters and retain their signing identity.

The daemon build identity, Cargo version and base desktop Tauri version remain
the full alpha version. Data formats and protocol revisions are unchanged by
this numbering reset. This does not promise arbitrary historical schema
compatibility: restoring older software may also require its matching backed-up
state. The README documents installation and version maintenance.

## Amendment, 2026-09-10 (CS-04)

"Replace a mismatched identity in either version direction" produced the
version-skew bug the core stability audit found: two desktops on different
builds sharing one machine redeployed it at each other, and an older bundle
ended up reading newer state. Builds now compare by SemVer precedence
(`packages/protocol/src/build-version.ts`). An older remote is still upgraded;
a newer remote is joined as it stands and never silently downgraded; the
downgrade is an explicit per-machine choice written to
`<state directory>/machines/<machine id>/downgrade`. The regression proof
this decision asked for — the lower alpha target is selected and a failed
replacement rolls back — still runs, under that explicit choice. The state
document additionally records the build that last wrote it and refuses an
older writer. Exact identity, ownership fencing, artifact verification and
cutover rollback are unchanged.
