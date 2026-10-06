# Phone CodeMirror focus typography

Root observed Simulator Safari focus autozoom when the code editor contenteditable received focus, without a file edit. Source uses text-meta12.5px on the CodeMirror root and fact11px on gutters, matching the suspected small-font condition.

This bounded change extends the existing screen/touch theme marker with a phone-only marker. The editor root uses the already imported text-base1rem token on phone; gutters inherit the same font for matching line metrics. The existing1.55 scroller line-height stays unchanged. A layout effect toggles classes on the existing EditorView and requests measurement; it does not replace editor state or remount the view. Desktop/tablet typography, code completion tooltip voices, unrelated forms, viewport/user zoom and public resource contracts are unchanged.

Existing FileEditor behavior plus a new preservation guard pass **61 tests**,601assertions. The guard verifies same editor/contentDOM, unchanged unsaved text and selection, and no extra load/save acrossphone/desktop changes. UI types pass; scoped whitespace and reverse-patch checks pass. This is not a failing-before behavioral defect test: the guard protects the stable-update contract of a small typography adjustment. No implementation-mirror CSS test was added.

Root must verify actual phone content/gutter computed size and focus behavior in the final Simulator host, with ordinary user zoom still available. Source inspection supports the hypothesis; these gates do not establish the native autozoom issue resolved. No runtime publication, CUA operation or build by this agent. The source patch and exact hashes are preserved beside this memo.
