# Settings values after prepared source replacement

Prepared `stations.load` replacement retains the station's settings file but publishes empty cached values in `stations.list`. The renderer consequently presents schema defaults and blanks. Normal owner startup re-admits the file and restores the values. This is a daemon admission/metadata defect, discovered while verifying UI-01/IA-02; changing the form or overriding its read port would conceal it.

The owner fix must reuse ordinary schema admission and preserve the source-replacement receipt, authority, cancellation and invalid-configuration behavior. No workflow-specific mapping or new SDK operation is needed. This pass defers that owner work separately from the UI quick wins.
