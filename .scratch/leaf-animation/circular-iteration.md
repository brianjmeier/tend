# Circular eddy iteration

Brian likes the traveling graphic leaf basics and explicitly requested a subagent
reimagination. His follow-up favors circular motion suited to app placement.
Subagent `/root/reimagine_leaf` proposed a bounded circular eddy; parent authored
the new scene through Blender computer use. Subagent performed no UI/file writes.

Baseline retained as `accepted-basics.blend` and `accepted-basics.mp4` here.
New scene `UX-10 Circular Eddy - compact` is a full copy in the main study file;
the previous traveling and sprig scenes remain. Current compact export now uses
the circular iteration, 640-square, 24 fps, nine seconds.

The existing logo geometry stays monochrome and mostly front-facing. Its center
circulates while its body rocks independently. Radius .20 units for a roughly
two-unit glyph and a 2.95-unit camera retain a much larger glyph-to-box ratio than
the wide first study. This is a compact-footprint proposal, not yet proof of all
14/20/30/44px application placements.

For frame f, t=(f-1)/216 and q=2πt:

- theta=5π/4+q+.35 sin(q)
- radius=.20(1+.06 sin(2theta+.7))
- x=radius cos(theta), y=.95 radius sin(theta)
- roll=12 sin(theta+.5)+4 sin(2theta-1) degrees
- pitch=4 sin(theta-.9), yaw=7 sin(theta+.4) degrees
- blade bend=3 exp(6(cos(2π(t-.25))-1)) sin(16π(t-.25)) degrees

These periodic functions were sampled into native Blender keys with linear
interpolation. Render frames 1–216; 217 is the repeated boundary pose. No new
runtime animation engine or dependency. The analytic endpoint match is not a
substitute for playback/seam QA.

Coordinator relayed Brian's approval of QuickTime verification and his own
check of the preceding video. His check does not imply final acceptance of this
new iteration or actual-device/size/seam verification.
