# Remote recovery correction for alpha.74

Installing alpha.73 from merged main exposed a recovery mismatch on the daily remote: the normal adoption and custody checks accept its legitimate `phone-probe.mjs`, while the recovery generation allowlist rejected that same file. A retained alpha.71 start intent therefore could not settle before upgrading; Tend kept reconnecting. The remote service itself remained healthy, with its state and 68 session records preserved.

The correction admits the optional probe as an owned regular file with mode0600, one link, nonzero bounded size, and stable device/inode/owner/mode/link/size/mtime/ctime metadata. Recovery records presence or absence before cleanup and rechecks that identity at mutation boundaries. Active validation now precedes aborted-owner cleanup. Manifest normalization, permitted predecessor restoration, and abandoned-generation cleanup retain the existing start-intent and two-line manifest rules.

Behavior-first GNU fixtures exposed 13 failures in the initial 21-case run and a separate artifact-cleanup substitution failure. The final recovery file passes **35 tests, zero failures**, with **9 unchanged Linux-only skips on macOS**. It exercises valid active/previous/incoming probes, five-entry manifest completion, restoration, malformed metadata and unknown entries, plus deterministic replacement/appearance/disappearance races. The cached container runs offline with a read-only root and owned tmpfs; no provider or user state is used. Runtime ownership passes (210 modules). Astra's source review is clear.

A read-only prefix of the exact recovery program was also run against the preserved daily generation: alpha.73 returned exit1; the corrected source returned `recoverable-v1`, exit0. No live recovery, file removal, or probe relocation was used as a workaround.

Alpha.74 and mobile counter1116 distinguish the correction. Final merged-main build, installation, remote convergence and native station QA remain pending until their receipts are recorded. The complete alpha.73 source/build receipts and installed-rollout checkpoint remain historical evidence, not proof that the corrected runtime is installed.
