# CodeMirror phone font lifecycle correction

Actual native/IAB focus revealed that manually added theme classes disappeared when CodeMirror reconciled its root DOM attributes. The phone marker and touch marker were removed, so text fell back to12.5px and focus zoom returned. A new test reproduced marker loss after focus/transaction before the fix.

The markers now belong to a supported EditorView.editorAttributes facet inside a Compartment, installed in every new editor state and reconfigured when phone/touch changes. No manual class mutation remains. CodeMirror therefore preserves its own and authored classes when focus/selection/state attributes change. The existing view, contentDOM, document and selection are retained; no resource read/save is added.

62 editor tests pass,611assertions; UI types pass; scoped whitespace/reverse-patch checks pass. The regression checks real focus, selection dispatch and independent attribute reconfiguration. Root owns fresh runtime/native repeated-focus proof. Earlier CM manual-class builds and screenshots are historical and cannot establish current native success. No build/publication/CUA operation occurred in this corrective slice. Tendy implementation is paused until the correction is handed off; only the initial standalone files exist, with no browser-ready claim yet.
