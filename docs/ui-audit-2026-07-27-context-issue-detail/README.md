# The sentence that says which property — captures for sign-off

Task 24. Harness: `visual.html?state=error` and `…-dark`, viewport 2160×1350
(captures are scaled). The `error` fixture's PR Babysitters context now carries
a failure detail, so the two-voice layout is what gets reviewed rather than
described.

| | Light | Dark |
|---|---|---|
| A failing context, with the failure's own sentence under Tend's | `01` | `02` |

## What the captures show

- **Two sentences, and only one of them is Tend's.** `Context update needs
  attention` and `The latest context update could not be loaded…` are Tend
  speaking on its own authority, keyed by the issue's code — unchanged, and
  still what the chrome is driven by. Underneath, smaller and dimmer,
  `commands[0].id is missing` is a **quotation**: it came out of the failure the
  context's own source produced. The size and colour step down deliberately, so
  the eye reads Tend first and the quotation second.
- **The detail is optional and the region does not depend on it.** A context
  that fails with nothing quotable renders exactly as it did before this change
  — same heading, same sentence, same two buttons, no empty row. The second
  App test pins that.
- **It wraps rather than truncating.** The property name is usually at the end
  of the sentence (`commands[0].id is missing`), and a clipped one is worth
  nothing. `overflow-wrap: anywhere` keeps a long path inside the region instead
  of pushing `Retry`/`Open source` around.
- **Nothing else moved.** Region geometry, the accent rule down the left edge,
  the session cards, the buttons and the other two contexts are identical to the
  `error` state before this change; the only new pixels are the quoted line.

## What is not shown here

The detail is bounded at 240 characters, single-line, and rejected outright by
the canvas-stream decoder if it arrives with a control character or untrimmed —
those are protocol violations, not rendering states, so there is nothing to
capture. `ui/src/issue-copy.test.ts` covers them.
