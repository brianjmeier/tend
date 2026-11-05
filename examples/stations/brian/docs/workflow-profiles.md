# Work workflow dependencies

Workers, Fixers, Reviewers, and Shells consume one immutable Work dependency
bundle from `lib/workflow-profile.ts`. It owns the devbox machine, model route
validation, managed repository catalog, station IDs, and state namespaces.

`createWorkflowProfile()` constructs that bundle. Station entries call it
directly; there is no profile selection file, configuration key, application
receipt, or Profile station. Existing Work behavior and capabilities remain
the defaults.
