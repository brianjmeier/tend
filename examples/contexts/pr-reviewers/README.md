# PR Reviewers

Incoming review requests are drawn with their stack and CI state and wait for
you to choose Review — only then is a private checkout prepared and a session
spawned. When a pull request merges, its session is archived and the context's
lifecycle hook removes that checkout before the archive commits. Restoring an
archived reviewer takes the same ownership the other way: the hook re-prepares
that checkout before the record returns, so a revive never lands in a deleted
directory.

Requires an authenticated GitHub CLI.
