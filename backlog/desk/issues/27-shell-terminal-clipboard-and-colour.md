# DK-27 — Shell terminal copy, paste, and application colours

ID: DK-27
Status: ready-for-agent
Type: bug
Priority: P1 (proposed; Brian asked to review priorities before implementation)
Created: 2026-09-26
Blocked by: none
Spec: [The Worker desk](../spec.md)

## Problem

Brian reports that copy and paste do not work in Shells and that command-line
applications lose their own colours. The shared xterm surface in
`packages/renderer/src/platform/TerminalAttachmentPanel.tsx` sets Tend's fixed
16-colour ANSI map, paper/ink foreground and background, and a 4.5 minimum
contrast rewrite. It wires terminal input and zoom keys, but no explicit
clipboard behaviour. The exact clipboard failure still needs a live repro.

## Outcome

Shells feels like a good terminal: selection, copy, and paste work, and the
running CLI's ANSI and true-colour output remains recognisable in both light
and dark appearance. The same shared surface works when lent to a Worker desk.

## Acceptance criteria

- [ ] Reproduce and repair copy/paste on the installed Mac: keyboard and menu
  actions, selected output, multiline paste, and a remote shell. `Ctrl+C`
  remains an interrupt when there is no selection; copying selected output
  does not send an interrupt. Zellij mouse reporting must not make text
  impossible to select.
- [ ] Preserve application-supplied ANSI 16, 256, and true-colour sequences.
  Compare a colourful TUI and ordinary shell output against the same CLI in
  another terminal. Tend's surrounding chrome may follow the app theme; it
  must not silently remap the command's own semantic colours.
- [ ] Give the user a legible selection and cursor in both appearances without
  recolouring program output as a side effect. Check contrast for the terminal
  defaults and document any necessary accessibility setting.
- [ ] Prove paste reaches only the focused terminal, does not run twice, and
  handles a large paste with bounded input. Cover the shared terminal component
  and the Shells entry point with focused tests, then capture desktop evidence.

## Scope and evidence

The current Shells entry is `examples/contexts/brian/contexts/shells/tend.view.tsx`;
the shared renderer is `TerminalAttachmentPanel.tsx`. The 2026-09-26 installed
UI check confirmed Shells still exposes a terminal session, but did not open
its private scrollback. Clipboard and colour failures are Brian's report until
reproduced on a safe terminal fixture.

## Comments

2026-09-27 — `36eeb720b` landed the shared renderer slice after independent
review: xterm keeps native keyboard paste/newline/bracketed-paste behavior,
accepted onData/touch writes are serialized in bounded UTF-8 chunks and drain
before detach, selected Ctrl+C invokes xterm's native copy event, and Tend no
longer remaps ANSI foreground/background colors. Focused tests, types,
dependency checks and the complete UI shard (2,697 pass) are green. The
installed Mac/remote clipboard, Zellij selection, full color and contrast
comparison above remain required; this ticket is not closed.
