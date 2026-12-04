ID: FRAME-41
Status: needs-triage
Status was: todo
Type: bug
Created: 2026-11-30
Project: kit-frame
Spec: [The app drawn from the kit](../spec.md)

# A long model name fits the composer's press on a phone

**Why**: Found by the look by eye of the sign-in join, 30 Nov: at 380 px a model whose name is long and has no short form (the sample was a 43-letter name in six hyphenated parts) is shown whole, as ruled, but breaks at its hyphens into five lines, and the press grows to 90 px tall and pushes the composer's row out of shape.

**What**: The composer's model press stays one row tall at every width. The whole name is still read somewhere a person looks without a hover: the press shows as much as fits on one line by a rule that never cuts mid-word and never ends in dots, and the picker it opens shows the name whole. Bring the options with shots before building, since "every action states its whole message, never cut" is his ruling.

**How it is proved**: The kit's composer sample with that name, measured headless at 380 and 1440 px, light and dark: the press is one row tall, and the name is whole in the picker.

**Ref**: FD-R278; `sign-in-JOIN-REPORT.md` line 126.

## Comments
