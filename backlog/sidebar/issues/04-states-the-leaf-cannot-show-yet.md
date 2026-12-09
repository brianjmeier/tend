ID: SIDE-04
Status: needs-triage
Type: improvement
Created: 2026-12-09
Project: sidebar
Spec: [The sidebar](../spec.md)
Blocked by: SIDE-02

# What the leaf cannot say yet

**Why**: SIDE-01 gives the leaf four looks: waits, working, not moving, resting. Some states fall between them, and each was left out on purpose so the leaf never disagrees with the T key.

**What**:

- **Stopped by a restart** (`stoppedByDaemon`): revived on its own since MACH-04. It stays stopped only when its revival is refused, and then it calls on him with the reason (ruled in SIDE-02, 9 Dec), or when Automations is off in its garden, and then it stays still and quiet.
- **Home choosing** (a need without an ask, `needsUnder`): not a waits look, since T does not reach it. Same ruling.
- **A run left in the background after the turn ended**: reads as resting until GDN-03 lands; then it breezes like work.
- **Home keeps its house**: Home has no sprout, so it never sways. Whether Home becomes a sprout is a brand question (the T key is the wordmark's sprout).
- **Cost in the real window**: the breeze is two compositor-only rotations per working row and pauses when the floating sidebar slides out. Not yet measured in WKWebView: a timeline with twenty working rows, and Energy Impact with the window in the background.
- **A setting to hold the leaves still** for people who want no motion without asking the whole system for reduced motion: not built; reduced motion already holds a still lean.

**How it is proved**: each line closes with its own test or measurement, or is struck with the reason.
