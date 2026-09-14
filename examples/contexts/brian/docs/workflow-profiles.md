# Work workflow dependencies

Workers, Pull Requests, and Shells consume one immutable Work dependency
bundle from `lib/workflow-profile.ts`. It owns the devbox machine, model route
validation, managed repository catalog, context IDs, and state namespaces.

`createWorkflowProfile()` constructs that bundle. Context entries call it
directly; there is no profile selection file, configuration key, application
receipt, or Profile context. Existing Work behavior and capabilities remain
the defaults.
