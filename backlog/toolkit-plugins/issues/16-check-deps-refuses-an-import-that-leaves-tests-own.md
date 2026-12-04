ID: PLUG-16
Status: ready-for-agent
Type: improvement
Created: 2026-12-03
Project: toolkit-plugins
Spec: [Sharing toolkits as plugins](../plan.md)

# check-deps refuses an import that leaves tests/own

**Why**: `tests/own/` ships as the examples a person's own toolkits are written from, and is type-checked against the SDK alone. A file there that imports from the repository's own packages passes `check-deps` today and turns the saving tracer red much later, far from its cause. Found by the backlog board's builder on 2 Dec.

**What**: `bun run check-deps` fails, naming the file and the import, when a file under `tests/own/` imports anything but `tend`, `tend/testing` and other files under `tests/own/`.

**How**: One rule beside the existing ones in the deps check; no list of exceptions.

**How it is proved**: A test of the check over two invented files: one importing a repository package is refused in words that name it, one importing `tend` and a neighbour passes.

- 3 Dec, 00:24 (FD-R510): filed, not built.
